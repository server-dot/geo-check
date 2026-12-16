import { NextRequest, NextResponse } from 'next/server';
import { getAuditHistory } from '@/lib/audit-history';
import { getSessionUser, isAdmin } from '@/lib/auth';
import { isContactSource, recordContactClick } from '@/lib/contact-clicks';

// 按了「聯絡積木行銷」就記一筆。網址從他自己的報告查，不收前端傳的；公司帳號自己按的不記。
export async function POST(req: NextRequest) {
  const user = getSessionUser(req);
  if (!user) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { source?: unknown; reportId?: unknown } | null;
  if (!body || !isContactSource(body.source) || typeof body.reportId !== 'string') return NextResponse.json({ error: '資料不完整' }, { status: 400 });
  if (isAdmin(user.email)) return new NextResponse(null, { status: 204 });
  const rec = await getAuditHistory(body.reportId, user.email);
  if (!rec) return NextResponse.json({ error: '找不到這份報告' }, { status: 404 });
  await recordContactClick({ email: user.email, name: user.name, reportId: body.reportId, url: rec.item.url, source: body.source });
  return new NextResponse(null, { status: 204 });
}
