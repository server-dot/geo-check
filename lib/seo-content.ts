// SEO 報告第二版：內容品質（12-03 小積木同意）。
// AI 只負責「找出來並貼原文」，原文要逐字出現在頁面上才收（程式核對），分數照樣由程式扣分算。
// 找五種：露出內部備註、描述寫錯商品、食品／化妝品療效用語、錯字、過時內容。文章作者用程式看。
// 一頁一次 gpt-4.1，約 10 頁、每份報告約 US$0.05～0.1。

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

async function readPage(p: ContentPage, apiKey: string): Promise<Finding[]> {
  const prompt = `你是台灣電商網站的文案檢查員。下面是一個網頁的標題、描述（meta description）和內文。只找這五種問題，沒有就回空陣列，不要硬湊：

1. note：消費者看得到的內部備註或待辦，例如「（註：請備妥內部實驗數據）」「待補」「TODO」「xxx」「文案待確認」。
2. mismatch：描述或內文寫的是別的商品，跟標題的商品對不上（例如標題是維他命 C 膠囊，描述卻寫「富含膠原蛋白」）。
3. legal：食品、保健品、化妝品宣稱療效或醫療效果，台灣法規不允許的用語（例如「治療」「改善過敏」「調理體質」「預防疾病」「口服神經醯胺有效」「降血糖」）。一般的「好吸收」「美味」不算。
4. typo：明顯錯字（例如「角質層得」應為「的」、「皆口」應為「皆可」）。
5. outdated：明顯過時的內容（例如還在寫防疫政策、已經過了的活動日期）。今天是 ${new Date().toISOString().slice(0, 10)}，今天以前的更新日期不算過時。

規則：
- quote 一定要從下面原文「逐字複製」，10～60 字，不可改寫、不可加字。
- why 用 25 字內白話說哪裡有問題。typo 要填 fixTo（正確寫法）。
- 同一種問題同一頁最多 2 條。

網址：${p.url}
標題：${p.title}
描述：${p.description}
內文：
${p.text.slice(0, 3500)}

只回傳 JSON：{"items":[{"kind":"note","quote":"…","why":"…","fixTo":""}]}`;
  const raw = await askJson(prompt, apiKey, 900, MODEL).catch(() => '');
  const r = parseJson<{ items?: { kind?: unknown; quote?: unknown; why?: unknown; fixTo?: unknown }[] }>(raw);
  const hay = squash(`${p.title}${p.description}${p.text}`);
  return (r?.items ?? [])
    .filter((x) => ['note', 'mismatch', 'legal', 'typo', 'outdated'].includes(String(x.kind)) && typeof x.quote === 'string' && x.quote.trim().length >= 4)
    .filter((x) => hay.includes(squash(String(x.quote)))) // 原文對不上就不收
    .map((x) => ({ kind: x.kind as Kind, page: p, quote: String(x.quote).trim(), why: String(x.why ?? '').trim().replace(/[。.]+$/, '').slice(0, 40), fixTo: typeof x.fixTo === 'string' && x.fixTo.trim() ? x.fixTo.trim().slice(0, 20) : undefined }));
}

// 內部備註用程式也找一次（AI 漏掉也抓得到）
const NOTE = /[（(]\s*(?:註|备注|備註)\s*[:：][^）)]{2,40}[）)]|請備妥[^。，,]{0,20}|待補[^。，,]{0,10}|\bTODO\b|文案待確認/;

// 全部商品頁的描述：一批 40 個給 AI 比對「描述講的是不是標題那個商品」（12-03 m2：維他命 C 膠囊寫「富含膠原蛋白」）
export interface ProductDesc {
  url: string;
  title: string;
  description: string;
  html: string; // 原始 HTML（含網頁程式裡的資料），用來找內部備註
}
async function mismatches(products: ProductDesc[], apiKey: string): Promise<Finding[]> {
  const list = products.filter((p) => p.title && p.description.length >= 15);
  const out: Finding[] = [];
  for (let i = 0; i < list.length; i += 40) {
    const batch = list.slice(i, i + 40);
    const prompt = `下面是一個電商網站的商品，每個有標題和描述。找出「描述寫的是別的商品」的：描述提到的主成分、品項、功效跟標題的商品明顯對不上（例如標題是維他命 C 膠囊，描述卻寫「富含膠原蛋白」；標題是益生菌，描述寫「補充超能膠原」）。組合包、贈品寫到別的商品不算。沒把握就不要列。
quote 從描述「逐字複製」10～40 字；why 用 25 字內說哪裡對不上。

${batch.map((p, k) => `[${k}] 標題：${p.title}\n    描述：${p.description.slice(0, 220)}`).join('\n')}

只回傳 JSON：{"items":[{"i":0,"quote":"…","why":"…"}]}`;
    const r = parseJson<{ items?: { i?: unknown; quote?: unknown; why?: unknown }[] }>(await askJson(prompt, apiKey, 1200, MODEL).catch(() => ''));
    for (const x of r?.items ?? []) {
      const p = batch[Number(x.i)];
      if (!p || typeof x.quote !== 'string' || !squash(p.description).includes(squash(x.quote))) continue;
      out.push({ kind: 'mismatch', page: { url: p.url, label: '商品頁', title: p.title, description: p.description, text: '' }, quote: x.quote.trim(), why: String(x.why ?? '').trim().replace(/[。.]+$/, '').slice(0, 40) });
    }
  }
  return out;
}
// 網頁程式裡的資料常寫成 \u8a3b 這種跳脫字
const unescape = (s: string) => s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

export async function contentIssues(pages: ContentPage[], apiKey: string, products: ProductDesc[] = []): Promise<{ issues: SeoIssue[]; good: string[]; read: number }> {
  const found: Finding[] = [];
  for (const p of pages) {
    const m = `${p.description} ${p.text}`.match(NOTE);
    if (m) found.push({ kind: 'note', page: p, quote: m[0], why: '' });
  }
  for (const p of products) {
    const m = unescape(p.html).match(NOTE);
    if (m && !found.some((f) => f.kind === 'note' && f.page.url === p.url)) found.push({ kind: 'note', page: { url: p.url, label: '商品頁', title: p.title, description: p.description, text: '' }, quote: m[0], why: '' });
  }
  found.push(...(await mismatches(products, apiKey)));
  const ai = await Promise.all(pages.map((p) => readPage(p, apiKey)));
  for (const f of ai.flat()) if (!found.some((x) => x.page === f.page && x.kind === f.kind && (squash(x.quote).includes(squash(f.quote)) || squash(f.quote).includes(squash(x.quote))))) found.push(f);

  const of = (k: Kind) => found.filter((f) => f.kind === k);
  const issues: SeoIssue[] = [];
  const list = (fs: Finding[], n = 3) => fs.slice(0, n).map((f) => `${name(f.page)}（${pathOf(f.page.url)}）寫著：「${f.quote}」${f.why ? `——${f.why}` : ''}`).join('；');
  if (of('note').length) issues.push({ title: '頁面露出內部備註', priority: '緊急', stage: 1, quick: true, detail: `${list(of('note'))}。消費者看得到，也等於公開表示宣稱還在準備佐證。`, fix: '立即刪除，並全站搜尋「註：」「請備妥」「待補」等字樣。' });
  if (of('mismatch').length) issues.push({ title: '商品描述寫錯產品', priority: '高', stage: 1, quick: true, detail: `${list(of('mismatch'))}。看起來是批次產生後沒有核對。`, fix: '商品頁描述全部核對一次，各自寫符合該商品的內容。' });
  if (of('legal').length) issues.push({ title: '部分文案用語建議送法規檢查', priority: '高', stage: 1, detail: `${list(of('legal'))}。食品、化妝品宣稱這類效果有違規風險。`, fix: '送法規檢查後調整用語。' });
  const typos = of('typo');
  if (typos.length) issues.push({ title: '錯字', priority: '低', stage: 2, quick: true, detail: typos.slice(0, 4).map((f) => `${name(f.page)}「${f.quote}」${f.fixTo ? `應為「${f.fixTo}」` : ''}`).join('；') + '。', fix: '順手修正。' });
  if (of('outdated').length) issues.push({ title: '過時內容', priority: '低', stage: 2, detail: `${list(of('outdated'), 2)}。`, fix: '更新或下架。' });

  // 文章作者：健康、醫美、營養類文章沒有作者或專業審稿，Google 看得特別嚴
  const arts = pages.filter((p) => p.label === '文章頁');
  const health = arts.filter((p) => /健康|營養|醫師|疾病|癌|荷爾蒙|雌激素|膠原|保健|皮膚|過敏|血糖|懷孕|減重/.test(p.text));
  const noAuthor = health.filter((p) => !/(?:作者|撰文|審稿|審閱|審定|文字|編輯)\s*[:：]|(?:^|\s)文\s*[／/]\s*\S|(?:營養師|醫師)\s*(?:審稿|審閱|撰文|監修)/.test(p.text));
  if (health.length && noAuthor.length === health.length)
    issues.push({ title: '健康文章沒有作者或專業審稿', priority: '高', stage: 3, detail: `抽查 ${health.length} 篇健康相關文章都沒有作者、營養師或醫師署名，例如${name(health[0])}。健康主題是 Google 特別嚴格看待的類型。`, fix: '文章加上撰文者與審稿營養師／醫師、更新日期；數據旁附原始來源連結。' });
  const good: string[] = [];
  if (!of('note').length && !of('mismatch').length) good.push(`讀了 ${pages.length} 頁內文${products.length ? `、${products.length} 個商品描述` : ''}，沒有發現露出內部備註或描述寫錯商品`);
  if (health.length && noAuthor.length < health.length) good.push('健康相關文章有作者或專業審稿署名');
  return { issues, good, read: pages.length };
}
