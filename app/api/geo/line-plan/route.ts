import { NextRequest, NextResponse } from 'next/server';
import { withAiCost } from '@/lib/ai-cost';
import { ACCESS_ERROR, loadAdminReport } from '@/lib/report-access';
import { assertPublicUrl } from '@/lib/geo-url-guard';
import { cleanPlan, suggestLines, cleanWords } from '@/lib/line-plan';
import { getRun, isRunning, startDefaultLinePlan, startLinePlan } from '@/lib/line-plan-runner';
import { recheckNamedSelf } from '@/lib/geo-recommend-visibility';
import { askedRows, planForum } from '@/lib/line-plan-view';
import { buildDirections } from '@/lib/line-plan-directions';
import type { AuditJob } from '@/lib/geo-audit-jobs';
import { MAX_LINE_KEYWORDS, MAX_NAMED_RIVALS, type LinePlan, type LinePlanInput } from '@/lib/line-plan-types';
import { isSameSite, hostnameOf } from '@/lib/geo-brand-visibility';

// 產品線作戰清單：公司帳號才能用。
// 12-04 起健檢跑完不自動跑（會花錢），要按按鈕：POST { auto: true } 照預設挑字跑，POST { picks, rivals } 跑自己選的字。
// GET ?mode=lines 推估產品線（便宜模型一次）；其他＝目前狀態。POST 背景跑，前端輪詢。
export const maxDuration = 300;

// 畫面用不到 AI 回答全文，輪詢不帶；大方向要用全文，在這裡先算好
const lite = (p: LinePlan | null | undefined, report: Partial<AuditJob>) => {
  if (!p) return null;
  const plan = cleanPlan(recheck(p, report.url));
  return { ...plan, analysis: null, directions: buildDirections(p, report), forumPosts: planForum(plan, report.recommendCandidates?.forumAll ?? []), asked: askedRows(report.recommendVisibility, plan.keywords.map((k) => k.keyword)) };
};
// 舊清單存的「AI 有沒有推你」是當時的比對規則算的（12-02 妮娜巧克力品牌名帶 &#x27; 比不到），讀出時再看一次
function recheck(p: LinePlan, url?: string): LinePlan {
  const rv = p.analysis && url ? recheckNamedSelf({ recommendVisibility: p.analysis, url }).recommendVisibility : null;
  if (!rv || rv === p.analysis) return p;
  const keywords = p.keywords.map((k) => {
    const q = rv.questions.find((x) => x.question === k.keyword);
    return { ...k, ai: k.ai.map((a) => (a.state === 'not' && q?.results.find((r) => r.engine.startsWith(a.engine.replace(' AI 摘要', '')))?.namedSelf ? { ...a, state: 'named' as const } : a)) };
  });
  return { ...p, analysis: rv, keywords };
}
const deny = (k: keyof typeof ACCESS_ERROR) => NextResponse.json({ error: ACCESS_ERROR[k][1] }, { status: ACCESS_ERROR[k][0] });

export const GET = withAiCost('GEO 作戰清單', get);
async function get(req: NextRequest) {
  const jobId = req.nextUrl.searchParams.get('jobId') ?? '';
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return deny(r);
  const mode = req.nextUrl.searchParams.get('mode');
  if (mode === 'lines') {
    const key = process.env.OPENROUTER_API_KEY;
    if (!key) return NextResponse.json({ error: 'AI 服務沒有設定' }, { status: 503 });
    const lines = await suggestLines(new URL(r.data.url!).origin, key, (req.nextUrl.searchParams.get('focus') ?? '').trim().slice(0, 16));
    return lines?.length ? NextResponse.json({ lines }) : NextResponse.json({ error: '讀不到網站或整理不出產品線，請稍後再試。' }, { status: 502 });
  }
  const run = getRun(r.user.email, jobId);
  return NextResponse.json({ running: isRunning(run), step: run?.step ?? '', error: run?.error ?? '', plan: lite(run?.plan ?? r.data.linePlan, r.data) });
}

export const POST = withAiCost('GEO 作戰清單', post);
async function post(req: NextRequest) {
  let body: { jobId?: unknown; picks?: unknown; rivals?: unknown; auto?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '請求格式不正確' }, { status: 400 });
  }
  const jobId = typeof body.jobId === 'string' ? body.jobId : '';
  const r = await loadAdminReport(req, jobId);
  if (typeof r === 'string') return deny(r);
  if (isRunning(getRun(r.user.email, jobId))) return NextResponse.json({ error: '已經在跑了' }, { status: 409 });
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey || !process.env.BRIGHTDATA_API_KEY) return NextResponse.json({ error: '搜尋服務沒有設定' }, { status: 503 });
  if (body.auto === true) {
    startDefaultLinePlan(r.user.email, jobId, r.data, r.save, apiKey);
    return NextResponse.json({ ok: true });
  }
  const origin = new URL(r.data.url!).origin;
  const host = hostnameOf(origin);
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const picks: LinePlanInput['picks'] = (Array.isArray(body.picks) ? body.picks : [])
    .map((p: { line?: unknown; pages?: unknown; keyword?: unknown; words?: unknown }) => ({
      line: str(p?.line, 16),
      keyword: str(p?.keyword, 24),
      pages: (Array.isArray(p?.pages) ? p.pages : []).filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u) && isSameSite(hostnameOf(u), host)).slice(0, 6),
      words: cleanWords(p?.words),
    }))
    .filter((p) => p.line && p.keyword.length >= 2 && p.pages.length > 0);
  if (picks.length === 0) return NextResponse.json({ error: '至少勾一個關鍵字' }, { status: 400 });
  if (picks.length > MAX_LINE_KEYWORDS) return NextResponse.json({ error: `一次最多 ${MAX_LINE_KEYWORDS} 個關鍵字` }, { status: 400 });
  const rivals: LinePlanInput['rivals'] = [];
  for (const x of (Array.isArray(body.rivals) ? body.rivals : []).slice(0, MAX_NAMED_RIVALS) as { name?: unknown; url?: unknown }[]) {
    const name = str(x?.name, 30);
    const url = str(x?.url, 200);
    if (!name && !url) continue;
    if (!name || !url) return NextResponse.json({ error: '指定對手的名稱和網址要一起填' }, { status: 400 });
    try {
      rivals.push({ name, url: (await assertPublicUrl(/^https?:\/\//i.test(url) ? url : `https://${url}`)).origin });
    } catch {
      return NextResponse.json({ error: `${name} 的網址不正確` }, { status: 400 });
    }
  }
  startLinePlan(r.user.email, jobId, r.data, r.save, { picks, rivals }, apiKey);
  return NextResponse.json({ ok: true });
}
