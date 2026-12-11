import { getAuditHistory, saveAuditHistory } from './audit-history';
import type { AuditJob } from './geo-audit-jobs';
import { identifyBrand } from './geo-recommend-visibility';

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
