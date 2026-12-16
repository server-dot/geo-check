import { NextRequest, NextResponse } from 'next/server';
import { auditJobPayload, getAuditJob } from '@/lib/geo-audit-jobs';
import { lockReport } from '@/lib/report-lock';
import { recheckNamedSelf } from '@/lib/geo-recommend-visibility';

// GEO 深度健檢：背景 job 狀態輪詢
// GET ?id=geo_xxx → { status, message, progress, engine（AI 引擎層,一開始就有）,
//                      audit（深度檢測,完成才有）, schemaCards（逐型別 Schema 卡片,完成才有）,
//                      pageWords（逐頁可讀字數,完成才有）,
//                      recommendVisibility（推薦題自動查詢,完成才有）, error? }
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: '缺少 job id' }, { status: 400 });

  const job = getAuditJob(id);
  if (!job) return NextResponse.json({ error: '找不到這個健檢工作（可能已過期，請重新檢測）' }, { status: 404 });

  return NextResponse.json(lockReport(recheckNamedSelf(auditJobPayload(job)), job.email));
}
