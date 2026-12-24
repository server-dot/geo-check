import { NextRequest, NextResponse } from 'next/server';
import { withAiCost } from '@/lib/ai-cost';
import { getAuditHistory, saveAuditHistory } from '@/lib/audit-history';
import { getAuditJob, updateAuditJob, type AuditJob } from '@/lib/geo-audit-jobs';
import { getSessionUser, isAdmin } from '@/lib/auth';
import { askRivalCompare, buildRivalMap, RIVAL_MAP_VERSION, type RivalMap } from '@/lib/geo-rival-map';
import type { AiCompare } from '@/lib/geo-compare';
import { stanceIsFlat } from '@/lib/geo-rival-stance';
import { LIMITS, clientIp, hoursLeft, takeDaily } from '@/lib/rate-limit';

// 舊報告的競爭對手分析換成新做法（不重問推薦題）。約 US$0.1
export const maxDuration = 300;
const running = new Set<string>();

// 12-24：AI 比較改問網頁版要等幾分鐘，改在背景跑。POST { compare: true } 開跑就回 { running: true }，前端 GET ?jobId= 看好了沒
interface CompareRun { error?: string; done?: { rivalMap: RivalMap; aiCompare: AiCompare } }
const compares = new Map<string, CompareRun>();

export async function GET(req: NextRequest) {
  const user = getSessionUser(req);
  if (!user) return NextResponse.json({ error: '請先用 Google 帳號登入' }, { status: 401 });
  if (!isAdmin(user.email)) return NextResponse.json({ error: '競爭對手分析請聯絡積木行銷' }, { status: 403 });
  const run = compares.get(`${user.email}|${req.nextUrl.searchParams.get('jobId') ?? ''}`);
  // 找不到＝伺服器剛好重新啟動
  if (!run) return NextResponse.json({ error: '問到一半中斷了，請再按一次。' }, { status: 410 });
  if (run.error) return NextResponse.json({ error: run.error }, { status: 502 });
  return NextResponse.json(run.done ?? { running: true });
}


async function load(jobId: string, email: string) {
  const job = getAuditJob(jobId);
  const live = job && job.status === 'completed' && job.email === email ? job : null;
  const history = await getAuditHistory(jobId, email).catch(() => null);
  return { live, history, data: (live ?? history?.data ?? null) as Partial<AuditJob> | null };
}

export const POST = withAiCost('GEO 競爭對手分析', post);
async function post(req: NextRequest) {
  const user = getSessionUser(req);
  if (!user) return NextResponse.json({ error: '請先用 Google 帳號登入' }, { status: 401 });
  if (!isAdmin(user.email)) return NextResponse.json({ error: '競爭對手分析請聯絡積木行銷' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { jobId?: unknown; compare?: unknown } | null;
  const jobId = typeof body?.jobId === 'string' ? body.jobId : '';
  const compare = body?.compare === true;
  const r = jobId ? await load(jobId, user.email) : null;
  const rv = r?.data?.recommendVisibility;
  if (!r?.data?.url || !rv) return NextResponse.json({ error: '這份報告還沒問過 AI，沒有業者可以比' }, { status: 410 });
  // 定位軸分不開（大家同分）的舊圖當作要重做（12-09）
  const ready = rv.rivalMap?.v === RIVAL_MAP_VERSION && !!rv.rivalMap.topic && !stanceIsFlat(rv.rivalMap);
  // 舊的比較沒問到圖上全部品牌（11-27 前只問 4～5 家）就重問一次，問全了才用存的
  const coversMap = !!rv.aiCompare && ready && rv.rivalMap!.points.every((p) => rv.aiCompare!.brands.includes(p.name));
  if (compare && rv.aiCompare && (coversMap || !ready)) return NextResponse.json({ rivalMap: rv.rivalMap, aiCompare: rv.aiCompare });
  if (!compare && ready && rv.rivalMap!.points.length >= 3) return NextResponse.json({ rivalMap: rv.rivalMap });
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey || !process.env.SERPER_API_KEY) return NextResponse.json({ error: '搜尋服務沒有設定' }, { status: 503 });
  const key = `${user.email}|${jobId}`;
  const going = compares.get(key);
  if (compare && going && !going.error && !going.done) return NextResponse.json({ running: true }); // 又按一次：接著等同一次，不重複花錢
  if (running.has(key)) return NextResponse.json({ error: '正在分析，請稍等' }, { status: 409 });
  const limited = isAdmin(user.email) ? null : takeDaily('recommend', clientIp(req), LIMITS.keywordRequestsPerDay);
  if (limited) return NextResponse.json({ error: `今天的次數用完了，${hoursLeft(limited.retryAfterMs)}後可以再試。` }, { status: 429 });
  running.add(key);
  const data = r.data;
  const url = r.data.url;
  const work = async (): Promise<{ rivalMap?: RivalMap; aiCompare?: AiCompare | null; error?: string }> => {
    const input = data.recommendCandidates?.input ?? { title: '', description: '' };
    const origin = new URL(url).origin;
    // 比較要用圖挑出來的同業；圖是舊的就先換新
    let rivalMap = ready ? rv.rivalMap! : await buildRivalMap(rv, input, origin, apiKey, (rv.aiCompare?.answers ?? []).map((a) => ({ engine: a.engine, answer: a.answer })));
    if (!rivalMap) return { error: '這次沒有查到足夠的資料，請稍後再試。' };
    const got = compare ? await askRivalCompare(rv, rivalMap, origin, apiKey) : { rivalMap, aiCompare: null };
    rivalMap = got.rivalMap;
    const aiCompare = got.aiCompare;
    // 跑的期間報告可能被別的步驟改過，存之前重讀
    const cur = await load(jobId, user.email);
    const merge = (d: Partial<AuditJob>) => ({ ...d, recommendVisibility: d.recommendVisibility ? { ...d.recommendVisibility, rivalMap, ...(aiCompare ? { aiCompare } : {}) } : d.recommendVisibility });
    if (cur.live) updateAuditJob(jobId, { recommendVisibility: merge(cur.live).recommendVisibility });
    if (cur.history) await saveAuditHistory({ id: jobId, email: user.email, kind: cur.history.item.kind, url: cur.history.item.url, createdAt: Date.parse(cur.history.item.createdAt), data: merge(cur.history.data as Partial<AuditJob>) });
    if (compare && !aiCompare) return { error: '同業太少或 AI 沒有回答，請稍後再試。' };
    return { rivalMap, aiCompare };
  };
  if (compare) {
    const run: CompareRun = {};
    compares.set(key, run);
    void work()
      .then((d) => {
        if (d.rivalMap && d.aiCompare) run.done = { rivalMap: d.rivalMap, aiCompare: d.aiCompare };
        else run.error = d.error ?? '分析失敗，請稍後再試。';
      })
      .catch((e) => {
        console.error('rival-map', e);
        run.error = '分析失敗，請稍後再試。';
      })
      .finally(() => {
        running.delete(key);
        setTimeout(() => compares.get(key) === run && compares.delete(key), 30 * 60_000);
      });
    return NextResponse.json({ running: true });
  }
  try {
    const d = await work();
    return NextResponse.json(d, { status: d.error ? 502 : 200 });
  } catch (e) {
    console.error('rival-map', e);
    return NextResponse.json({ error: '分析失敗，請稍後再試。' }, { status: 502 });
  } finally {
    running.delete(key);
  }
}
