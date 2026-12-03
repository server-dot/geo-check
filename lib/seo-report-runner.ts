import { runSeoReport, type SeoReport } from './seo-report';
import { updateAuditJob, type AuditJob } from './geo-audit-jobs';

// SEO 健檢報告在背景跑（約 2～3 分鐘：讀網站地圖、抽查幾十頁、開瀏覽器量速度），前端輪詢看進度。
type RunState = { step: string; error?: string; report?: SeoReport };
const running = new Map<string, RunState>();
const key = (email: string, jobId: string) => `${email}|${jobId}`;
export const getSeoRun = (email: string, jobId: string) => running.get(key(email, jobId));
export const seoRunning = (s: RunState | undefined) => !!s && !s.error && !s.report;

// SEO 健檢跑完自動接著跑（本機不自動，免得每次測健檢都花錢；要試設 SEO_REPORT_AUTO=1）
export function autoSeoReport(job: AuditJob): void {
  if (job.kind !== 'seo' || job.status !== 'completed' || job.seoReport) return;
  if (process.env.NODE_ENV !== 'production' && process.env.SEO_REPORT_AUTO !== '1') return;
  if (seoRunning(getSeoRun(job.email, job.id))) return;
  startSeoReport(job.email, job.id, job, async (patch) => updateAuditJob(job.id, patch));
}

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
