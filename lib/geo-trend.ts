// 每月變化（12-23）：同一組題目隔月再問，前一次先另存一份，客戶報告就能一個月一欄比較。全部讀存檔，不花錢。
import { listSiteReports, readReportById, saveAuditHistory, type OwnedReport } from './audit-history';
import type { AuditJob } from './geo-audit-jobs';
import { computeClientReport, shortEngineName, type ClientReportPlan, type Part } from './geo-client-report';
import { compact } from './brand-forms';
import type { RecommendVisibility } from './geo-recommend-visibility';

export interface TrendPoint { month: string; mention: Part; voice: Part; pos: number | null; praise: Part | null; cite: Part; rivals: { name: string; mention: Part }[] }
export interface Trend { questions: number; points: TrendPoint[] } // 舊的在前，一個月一筆

const rvOf = (r: OwnedReport) => (r.data as Partial<AuditJob>).recommendVisibility;
export const taipeiDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });

// 換過幾題沒關係，一半以上相同就算同一組
export function sameSeries(a: string[], b: string[]): boolean {
  const s = new Set(a);
  return b.length > 0 && b.filter((q) => s.has(q)).length * 2 >= Math.max(s.size, b.length);
}

// 重問會蓋掉報告裡原本的結果：同一組題目、不同天才另存，同一天重跑的直接蓋
export async function keepPrevious(id: string, next: string[]): Promise<void> {
  const rec = await readReportById(id);
  const rv = rec && rvOf(rec);
  if (!rec || !rv?.questions.length || !sameSeries(rv.questions.map((q) => q.question), next)) return;
  const day = taipeiDay(rv.askedAt);
  if (day === taipeiDay(new Date().toISOString())) return;
  const copy = `${id}_${day.replaceAll('-', '')}`;
  const data: Partial<AuditJob> = { ...(rec.data as Partial<AuditJob>), id: copy };
  delete data.autoAsk;
  delete data.aiLink; // 客戶的網址只跟著原本那份
  await saveAuditHistory({ id: copy, email: rec.email, kind: 'geo', url: rec.url, createdAt: Date.parse(rv.askedAt), data });
}

// 只留各月都有的題目和 AI 再算，不然數字變動可能只是換了題目
function keepOnly(rv: RecommendVisibility, qs: Set<string>, engines: Set<string>): RecommendVisibility {
  const at = new Map<number, number>();
  let old = 0;
  const questions = rv.questions.flatMap((q) => {
    const results = q.results.filter((r) => {
      const keep = qs.has(q.question) && engines.has(shortEngineName(r.engine));
      if (keep) at.set(old, at.size);
      old += 1;
      return keep;
    });
    return qs.has(q.question) ? [{ ...q, results }] : [];
  });
  return { ...rv, questions, names: rv.names.map((n) => ({ ...n, answers: (n.answers ?? []).flatMap((i) => at.get(i) ?? []) })) };
}

export async function loadTrend(id: string): Promise<Trend | null> {
  const rec = await readReportById(id);
  const cur = rec && rvOf(rec);
  if (!rec || !cur?.questions.length) return null;
  const base = cur.questions.map((q) => q.question);
  const rivals = (rec.data as Partial<AuditJob>).clientReport?.rivals ?? [];
  const byMonth = new Map<string, { rv: RecommendVisibility; url: string }>();
  // 新的在前，一個月只留最後一次；自己這份一定算
  const all = [rec, ...(await listSiteReports(rec.email, rec.url)).filter((r) => r.id !== id)].flatMap((r) => {
    const rv = rvOf(r);
    return rv?.askedAt && rv.askedAt <= cur.askedAt && sameSeries(base, rv.questions.map((q) => q.question)) ? [{ rv, url: r.url }] : [];
  }).sort((a, b) => b.rv.askedAt.localeCompare(a.rv.askedAt));
  for (const r of all) {
    const m = taipeiDay(r.rv.askedAt).slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, r);
  }
  const rows = [...byMonth].reverse();
  const common = (get: (rv: RecommendVisibility) => string[]) => new Set(get(cur).filter((x) => rows.every(([, r]) => get(r.rv).includes(x))));
  const qs = common((rv) => rv.questions.filter((q) => !q.aboutBrand).map((q) => q.question));
  const engines = common((rv) => rv.questions.flatMap((q) => q.results.map((x) => shortEngineName(x.engine))));
  return {
    questions: qs.size,
    points: rows.map(([month, r]) => {
      const rv = keepOnly(r.rv, qs, engines);
      const blank = { questions: [], topics: [], personas: [], rivals, sources: {}, rows: rv.questions.map(() => ({ topic: 0, persona: 0, keyword: '' })) } as unknown as ClientReportPlan;
      const d = computeClientReport(rv, blank, new URL(r.url).origin);
      const themes = r.rv.sentiment?.themes ?? [];
      return { month, rivals: rivals.map((x) => d.rivals.find((y) => compact(y.name) === compact(x.name)) ?? { name: x.name, mention: { n: 0, of: d.mention.of } }).map(({ name, mention }) => ({ name, mention })), mention: d.mention, voice: d.voice, pos: d.selfPos?.avg ?? null, cite: d.cite, praise: themes.length ? { n: themes.filter((t) => t.polarity === 'positive').length, of: themes.length } : null };
    }),
  };
}
