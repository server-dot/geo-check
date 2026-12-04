import { runSeoReport, type SeoReport } from './seo-report';
import type { AuditJob } from './geo-audit-jobs';

// SEO 健檢報告在背景跑（約 2～3 分鐘：讀網站地圖、抽查幾十頁、開瀏覽器量速度），前端輪詢看進度。
type RunState = { step: string; error?: string; report?: SeoReport };
const running = new Map<string, RunState>();
const key = (email: string, jobId: string) => `${email}|${jobId}`;
export const getSeoRun = (email: string, jobId: string) => running.get(key(email, jobId));
export const seoRunning = (s: RunState | undefined) => !!s && !s.error && !s.report;

export function startSeoReport(email: string, jobId: string, data: Partial<AuditJob>, save: (patch: Partial<AuditJob>) => Promise<void>): void {
  const k = key(email, jobId);
  const state: RunState = { step: '開始…' };
  running.set(k, state);
  void runSeoReport(new URL(data.url!).origin, (s) => (state.step = s))
    .then(async (report) => {
      await save({ seoReport: report });
      state.report = report;
    })
    .catch((e) => {
      console.error('seo-report', jobId, e);
      state.error = '跑到一半出錯了，請稍後再試。';
    })
    .finally(() => setTimeout(() => running.get(k) === state && running.delete(k), 10 * 60_000));
}
