import { NextRequest, NextResponse } from 'next/server';
import { ACCESS_ERROR, loadAdminReport } from '@/lib/report-access';
import { buildTrackerWorkbook } from '@/lib/geo-tracker-excel';

// GEO 進度表下載 Excel，格式照 Relove GEO 進度表範本
export async function GET(req: NextRequest) {
  const jobId = req.nextUrl.searchParams.get('jobId') ?? '';
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return NextResponse.json({ error: ACCESS_ERROR[r][1] }, { status: ACCESS_ERROR[r][0] });
  const t = r.data.geoTracker;
  if (!t) return NextResponse.json({ error: '還沒有 GEO 進度表' }, { status: 404 });
  const name = `${t.brand}_GEO進度表_${t.checkedAt.slice(0, 10)}`;
  const buf = await buildTrackerWorkbook(t);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="geo.xlsx"; filename*=UTF-8''${encodeURIComponent(`${name}.xlsx`)}`,
      'Cache-Control': 'no-store',
    },
  });
}
