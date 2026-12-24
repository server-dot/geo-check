import { isAdmin } from './auth';
import type { SeoReport } from './seo-report';

// 12-16 小積木：公司帳號照舊全開；私人帳號八成內容免費，「問題免費看，怎麼改來找我們」，上鎖的導去官網聯絡：
//   1. 競爭對手分析（後端不跑，省錢）
//   2. 未被推薦原因的「看細節」和「建議」（一句原因、AI 推了誰照給）
//   3. SEO 關鍵字排名的原因與建議（名次、第一頁是誰照給；後端不跑比對）
//   4. SEO 報告每個問題的「建議做法」（fix 給空字串，畫面和下載版看到空的就不寫）、舊版 23 項的技術細節
// 在後端就拿掉，不是只在畫面上遮。舊報告已經算好的也一樣拿掉，存檔不動。
type Lockable = { positioning?: unknown; rivalMap?: unknown; aiCompare?: unknown; contentMatch?: unknown };

export function lockRecommend<T extends Lockable>(rv: T, email: string | undefined): T {
  if (email && isAdmin(email)) return rv;
  const contentMatch = Array.isArray(rv.contentMatch) ? rv.contentMatch.map((m) => ({ ...(m as object), advice: '', gaps: undefined, reasons: undefined })) : rv.contentMatch;
  return { ...rv, positioning: null, rivalMap: null, aiCompare: null, contentMatch };
}

export function lockKeywords<T extends object>(rows: T[], email: string | undefined): T[] {
  if (email && isAdmin(email)) return rows;
  return rows.map((r) => ({ ...r, selfPage: null, rivals: [], verdict: '', todos: [], titleSuggestion: '', direction: undefined, altKeywords: undefined }));
}

export function lockSeoReport<T extends SeoReport>(report: T, email: string | undefined): T {
  if (email && isAdmin(email)) return report;
  return { ...report, categories: report.categories.map((c) => ({ ...c, issues: c.issues.map((i) => ({ ...i, fix: '' })) })) };
}

type Payload = { recommendVisibility?: unknown; seoKeywords?: unknown; seoReport?: unknown; audit?: unknown };
export function lockReport<T extends Payload>(data: T, email: string | undefined): T {
  if (email && isAdmin(email)) return data;
  const out = { ...data };
  if (data.recommendVisibility) out.recommendVisibility = lockRecommend(data.recommendVisibility as Lockable, email);
  if (Array.isArray(data.seoKeywords)) out.seoKeywords = lockKeywords(data.seoKeywords as object[], email);
  if (data.seoReport) out.seoReport = lockSeoReport(data.seoReport as SeoReport, email);
  if (Array.isArray(data.audit)) out.audit = (data.audit as object[]).map((c) => ({ ...c, technical: undefined }));
  return out;
}
