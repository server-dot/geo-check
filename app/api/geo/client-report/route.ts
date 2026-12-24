import { NextRequest, NextResponse } from 'next/server';
import { withAiCost } from '@/lib/ai-cost';
import { ACCESS_ERROR, loadAdminReport } from '@/lib/report-access';
import { buildClientReportPlan } from '@/lib/geo-client-report-plan';
import { nextMonth } from '@/lib/auto-ask';
import { loadTrend } from '@/lib/geo-trend';
import { ARTICLES, AWARD, CLIENTS } from '@/lib/stack-company';

// 客戶報告（12-23，公司帳號）：GET 拿產生好的內容＋客戶 Logo；POST 產生（約 US$0.05）
export const maxDuration = 300;
const deny = (k: keyof typeof ACCESS_ERROR) => NextResponse.json({ error: ACCESS_ERROR[k][1] }, { status: ACCESS_ERROR[k][0] });

// Logo、文章封面從官網抓來轉成 data: 網址，下載 PDF 時才畫得進去；抓不到的那家改放名字
let logos: Promise<Record<string, string>> | null = null;
async function loadLogos(): Promise<Record<string, string>> {
  const list = [...CLIENTS, ...[...ARTICLES, AWARD].map((a) => ({ name: a.url, img: a.img }))];
  const got = await Promise.all(list.map(async (c) => {
    try {
      const res = await fetch(c.img, { signal: AbortSignal.timeout(8000) });
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !type.startsWith('image/')) return null;
      return [c.name, `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`] as const;
    } catch {
      return null;
    }
  }));
  const ok = got.filter((x) => x !== null);
  if (ok.length < list.length) logos = null; // 有缺就不留快取，下次再抓
  return Object.fromEntries(ok);
}

export async function GET(req: NextRequest) {
  const jobId = req.nextUrl.searchParams.get('jobId') ?? '';
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return deny(r);
  logos ??= loadLogos();
  const trend = await loadTrend(jobId).catch((e) => (console.error('[client-report] trend', jobId, e), null));
  return NextResponse.json({ plan: r.data.clientReport ?? null, logos: await logos, trend, auto: r.data.autoAsk ?? null });
}

// 每月自動更新開關。打開不會馬上問，下個月同一天才開始
export async function PUT(req: NextRequest) {
  const { jobId = '', auto } = (await req.json().catch(() => ({}))) as { jobId?: string; auto?: boolean };
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return deny(r);
  if (!r.data.recommendVisibility) return NextResponse.json({ error: '先在「推薦題表現」問 AI' }, { status: 409 });
  const autoAsk = auto === true ? { by: r.user.email, next: nextMonth(new Date(r.data.recommendVisibility.askedAt) > new Date(Date.now() - 27 * 86400_000) ? new Date(r.data.recommendVisibility.askedAt) : new Date()) } : null;
  await r.save({ autoAsk });
  return NextResponse.json({ auto: autoAsk });
}

const running = new Set<string>();
export const POST = withAiCost('客戶報告', async (req: NextRequest) => {
  const { jobId = '' } = (await req.json().catch(() => ({}))) as { jobId?: string };
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return deny(r);
  const rv = r.data.recommendVisibility;
  const input = r.data.recommendCandidates?.input;
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!rv || !input) return NextResponse.json({ error: '先在「推薦題表現」問 AI，才有資料可以做報告' }, { status: 409 });
  if (!apiKey) return NextResponse.json({ error: '沒有設定 AI 金鑰' }, { status: 500 });
  if (running.has(jobId)) return NextResponse.json({ error: '正在產生，等一下再打開' }, { status: 409 });
  running.add(jobId);
  try {
    const plan = await buildClientReportPlan(rv, input, r.data.engine?.origin ?? r.data.url!, apiKey);
    // 搜尋量是另外查的，重新產生時留著；關鍵字換掉的那幾個自然對不上
    if (r.data.clientReport?.volumes) plan.volumes = r.data.clientReport.volumes;
    await r.save({ clientReport: plan });
    return NextResponse.json({ plan });
  } catch (e) {
    console.error('[client-report]', jobId, e);
    return NextResponse.json({ error: '產生失敗，請再按一次' }, { status: 502 });
  } finally {
    running.delete(jobId);
  }
});
