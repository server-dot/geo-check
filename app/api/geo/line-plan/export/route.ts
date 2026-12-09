import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { ACCESS_ERROR, loadAdminReport } from '@/lib/report-access';
import { cleanPlan } from '@/lib/line-plan';
import { buildDirections } from '@/lib/line-plan-directions';
import { buildPlanWorkbook } from '@/lib/line-plan-excel';
import { fetchFavicons } from '@/lib/favicons';
import { fetchPageTitles } from '@/lib/page-titles';
import { buildPlanHtml, type ForumLogos } from '@/lib/line-plan-html';
import { FORUM_SITES, askedRows, planForum } from '@/lib/line-plan-view';

// 平台真 Logo 塞進檔案（data: 網址），離線打開也看得到；12-09 之前沒傳，下載版只剩字母圓圈
async function forumLogos(): Promise<ForumLogos> {
  const out: ForumLogos = {};
  for (const { logo } of Object.values(FORUM_SITES)) {
    try {
      out[logo] = `data:image/webp;base64,${(await readFile(path.join(process.cwd(), 'public', 'forum', `${logo}.webp`))).toString('base64')}`;
    } catch {}
  }
  return out;
}

// 作戰清單下載：?format=xlsx（待辦＋網友在問什麼兩張表）或 html（整份報告，一個檔案就能開）。
// 12-02 小積木：用戶選要報告版還是 Excel；原本的「開成 Google 試算表」拿掉。
export async function GET(req: NextRequest) {
  const jobId = req.nextUrl.searchParams.get('jobId') ?? '';
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return NextResponse.json({ error: ACCESS_ERROR[r][1] }, { status: ACCESS_ERROR[r][0] });
  if (!r.data.linePlan) return NextResponse.json({ error: '還沒有作戰清單' }, { status: 404 });
  const plan = { ...cleanPlan(r.data.linePlan), directions: buildDirections(r.data.linePlan, r.data), asked: askedRows(r.data.recommendVisibility, r.data.linePlan.keywords.map((k) => k.keyword)) };
  const forum = planForum(plan, r.data.recommendCandidates?.forumAll ?? []);
  const name = `${plan.brand}_作戰清單_${plan.checkedAt.slice(0, 10)}`;
  const disp = (ext: string) => `attachment; filename="plan.${ext}"; filename*=UTF-8''${encodeURIComponent(`${name}.${ext}`)}`;
  if (req.nextUrl.searchParams.get('format') === 'html')
    return new NextResponse(buildPlanHtml(plan, forum, await forumLogos(), await fetchFavicons([...plan.keywords.flatMap((k) => k.top.map((t) => t.domain)), ...plan.media.map((m) => m.site), ...plan.rivalSites.map((r) => new URL(r.url).hostname), new URL(plan.keywords[0]?.page ?? 'https://x.invalid').hostname]), await fetchPageTitles(plan.todos.filter((t) => !plan.pageWords.some((w) => w.currentTitle && w.url === t.url.replace(/\/+$/, ''))).map((t) => t.url))), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': disp('html'), 'Cache-Control': 'no-store' } });
  const buf = await buildPlanWorkbook(plan, forum);
  return new NextResponse(new Uint8Array(buf), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': disp('xlsx'), 'Cache-Control': 'no-store' } });
}
