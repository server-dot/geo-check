// 每月自動更新（12-23）：公司帳號在客戶報告打開後，伺服器每小時看一次誰到期，用同一組題目再問一次 AI，並重新產生客戶報告。
// 會花錢，所以預設關閉、一份報告一份開；問之前先把下次時間往後推，壞掉或重啟都不會重複問。
import { readReportById, listAutoReports, saveAuditHistory } from './audit-history';
import { runWithAiCost } from './ai-cost';
import { isAdmin } from './auth';
import { getAuditJob, updateAuditJob, type AuditJob } from './geo-audit-jobs';
import { buildClientReportPlan } from './geo-client-report-plan';
import { askPickedQuestions } from './geo-recommend-ask';
import { keepPrevious } from './geo-trend';

export interface AutoAsk { next: string; by: string; error?: string }

// 下個月同一天；沒有那天就用月底（1/31 → 2/28）
export function nextMonth(from: Date): string {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString();
}

async function patch(id: string, p: Partial<AuditJob>) {
  if (getAuditJob(id)?.status === 'completed') return void updateAuditJob(id, p);
  const rec = await readReportById(id); // 跑很久，存之前重讀，別的步驟存的東西不能蓋掉
  if (rec) await saveAuditHistory({ id, email: rec.email, kind: 'geo', url: rec.url, createdAt: Date.parse(rec.createdAt), data: { ...(rec.data as object), ...p } });
}

async function askAgain(id: string, auto: AutoAsk) {
  const rec = await readReportById(id);
  const data = rec?.data as Partial<AuditJob> | undefined;
  const rv = data?.recommendVisibility;
  const input = data?.recommendCandidates?.input;
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!rec || !rv || !input || !apiKey) throw new Error('報告資料不完整');
  const picked = rv.questions.filter((q) => !q.aboutBrand).map((q) => ({ question: q.question, origin: q.origin ?? ('custom' as const), ...(q.source ? { source: q.source } : {}) }));
  const origin = new URL(rec.url).origin;
  await keepPrevious(id, picked.map((q) => q.question));
  const next = await askPickedQuestions({
    input, origin, picked, pages: [], siteExternalLinks: [], brandChecks: data.engine?.brandVisibility ?? [], insights: data.brandInsights ?? null, aiMode: isAdmin(auto.by), apiKey,
  });
  if (!next) throw new Error('沒有拿到回答');
  await patch(id, { recommendVisibility: next });
  const plan = await buildClientReportPlan(next, input, origin, apiKey);
  if (data.clientReport?.volumes) plan.volumes = data.clientReport.volumes;
  await patch(id, { clientReport: plan });
}

let busy = false;
export async function runDue(now = new Date(), ask = askAgain): Promise<string[]> {
  if (busy) return [];
  busy = true;
  const done: string[] = [];
  try {
    for (const { id, auto } of await listAutoReports()) {
      if (auto.next > now.toISOString()) continue;
      if (!isAdmin(auto.by)) continue; // 開的人已經不是公司帳號
      const later: AutoAsk = { by: auto.by, next: nextMonth(now) };
      await patch(id, { autoAsk: later });
      try {
        await runWithAiCost('GEO 每月自動更新', auto.by, () => ask(id, auto));
        done.push(id);
      } catch (e) {
        console.error('[auto-ask]', id, e);
        await patch(id, { autoAsk: { ...later, error: '這個月自動更新失敗，可以按「記錄本月結果」補問' } });
      }
    }
  } finally {
    busy = false;
  }
  return done;
}
