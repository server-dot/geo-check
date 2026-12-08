import { parse } from 'node-html-parser';
import { fetchSitemapUrls, fetchWithTimeout, readTextCapped } from './geo-audit-crawler';
import { guardedFetch } from './geo-url-guard';
import { askJson, namesSelfInText, parseJson } from './geo-recommend-visibility';
import { hostnameOf } from './geo-brand-visibility';
import { serper } from './geo-real-questions';
import { readHtml } from './line-plan';
import { pageName } from './line-plan-types';
import { renderedHtml } from './rendered-html';
import { kindOf } from './seo-report';
import { DEFAULT_QA_OPTIONS, SELF_TOPIC, QA_PLATFORMS, splitWords, type QaCandidate, type QaFound, type QaInput, type QaOptions, type QaPage, type QaRequest, type QaRow, type QaSheet, type QaTopic } from './qa-sheet-types';

// ── QA 清單（公司內部用）──────────────────────────────
// 12-07 小積木：客戶給約 60 題想在 AI 搜尋被回答到的題目，我們產出每題的回答、推薦產品、建議放哪頁。
// 範本是 Relove QA 20 題：回答＝網友說法＋帶入品牌產品＋（跟身體有關才）就醫提醒。
// 事實只能從兩個地方來：網友原串（PTT／Dcard）和官網商品頁原文，模型不能自己補。
// 挑產品、判斷原串對不對題、建議放哪頁都交給模型讀原文判斷（不用正則猜，見 memory no-regex-judgment），
// 程式只核對：產品一定是這次讀到的商品頁、頁面類型一定在清單裡。

const MODEL = 'openai/gpt-4.1';
const MAX_PRODUCTS = 150;

interface Product {
  url: string;
  name: string;
  text: string; // 商品頁內容（描述、特色），最多 1500 字
}

async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

async function ownHtml(url: string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(url);
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('html')) return null;
    return await readTextCapped(res);
  } catch {
    return null;
  }
}

// 12-08 Relove 網站地圖有英文版（/en/products/…），回答帶出英文品名和英文頁。
// 網址第一層是語系代碼（en、ja、zh-cn…）的是外語版，拿掉；台灣繁中（zh-tw、zh-hant、tw）留著。拿掉後剩不到 5 頁就不拿（可能整站都掛語系）。
const LANG_SEG = /^[a-z]{2}([-_][a-z]{2,4})?$/i;
const TW_SEG = /^(zh[-_](tw|hant(-tw)?)|tw)$/i;
function mainLang(urls: string[]): string[] {
  const seg = (u: string) => {
    try {
      return decodeURIComponent(new URL(u).pathname).split('/').filter(Boolean)[0] ?? '';
    } catch {
      return '';
    }
  };
  const kept = urls.filter((u) => {
    const s = seg(u);
    return !LANG_SEG.test(s) || TW_SEG.test(s);
  });
  return kept.length >= 5 ? kept : urls;
}

// 商品標題前後的促銷字（「(10%off)」「【限時85折】」）不是品名，拿掉
const PROMO = /[(（【\[][^)）】\]]{0,20}(off|折|%|限時|優惠|特價|免運|組合價|下殺|新品|熱銷)[^)）】\]]{0,20}[)）】\]]/gi;
// 【業界唯一劑型】這類方括號幾乎都是標語，整段拿掉
const TAGLINE = /【[^】]{0,30}】/g;
const cleanName = (name: string) => name.replace(TAGLINE, ' ').replace(PROMO, ' ').replace(/\s+/g, ' ').trim() || name;

// 商品頁網址：網站地圖裡的商品頁；地圖沒有就從首頁連結找（91APP 選單靠網頁程式畫，要開瀏覽器）
async function productUrls(origin: string): Promise<string[]> {
  const key = (u: string) => u.replace(/^http:/, 'https:').replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
  const pick = (urls: string[]) => [...new Map(urls.filter((u) => kindOf(u) === 'product').map((u) => [key(u), u.split('#')[0]])).values()];
  const fromMap = mainLang(pick(await fetchSitemapUrls(origin, 3000).catch(() => [])));
  if (fromMap.length >= 5) return fromMap.slice(0, MAX_PRODUCTS);
  const hrefs = (html: string | null) =>
    html
      ? parse(html).querySelectorAll('a[href]').flatMap((a) => {
          try {
            const u = new URL(a.getAttribute('href') ?? '', origin);
            return u.origin === origin ? [u.href] : [];
          } catch {
            return [];
          }
        })
      : [];
  let found = mainLang(pick([...fromMap, ...hrefs(await ownHtml(`${origin}/`))]));
  if (found.length < 5) found = mainLang(pick([...found, ...hrefs(await renderedHtml(`${origin}/`))]));
  return found.slice(0, MAX_PRODUCTS);
}

export async function readCatalog(origin: string): Promise<Product[]> {
  const urls = await productUrls(origin);
  const read = await pool(urls, 6, async (url) => {
    const html = await ownHtml(url);
    if (!html) return null;
    const p = readHtml(html, url);
    const name = cleanName((p.h1 || pageName(p)).trim());
    if (!name || /商品頁已關閉|商品已下架|已關閉或不存在|找不到(此|這個|該)?(頁面|商品)|頁面不存在/.test(p.text.slice(0, 600))) return null;
    return { url, name: name.slice(0, 60), text: `${p.description} ${p.text}`.replace(/\s+/g, ' ').slice(0, 1500) };
  });
  // 同名的商品頁（不同規格）只留一個
  return [...new Map(read.filter((p): p is Product => !!p).map((p) => [p.name, p])).values()];
}

// ── 網友原串 ─────────────────────────────
const SITE_OF: Record<string, string> = { 'ptt.cc': 'PTT', 'dcard.tw': 'Dcard', 'mobile01.com': 'Mobile01', 'threads.com': 'Threads', 'threads.net': 'Threads', 'babyhome.com.tw': 'BabyHome', 'facebook.com': 'FB' };
const siteOf = (link: string) => {
  const h = hostnameOf(link);
  return Object.entries(SITE_OF).find(([d]) => h === d || h.endsWith(`.${d}`))?.[1] ?? h;
};
const FORUM_TAIL = /\s*[-|｜]\s*(看板\S+|\S{1,8}板|批踢踢實業坊|Dcard|Mobile01|Threads|Facebook|BabyHome\S*)(\s+[-|｜]\s+.*)?$/i;
type Hit = { title: string; link: string; snippet?: string };

interface Thread {
  site: string;
  title: string;
  link: string;
  text: string; // 內文＋推文，讀不到就只有搜尋摘要
}

// 只要多久以內的貼文：Google 的時間篩選（近 1 年用內建的，2、3 年用自訂起日）
function tbsOf(since: QaOptions['since']): string {
  if (since === 'any') return '';
  if (since === '1y') return 'qdr:y';
  const d = new Date();
  d.setFullYear(d.getFullYear() - (since === '2y' ? 2 : 3));
  return `cdr:1,cd_min:${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
}
const isPost = (link: string, o: QaOptions) => o.platforms.some((p) => QA_PLATFORMS[p].post.test(link));

// PTT 要帶 over18；Dcard、Threads、FB 會擋程式，讀不到就用搜尋結果的摘要
export async function readThread(link: string): Promise<string> {
  try {
    const res = await guardedFetch(link, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GeoCheck/1.0)', Accept: 'text/html', Cookie: 'over18=1' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('html')) return '';
    const root = parse(await readTextCapped(res));
    const main = root.querySelector('#main-content') ?? root.querySelector('article') ?? root.querySelector('main') ?? root.querySelector('body');
    if (!main) return '';
    main.querySelectorAll('script,style,noscript,nav,header,footer,.article-metaline,.article-metaline-right,.push-ipdatetime').forEach((n) => n.remove());
    return main.text.replace(/\s+/g, ' ').trim().slice(0, 3000);
  } catch {
    return '';
  }
}

// 搜尋服務出錯（額度用完、金鑰失效）時記一筆，最後寫進備註，不然只會看到「找到 0 題」
let searchErrors = 0;
async function search(q: string, serperKey: string, o: QaOptions): Promise<Hit[]> {
  try {
    const data = (await serper(q, serperKey, 1, tbsOf(o.since))) as { organic?: Hit[] };
    return (data.organic ?? []).filter((h) => isPost(h.link, o)).map((h) => ({ title: h.title.replace(FORUM_TAIL, '').trim(), link: h.link.split('?')[0], snippet: (h.snippet ?? '').slice(0, 160) }));
  } catch (e) {
    searchErrors++;
    console.error('qa-sheet search', q, e);
    return [];
  }
}

async function findThread(q: QaInput & { title?: string; snippet?: string }, serperKey: string, o: QaOptions): Promise<Thread | null> {
  if (q.link) {
    const text = await readThread(q.link);
    return { site: siteOf(q.link), title: q.title ?? q.question, link: q.link, text: text || q.snippet || '' };
  }
  if (!serperKey) return null;
  const hit = (await search(`${q.question} ${o.platforms.map((p) => `site:${QA_PLATFORMS[p].domain}`).join(' OR ')}`, serperKey, o))[0];
  if (!hit) return null;
  const text = await readThread(hit.link);
  return { site: siteOf(hit.link), title: hit.title, link: hit.link, text: text || hit.snippet || '' };
}

// ── 客戶給需求（「臉部保養 5 題，其中問到品牌 2 題」）：到選的平台搜，AI 從網友發問裡挑題 ─────────────
type Found = QaInput & { title: string; snippet: string };

// 到論壇搜（健檢已經找到的不夠才用）
async function searchTopic(t: QaTopic, aboutBrand: boolean, brand: string, serperKey: string, o: QaOptions): Promise<Hit[]> {
  if (!serperKey) return [];
  const queries = o.platforms.flatMap((p) => {
    const site = `site:${QA_PLATFORMS[p].domain}`;
    if (t.self) return [`${brand} ${site}`, `${brand} 評價 ${site}`];
    return aboutBrand ? [`${brand} ${t.topic} ${site}`, `${brand} ${site}`] : [`${t.topic} ${site}`, `${t.topic} 推薦 ${site}`];
  });
  const posts = new Map<string, Hit>();
  for (const list of await Promise.all(queries.map((q) => search(q, serperKey, o)))) for (const h of list) if (!posts.has(h.link)) posts.set(h.link, h);
  return [...posts.values()];
}

// AI 從貼文清單裡挑跟主題有關、真的在發問的，改寫成問句（貼文來源可以是健檢已找到的，也可以是補搜的）
async function choosePosts(list: Hit[], t: QaTopic, aboutBrand: boolean, count: number, catalog: Product[], brand: string, apiKey: string): Promise<Found[]> {
  if (!list.length || count <= 0) return [];
  const want = t.self
    ? `- 網友在問「${brand}」這個品牌本身：是哪裡的品牌、評價口碑好不好、哪裡買／有沒有假貨、價格值不值得、適合什麼人、成分安不安全、跟別牌比怎麼樣
- 改寫時保留「${brand}」這個名字`
    : aboutBrand
    ? `- 網友在問「${brand}」本身或它的商品（好不好用、有沒有效、值不值得買、怎麼選），而且跟「${t.topic}」有關
- 改寫時保留「${brand}」這個名字`
    : `- 跟「${t.topic}」有關，而且 ${brand} 的商品答得上
- 改寫時不能加品牌名`;
  const prompt = `${brand} 想在 AI 搜尋上被推薦，客戶要${t.self ? `直接問到「${brand}」這個品牌` : `「${t.topic}」相關`}的網友問題 ${count} 題，拿來寫常見問答。
下面是論壇上的貼文（標題，有些附摘要），和 ${brand} 賣的商品。

挑 ${count} 則（不夠就少挑，不要硬湊）：
- 是網友自己在發問或求推薦（不是開箱業配、廣告、新聞、整理文）
${want}
- 彼此問的是不同的困擾，不要挑一樣的問題

每則改寫成一句網友口吻的問題，15～45 字：保留網友在意的條件和用字（膚質、症狀、預算、試過什麼），把標題和摘要的意思寫完整；不能加網友沒寫的條件。

【${brand} 的商品】${catalog.slice(0, 60).map((p) => p.name).join('、') || '（沒讀到）'}

【貼文】
${list.map((p, i) => `[${i}] ${p.title}${p.snippet ? `｜${p.snippet}` : ''}`).join('\n')}

只回傳 JSON：{"items":[{"i":0,"question":"…"}]}`;
  const r = parseJson<{ items?: { i?: unknown; question?: unknown }[] }>(await askJson(prompt, apiKey, 1500, MODEL).catch(() => ''));
  const out: Found[] = [];
  for (const x of r?.items ?? []) {
    const p = list[Number(x.i)];
    const question = typeof x.question === 'string' ? x.question.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    if (!p || question.length < 6 || out.some((q) => q.link === p.link)) continue;
    out.push({ question, link: p.link, topic: t.topic, title: p.title, snippet: p.snippet ?? '' });
    if (out.length >= count) break;
  }
  return out;
}

// ── 挑產品＋分類（10 題一批，只給商品名，便宜）─────────────
async function pickProducts(questions: string[], catalog: Product[], focus: Set<number>, brand: string, apiKey: string): Promise<{ products: number[]; category: string }[]> {
  const out: { products: number[]; category: string }[] = questions.map(() => ({ products: [], category: '' }));
  if (!catalog.length) return out;
  const list = catalog.map((p, i) => `[${i}] ${p.name}${focus.has(i) ? '（主推）' : ''}`).join('\n');
  for (let s = 0; s < questions.length; s += 10) {
    const batch = questions.slice(s, s + 10);
    const prompt = `${brand} 是一個網站，下面是它的商品清單，和一批網友的問題。每一題：
- products：回答這題時最適合帶入的 ${brand} 商品編號，0～3 個，要真的能解決網友問的事；都不適合就給空陣列，不要硬湊${focus.size ? '\n- 標了（主推）的商品，答得上這題時優先帶；答不上就不要硬帶' : ''}
- 網友問題有講到劑型或用法（凝露、油、慕斯、噴霧、男性用…），就挑那一種；同一個商品有好幾支類似的，挑最貼題的，不要每題都挑同一支；同一支商品在這批最多出現 2 題，其他題換別支也答得上的就換
- category：這題屬於哪個產品類別，2～4 個字（例如「頭髮」「臉部」「私密處」），同類的題目用同一個詞

【商品清單】
${list}

【問題】
${batch.map((q, k) => `(${k}) ${q}`).join('\n')}

只回傳 JSON：{"items":[{"q":0,"products":[3,12],"category":"頭髮"}]}`;
    const r = parseJson<{ items?: { q?: unknown; products?: unknown; category?: unknown }[] }>(await askJson(prompt, apiKey, 1500, MODEL).catch(() => ''));
    for (const x of r?.items ?? []) {
      const k = Number(x.q);
      if (!Number.isInteger(k) || k < 0 || k >= batch.length) continue;
      const ids = (Array.isArray(x.products) ? x.products : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < catalog.length);
      out[s + k] = { products: [...new Set(ids)].slice(0, 3), category: typeof x.category === 'string' ? x.category.trim().slice(0, 8) : '' };
    }
  }
  // 程式再擋一次：同一支最多帶進 max(2, 題數的 40%) 題，超過的從後面的題目拿掉（拿掉會變空就留著）
  const cap = Math.max(2, Math.ceil(questions.length * 0.4));
  const used = new Map<number, number>();
  for (const o of out) {
    o.products = o.products.filter((n, k, arr) => {
      const c = used.get(n) ?? 0;
      const others = arr.filter((m) => m !== n && (used.get(m) ?? 0) < cap).length;
      if (c >= cap && others > 0) return false;
      used.set(n, c + 1);
      return true;
    });
  }
  return out;
}

// ── 每題寫回答 ─────────────────────────────
interface Drafted {
  answer: string;
  used: number[]; // 回答裡真的有提到的商品（candidates 的編號）
  threadUsed: boolean;
  pages: QaPage[];
}

const MEDICAL_RULE: Record<QaOptions['medical'], string> = {
  auto: '問題跟身體狀況有關（掉髮、感染、痘痘發炎、過敏、疼痛…）就在最後加一句該看醫生的情況；跟身體無關就不要加。',
  always: '最後都加一句什麼情況該看醫生或請教專業人員。',
  never: '不要加看醫生、就醫的提醒。',
};
const PAGE_HINT: Record<QaPage, string> = {
  商品頁: '商品功效、用法、比較→商品頁',
  消費者評測頁: '有人用過的心得、效果如何→消費者評測頁',
  首頁: '跟品牌是誰、理念有關→首頁',
  關於我們: '品牌故事、成分理念→關於我們',
  文章: '一般知識、症狀、怎麼挑→文章',
  'FAQ 頁': '簡短的是非題→FAQ 頁',
};

async function writeAnswer(question: string, type: QaRow['type'], thread: Thread | null, candidates: Product[], brand: string, apiKey: string, o: QaOptions): Promise<Drafted | null> {
  const banned = splitWords(o.bannedWords);
  const rules = [
    '前半段先回答網友的問題本身：問「怎麼選」就給 2～3 個具體的挑法，問「有沒有用」就直接說能做到什麼、做不到什麼，問推薦就先講要看哪些條件；有網友說法就放進來。這段不能只是一句空泛的「選溫和的」。',
    '後半段才帶入 1～3 個商品：寫商品中文全名，加一個跟這題有關的特點（成分、用法、規格）就好，不要把商品介紹整段搬過來（「90% 天然有機原料」這種行銷句不要寫）。',
    '整段 80～160 字，口語、像懂行的朋友在回，不要條列、不要標題。',
    '網友原串講的是某種商品（例如凝露），推薦的商品又是另一種，就不要寫成網友在稱讚這個商品。',
    '網友說法只能用【網友原串】裡真的有的內容，可以寫「PTT 網友」「Dcard 有網友」；原串跟這題講的不是同一件事、或沒有原串，就不要提網友，threadUsed 給 false。',
    '商品的成分、功效、規格只能用上面商品資料寫到的，不能自己補；資料沒寫的效果不要寫。不要寫「最好」「第一」「保證」「根治」這類字。',
    ...(o.legal ? ['這是要放在官網的文字，照台灣食品、化妝品法規：不能宣稱療效或醫療效果（例如「治療」「治好」「消炎」「殺菌」「改善過敏」「生髮」「預防疾病」），改用「清潔」「保濕」「調理」「舒緩不適感」這類說法。網友原話裡有療效字眼也要改寫，不能照抄。'] : []),
    ...(banned.length ? [`這些字一個都不能出現：${banned.join('、')}。`] : []),
    MEDICAL_RULE[o.medical],
    ...(o.noRivals ? [`不要提到 ${brand} 以外的任何品牌或商品名稱（網友原串提到別的牌子也不要寫出來）。`] : []),
    `這題直接問到 ${brand} 時，先正面回答「有沒有用／好不好用」，網友的正反意見都照實寫。`,
    '不要用「總之」「綜上所述」「值得一提」「不僅…更…」這類套話，不要用驚嘆號。',
    `pages：這則回答最適合放在官網哪一頁，1～2 個，只能從這裡選：${o.pages.join('、')}。\n   ${o.pages.map((p) => PAGE_HINT[p]).join('；')}。`,
    'used：回答裡真的有寫到的商品編號。',
  ];
  const prompt = `你在幫 ${brand} 寫一則常見問答（QA）的回答，會放在官網上，目標是讓 AI 搜尋回答這題時會引用。

【網友的問題】${question}
${type === '問到品牌' ? `（這題直接問到 ${brand}）\n` : ''}
【網友原串】${thread?.text ? `${thread.site}「${thread.title}」\n${thread.text}` : '（沒有）'}

【可以帶入的 ${brand} 商品（只能用這裡寫到的事實）】
${candidates.length ? candidates.map((p, i) => `[${i}] ${p.name}\n${p.text}`).join('\n\n') : '（沒有適合的商品）'}

寫法（照這個範例的口吻）：
「網友建議先固定清洗枕套、床單和安全帽內襯，再換去油款洗髮精，真的不行就看皮膚科。洗髮精可以試 Relove 107 酵萃蓬鬆控油淨化頭皮洗髮精，起泡後停 2～3 分鐘再沖；PTT 有油頭網友實測早上洗完一整天都控油、頭髮不塌。」

規則：
${rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}

只回傳 JSON：{"answer":"…","used":[0],"threadUsed":true,"pages":["（從上面的頁挑）"]}`;
  const r = parseJson<{ answer?: unknown; used?: unknown; threadUsed?: unknown; pages?: unknown }>(await askJson(prompt, apiKey, 900, MODEL).catch(() => ''));
  if (!r || typeof r.answer !== 'string' || r.answer.trim().length < 20) return null;
  const pages = (Array.isArray(r.pages) ? r.pages : []).filter((p): p is QaPage => (o.pages as string[]).includes(String(p)));
  return {
    answer: r.answer.replace(/\s+/g, ' ').trim(),
    used: [...new Set((Array.isArray(r.used) ? r.used : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < candidates.length))],
    threadUsed: r.threadUsed === true && !!thread?.text,
    pages: [...new Set(pages)].slice(0, 2),
  };
}

// 不要帶的產品：名稱有出現那幾個字就整個拿掉（名字比對，不是內容判斷）
async function catalogFor(origin: string, o: QaOptions, notes: string[]): Promise<Product[]> {
  const skip = splitWords(o.skipProducts).map((w) => w.toLowerCase());
  const all = await readCatalog(origin);
  const catalog = all.filter((p) => !skip.some((w) => p.name.toLowerCase().includes(w)));
  if (!all.length) notes.push('讀不到商品頁，回答不會帶入產品');
  if (all.length > catalog.length) notes.push(`照設定排除 ${all.length - catalog.length} 個產品`);
  return catalog;
}

// 第一步：只找題目。先用健檢時已經找到的「網友相關問題」（12-07 小積木：不要另外再搜一輪），
// 某個主題不夠才另外搜。每個主題多挑一些（約兩倍）給人勾，AI 排前面的預設勾。
export async function findQaCandidates(
  origin: string,
  brand: string,
  topics: QaTopic[],
  o: QaOptions,
  existing: { site: string; title: string; link: string }[],
  apiKey: string,
  onStep: (s: string) => void,
): Promise<QaFound> {
  const notes: string[] = [];
  const serperKey = process.env.SERPER_API_KEY ?? '';
  onStep('讀官網商品頁…');
  const catalog = await catalogFor(origin, o, notes);
  const extra = (n: number) => (n <= 0 ? 0 : Math.min(30, Math.max(n * 2, n + 4)));
  // 健檢找到的貼文：只留選的平台（健檢沒有發文日期，時間篩選只管補搜的）
  // 12-08：健檢存的網友問題有些連結是 google.com/goto 轉址，不是原串，出處欄會壞掉 → 只留真的論壇貼文網址
  searchErrors = 0;
  const known: Hit[] = existing.filter((f) => (o.platforms as string[]).includes(f.site) && isPost(f.link, o)).map((f) => ({ title: f.title.replace(FORUM_TAIL, '').trim(), link: f.link }));
  const candidates: QaCandidate[] = [];
  let searched = 0;
  for (const t of topics) {
    if (t.self) {
      // 品牌本身的問題：健檢的網友問題不含品牌名，直接搜
      onStep(`到 ${o.platforms.join('／')} 找問 ${brand} 本身的問題…`);
      searched++;
      const list = await choosePosts(await searchTopic(t, true, brand, serperKey, o), t, true, extra(t.count), catalog, brand, apiKey);
      const seen = new Set(candidates.map((c) => c.link));
      list.filter((q) => !seen.has(q.link!)).forEach((q, i) => candidates.push({ ...q, link: q.link!, topic: SELF_TOPIC, site: siteOf(q.link!), aboutBrand: true, suggested: i < t.count, fromReport: false }));
      if (list.length < t.count) notes.push(`問 ${brand} 本身的要 ${t.count} 題，只找到 ${list.length} 題`);
      continue;
    }
    onStep(`從健檢找到的網友問題挑「${t.topic}」…`);
    const nBrand = Math.min(t.brandCount ?? 0, t.count);
    const nGeneral = t.count - nBrand;
    let general = await choosePosts(known, t, false, extra(nGeneral), catalog, brand, apiKey);
    const fromReport = new Set(general.map((q) => q.link!));
    if (general.length < extra(nGeneral)) {
      onStep(`健檢找到的不夠，到 ${o.platforms.join('／')} 補找「${t.topic}」…`);
      searched++;
      const more = await choosePosts((await searchTopic(t, false, brand, serperKey, o)).filter((h) => !fromReport.has(h.link)), t, false, extra(nGeneral) - general.length, catalog, brand, apiKey);
      general = [...general, ...more];
    }
    // 問到品牌的：健檢的網友問題刻意不含品牌名，一定要另外搜
    let mine: Found[] = [];
    if (nBrand > 0) {
      onStep(`到 ${o.platforms.join('／')} 找問到 ${brand} 的「${t.topic}」…`);
      searched++;
      mine = await choosePosts(await searchTopic(t, true, brand, serperKey, o), t, true, extra(nBrand), catalog, brand, apiKey);
    }
    const seen = new Set(candidates.map((c) => c.link));
    const add = (list: Found[], aboutBrand: boolean, n: number) =>
      list.filter((q) => !seen.has(q.link!)).forEach((q, i) => {
        seen.add(q.link!);
        candidates.push({ ...q, link: q.link!, topic: t.topic, site: siteOf(q.link!), aboutBrand, suggested: i < n, fromReport: fromReport.has(q.link!) });
      });
    // 問到品牌的找不夠，差額預設改勾一般問題
    add(general, false, nGeneral + Math.max(0, nBrand - mine.length));
    add(mine, true, nBrand);
    if (mine.length < nBrand) notes.push(`「${t.topic}」問到 ${brand} 的要 ${nBrand} 題，只找到 ${mine.length} 題`);
    if (mine.length + general.length < t.count) notes.push(`「${t.topic}」要 ${t.count} 題，只找到 ${mine.length + general.length} 題`);
  }
  if (searched && !serperKey) notes.push('沒有設定搜尋服務，只能用健檢找到的網友問題');
  if (searchErrors) notes.push(`搜尋服務出錯 ${searchErrors} 次（可能額度用完），補找的題目會變少`);
  return { checkedAt: new Date().toISOString(), targets: topics, candidates, notes, options: o };
}

export async function runQaSheet(
  origin: string,
  brand: string,
  brandFull: string,
  req: QaRequest,
  apiKey: string,
  onStep: (s: string) => void,
): Promise<QaSheet> {
  const o = req.options ?? DEFAULT_QA_OPTIONS;
  const notes: string[] = [];
  const host = hostnameOf(origin);
  const serperKey = process.env.SERPER_API_KEY ?? '';
  if (!serperKey) notes.push('沒有設定搜尋服務，沒給出處的題目不會找網友原串');
  searchErrors = 0;

  onStep('讀官網商品頁…');
  const catalog = await catalogFor(origin, o, notes);
  const focusWords = splitWords(o.focusProducts).map((w) => w.toLowerCase());
  const focus = new Set(catalog.flatMap((p, i) => (focusWords.some((w) => p.name.toLowerCase().includes(w)) ? [i] : [])));
  if (focusWords.length && !focus.size) notes.push('主推產品的名字在商品頁裡對不到');

  const found: (QaInput & { title?: string; snippet?: string })[] = [];
  for (const t of req.topics) {
    onStep(`到 ${o.platforms.join('／')} 找「${t.topic}」的網友問題…`);
    const nBrand = Math.min(t.brandCount ?? 0, t.count);
    const mine = await choosePosts(await searchTopic(t, true, brand, serperKey, o), t, true, nBrand, catalog, brand, apiKey);
    // 問到品牌的找不夠，差額改找一般問題補
    const general = await choosePosts(await searchTopic(t, false, brand, serperKey, o), t, false, t.count - mine.length, catalog, brand, apiKey);
    if (mine.length < nBrand) notes.push(`「${t.topic}」問到 ${brand} 的要 ${nBrand} 題，只找到 ${mine.length} 題`);
    if (mine.length + general.length < t.count) notes.push(`「${t.topic}」要 ${t.count} 題，只找到 ${mine.length + general.length} 題`);
    found.push(...general, ...mine);
  }
  const inputs = [...found, ...req.questions];
  if (!inputs.length) return { brand, checkedAt: new Date().toISOString(), products: catalog.length, rows: [], notes, options: o };

  onStep(`找網友原串（${inputs.length} 題）…`);
  const threads = await pool(inputs, 4, (q) => findThread(q, serperKey, o));

  onStep('挑每題要帶的產品…');
  const picks = await pickProducts(inputs.map((q) => q.question), catalog, focus, brand, apiKey);

  const banned = splitWords(o.bannedWords);
  let done = 0;
  const rows = await pool(inputs, 4, async (q, i): Promise<QaRow> => {
    const type: QaRow['type'] = namesSelfInText(q.question, brandFull, host) ? '問到品牌' : '一般問題';
    const candidates = picks[i].products.map((n) => catalog[n]);
    const thread = threads[i];
    const d = await writeAnswer(q.question, type, thread, candidates, brand, apiKey, o);
    onStep(`寫回答 ${++done}/${inputs.length}…`);
    const note: string[] = [];
    if (!d) note.push('回答沒產生出來，請重跑');
    else {
      if (!d.threadUsed) note.push(thread ? '找到的原串跟題目對不上，沒引用網友說法' : '沒找到網友原串');
      if (!d.used.length) note.push('沒有適合帶入的產品');
      const hit = banned.filter((w) => d.answer.includes(w));
      if (hit.length) note.push(`回答裡有不准用的字：${hit.join('、')}`);
    }
    return {
      question: q.question,
      category: q.topic || picks[i].category,
      type,
      // 題目本身的出處（客戶給的、或從論壇挑來的）一定留；另外搜到的只在回答真的用到時才放
      source: thread && (q.link || d?.threadUsed) ? { site: thread.site, title: thread.title, link: thread.link } : null,
      answer: d?.answer ?? '',
      products: (d?.used ?? []).map((n) => ({ name: candidates[n].name, url: candidates[n].url })),
      pages: d?.pages ?? [],
      note: note.join('；'),
    };
  });

  if (searchErrors) notes.push(`搜尋服務出錯 ${searchErrors} 次（可能額度用完），有些題目找不到網友原串`);
  return { brand, checkedAt: new Date().toISOString(), products: catalog.length, rows, notes, options: o };
}
