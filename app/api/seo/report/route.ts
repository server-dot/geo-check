import { NextRequest, NextResponse } from 'next/server';
import { withAiCost } from '@/lib/ai-cost';
import { ACCESS_ERROR, loadOwnReport } from '@/lib/report-access';
import { isAdmin } from '@/lib/auth';
import { lockSeoReport } from '@/lib/report-lock';
import { getSeoRun, seoRunning, startSeoReport } from '@/lib/seo-report-runner';
import { buildSeoHtml } from '@/lib/seo-report-html';
import { overallScore } from '@/lib/seo-report';
import { hostnameOf } from '@/lib/geo-brand-visibility';

// SEO 健檢報告（12-03，照 m2 那份 PDF 的格式）：12-04 起報告主人按按鈕才產生（不再健檢完自動跑）。
// 重新產生（每次約 US$0.1）只給公司帳號；一般帳號每份健檢可產生一次。
// GET 看進度／結果；GET ?format=html 下載整份報告；POST 開始跑（背景跑，前端輪詢）。
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const jobId = req.nextUrl.searchParams.get('jobId') ?? '';
  const r = await loadOwnReport(req, jobId);
  if (typeof r === 'string') return NextResponse.json({ error: ACCESS_ERROR[r][1] }, { status: ACCESS_ERROR[r][0] });
  const run = getSeoRun(r.user.email, jobId);
  const full = run?.report ?? r.data.seoReport ?? null;
  const report = full && lockSeoReport(full, r.user.email);
  if (req.nextUrl.searchParams.get('format') === 'html') {
    if (!report) return NextResponse.json({ error: '還沒有 SEO 報告' }, { status: 404 });
    const name = `${hostnameOf(report.origin)}_SEO健檢報告_${report.checkedAt.slice(0, 10)}.html`;
    return new NextResponse(buildSeoHtml(report), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': `attachment; filename="seo-report.html"; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json({ running: seoRunning(run), step: run?.step ?? '', error: run?.error ?? '', report: report && { ...report, overall: overallScore(report) } });
}

export const POST = withAiCost('SEO 報告', post);
async function post(req: NextRequest) {
  let body: { jobId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '請求格式不正確' }, { status: 400 });
  }
  const jobId = typeof body.jobId === 'string' ? body.jobId : '';
  const r = await loadOwnReport(req, jobId);
  if (typeof r === 'string') return NextResponse.json({ error: ACCESS_ERROR[r][1] }, { status: ACCESS_ERROR[r][0] });
  if (seoRunning(getSeoRun(r.user.email, jobId))) return NextResponse.json({ error: '已經在跑了' }, { status: 409 });
  if (r.data.seoReport && !isAdmin(r.user.email)) return NextResponse.json({ error: '這份報告已經產生過了' }, { status: 409 });
  startSeoReport(r.user.email, jobId, r.data, r.save);
  return NextResponse.json({ ok: true });
}
