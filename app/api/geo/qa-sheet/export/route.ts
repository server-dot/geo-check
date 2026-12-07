import { NextRequest, NextResponse } from 'next/server';
import { ACCESS_ERROR, loadAdminReport } from '@/lib/report-access';
import { buildQaWorkbook } from '@/lib/qa-sheet-excel';

// QA 清單下載 Excel，欄位照 Relove QA 20 題範本
export async function GET(req: NextRequest) {
  const jobId = req.nextUrl.searchParams.get('jobId') ?? '';
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return NextResponse.json({ error: ACCESS_ERROR[r][1] }, { status: ACCESS_ERROR[r][0] });
  const sheet = r.data.qaSheet;
  if (!sheet) return NextResponse.json({ error: '還沒有 QA 清單' }, { status: 404 });
  const name = `${sheet.brand}_QA清單_${sheet.checkedAt.slice(0, 10)}`;
  const buf = await buildQaWorkbook(sheet);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="qa.xlsx"; filename*=UTF-8''${encodeURIComponent(`${name}.xlsx`)}`,
      'Cache-Control': 'no-store',
    },
  });
}
