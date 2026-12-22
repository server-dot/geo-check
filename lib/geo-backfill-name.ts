import { getAuditHistory, saveAuditHistory } from './audit-history';
import type { AuditJob } from './geo-audit-jobs';
import { brandForms, extractRecommendedNames, identifyBrand, type RecommendVisibility } from './geo-recommend-visibility';

// 12-11 以前的報告沒有 AI 判斷的品牌名，標題會是商品名或黏著品類詞。第一次打開時用存檔裡的官網文字補判一次並存回去，
// 之後打開不再問（一份約 US$0.002）。失敗就照原樣給，不擋報告。
export async function backfillDisplayName(id: string, email: string, data: Partial<AuditJob>): Promise<Partial<AuditJob>> {
  const input = data.recommendCandidates?.input;
  if (!input?.brandName || input.displayName || !data.url) return data;
  const { displayName } = await identifyBrand(input, new URL(data.url).origin, input.brandName, process.env.OPENROUTER_API_KEY).catch(() => ({ displayName: undefined }));
  if (!displayName) return data;
  const withName = (d: Partial<AuditJob>): Partial<AuditJob> =>
    d.recommendCandidates?.input ? { ...d, recommendCandidates: { ...d.recommendCandidates, input: { ...d.recommendCandidates.input, displayName } } } : d;
  // 問 AI 的這幾秒報告可能被別的步驟改過，存之前重讀一次
  const cur = await getAuditHistory(id, email).catch(() => null);
  if (cur) await saveAuditHistory({ id, email, kind: cur.item.kind, url: cur.item.url, createdAt: Date.parse(cur.item.createdAt), data: withName(cur.data as Partial<AuditJob>) }).catch(() => {});
  return withName(data);
}

// 對手次數：12-11 以前以「品牌＋商品名」各算一筆，同一家會被拆開、長名字整個丟掉。用存檔裡的回答原文重抽一次名單，
// 不重問推薦題（9 則回答約 US$0.01）。題數多的進度表報告（上百則）不自動重算，免得打開就花錢。
const MAX_RECOUNT_ANSWERS = 30;
export async function backfillRivalNames(id: string, email: string, data: Partial<AuditJob>): Promise<Partial<AuditJob>> {
  const rv = data.recommendVisibility;
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!rv?.questions?.length || rv.namesV === 2 || !data.url || !apiKey) return data;
  const flat = rv.questions.flatMap((q) => q.results.map((r) => ({ engine: r.engine, question: r.query || q.question, answer: r.answer, citations: r.citations })));
  if (flat.length > MAX_RECOUNT_ANSWERS) return data;
  const input = data.recommendCandidates?.input;
  const about = [input?.title, input?.description, input?.preview?.slice(0, 300), input?.services?.slice(0, 400)].filter(Boolean).join('\n').slice(0, 1000);
  const names = await extractRecommendedNames(flat, input?.displayName || rv.brandName, new URL(data.url).hostname, apiKey, about, rv.aliases).catch(() => []);
  // 抽名字個別失敗會少幾份回答；少到比原本涵蓋的回答還少就不採用，下次打開再試
  const covered = (ns: RecommendVisibility['names']) => new Set(ns.flatMap((n) => n.answers ?? [])).size;
  if (!names.length || covered(names) < covered(rv.names)) return data;
  const cur = await getAuditHistory(id, email).catch(() => null);
  const now = cur?.data as Partial<AuditJob> | undefined;
  // 重算期間使用者換題重問過，就不要拿舊題的名單蓋掉新的
  if (cur && now?.recommendVisibility?.askedAt === rv.askedAt) {
    await saveAuditHistory({ id, email, kind: cur.item.kind, url: cur.item.url, createdAt: Date.parse(cur.item.createdAt), data: { ...now, recommendVisibility: { ...now.recommendVisibility, names, namesV: 2 } } }).catch(() => {});
  }
  return { ...data, recommendVisibility: { ...rv, names, namesV: 2 } };
}

// 每家的叫法（forms，12-22）：以前的報告沒有，畫面只認得全名。第一次打開時把名單交給 AI 判一次並存回去，
// 只送名字、不送回答（實測見 brandForms），失敗就照原樣給，下次打開再補。
export async function backfillBrandForms(id: string, email: string, data: Partial<AuditJob>): Promise<Partial<AuditJob>> {
  const rv = data.recommendVisibility;
  const apiKey = process.env.OPENROUTER_API_KEY;
  const rivals = (rv?.names ?? []).filter((n) => !n.isSelf);
  if (!rv?.questions?.length || !rivals.length || rv.names.some((n) => n.forms) || !apiKey) return data;
  const forms = await brandForms(rivals, rv.questions.flatMap((q) => q.results.map((r) => r.answer ?? '')), apiKey).catch(() => new Map<string, string[]>());
  if (!forms.size) return data;
  const withForms = (names: RecommendVisibility['names']) => names.map((n) => (!n.isSelf && forms.has(n.name) ? { ...n, forms: forms.get(n.name) } : n));
  const cur = await getAuditHistory(id, email).catch(() => null);
  const now = cur?.data as Partial<AuditJob> | undefined;
  // 補的期間使用者換題重問過，就不要動新的那份
  if (cur && now?.recommendVisibility?.askedAt === rv.askedAt) {
    await saveAuditHistory({ id, email, kind: cur.item.kind, url: cur.item.url, createdAt: Date.parse(cur.item.createdAt), data: { ...now, recommendVisibility: { ...now.recommendVisibility, names: withForms(now.recommendVisibility.names) } } }).catch(() => {});
  }
  return { ...data, recommendVisibility: { ...rv, names: withForms(rv.names) } };
}
