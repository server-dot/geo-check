import { NextRequest, NextResponse } from 'next/server';
import { aiLinkKey, newAiLink } from '@/lib/ai-link';
import { publicOrigin } from '@/lib/auth';
import { ACCESS_ERROR, loadAdminReport } from '@/lib/report-access';

// AI 助理連接的專屬網址（公司帳號）：GET 看現在的、POST 建立、DELETE 關閉（舊網址立刻失效）
const deny = (k: keyof typeof ACCESS_ERROR) => NextResponse.json({ error: ACCESS_ERROR[k][1] }, { status: ACCESS_ERROR[k][0] });
const jobOf = (req: NextRequest) => req.nextUrl.searchParams.get('jobId') ?? '';
const urlOf = (req: NextRequest, id: string, nonce: string) => `${publicOrigin(req)}/api/mcp/${aiLinkKey(id, nonce)}`;

export async function GET(req: NextRequest) {
  const r = await loadAdminReport(req, jobOf(req));
  if (typeof r === 'string') return deny(r);
  return NextResponse.json({ url: r.data.aiLink ? urlOf(req, jobOf(req), r.data.aiLink.nonce) : null });
}

export async function POST(req: NextRequest) {
  const r = await loadAdminReport(req, jobOf(req));
  if (typeof r === 'string') return deny(r);
  if (!r.data.recommendVisibility) return NextResponse.json({ error: '先在「推薦題表現」問 AI，才有資料可以讀' }, { status: 409 });
  const link = r.data.aiLink ?? newAiLink();
  if (!r.data.aiLink) await r.save({ aiLink: link });
  return NextResponse.json({ url: urlOf(req, jobOf(req), link.nonce) });
}

export async function DELETE(req: NextRequest) {
  const r = await loadAdminReport(req, jobOf(req));
  if (typeof r === 'string') return deny(r);
  await r.save({ aiLink: null });
  return NextResponse.json({ url: null });
}
