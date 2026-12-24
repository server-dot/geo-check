import { NextRequest, NextResponse } from 'next/server';
import { setAiFeature, withAiCost } from '@/lib/ai-cost';
import { getAuditHistory } from '@/lib/audit-history';
import { getAuditJob, getAuditJobContext, type AuditJob } from '@/lib/geo-audit-jobs';
import { MAX_PICKED_QUESTIONS, MAX_PICKED_QUESTIONS_ADMIN, generateRecommendQuestions, sanitizeCustomQuestions, type PickedQuestion, type RecommendCandidates } from '@/lib/geo-recommend-visibility';
import { askPickedQuestions } from '@/lib/geo-recommend-ask';
import { LIMITS, clientIp, hoursLeft, takeDaily } from '@/lib/rate-limit';
import { getSessionUser, isAdmin } from '@/lib/auth';
import { lockRecommend } from '@/lib/report-lock';
import { ACCESS_ERROR, loadOwnReport } from '@/lib/report-access';
import { keepPrevious } from '@/lib/geo-trend';
import { swapNote, swapQuestion } from '@/lib/geo-swap-question';

// 使用者勾好推薦題（網友問過的、AI 產生的，或自己寫的）按「問 AI」。2026-11-11 起健檢不自動問推薦題，
// 一律走這支。剛跑完的健檢用記憶體裡的 job（有爬到的頁面，第 2 關能判斷）；
// 從檢測紀錄打開的舊報告 job 已經清掉，改用紀錄裡存的候選題原料，頁面重爬一次（免費）。
//
// 12-16 起在背景跑：ChatGPT、Gemini 改問網頁版後要等 1～10 分鐘，等到好才回會斷線。
// POST 開跑就回 { running: true }，前端每 4 秒 GET ?jobId= 看好了沒；結果照樣存進報告，中途關掉頁面也不會白問。
export const maxDuration = 60;

interface RunState { error?: string; rv?: NonNullable<AuditJob['recommendVisibility']> }
const running = new Map<string, RunState>();

export async function GET(req: NextRequest) {
  const user = getSessionUser(req);
  if (!user) return NextResponse.json({ error: '請先用 Google 帳號登入', needLogin: true }, { status: 401 });
  const run = running.get(`${user.email}|${req.nextUrl.searchParams.get('jobId') ?? ''}`);
  // 找不到＝伺服器剛好重新啟動
  if (!run) return NextResponse.json({ error: '問到一半中斷了，請再按一次「問 AI」。' }, { status: 410 });
  if (run.error) return NextResponse.json({ error: run.error }, { status: 502 });
  return NextResponse.json({ running: !run.rv, recommendVisibility: run.rv ? lockRecommend(run.rv, user.email) : null });
}

type Payload = {
  url?: string;
  engine?: AuditJob['engine'];
  recommendVisibility?: AuditJob['recommendVisibility'];
  recommendCandidates?: RecommendCandidates | null;
  brandInsights?: AuditJob['brandInsights'];
};

// 換題時備用題用完了：AI 再出 10 題，避開已經有的，存進報告（一次不到 US$0.01）
export const PUT = withAiCost('GEO AI 再出題', more);
async function more(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { jobId?: unknown } | null;
  const r = await loadOwnReport(req, typeof body?.jobId === 'string' ? body.jobId : '');
  if (typeof r === 'string') return NextResponse.json({ error: ACCESS_ERROR[r][1] }, { status: ACCESS_ERROR[r][0] });
  const cand = r.data.recommendCandidates;
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!cand?.input) return NextResponse.json({ error: '找不到這份報告的題目資料，請重新健檢一次。' }, { status: 410 });
  if (!apiKey) return NextResponse.json({ error: 'AI 服務沒有設定' }, { status: 503 });
  if (!isAdmin(r.user.email)) {
    const limited = takeDaily('more-questions', clientIp(req), 10);
    if (limited) return NextResponse.json({ error: `今天出題次數用完了，${hoursLeft(limited.retryAfterMs)}後可以再出。` }, { status: 429 });
  }
  const have = [...new Set([...cand.ai, ...(cand.keywords ?? []), ...(cand.more ?? []), ...(r.data.recommendVisibility?.questions ?? []).map((q) => q.question)])];
  const fresh = await generateRecommendQuestions(cand.input, apiKey, 10, cand.forum.map((f) => f.source.title), have).catch(() => [] as string[]);
  if (!fresh.length) return NextResponse.json({ error: '這次沒有出到新的題目，請再試一次。' }, { status: 502 });
  const all = [...(cand.more ?? []), ...fresh];
  await r.save({ recommendCandidates: { ...cand, more: all } });
  return NextResponse.json({ more: all });
}

export const POST = withAiCost('GEO 問 AI 推薦題', post);
async function post(req: NextRequest) {
  const user = getSessionUser(req);
  if (!user) return NextResponse.json({ error: '請先用 Google 帳號登入', needLogin: true }, { status: 401 });
  let body: { jobId?: unknown; questions?: unknown; replace?: unknown }; // replace＝只換這一題，questions 放新題（一題），其他題沿用
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '請求格式不正確' }, { status: 400 });
  }
  const jobId = typeof body.jobId === 'string' ? body.jobId : '';
  if (!jobId) return NextResponse.json({ error: '缺少報告 id' }, { status: 400 });

  const job = getAuditJob(jobId);
  const live = job && job.status === 'completed' && job.email === user.email ? job : null;
  const ctx = live ? getAuditJobContext(jobId) : undefined;
  const history = live ? null : await getAuditHistory(jobId, user.email).catch(() => null);
  const data: Payload | null = live ? live : ((history?.data as Payload | undefined) ?? null);
  const candidates = data?.recommendCandidates ?? null;
  const input = ctx?.recommendInput ?? candidates?.input;
  if (!data || !data.url || !input) {
    return NextResponse.json({ error: '找不到這份報告的題目資料，請重新健檢一次。' }, { status: 410 });
  }

  // 勾的題：AI 產生的要對得上候選清單；其他當成自己寫的（網友問過的只給人看，不能直接勾）
  const raw = Array.isArray(body.questions) ? body.questions : [];
  const picked: PickedQuestion[] = [];
  for (const r of raw) {
    const q = typeof r === 'string' ? r.trim() : r && typeof r === 'object' && typeof (r as { question?: unknown }).question === 'string' ? (r as { question: string }).question.trim() : '';
    if (!q || picked.some((p) => p.question === q)) continue;
    if (candidates?.keywords?.includes(q)) picked.push({ question: q, origin: 'keyword' });
    else if (candidates?.ai.includes(q) || candidates?.more?.includes(q)) picked.push({ question: q, origin: 'ai' });
    else {
      const [clean] = sanitizeCustomQuestions([q], input.brandName);
      if (!clean) {
        return NextResponse.json({ error: `「${q}」不能用：題目要 4 到 80 個字，而且不能有你的品牌名（有品牌名就變成問 AI 認不認得你）。` }, { status: 400 });
      }
      picked.push({ question: clean, origin: 'custom' });
    }
  }
  if (picked.length === 0) return NextResponse.json({ error: '至少勾一題' }, { status: 400 });
  const from = typeof body.replace === 'string' ? body.replace : '';
  if (from) setAiFeature('GEO 換題目');
  if (from) {
    const asked = data.recommendVisibility?.questions ?? [];
    if (!asked.some((q) => q.question === from)) return NextResponse.json({ error: '找不到要換掉的那題，請重新整理再試。' }, { status: 400 });
    if (picked.length !== 1) return NextResponse.json({ error: '一次換一題' }, { status: 400 });
    if (asked.some((q) => q.question === picked[0].question)) return NextResponse.json({ error: '這題已經在報告裡了' }, { status: 400 });
  }
  const max = isAdmin(user.email) ? MAX_PICKED_QUESTIONS_ADMIN : MAX_PICKED_QUESTIONS;
  if (picked.length > max) return NextResponse.json({ error: `一次最多問 ${max} 題` }, { status: 400 });

  const key = `${user.email}|${jobId}`;
  const going = running.get(key);
  if (from && going && !going.error && !going.rv) return NextResponse.json({ error: '上一次還在問，問完會自動存進報告，請晚點再換。' }, { status: 409 });
  if (going && !going.error && !going.rv) return NextResponse.json({ running: true }); // 重新整理後又按一次：接著等同一次，不重複花錢

  // 第一次問算在健檢裡，不扣次數；問過之後換題重問才算每日次數
  const firstAsk = !data.recommendVisibility;
  const limited = firstAsk || isAdmin(user.email) ? null : takeDaily('recommend', clientIp(req), LIMITS.keywordRequestsPerDay);
  if (limited) {
    return NextResponse.json(
      { error: `這個網路位置今天已經換題重問 ${LIMITS.keywordRequestsPerDay} 次，${hoursLeft(limited.retryAfterMs)}後可以再問。` },
      { status: 429 },
    );
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return NextResponse.json({ error: 'AI 服務沒有設定' }, { status: 503 });
  const origin = ctx?.origin ?? new URL(data.url).origin;
  // 每月再問同一組題目：花錢之前先把上一次的結果另存，存不起來就不問
  if (!from && !firstAsk) {
    try {
      await keepPrevious(jobId, picked.map((p) => p.question));
    } catch (e) {
      console.error('[recommend] 保留上一次結果失敗', jobId, e);
      return NextResponse.json({ error: '上一次的結果沒有存好，先不重問，請再按一次。' }, { status: 500 });
    }
  }
  const state: RunState = {};
  running.set(key, state);
  void (async () => {
    if (from) {
      const rv = await swapQuestion({ data, from, to: picked[0], input, origin, ctx, apiKey, skipGaps: !isAdmin(user.email) });
      // 要等好幾分鐘，存之前重讀：這段時間別的步驟（作戰清單、進度表…）存的東西不能被蓋掉
      const cur = await loadOwnReport(req, jobId);
      if (typeof cur === 'string') throw new Error(`存檔失敗：${cur}`);
      const tracker = cur.data.geoTracker;
      await cur.save({ recommendVisibility: rv, ...(tracker ? { geoTracker: { ...tracker, notes: [...tracker.notes, swapNote(rv, from, picked[0].question)] } } : {}) });
      state.rv = rv;
      return;
    }
    const recommendVisibility = await askPickedQuestions({
      input,
      origin,
      picked,
      pages: ctx?.pages ?? [],
      siteExternalLinks: ctx?.siteExternalLinks ?? [],
      brandChecks: data.engine?.brandVisibility ?? [],
      insights: data.brandInsights ?? null,
      skipRivals: !isAdmin(user.email),
      aiMode: isAdmin(user.email),
      apiKey,
    });
    if (!recommendVisibility) throw new Error('沒有拿到回答');

    // 存回 job／檢測紀錄：Markdown 版、重新整理、之後比較對手拿到的才會是這次的結果
    // 存之前重讀：15 題最久要跑快一小時，記憶體裡的 job 可能已經清掉（要改存進檢測紀錄），別的步驟也可能存過東西
    const cur = await loadOwnReport(req, jobId);
    if (typeof cur === 'string') throw new Error(`存檔失敗：${cur}`);
    await cur.save({ recommendVisibility });
    state.rv = recommendVisibility;
  })()
    .catch((e) => {
      console.error('geo-recommend', jobId, e);
      state.error = from ? '問 AI 的時候出錯了，原本那題還在，請稍後再試。' : '問 AI 的時候出錯了，請稍後再試。';
    })
    .finally(() => setTimeout(() => running.get(key) === state && running.delete(key), 30 * 60_000));
  return NextResponse.json({ running: true });
}
