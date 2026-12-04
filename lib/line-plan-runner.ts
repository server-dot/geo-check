import { runLinePlan, suggestLines } from './line-plan';
import { selfShortName } from './geo-sentiment';
import { hostnameOf } from './geo-brand-visibility';
import type { AuditJob } from './geo-audit-jobs';
import { MAX_LINE_KEYWORDS, type LinePlan, type LinePlanInput } from './line-plan-types';

// 作戰清單在背景跑；「直接產生」和「開始跑」共用這一份狀態，前端輪詢 GET 看進度。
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

// 「直接產生」：照預設挑字跑（12-04 起健檢跑完不再自動跑，要按按鈕，按鈕上寫預估花費）
export function startDefaultLinePlan(
  email: string,
  jobId: string,
  data: Partial<AuditJob>,
  save: (patch: Partial<AuditJob>) => Promise<void>,
  apiKey: string,
): void {
  const first = suggestLines(new URL(data.url!).origin, apiKey).then((lines) => ({ picks: defaultPicks(lines), rivals: [] }));
  startLinePlan(email, jobId, data, save, { picks: [], rivals: [] }, apiKey, first);
}
