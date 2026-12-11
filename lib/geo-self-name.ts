// 這支前端也會用，不要 import 會碰到 node:fs 的檔案

// 12-02 妮娜巧克力：JSON-LD 機構名是「Cona&#x27;s妮娜巧克力官方線上購物」，撇號沒還原、後面黏著「官方線上購物」，
// AI 寫「妮娜巧克力」比不到，明明有推卻判成沒推。還原 HTML 字元、拿掉結尾的「官方線上購物／官網」這類字。
export function cleanBrandName(name: string): string {
  const decoded = name
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  const cut = decoded.replace(/\s*(官方)?(線上|网上|網路)?(購物網?|商城|網站|网站|官網|官网|旗艦店|門市|購物中心)\s*$/, '').trim();
  return cut.length >= 2 ? cut : decoded.trim();
}

// 品牌的短名（「Relove私密及全身保養 官方網站」→「Relove」）：英文開頭取整段英文，不然取第一段
export function selfShortName(brandName: string): string {
  // 舊報告存的品牌名可能還是「Cona&#x27;s…」，先還原，不然會切成「Cona&」
  const name = brandName.trim().replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
  const latin = name.match(/^[A-Za-z0-9][A-Za-z0-9&.'\-]*(?:\s+[A-Za-z0-9][A-Za-z0-9&.'\-]*)*/)?.[0]?.trim();
  const head = name.split(/[\s|｜\-–—:：]/)[0]?.trim();
  const short = latin || head || name;
  return short.length >= 2 ? short : name;
}

// 12-11 以前的報告沒有 AI 判斷的品牌名（displayName）時，退回來用這個稱呼客戶；新報告不走這裡。
// 12-11 Simply 新普利：原本拿「AI 回答裡第一個算自家的名字」當標題，AI 寫的是商品，標題就變成「SIMPLY 新普利 超級夜酵素DX」。
// 名字只從官網來：AI 回答裡的叫法要整段出現在官網品牌名裡才用，商品名一定會多出別的字，不會被選上。
const key = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[\s\-_.·・]/g, '');

export function selfDisplayName(
  brandName: string,
  askName?: string,
  names: { name: string; isSelf: boolean; kind?: string; count: number }[] = [],
): string {
  const brand = cleanBrandName(brandName.trim());
  const within = (n: string) => key(n).length >= 2 && key(brand).includes(key(n));
  // 問 AI 用的寫法（identifyBrand 讀官網決定的）。為了避免同名而補上品類的（「ABC 鞋店」）不在品牌名裡，不拿來當標題
  if (askName && within(askName)) return askName.trim();
  // 12-10 以前的報告沒有 askName
  const said = names.filter((n) => n.isSelf && n.kind !== 'channel' && within(n.name)).sort((a, b) => b.count - a.count)[0];
  return said?.name.trim() ?? selfShortName(brand);
}
