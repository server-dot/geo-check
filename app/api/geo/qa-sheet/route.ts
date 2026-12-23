import { NextRequest, NextResponse } from 'next/server';
import { withAiCost } from '@/lib/ai-cost';
import { ACCESS_ERROR, loadAdminReport } from '@/lib/report-access';
import { getQaRun, isQaRunning, startQaFind, startQaSheet } from '@/lib/qa-sheet-runner';
import { MAX_QA, SELF_TOPIC, cleanQaOptions, parseQaInput, type QaInput, type QaTopic } from '@/lib/qa-sheet-types';

// QA 清單（12-07）：公司帳號才能用，按按鈕才跑（會花錢，按鈕上寫預估金額）。分兩步：
//   POST { mode: 'find', topics: [{ topic, count, brandCount }], options } → 到論壇找候選題（便宜），存成 qaFound 給人勾
//   POST { mode: 'write', picked: [候選題], questions: "客戶給的題目，一行一題", options } → 寫回答，存成 qaSheet
// GET：目前狀態＋候選題＋結果＋這份報告的「網友相關問題」（給畫面一鍵帶入題目）
const deny = (k: keyof typeof ACCESS_ERROR) => NextResponse.json({ error: ACCESS_ERROR[k][1] }, { status: ACCESS_ERROR[k][0] });

export async function GET(req: NextRequest) {
  const jobId = req.nextUrl.searchParams.get('jobId') ?? '';
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return deny(r);
  const run = getQaRun(r.user.email, jobId);
  const forum = (r.data.recommendCandidates?.forumAll ?? []).map((f) => ({ title: f.title, link: f.link }));
  return NextResponse.json({
    running: isQaRunning(run),
    kind: run?.kind ?? '',
    step: run?.step ?? '',
    error: run?.error ?? '',
    sheet: run?.sheet ?? r.data.qaSheet ?? null,
    found: run?.found ?? r.data.qaFound ?? null,
    forum,
  });
}

const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export const POST = withAiCost('GEO QA 清單', post);
async function post(req: NextRequest) {
  let body: { jobId?: unknown; mode?: unknown; questions?: unknown; topics?: unknown; picked?: unknown; options?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '請求格式不正確' }, { status: 400 });
  }
  const jobId = typeof body.jobId === 'string' ? body.jobId : '';
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return deny(r);
  if (isQaRunning(getQaRun(r.user.email, jobId))) return NextResponse.json({ error: '已經在跑了' }, { status: 409 });
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return NextResponse.json({ error: 'AI 服務沒有設定' }, { status: 503 });
  const options = cleanQaOptions(body.options);

  if (body.mode === 'find') {
    const topics: QaTopic[] = [];
    for (const t of (Array.isArray(body.topics) ? body.topics : []).slice(0, 20) as { topic?: unknown; count?: unknown; brandCount?: unknown; self?: unknown }[]) {
      const count = Math.min(Math.floor(Number(t?.count)) || 0, MAX_QA);
      if (t?.self === true) {
        if (count > 0) topics.push({ topic: SELF_TOPIC, count, self: true });
        continue;
      }
      const topic = str(t?.topic, 20);
      const brandCount = Math.max(0, Math.min(Math.floor(Number(t?.brandCount)) || 0, count));
      if (topic.length >= 2 && count > 0) topics.push({ topic, count, brandCount });
    }
    if (!topics.length) return NextResponse.json({ error: '至少填一個主題' }, { status: 400 });
    if (topics.reduce((n, t) => n + t.count, 0) > MAX_QA) return NextResponse.json({ error: `一次最多 ${MAX_QA} 題` }, { status: 400 });
    startQaFind(r.user.email, jobId, r.data, r.save, topics, options, apiKey);
    return NextResponse.json({ ok: true });
  }

  const picked: QaInput[] = (Array.isArray(body.picked) ? body.picked : []).slice(0, MAX_QA).flatMap((p: Record<string, unknown>) => {
    const question = str(p?.question, 120);
    const link = str(p?.link, 500);
    if (question.length < 4 || !/^https?:\/\//.test(link)) return [];
    return [{ question, link, topic: str(p?.topic, 20), title: str(p?.title, 200), snippet: str(p?.snippet, 300) }];
  });
  const pasted = parseQaInput(str(body.questions, 40000));
  const n = picked.length + pasted.length;
  if (!n) return NextResponse.json({ error: '至少勾一題或貼一題' }, { status: 400 });
  if (n > MAX_QA) return NextResponse.json({ error: `一次最多 ${MAX_QA} 題` }, { status: 400 });
  startQaSheet(r.user.email, jobId, r.data, r.save, { topics: [], questions: [...picked, ...pasted], options }, apiKey);
  return NextResponse.json({ ok: true });
}
