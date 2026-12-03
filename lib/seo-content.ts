// SEO 報告第二版：內容品質（12-03 小積木同意）。
// AI 只負責「找出來並貼原文」，原文要逐字出現在頁面上才收（程式核對），分數照樣由程式扣分算。
// 找五種：露出內部備註、描述寫錯商品、食品／化妝品療效用語、錯字、過時內容；文章有沒有作者也是 AI 讀內文時一起看。不用正則判斷。
// 一頁一次 gpt-4.1，約 10 頁；全部商品一批 30 個；每份報告約 US$0.1。

import { askJson, parseJson } from './geo-recommend-visibility';
import type { SeoIssue } from './seo-report';

export interface ContentPage {
  url: string;
  label: string; // 商品頁／文章頁／首頁
  title: string;
  description: string;
  text: string; // 看得到的文字（程式跑完後的版本）
}
type Kind = 'note' | 'mismatch' | 'legal' | 'typo' | 'outdated';
interface Finding {
  kind: Kind;
  page: ContentPage;
  quote: string;
  why: string;
  fixTo?: string;
}

const MODEL = 'openai/gpt-4.1';
const squash = (s: string) => s.replace(/\s+/g, '').replace(/[「」『』"“”]/g, '');
const pathOf = (u: string) => {
  try {
    const x = new URL(u);
    return decodeURIComponent(x.pathname);
  } catch {
    return u;
  }
};
const name = (p: ContentPage) => `「${(p.title.split(/[|｜]/)[0] || pathOf(p.url)).replace(/【[^】]*】/g, '').trim().slice(0, 24)}」`;

async function readPage(p: ContentPage, apiKey: string, authors: Map<string, boolean>): Promise<Finding[]> {
  const prompt = `你是台灣電商網站的文案檢查員。下面是一個網頁的標題、描述（meta description）和內文。只找這五種問題，沒有就回空陣列，不要硬湊：

1. note：寫給自己人、不是寫給消費者的字忘了刪，例如「（註：請備妥內部實驗數據）」「此處待補圖」「TODO」「文案待確認」。產品介紹裡的示意畫面、流程範例、介面上的狀態名稱（例如示範工作流的「待改稿」欄位）是在介紹功能，不算。
2. mismatch：描述或內文寫的是別的商品，跟標題的商品對不上（例如標題是維他命 C 膠囊，描述卻寫「富含膠原蛋白」）。
3. legal：只看食品、保健品、化妝品這三類商品（情趣用品、器材、服務、一般商品不算，就算用詞誇張也不列），宣稱療效或醫療效果，台灣法規不允許的用語（例如「治療」「改善過敏」「調理體質」「預防疾病」「口服神經醯胺有效」「降血糖」）。一般的「好吸收」「美味」不算。
4. typo：明顯錯字（例如「角質層得」應為「的」、「皆口」應為「皆可」）。
5. outdated：明顯過時的內容（例如還在寫防疫政策、已經過了的活動日期）。今天是 ${new Date().toISOString().slice(0, 10)}，今天以前的更新日期不算過時。

規則：
- quote 一定要從下面原文「逐字複製」，10～60 字，不可改寫、不可加字。
- why 用 25 字內白話說哪裡有問題。typo 要填 fixTo（正確寫法）。
- 同一種問題同一頁最多 2 條。
- author：這頁有沒有寫出作者、撰文者或審稿者的名字（true／false）。

網址：${p.url}
標題：${p.title}
描述：${p.description}
內文：
${p.text.slice(0, 3500)}

只回傳 JSON：{"author":false,"items":[{"kind":"note","quote":"…","why":"…","fixTo":""}]}`;
  const raw = await askJson(prompt, apiKey, 900, MODEL).catch(() => '');
  const r = parseJson<{ author?: unknown; items?: { kind?: unknown; quote?: unknown; why?: unknown; fixTo?: unknown }[] }>(raw);
  const hay = squash(`${p.title}${p.description}${p.text}`);
  if (r) authors.set(p.url, r.author === true);
  return (r?.items ?? [])
    .filter((x) => ['note', 'mismatch', 'legal', 'typo', 'outdated'].includes(String(x.kind)) && typeof x.quote === 'string' && x.quote.trim().length >= 4)
    .filter((x) => hay.includes(squash(String(x.quote)))) // 原文對不上就不收
    .map((x) => ({ kind: x.kind as Kind, page: p, quote: String(x.quote).trim(), why: String(x.why ?? '').trim().replace(/[。.]+$/, '').slice(0, 40), fixTo: typeof x.fixTo === 'string' && x.fixTo.trim() ? x.fixTo.trim().slice(0, 20) : undefined }));
}

// 健康、醫療類文章：只看標題，讓便宜模型一次判斷（12-03 小積木：「讀標題就好」。
// 原本用內文關鍵字，aiqkangber 一篇 AI 架站文寫到「過敏原」就被當成健康文章）
async function healthTitles(arts: ContentPage[], apiKey: string): Promise<ContentPage[]> {
  if (!arts.length) return [];
  const prompt = `下面是網站文章的標題。哪些是健康、醫療、營養、保健、美容保養效果這類主題（Google 對這類內容的作者資格看得特別嚴）？工具、科技、行銷、生活、食譜不算。

${arts.map((p, i) => `[${i}] ${p.title}`).join('\n')}

只回傳 JSON：{"health":[0]}`;
  const r = parseJson<{ health?: unknown[] }>(await askJson(prompt, apiKey, 200, 'openai/gpt-4.1-mini').catch(() => ''));
  return (r?.health ?? []).map((i) => arts[Number(i)]).filter((p): p is ContentPage => !!p);
}

// 全部商品頁：一批 30 個給 AI 看標題、描述、商品特色，找「描述寫的是別的商品」和「露出內部備註」
// （12-03 m2：維他命 C 膠囊寫「富含膠原蛋白」、商品特色寫「(註：請備妥內部實驗數據)」；小積木：不要再用正則判斷）
export interface ProductDesc {
  url: string;
  title: string;
  description: string;
  points: string; // 商品特色（結構化資料的商品說明、平台資料裡的商品特色）
}
async function productBatch(products: ProductDesc[], apiKey: string): Promise<Finding[]> {
  const list = products.filter((p) => p.title && (p.description.length >= 15 || p.points.length >= 15));
  const out: Finding[] = [];
  for (let i = 0; i < list.length; i += 30) {
    const batch = list.slice(i, i + 30);
    const prompt = `下面是一個電商網站的商品，每個有標題、描述、商品特色。只找兩種問題，沒把握就不要列：
- mismatch：描述或商品特色寫的是別的商品，主成分、品項、功效跟標題的商品明顯對不上（例如標題是維他命 C 膠囊，描述卻寫「富含膠原蛋白」）。組合包、贈品寫到別的商品不算。
- note：寫給自己人、不是寫給消費者的字忘了刪（例如「(註：請備妥內部實驗數據)」「此處待補圖」「文案待確認」）。

同一個商品兩種問題可能都有，要分開列；同一個商品的描述和商品特色要分別看。
quote 從原文「逐字複製」8～40 字；why 用 25 字內說哪裡有問題。

${batch.map((p, k) => `[${k}] 標題：${p.title}\n    描述：${p.description.slice(0, 200)}\n    商品特色：${p.points.slice(0, 350)}`).join('\n')}

只回傳 JSON：{"items":[{"i":0,"kind":"mismatch","quote":"…","why":"…"}]}`;
    const r = parseJson<{ items?: { i?: unknown; kind?: unknown; quote?: unknown; why?: unknown }[] }>(await askJson(prompt, apiKey, 1500, MODEL).catch(() => ''));
    for (const x of r?.items ?? []) {
      const p = batch[Number(x.i)];
      const kind = x.kind === 'note' ? 'note' : x.kind === 'mismatch' ? 'mismatch' : null;
      if (!p || !kind || typeof x.quote !== 'string' || !squash(`${p.description}${p.points}`).includes(squash(x.quote))) continue;
      if (out.some((f) => f.page.url === p.url && f.kind === kind)) continue; // 描述和商品特色同一段，只留一條
      out.push({ kind, page: { url: p.url, label: '商品頁', title: p.title, description: p.description, text: p.points }, quote: x.quote.trim(), why: String(x.why ?? '').trim().replace(/[。.]+$/, '').slice(0, 40) });
    }
  }
  return out;
}

export async function contentIssues(pages: ContentPage[], apiKey: string, products: ProductDesc[] = []): Promise<{ issues: SeoIssue[]; good: string[]; read: number }> {
  const authors = new Map<string, boolean>();
  const [byProduct, byPage] = await Promise.all([productBatch(products, apiKey), Promise.all(pages.map((p) => readPage(p, apiKey, authors)))]);
  const found: Finding[] = [...byProduct];
  // 同一頁同一句兩邊都抓到只留一條
  for (const f of byPage.flat()) if (!found.some((x) => x.page.url === f.page.url && x.kind === f.kind && (squash(x.quote).includes(squash(f.quote)) || squash(f.quote).includes(squash(x.quote))))) found.push(f);

  const of = (k: Kind) => found.filter((f) => f.kind === k);
  const issues: SeoIssue[] = [];
  const list = (fs: Finding[], n = 3) => fs.slice(0, n).map((f) => `${name(f.page)}（${pathOf(f.page.url)}）寫著：「${f.quote}」${f.why ? `——${f.why}` : ''}`).join('；');
  if (of('note').length) issues.push({ title: '頁面露出內部備註', priority: '緊急', stage: 1, quick: true, detail: `${list(of('note'))}。消費者看得到，也等於公開表示宣稱還在準備佐證。`, fix: '立即刪除，並請文案人員把全站商品特色再看一次。' });
  if (of('mismatch').length) issues.push({ title: '商品描述寫錯產品', priority: '高', stage: 1, quick: true, detail: `${list(of('mismatch'))}。看起來是批次產生後沒有核對。`, fix: '商品頁描述全部核對一次，各自寫符合該商品的內容。' });
  if (of('legal').length) issues.push({ title: '部分文案用語建議送法規檢查', priority: '高', stage: 1, detail: `${list(of('legal'))}。食品、化妝品宣稱這類效果有違規風險。`, fix: '送法規檢查後調整用語。' });
  const typos = of('typo');
  if (typos.length) issues.push({ title: '錯字', priority: '低', stage: 2, quick: true, detail: typos.slice(0, 4).map((f) => `${name(f.page)}「${f.quote}」${f.fixTo ? `應為「${f.fixTo}」` : ''}`).join('；') + '。', fix: '順手修正。' });
  if (of('outdated').length) issues.push({ title: '過時內容', priority: '低', stage: 2, detail: `${list(of('outdated'), 2)}。`, fix: '更新或下架。' });

  // 文章作者：健康、醫美、營養類文章沒有作者或專業審稿，Google 看得特別嚴
  const arts = pages.filter((p) => p.label === '文章頁');
  // 是不是健康類只看標題；有沒有作者是讀內文時 AI 一起看的（不用關鍵字）
  const health = (await healthTitles(arts, apiKey)).filter((p) => authors.has(p.url));
  const noAuthor = health.filter((p) => !authors.get(p.url));
  if (health.length && noAuthor.length === health.length)
    issues.push({ title: '健康文章沒有作者或專業審稿', priority: '高', stage: 3, detail: `抽查 ${health.length} 篇健康相關文章都沒有作者、營養師或醫師署名，例如${name(health[0])}。健康主題是 Google 特別嚴格看待的類型。`, fix: '文章加上撰文者與審稿營養師／醫師、更新日期；數據旁附原始來源連結。' });
  const good: string[] = [];
  if (!of('note').length && !of('mismatch').length) good.push(`讀了 ${pages.length} 頁內文${products.length ? `、${products.length} 個商品描述` : ''}，沒有發現露出內部備註或描述寫錯商品`);
  if (health.length && noAuthor.length < health.length) good.push('健康相關文章有作者或專業審稿署名');
  return { issues, good, read: pages.length };
}
