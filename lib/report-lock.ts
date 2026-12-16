import { isAdmin } from './auth';

// 12-16 小積木：公司帳號照舊全開；私人帳號八成內容免費，兩塊上鎖、導去官網聯絡我們：
//   1. 競爭對手分析（後端不跑，省錢）
//   2. 未被推薦原因的「看細節」和「建議」（一句原因、AI 推了誰照給）
// 在後端就拿掉，不是只在畫面上遮。舊報告已經算好的也一樣拿掉，存檔不動。
type Lockable = { positioning?: unknown; rivalMap?: unknown; aiCompare?: unknown; contentMatch?: unknown };

export function lockRecommend<T extends Lockable>(rv: T, email: string | undefined): T {
  if (email && isAdmin(email)) return rv;
  const contentMatch = Array.isArray(rv.contentMatch) ? rv.contentMatch.map((m) => ({ ...(m as object), advice: '' })) : rv.contentMatch;
  return { ...rv, positioning: null, rivalMap: null, aiCompare: null, contentMatch };
}

export function lockReport<T extends { recommendVisibility?: unknown }>(data: T, email: string | undefined): T {
  if (!data.recommendVisibility) return data;
  return { ...data, recommendVisibility: lockRecommend(data.recommendVisibility as Lockable, email) };
}
