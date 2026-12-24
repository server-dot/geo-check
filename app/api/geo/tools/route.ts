import { NextRequest, NextResponse } from 'next/server';
import { ACCESS_ERROR, loadAdminReport } from '@/lib/report-access';
import { planFits } from '@/lib/geo-client-report';

// 內部工具首頁：四個工具各做好了沒，決定按鈕放「製作」還是「查看／下載」。只讀存檔，不花錢
export async function GET(req: NextRequest) {
  const r = await loadAdminReport(req, req.nextUrl.searchParams.get('jobId') ?? '');
  if (typeof r === 'string') return NextResponse.json({ error: ACCESS_ERROR[r][1] }, { status: ACCESS_ERROR[r][0] });
  const { clientReport, recommendVisibility: rv, linePlan, qaSheet, geoTracker } = r.data;
  return NextResponse.json(
    { asked: !!rv, made: { 'client-report': !!(clientReport && rv && planFits(clientReport, rv)), 'line-plan': !!linePlan, 'qa-sheet': !!qaSheet, 'geo-tracker': !!geoTracker } },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
