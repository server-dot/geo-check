// ── 引用來源分類 ───────────────────────────────────────────
// AI 回答引用的網址，照「客戶看得懂」的類別分：你的網站／對手官網／電商通路／
// 媒體評論／社群論壇／其他。純網域規則，不花 API；名單以台灣常見站為主，
// 漏掉的會落到「其他」，不會被錯分到對手。

import { formSlugs, siteStem } from './brand-forms';

export type SourceType = 'self' | 'competitor' | 'shop' | 'media' | 'social' | 'other';

export const SOURCE_LABEL: Record<SourceType, string> = {
  self: '你的網站',
  competitor: '同業網站',
  shop: '電商／平台', // 11-13 起接案平台（出任務、PRO360）也算這類：提到≠對手
  media: '媒體文章',
  social: '社群論壇',
  other: '其他網站',
};

// 網域結尾比對（含子網域）
const SHOP = [
  'pchome.com.tw', 'momoshop.com.tw', 'shopee.tw', 'shopee.com', 'poyabuy.com.tw', 'cosmed.com.tw',
  'watsons.com.tw', 'tw.buy.yahoo.com', 'tw.mall.yahoo.com', 'books.com.tw', 'rakuten.com.tw',
  'etmall.com.tw', 'friday.tw', 'pcone.com.tw', 'carrefour.com.tw', 'costco.com.tw', 'pxmart.com.tw',
  'sogo.com.tw', 'shopline.tw', 'shopline.com', 'amazon.com', 'coupang.com', 'tw.coupang.com',
  'greatpharmacy.com.tw', 'urcosme.com',
  // 接案／外包平台：上面的接案者頁面不是對手官網（11-13 出任務 Tasker 被算成 58 次對手官網）
  'tasker.com.tw', 'pro360.com.tw', '518.com.tw', '1111.com.tw', '104.com.tw', 'yourator.co', 'fiverr.com', 'upwork.com',
];
const MEDIA = [
  'cosme.net.tw', 'my-best.com', 'womenshealthmag.com', 'harpersbazaar.com', 'vogue.com.tw', 'elle.com',
  'bella.tw', 'udn.com', 'ettoday.net', 'ltn.com.tw', 'chinatimes.com', 'setn.com', 'tvbs.com.tw',
  'cw.com.tw', 'businessweekly.com.tw', 'commonhealth.com.tw', 'heho.com.tw', 'hello-life.com.tw',
  'mamaclub.com', 'marieclaire.com.tw', 'cosmopolitan.com', 'gq.com.tw', 'beauty321.com', 'styleme.com.tw',
  'popdaily.com.tw', 'womany.net', 'vocus.cc', 'medium.com', 'pixnet.net', 'kingstone.com.tw',
  'storm.mg', 'nownews.com', 'mirrormedia.mg', 'yahoo.com', 'wikipedia.org', 'femh.org.tw',
];
const SOCIAL = [
  'facebook.com', 'instagram.com', 'threads.net', 'threads.com', 'dcard.tw', 'ptt.cc', 'pttweb.cc',
  'youtube.com', 'youtu.be', 'tiktok.com', 'babyhome.com.tw', 'mobile01.com', 'line.me', 'reddit.com',
  'x.com', 'twitter.com', 'lemon8-app.com', 'xiaohongshu.com',
];

const endsWithAny = (host: string, list: string[]) => list.some((d) => host === d || host.endsWith(`.${d}`));

// 對手官網：網域裡有對手品牌名的英文字（saugella.com.tw、vigill.com.tw）。
// 中文品牌名比不了網域，比不到就落到「其他」——寧可漏，不要把媒體錯標成對手。
// 品牌名裡的通用英文字（HH Herb & Health 的 health）會對到 healthnews.com.tw 這種無關網站
const GENERIC_WORDS = new Set([
  'www', 'com', 'net', 'org', // 名字寫成網址的（AI.com.tw、www.kiehls.com.tw）會讓所有 .com.tw 都變成同業（12-22：中央社、google.com.tw 都中）
  'the', 'and', 'care', 'tw', 'taiwan', 'official', 'shop', 'store', 'beauty', 'health', 'herb', 'life', 'skin',
  'body', 'home', 'news', 'blog', 'online', 'mall', 'club', 'lab', 'labs', 'pro', 'plus', 'daily', 'love', 'dr',
  'intimate', 'organic', 'natural', 'clinic', 'group', 'world', 'best', 'top', 'new',
]);

export function brandSlugs(names: string[]): string[] {
  const out = new Set<string>();
  for (const n of names) {
    for (const w of n.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []) {
      if (!GENERIC_WORDS.has(w)) out.add(w);
    }
  }
  return [...out];
}

// 這個網域是不是這家的（forms＝AI 判定的叫法）：網域有整段英文名，或網域就是名字裡的那個英文字（ajinomoto）才算；
// 只碰到一個拆出來的通用字（wood、digital）不算，三個字母的要一模一樣（umu 會撞到 xiemumu）。
// shop.muji.tw 要看 muji，不是 shop；網域的「-」先拿掉（summers-eve）
export function hostIsBrand(host: string, name: string, forms: string[], skip: string[] = []): boolean {
  const labels = [...new Set([host.split('.')[0], siteStem(host)])].map((x) => x.replace(/-/g, ''));
  // 名字本身就是網址（AI.com.tw、www.kiehls.com.tw）：網域要整個一樣
  const h = host.replace(/^www\./, '');
  if (forms.map((f) => f.trim().toLowerCase().replace(/^www\./, '')).some((f) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(f) && (h === f || h.endsWith(`.${f}`)))) return true;
  return formSlugs(forms).some((x) => !skip.includes(x) && labels.some((l) => (x.length >= 4 ? l.includes(x) : l === x))) || brandSlugs([name]).some((x) => !skip.includes(x) && labels.includes(x));
}

// 引用來源分類（作戰清單用）：有 AI 判定的叫法就照叫法認同業官網；舊報告沒有才照舊拆名字
export function classifyCited(host: string, isSelf: boolean, rivals: { name: string; forms?: string[] }[]): SourceType {
  if (!rivals.some((r) => r.forms)) return classifySource(host, isSelf, brandSlugs(rivals.map((r) => r.name)));
  const t = classifySource(host, isSelf, []);
  return t === 'other' && rivals.some((r) => hostIsBrand(host.toLowerCase().replace(/^www\./, ''), r.name, r.forms ?? [r.name])) ? 'competitor' : t;
}

export function classifySource(host: string, isSelf: boolean, competitorSlugs: string[]): SourceType {
  const h = host.toLowerCase().replace(/^www\./, '');
  if (isSelf) return 'self';
  if (endsWithAny(h, SHOP)) return 'shop';
  if (endsWithAny(h, SOCIAL)) return 'social';
  if (endsWithAny(h, MEDIA)) return 'media';
  const label = h.split('.')[0];
  if (competitorSlugs.some((s) => label.includes(s) || h.includes(`${s}.`))) return 'competitor';
  return 'other';
}
