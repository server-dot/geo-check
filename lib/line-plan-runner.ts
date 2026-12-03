import { runLinePlan, suggestLines } from './line-plan';
import { selfShortName } from './geo-sentiment';
import { hostnameOf } from './geo-brand-visibility';
import { getAuditJob, updateAuditJob, type AuditJob } from './geo-audit-jobs';
import { isAdmin } from './auth';
import { MAX_LINE_KEYWORDS, type LinePlan, type LinePlanInput } from './line-plan-types';

// 作戰清單在背景跑；手動按「開始跑」和健檢完自動跑共用這一份狀態，前端輪詢 GET 看進度。
type RunState = { step: string; error?: string; plan?: LinePlan };
const running = new Map<string, RunState>();
export const runKey = (email: string, jobId: string) => `${email}|${jobId}`;
export const getRun = (email: string, jobId: string) => running.get(runKey(email, jobId));
export const isRunning = (s: RunState | undefined) => !!s && !s.error && !s.plan;

export function startLinePlan(
  email: string,
  jobId: string,
  data: Partial<AuditJob>,
  save: (patch: Partial<AuditJob>) => Promise<void>,
  input: LinePlanInput,
  apiKey: string,
  first?: Promise<LinePlanInput | null>,
): void {
  const key = runKey(email, jobId);
  const state: RunState = { step: '開始…' };
  running.set(key, state);
  const origin = new URL(data.url!).origin;
  const brand = selfShortName(data.recommendCandidates?.input.brandName ?? data.recommendVisibility?.brandName ?? hostnameOf(origin));
  const base = {
    input: data.recommendCandidates?.input ?? { brandName: brand, title: data.engine?.visibility?.title ?? '', description: '', h1: [], leadParagraphs: [], preview: '' },
    brandChecks: data.engine?.brandVisibility ?? [],
    insights: data.brandInsights ?? null,
  };
  void (first ?? Promise.resolve(input))
    .then((inp) => {
      if (!inp?.picks.length) throw new Error('沒有產品線可跑');
      return runLinePlan(origin, brand, inp, base, apiKey, (s) => (state.step = s));
    })
    .then(async (plan) => {
      await save({ linePlan: plan });
      state.plan = plan;
    })
    .catch((e) => {
      console.error('line-plan', jobId, e);
      state.error = '跑到一半出錯了，請稍後再試。';
    })
    .finally(() => setTimeout(() => running.get(key) === state && running.delete(key), 10 * 60_000));
}

// 預設挑字：每條產品線先拿第 1 個字，不夠再拿第 2 個，最多 MAX_LINE_KEYWORDS 個（跟畫面預設勾的一樣）
export function defaultPicks(lines: Awaited<ReturnType<typeof suggestLines>>): LinePlanInput['picks'] {
  const all = [0, 1].flatMap((n) => (lines ?? []).flatMap((l) => l.keywords.filter((k) => !k.off).slice(n, n + 1).map((k) => ({ line: l.name, pages: l.pages, keyword: k.keyword, words: k.words }))));
  return all.slice(0, MAX_LINE_KEYWORDS);
}

// 公司帳號的 GEO 健檢跑完就自動產生作戰清單（不用進分頁選產品線）
export function autoLinePlan(jobId: string): void {
  const job = getAuditJob(jobId);
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!job || job.kind !== 'geo' || job.status !== 'completed' || job.linePlan || !isAdmin(job.email)) return;
  if (!apiKey || !process.env.BRIGHTDATA_API_KEY) return;
  // 本機測試健檢不要每次多花 US$1.6；要在本機試自動跑就設 LINE_PLAN_AUTO=1
  if (process.env.NODE_ENV !== 'production' && process.env.LINE_PLAN_AUTO !== '1') return;
  if (isRunning(getRun(job.email, jobId))) return;
  const first = suggestLines(new URL(job.url).origin, apiKey).then((lines) => ({ picks: defaultPicks(lines), rivals: [] }));
  startLinePlan(job.email, jobId, job, async (patch) => updateAuditJob(jobId, patch), { picks: [], rivals: [] }, apiKey, first);
}
