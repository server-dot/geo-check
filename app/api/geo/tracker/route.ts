import { NextRequest, NextResponse } from 'next/server';
import { ACCESS_ERROR, loadAdminReport } from '@/lib/report-access';
import { getAuditJobContext } from '@/lib/geo-audit-jobs';
import { askJson, parseJson, MAX_PICKED_QUESTIONS_ADMIN, type PickedQuestion } from '@/lib/geo-recommend-visibility';
import { askPickedQuestions } from '@/lib/geo-recommend-ask';
import { buildGeoTracker, type GeoTracker } from '@/lib/geo-tracker';
import { selfShortName } from '@/lib/geo-sentiment';
import type { RecommendVisibility } from '@/lib/geo-recommend-visibility';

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
async function aboutBrandFlags(questions: string[], brand: string, about: string, apiKey: string): Promise<boolean[]> {
  const prompt = `「${brand}」是一個品牌，官網這樣介紹：${about.slice(0, 400)}
下面每一題，判斷題目是不是在問「${brand}」本身（題目裡有它的名字、簡稱、外文名或它的商品名，問它好不好、評價、怎麼買、有沒有用）。
只是問一般推薦、沒提到它的，答 false。

${questions.map((q, i) => `(${i}) ${q}`).join('\n')}

只回傳 JSON：{"about":[true,false,…]}，共 ${questions.length} 個，順序和編號一樣。`;
  const r = parseJson<{ about?: unknown }>(await askJson(prompt, apiKey, 600).catch(() => ''));
  const list = Array.isArray(r?.about) ? r!.about : [];
  return questions.map((_, i) => list[i] === true);
}

export async function POST(req: NextRequest) {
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
  if (!questions.length) return NextResponse.json({ error: '至少一題（4～120 字）' }, { status: 400 });
  if (questions.length > MAX_PICKED_QUESTIONS_ADMIN) return NextResponse.json({ error: `一次最多 ${MAX_PICKED_QUESTIONS_ADMIN} 題` }, { status: 400 });

  const origin = ctx?.origin ?? new URL(data.url).origin;
  const brand = selfShortName(input.brandName);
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
    });
    if (!rv) throw new Error('問 AI 失敗');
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
