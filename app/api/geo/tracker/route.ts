import { NextRequest, NextResponse } from 'next/server';
import { withAiCost } from '@/lib/ai-cost';
import { ACCESS_ERROR, loadAdminReport } from '@/lib/report-access';
import { getAuditJobContext } from '@/lib/geo-audit-jobs';
import { askJson, parseJson, MAX_PICKED_QUESTIONS_ADMIN, type PickedQuestion } from '@/lib/geo-recommend-visibility';
import { askPickedQuestions } from '@/lib/geo-recommend-ask';
import { buildGeoTracker, type GeoTracker } from '@/lib/geo-tracker';
import { selfShortName } from '@/lib/geo-sentiment';
import { recheckNamedSelf, type RecommendVisibility } from '@/lib/geo-recommend-visibility';
import { rewriteBrandlessQuestions, merge } from '@/lib/geo-brandless';
import { runRecommendVisibility } from '@/lib/geo-recommend-visibility';
import { askRivalCompare } from '@/lib/geo-rival-map';

// GEO 進度表（12-08，公司帳號）：一次問最多 60 題（可以有問到品牌本身的題），在背景跑，前端輪詢 GET。
// 跑完同時更新整份報告的推薦題結果（recommendVisibility）和進度表（geoTracker）。
export const maxDuration = 60;

type RunState = { step: string; error?: string; tracker?: GeoTracker; rv?: RecommendVisibility };
const running = new Map<string, RunState>();
const key = (email: string, jobId: string) => `${email}|${jobId}`;
const deny = (k: keyof typeof ACCESS_ERROR) => NextResponse.json({ error: ACCESS_ERROR[k][1] }, { status: ACCESS_ERROR[k][0] });

export async function GET(req: NextRequest) {
  const jobId = req.nextUrl.searchParams.get('jobId') ?? '';
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return deny(r);
  const run = running.get(key(r.user.email, jobId));
  return NextResponse.json({
    running: !!run && !run.error && !run.tracker,
    step: run?.step ?? '',
    error: run?.error ?? '',
    tracker: run?.tracker ?? r.data.geoTracker ?? null,
    recommendVisibility: run?.rv ?? null,
  });
}

// 哪些題目是在問品牌本身（「Relove 凝露好用嗎」）：交給 AI 讀，品牌名常有中英文、簡稱
// 12-08 第一版把「私密處好癢」這類題也算成問到品牌（站名「Relove私密及全身保養」裡有私密兩個字）：
// 改成要題目「寫出品牌名」才算，品類字不算，並且回編號清單不回 true/false 陣列（陣列會位移）
async function aboutBrandFlags(questions: string[], brandName: string, about: string, apiKey: string): Promise<boolean[]> {
  const prompt = `網站：「${brandName}」。官網介紹：${about.slice(0, 400)}
下面哪幾題「題目文字裡直接寫出了這個品牌的名字」（中文名、英文名、簡稱都算）？
- 只寫到品類或產品類型（私密清潔、洗髮精、洗面乳）而沒有寫品牌名的，不算。
- 品牌名裡的品類字（例如站名有「私密」「保養」）出現在題目裡，不算。

${questions.map((q, i) => `(${i}) ${q}`).join('\n')}

只回傳 JSON：{"brandQuestions":[有寫出品牌名的題目編號]}，沒有就給空陣列。`;
  const r = parseJson<{ brandQuestions?: unknown }>(await askJson(prompt, apiKey, 300, 'openai/gpt-4.1').catch(() => ''));
  const ids = new Set((Array.isArray(r?.brandQuestions) ? r!.brandQuestions : []).map(Number));
  return questions.map((_, i) => ids.has(i));
}

export const POST = withAiCost('GEO 進度表', post);
async function post(req: NextRequest) {
  let body: { jobId?: unknown; questions?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '請求格式不正確' }, { status: 400 });
  }
  const jobId = typeof body.jobId === 'string' ? body.jobId : '';
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return deny(r);
  const k = key(r.user.email, jobId);
  const rebuild = (body as { mode?: unknown }).mode === 'rebuild';
  const cur = running.get(k);
  if (cur && !cur.error && !cur.tracker) return NextResponse.json({ error: '已經在跑了' }, { status: 409 });
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return NextResponse.json({ error: 'AI 服務沒有設定' }, { status: 503 });

  const data = r.data;
  const ctx = getAuditJobContext(jobId);
  const candidates = data.recommendCandidates ?? null;
  const input = ctx?.recommendInput ?? candidates?.input;
  if (!input || !data.url) return NextResponse.json({ error: '找不到這份報告的題目資料，請重新健檢一次。' }, { status: 410 });

  const questions: string[] = [];
  for (const q of Array.isArray(body.questions) ? body.questions : []) {
    const t = typeof q === 'string' ? q.trim().replace(/\s+/g, ' ') : '';
    if (t.length >= 4 && t.length <= 120 && !questions.includes(t)) questions.push(t);
  }
  // 換題（12-09）：只把指定的幾題換成新題目重問，其他題沿用；[{from:原題, to:新題}]
  const swaps = Array.isArray((body as { replace?: unknown }).replace) ? ((body as { replace: unknown[] }).replace as { from?: unknown; to?: unknown }[]) : [];
  if (swaps.length) {
    const rv0 = recheckNamedSelf({ recommendVisibility: data.recommendVisibility, url: data.url }).recommendVisibility;
    if (!rv0?.questions?.length) return NextResponse.json({ error: '這份報告還沒問過 AI' }, { status: 400 });
    const repl = new Map<number, string>();
    for (const w of swaps) {
      const i = rv0.questions.findIndex((q) => q.question === w.from);
      const to = typeof w.to === 'string' ? w.to.trim() : '';
      if (i >= 0 && to.length >= 4 && to.length <= 120 && !rv0.questions.some((q) => q.question === to)) repl.set(i, to);
    }
    if (!repl.size || repl.size > 20) return NextResponse.json({ error: '要換的題目對不上' }, { status: 400 });
    const origin0 = ctx?.origin ?? new URL(data.url).origin;
    const about0 = [input.title, input.description, input.preview?.slice(0, 300)].filter(Boolean).join('\n');
    const st: RunState = { step: `換 ${repl.size} 題重問…` };
    running.set(k, st);
    void (async () => {
      const rv2 = await runRecommendVisibility(input, origin0, [...repl.values()].map((question) => ({ question, origin: 'custom' as const })), (x) => (st.step = x));
      if (!rv2) throw new Error('問 AI 失敗');
      const merged = merge(rv0, rv2, repl);
      const notes = [...repl].filter(([, q]) => merged.questions.some((x) => x.question === q)).map(([i, q]) => `第 ${i + 1} 題「${rv0.questions[i].question}」換成「${q}」`);
      const rv = { ...merged, brandlessNotes: [...(rv0.brandlessNotes ?? []), ...notes] };
      const tracker = await buildGeoTracker(rv, origin0, (input.displayName || selfShortName(input.brandName)), ctx?.pages ?? [], about0, apiKey, (x) => (st.step = x));
      await r.save({ recommendVisibility: rv, geoTracker: tracker });
      st.rv = rv;
      st.tracker = tracker;
    })()
      .catch((e) => {
        console.error('geo-tracker replace', jobId, e);
        st.error = '跑到一半出錯了，請稍後再試。';
      })
      .finally(() => setTimeout(() => running.get(k) === st && running.delete(k), 30 * 60_000));
    return NextResponse.json({ ok: true, replaced: repl.size });
  }
  if (rebuild) {
    // 不重問 AI（回答沒提到任何品牌的題除外，那幾題改寫重問），用已經問過的回答重算進度表（重新分出問到品牌的題、核對品牌資訊、起草建議），約 US$0.3
    // 讀出時用現在的規則重判「回答有沒有寫到你」（12-09 起品牌短名也算）
    const rv0 = recheckNamedSelf({ recommendVisibility: data.recommendVisibility, url: data.url }).recommendVisibility;
    if (!rv0?.questions?.length) return NextResponse.json({ error: '這份報告還沒問過 AI' }, { status: 400 });
    const origin0 = ctx?.origin ?? new URL(data.url).origin;
    const about0 = [input.title, input.description, input.preview?.slice(0, 300)].filter(Boolean).join('\n');
    const st: RunState = { step: '分出問到品牌的題目…' };
    running.set(k, st);
    void (async () => {
      const flags = await aboutBrandFlags(rv0.questions.map((q) => q.question), input.brandName, about0, apiKey);
      const flagged = { ...rv0, questions: rv0.questions.map((q, i) => ({ ...q, aboutBrand: flags[i] || undefined })) };
      // 回答沒提到任何品牌的題：改成推薦問法，只重問這幾題（一題約 US$0.07）
      const fixed = await rewriteBrandlessQuestions(flagged, input, origin0, apiKey, (s) => (st.step = s));
      const rv = { ...fixed.rv, brandlessNotes: [...(rv0.brandlessNotes ?? []), ...fixed.notes] };
      const tracker = await buildGeoTracker(rv, origin0, (input.displayName || selfShortName(input.brandName)), ctx?.pages ?? [], about0, apiKey, (s) => (st.step = s));
      await r.save({ recommendVisibility: rv, geoTracker: tracker });
      st.rv = rv;
      st.tracker = tracker;
    })()
      .catch((e) => {
        console.error('geo-tracker rebuild', jobId, e);
        st.error = '跑到一半出錯了，請稍後再試。';
      })
      .finally(() => setTimeout(() => running.get(k) === st && running.delete(k), 30 * 60_000));
    return NextResponse.json({ ok: true });
  }
  if (!questions.length) return NextResponse.json({ error: '至少一題（4～120 字）' }, { status: 400 });
  if (questions.length > MAX_PICKED_QUESTIONS_ADMIN) return NextResponse.json({ error: `一次最多 ${MAX_PICKED_QUESTIONS_ADMIN} 題` }, { status: 400 });

  const origin = ctx?.origin ?? new URL(data.url).origin;
  const brand = (input.displayName || selfShortName(input.brandName));
  const about = [input.title, input.description, input.preview?.slice(0, 300)].filter(Boolean).join('\n');
  const state: RunState = { step: '開始…' };
  running.set(k, state);
  void (async () => {
    state.step = '分出問到品牌的題目…';
    const flags = await aboutBrandFlags(questions, input.brandName, about, apiKey);
    const picked: PickedQuestion[] = questions.map((q, i) => ({
      question: q,
      origin: candidates?.keywords?.includes(q) ? 'keyword' : candidates?.ai.includes(q) ? 'ai' : 'custom',
      ...(flags[i] ? { aboutBrand: true } : {}),
    }));
    const rv = await askPickedQuestions({
      input,
      origin,
      picked,
      pages: ctx?.pages ?? [],
      siteExternalLinks: ctx?.siteExternalLinks ?? [],
      brandChecks: data.engine?.brandVisibility ?? [],
      insights: data.brandInsights ?? null,
      apiKey,
      onStep: (s) => (state.step = s),
      rewriteBrandless: true,
    });
    if (!rv) throw new Error('問 AI 失敗');
    // 原本有「AI 怎麼比較你和對手」的，換了題目對手跟著變 → 用新的對手自動再比一次（不然只剩一顆按鈕）
    if (data.recommendVisibility?.aiCompare && rv.rivalMap && !rv.aiCompare) {
      state.step = '重新比較你和對手…';
      const got = await askRivalCompare(rv, rv.rivalMap, origin, apiKey).catch(() => null);
      if (got?.aiCompare) Object.assign(rv, { rivalMap: got.rivalMap, aiCompare: got.aiCompare });
    }
    await r.save({ recommendVisibility: rv });
    state.rv = rv;
    const tracker = await buildGeoTracker(rv, origin, brand, ctx?.pages ?? [], about, apiKey, (s) => (state.step = s));
    await r.save({ recommendVisibility: rv, geoTracker: tracker });
    state.tracker = tracker;
  })()
    .catch((e) => {
      console.error('geo-tracker', jobId, e);
      state.error = '跑到一半出錯了，請稍後再試。';
    })
    .finally(() => setTimeout(() => running.get(k) === state && running.delete(k), 30 * 60_000));
  return NextResponse.json({ ok: true, questions: questions.length });
}
