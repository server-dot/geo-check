import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser, isAdmin } from '@/lib/auth';
import { genAiRows, gscAccounts, listSites } from '@/lib/gsc';

// Search Console 生成式 AI 數據（只給公司帳號）
//   GET /api/gsc                                  → 連過哪些帳號、看得到哪些資源
//   GET /api/gsc?site=sc-domain:x.com&start=2026-11-14&end=2026-12-13&dims=page,date&pages=網址1|網址2
//       → 生成式 AI（AI 摘要＋AI 模式）的點擊、曝光；pages 不帶就是全站
const DIMS = new Set(['page', 'date', 'country', 'device']);
const isDate = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function GET(req: NextRequest) {
  const me = getSessionUser(req);
  if (!me || !isAdmin(me.email)) return NextResponse.json({ error: '只有公司帳號能看 Search Console 數據' }, { status: 403 });
  const q = req.nextUrl.searchParams;
  const site = q.get('site');
  if (!site) {
    const [accounts, sites] = await Promise.all([gscAccounts(), listSites()]);
    return NextResponse.json({ accounts, sites });
  }
  const start = q.get('start');
  const end = q.get('end');
  if (!isDate(start) || !isDate(end)) return NextResponse.json({ error: 'start、end 要是 YYYY-MM-DD' }, { status: 400 });
  const dims = (q.get('dims') ?? 'page').split(',').filter((d) => DIMS.has(d)) as ('page' | 'date' | 'country' | 'device')[];
  const pages = (q.get('pages') ?? '').split('|').map((s) => s.trim()).filter(Boolean);
  try {
    const rows = await genAiRows(site, start!, end!, dims.length ? dims : ['page'], pages.length ? pages : undefined);
    return NextResponse.json({ site, start, end, dims, rows });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
