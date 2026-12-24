import { hostnameOf, isSameSite } from './geo-brand-visibility';
import { askJson, parseJson, type RecommendVisibility } from './geo-recommend-visibility';
import type { MatchPage } from './geo-content-match';
import { fetchSitemapUrls, fetchWithTimeout } from './geo-audit-crawler';
import { extractFactText, relevantPassages, type FactPage } from './geo-fact-text';
import { markWrongEntity } from './geo-answer-subject';

// GEO 進度表（12-08，公司內部用）：照「Relove GEO 進度表」範本，每家 AI 一段、六個檢查項目，
// 「具體檢查內容」放程式算的數字，「GEO 建議事項」讓 AI 照數字起草。
// 數字一律程式算（AI 打分數不可信），只有「品牌資訊正確率」要 AI 讀回答逐句對官網。
// 一般題＝題目沒提到品牌（看 AI 會不會推你）；問到品牌＝題目就有品牌名（看 AI 講的對不對）。

export const TRACKER_ITEMS = ['品牌提及率', '品牌推薦率', '網站引用率', '競爭品牌出現率', '引用頁面及來源', '品牌資訊正確率'] as const;
export type TrackerItem = (typeof TRACKER_ITEMS)[number];

export interface TrackerRow {
  item: TrackerItem;
  detail: string;
  hasData: boolean;
  advice: string;
}
export interface TrackerEngine {
  engine: string; // ChatGPT Search / Perplexity / Google AIO / Gemini
  date: string; // 2026-12-08
  rows: TrackerRow[];
}
export interface GeoTracker {
  brand: string;
  checkedAt: string;
  general: number; // 一般題題數
  aboutBrand: number; // 問到品牌的題數
  engines: TrackerEngine[];
  notes: string[];
}

const ENGINES: { label: string; match: (e: string) => boolean }[] = [
  { label: 'ChatGPT Search', match: (e) => e.includes('ChatGPT') },
  { label: 'Perplexity', match: (e) => e.includes('Perplexity') },
  { label: 'Google AIO', match: (e) => e.includes('Google') },
  { label: 'Gemini', match: (e) => e.includes('Gemini') },
];

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%（${n}/${d}）` : '—');

type Flat = { idx: number; engine: string; aboutBrand: boolean; question: string; answer: string; namedSelf: boolean; citations: { url: string; title: string; isSelf: boolean }[] };

function flatten(rv: RecommendVisibility): Flat[] {
  const out: Flat[] = [];
  let idx = 0;
  for (const q of rv.questions) {
    // 進度表固定四家才能跟之前比：AI 模式不算，但編號要照跳（names 的 answers 用同一套編號）
    for (const r of q.results) if (r.engine === 'Google AI 模式') idx++; else out.push({ idx: idx++, engine: r.engine, aboutBrand: !!q.aboutBrand, question: q.question, answer: r.answer, namedSelf: r.namedSelf, citations: r.citations });
  }
  return out;
}

// failed＝這則沒核對成（AI 沒回應或格式壞掉），不能默默當成 0 句
type Accuracy = { right: number; wrong: number; unknown: number; wrongs: string[]; failed?: boolean };

const flatText = (t: string) => t.normalize('NFKC').replace(/[\s\p{P}]/gu, '').toLowerCase();

interface ClaimPair {
  text: string;
  src: string;
  quote: string;
}
// 回 null＝這次沒判成。12-11 新普利實測：第一輪會拿不相干的原句充當依據（「不是減肥藥」配「讓忙碌的夜晚成為調整的起點」），
// 也會把講油切酵素 EX 的話拿去跟夜酵素 EX 比
export async function reviewClaims(brand: string, question: string, pairs: ClaimPair[], apiKey: string): Promise<string[] | null> {
  if (!pairs.length) return [];
  const prompt = `核對 AI 介紹「${brand}」的話。每一組左邊是 AI 說的，右邊是官網原文。只看這兩句，判斷官網原文能不能證明 AI 那句。

網友問的題目：${question}
${pairs.map((p, i) => `(${i}) AI：「${p.src}」（意思：${p.text}）｜官網：「${p.quote}」`).join('\n')}

- same：官網原文直接講了同一件事，而且內容一致。AI 那句有列好幾樣（成分、通路）時，官網原文每一樣都有寫到才算。
- conflict：講的是同一款商品的同一件事，兩句不可能同時成立（例如一個說 30 錠、一個說 60 錠）。
- none：其他都算這個。官網原文沒提到、只有部分有寫、只是話題相近、要推論才接得上、看不出是不是同一款、是另一款商品（同品牌不同商品名都叫 EX、DX 時特別小心）、價格因活動或組數不同。
拿不準就選 none。

只回傳 JSON：{"verdicts":[{"id":0,"v":"same|conflict|none"}]}，每一組都要有。`;
  const r = parseJson<{ verdicts?: { id?: unknown; v?: unknown }[] }>(await askJson(prompt, apiKey, 600, 'openai/gpt-4.1').catch(() => ''));
  if (!Array.isArray(r?.verdicts)) return null;
  const out = pairs.map(() => 'none');
  for (const v of r.verdicts) if (typeof v.v === 'string' && typeof v.id === 'number' && v.id in out) out[v.id] = v.v;
  return out;
}

// 要說「AI 講錯」之前的最後一關：先講出兩邊各在講哪一款商品，再判斷。一句一次、附上整段回答（同品牌好幾款都叫 EX，只看單句分不出來）
export async function confirmWrong(brand: string, answer: string, c: ClaimPair, apiKey: string): Promise<boolean> {
  const prompt = `有人說 AI 介紹「${brand}」時講錯了，請你確認是不是真的錯。

【AI 的整段回答】
${answer.slice(0, 6000)}

【被說講錯的那句】${c.src}
【官網原文】${c.quote}

依序回答：
1. aiProduct：從整段回答的上下文看，那句在講哪一款商品（或哪件事）？寫出完整名稱；回答自己說是「另一類」「另一款」的，就是另一款。
2. siteProduct：官網原文在講哪一款商品（或哪件事）？
3. sameProduct：是不是同一款、同一件事？
4. bothTrue：兩句有沒有可能同時成立？
5. wrong：只有同一款、同一件事，而且不可能同時成立，才是 true。

只回傳 JSON：{"aiProduct":"…","siteProduct":"…","sameProduct":true,"bothTrue":false,"wrong":false}`;
  const r = parseJson<{ sameProduct?: unknown; bothTrue?: unknown; wrong?: unknown }>(await askJson(prompt, apiKey, 250, 'openai/gpt-4.1').catch(() => ''));
  return r?.wrong === true && r.sameProduct === true && r.bothTrue === false;
}

// 官網幾十上百頁，哪幾頁會寫到這題要核對的事：讓 AI 看頁名挑（字面比對會被長文章帶走，問夜酵素挑到益生菌文）。一題挑一次，各家 AI 共用
export async function pickFactPages(brand: string, question: string, pages: FactPage[], apiKey: string): Promise<FactPage[]> {
  const prompt = `要核對 AI 回答「${question}」時講到「${brand}」的資訊（商品成分、規格、價格、款式差別、公司背景、哪裡買…）對不對。下面是官網的頁面清單，請挑出最可能寫到這些事的頁，最多 6 頁，最相關的放前面。
- 題目問的那款商品的商品頁、介紹頁、比較頁優先；一般保健、保養知識文章不要挑。
- 問公司或品牌背景的題目，挑關於我們、品牌介紹、首頁。

${pages.map((p, i) => `(${i}) ${p.title}`).join('\n')}

只回傳 JSON：{"pages":[編號]}`;
  const r = parseJson<{ pages?: unknown }>(await askJson(prompt, apiKey, 100).catch(() => ''));
  const ids = [...new Set((Array.isArray(r?.pages) ? r!.pages : []).map(Number))].slice(0, 6);
  return ids.map((i) => pages[i]).filter(Boolean);
}

// 一則回答講到品牌的事，逐句對官網：對／錯／官網查不到。
// 12-11 新普利：官網只讀到選單也照樣判，「官網未提色胺酸」被算成 AI 講錯（官網文章其實有寫）。
// 所以對、錯都要附官網原句，原句在官網找得到才算；判錯的再複核一次是不是真的互相矛盾。
export async function checkAccuracy(brand: string, a: Pick<Flat, 'question' | 'answer' | 'citations'>, pages: FactPage[], apiKey: string): Promise<Accuracy> {
  const cited = new Set(a.citations.map((c) => c.url.split('#')[0]));
  const site = relevantPassages(a.answer, pages, cited, 10000);
  if (!site) return { right: 0, wrong: 0, unknown: 0, wrongs: [], failed: true };
  const prompt = `下面是 AI 回答網友問「${a.question}」的內容，和「${brand}」官網的內容（節錄最相關的段落）。
把回答裡講到 ${brand} 的具體資訊一句一句挑出來（商品名、成分、規格、價格、功效說法、哪裡買、品牌背景…），每一句對官網判斷：
- right：官網有寫，而且一致。quote 抄官網那一句
- wrong：官網對「同一個商品、同一件事」明確寫了相反或不同的內容。quote 抄官網那一句
- unknown：官網節錄裡沒寫到（網友心得、評價、別家網站的說法、通路活動價都算這類）。沒寫到不是錯
同一個品牌有好幾款商品時，要對同一款；回答講的是另一款、或看不出哪一款，算 unknown。
只挑「查得出對錯」的事實，最多 12 句，同一件事只列一次。一般常識、建議、注意事項、主觀評價、反問讀者的句子都不要列；只有官網寫、回答沒講的也不要列。

【AI 回答】
${a.answer.slice(0, 6000)}

【官網內容】
${site}

只回傳 JSON：{"claims":[{"src":"AI 回答裡的原文片段，一字不差（6～40 字）","text":"這句在講哪一款商品的什麼事（25 字內）","verdict":"right|wrong|unknown","quote":"官網原文一字不差的片段（6～40 字），unknown 留空"}]}`;
  const r = parseJson<{ claims?: { src?: unknown; text?: unknown; verdict?: unknown; quote?: unknown }[] }>(await askJson(prompt, apiKey, 3000, 'openai/gpt-4.1').catch(() => ''));
  if (!Array.isArray(r?.claims)) return { right: 0, wrong: 0, unknown: 0, wrongs: [], failed: true };
  const body = flatText(site);
  const acc: Accuracy = { right: 0, wrong: 0, unknown: 0, wrongs: [] };
  const said = flatText(a.answer);
  const toCheck: ClaimPair[] = [];
  for (const c of r.claims) {
    if (typeof c.text !== 'string' || typeof c.src !== 'string') continue;
    if (flatText(c.src).length < 4 || !said.includes(flatText(c.src))) continue; // 回答裡沒有這句，是把官網的話當成 AI 講的
    const quote = typeof c.quote === 'string' ? c.quote.trim() : '';
    const real = flatText(quote).length >= 4 && body.includes(flatText(quote));
    if ((c.verdict === 'right' || c.verdict === 'wrong') && real) toCheck.push({ text: c.text, src: c.src, quote });
    else acc.unknown++;
  }
  // 對、錯都不採用第一輪的結論：只拿「AI 那句＋官網原句」再判一次，原句撐不起來的都算無法核對
  const verdicts = await reviewClaims(brand, a.question, toCheck, apiKey);
  if (!verdicts) return { ...acc, failed: true };
  const sure = await Promise.all(toCheck.map((c, i) => (verdicts[i] === 'conflict' ? confirmWrong(brand, a.answer, c, apiKey) : false)));
  toCheck.forEach((c, i) => {
    if (verdicts[i] === 'same') acc.right++;
    else if (sure[i]) {
      acc.wrong++;
      acc.wrongs.push(`${c.text}（官網寫：${c.quote}）`);
    } else acc.unknown++;
  });
  return acc;
}

async function draftAdvice(brand: string, engine: string, rows: TrackerRow[], apiKey: string): Promise<string[]> {
  const prompt = `你是 GEO（讓 AI 搜尋推薦品牌）顧問，幫「${brand}」看 ${engine} 這一輪的數字，每個檢查項目寫一句建議事項，給執行的同事看。

${rows.map((r, i) => `(${i}) ${r.item}：${r.detail}`).join('\n')}

規則：
- 每句 50 字內，直接講要做什麼，而且要具體：點名要去露出的網站（從「最常被引用的網站」挑）、要追的對手、要補的內容主題、要修正的那句錯誤資訊。不要寫「持續優化官網內容」「提升品牌曝光」這種空話，不要重講數字。
- 不要把結果怪到 robots.txt、Schema、llms.txt 這些技術設定上，AI 推不推薦跟這些沒有直接因果。
- 不要說現有文章寫得不好；缺內容就寫「建議之後補一篇…」。
- 對手出現率高的，說可以去對手被引用的那類網站（論壇、媒體、比較文）露出。
- 只建議品牌自己做得到的事：在自己官網補內容、在論壇／社群發文或回文、找媒體或部落客寫比較文、上架到通路。
  政府網站（.gov.tw）、衛福部／食藥署、醫院、維基百科、對手官網不是品牌能放內容的地方，不要叫品牌「在 xxx.gov.tw 提供資訊」；這類網站被引用多，代表 AI 重視權威說法，建議改成「官網補一篇引用法規／醫學資料的文章」。
- 正確率 100% 或數字已經很好的項目，寫一句維持的做法（例如商品改版時同步更新官網規格），不要留空。
- 數字是「—」（沒資料）就回空字串。

只回傳 JSON：{"advice":["…","…"]}，順序和上面編號一樣，共 ${rows.length} 句。`;
  const r = parseJson<{ advice?: unknown }>(await askJson(prompt, apiKey, 800, 'openai/gpt-4.1').catch(() => ''));
  const list = Array.isArray(r?.advice) ? r!.advice : [];
  return rows.map((_, i) => (typeof list[i] === 'string' ? (list[i] as string).trim() : ''));
}

// 核對用的官網頁：回答引用的官網頁 → 健檢爬過的頁 → 網站地圖，最多 120 頁，一律重抓全文（健檢存的只有前 2000 字）。
// 免費，只是 HTTP。讀不到內文的頁不放進來。
const MAX_FACT_PAGES = 120;
export async function fetchFactPages(origin: string, answers: Pick<Flat, 'citations'>[], domain: string, crawled: string[]): Promise<FactPage[]> {
  const robots = await fetchWithTimeout(`${origin}/robots.txt`, 8000).then((r) => (r.ok ? r.text() : '')).catch(() => '');
  const maps = [...robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]).filter((u) => isSameSite(hostnameOf(u), domain)).slice(0, 3);
  const listed = await fetchSitemapUrls(origin, 3000, 12, maps).catch(() => []);
  const cited = answers.flatMap((a) => a.citations.filter((c) => c.isSelf || isSameSite(hostnameOf(c.url), domain)).map((c) => c.url.split('#')[0]));
  // 網站地圖按網址開頭分堆（商品、文章、分類…）輪流取，不然前面一堆分類頁就把名額用完
  const piles = new Map<string, string[]>();
  for (const u of listed) {
    const k = u.replace(/^https?:\/\/[^/]+/, '').split('/').slice(0, 3).filter((x) => !/\d/.test(x)).join('/');
    piles.set(k, [...(piles.get(k) ?? []), u]);
  }
  const mixed: string[] = [];
  for (let i = 0; i < 120; i++) for (const p of piles.values()) if (p[i]) mixed.push(p[i]);
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const u of [...cited, `${origin}/`, ...crawled, ...mixed]) {
    const k = u.split(/[?#]/)[0].replace(/\/$/, ''); // 同一頁只帶不同追蹤參數的只抓一次
    if (!/^https?:/.test(u) || seen.has(k)) continue;
    seen.add(k);
    urls.push(u);
  }
  const todo = urls.slice(0, MAX_FACT_PAGES);
  const out: FactPage[] = [];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let u = todo.shift(); u; u = todo.shift()) {
        try {
          const res = await fetchWithTimeout(u, 10000);
          if (!res.ok || !/html/i.test(res.headers.get('content-type') ?? 'html')) continue;
          const text = extractFactText(await res.text());
          if (text) out.push({ url: u, title: text.split('\n')[0].slice(0, 80), text });
        } catch {
          /* 單頁抓不到就跳過 */
        }
      }
    }),
  );
  // 每頁都有的選單、付款說明對核對沒幫助又佔篇幅：出現在過半頁面的整行拿掉
  if (out.length >= 4) {
    const freq = new Map<string, number>();
    for (const p of out) for (const l of new Set(p.text.split('\n'))) freq.set(l, (freq.get(l) ?? 0) + 1);
    for (const p of out) p.text = p.text.split('\n').filter((l) => freq.get(l)! <= out.length / 2).join('\n');
  }
  return out.filter((p) => p.text.length >= 100);
}

export async function buildGeoTracker(
  rv: RecommendVisibility,
  origin: string,
  brand: string,
  pages: MatchPage[],
  siteText: string, // 沒有爬到的頁面時（從檢測紀錄打開的報告）拿首頁資訊對
  apiKey: string,
  onStep?: (s: string) => void,
): Promise<GeoTracker> {
  const flat = flatten(rv);
  const domain = hostnameOf(origin);
  const date = rv.askedAt.slice(0, 10);
  const general = rv.questions.filter((q) => !q.aboutBrand).length;
  const aboutBrand = rv.questions.length - general;
  const selfAnswers = new Set(rv.names.filter((n) => n.isSelf && n.kind !== 'channel').flatMap((n) => n.answers ?? []));
  const rivals = rv.names.filter((n) => !n.isSelf && n.kind !== 'channel');
  const notes: string[] = [...(rv.brandlessNotes ?? [])];

  onStep?.('核對 AI 講的品牌資訊…');
  const brandAnswers = flat.filter((a) => a.aboutBrand);
  const facts = brandAnswers.length ? await fetchFactPages(origin, brandAnswers, domain, pages.map((p) => p.url)) : [];
  // 認成同名的別人（m2 美度被講成瑞士美度錶）：整則算一句錯，不逐句對
  const subjects = siteText ? await markWrongEntity(brand, domain, siteText.slice(0, 700), brandAnswers.map((a) => ({ answer: a.answer, citedSelf: false })), apiKey) : [];
  const pagesFor = new Map<string, FactPage[]>();
  if (facts.length)
    await Promise.all(
      [...new Set(brandAnswers.map((a) => a.question))].map(async (q) => {
        const cited = new Set(brandAnswers.filter((a) => a.question === q).flatMap((a) => a.citations.map((c) => c.url.split('#')[0])));
        const picked = await pickFactPages(brand, q, facts, apiKey);
        // AI 回答自己引用的官網頁一定要看；AI 沒挑成就退回全部頁面用字面找
        const list = [...new Set([...facts.filter((p) => cited.has(p.url)), ...picked])];
        pagesFor.set(q, picked.length ? list : facts);
      }),
    );
  const accByIdx = new Map<number, Accuracy>();
  for (let i = 0; i < brandAnswers.length; i += 5) {
    await Promise.all(
      brandAnswers.slice(i, i + 5).map(async (a, k) => {
        const who = subjects[i + k]?.wrongEntity;
        if (who) return void accByIdx.set(a.idx, { right: 0, wrong: 1, unknown: 0, wrongs: [`「${a.question}」把品牌認成「${who}」`] });
        if (facts.length) accByIdx.set(a.idx, await checkAccuracy(brand, a, pagesFor.get(a.question) ?? facts, apiKey).catch((): Accuracy => ({ right: 0, wrong: 0, unknown: 0, wrongs: [], failed: true })));
      }),
    );
  }
  if (!facts.length && brandAnswers.length) notes.push('官網內文讀不到，品牌資訊沒辦法核對。');

  const engines: TrackerEngine[] = [];
  for (const e of ENGINES) {
    const all = flat.filter((a) => e.match(a.engine));
    const gen = all.filter((a) => !a.aboutBrand);
    const own = all.filter((a) => a.aboutBrand);
    const hasData = all.length > 0;
    const genNote = e.label === 'Google AIO' ? `（Google 有出 AI 摘要的 ${gen.length}/${general} 題）` : '';

    const mention = gen.filter((a) => a.namedSelf).length;
    const recommend = gen.filter((a) => selfAnswers.has(a.idx)).length;
    const citedSelf = (xs: Flat[]) => xs.filter((a) => a.citations.some((c) => c.isSelf || isSameSite(hostnameOf(c.url), domain))).length;

    const genIdx = new Set(gen.map((a) => a.idx));
    const rivalTop = rivals
      .map((n) => ({ name: n.name, hit: (n.answers ?? []).filter((i) => genIdx.has(i)).length }))
      .filter((x) => x.hit > 0)
      .sort((a, b) => b.hit - a.hit)
      .slice(0, 5);

    const selfPages = new Map<string, number>();
    const domains = new Map<string, number>();
    for (const a of all) {
      for (const c of new Map(a.citations.map((c) => [c.url, c])).values()) {
        const h = hostnameOf(c.url).replace(/^www\./, '');
        const page = c.url.split(/[?#]/)[0]; // Google 會加 ?srsltid=… 追蹤參數，同一頁要算在一起
        if (c.isSelf || isSameSite(h, domain)) selfPages.set(page, (selfPages.get(page) ?? 0) + 1);
        else domains.set(h, (domains.get(h) ?? 0) + 1);
      }
    }
    const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
    const decode = (u: string) => {
      try {
        return decodeURI(u);
      } catch {
        return u;
      }
    };

    const acc = own.map((a) => accByIdx.get(a.idx)).filter(Boolean) as Accuracy[];
    const right = acc.reduce((n, x) => n + x.right, 0);
    const wrong = acc.reduce((n, x) => n + x.wrong, 0);
    const unknown = acc.reduce((n, x) => n + x.unknown, 0);
    const failed = acc.filter((x) => x.failed).length;
    const wrongs = acc.flatMap((x) => x.wrongs).slice(0, 3);

    const rows: TrackerRow[] = [
      { item: '品牌提及率', hasData: gen.length > 0, advice: '', detail: gen.length ? `一般題回答裡有寫到 ${brand}：${pct(mention, gen.length)}${genNote}` : '—' },
      { item: '品牌推薦率', hasData: gen.length > 0, advice: '', detail: gen.length ? `一般題被列進推薦名單：${pct(recommend, gen.length)}` : '—' },
      {
        item: '網站引用率',
        hasData: all.length > 0,
        advice: '',
        // 12-09 小積木：不要分一般題／品牌題，全部回答合在一起算一個數字
        detail: all.length ? `引用來源有官網：${pct(citedSelf(all), all.length)}` : '—',
      },
      {
        item: '競爭品牌出現率',
        hasData: gen.length > 0,
        advice: '',
        detail: gen.length ? (rivalTop.length ? rivalTop.map((r, i) => `${i + 1}. ${r.name} ${pct(r.hit, gen.length)}`).join('\n') : '一般題沒有點名其他品牌') : '—',
      },
      {
        item: '引用頁面及來源',
        hasData: all.length > 0,
        advice: '',
        detail: all.length
          ? [
              selfPages.size ? `官網被引用的頁：\n${top(selfPages, 5).map(([u, c]) => `・${decode(u)}（${c} 次）`).join('\n')}` : '官網沒被引用',
              domains.size ? `最常被引用的網站：\n${top(domains, 5).map(([h, c]) => `・${h}（${c} 次）`).join('\n')}` : '',
            ]
              .filter(Boolean)
              .join('\n')
          : '—',
      },
      {
        item: '品牌資訊正確率',
        hasData: right + wrong > 0,
        advice: '',
        detail: !own.length
          ? '沒有問到品牌的題目'
          : !facts.length && !wrong
            ? '無法核對（官網內文讀不到）'
            : right + wrong === 0
              ? `無法核對（AI 講的 ${unknown} 句，官網都沒寫到）`
              : `${pct(right, right + wrong)}：對 ${right} 句、錯 ${wrong} 句；另有 ${unknown} 句官網沒寫到，無法核對${failed ? `（${failed} 則回答沒核對成功）` : ''}${wrongs.length ? `\n錯的：${wrongs.join('；')}` : ''}`,
      },
    ];
    engines.push({ engine: e.label, date, rows: hasData ? rows : rows.map((r) => ({ ...r, hasData: false, detail: '—' })) });
  }

  onStep?.('起草建議事項…');
  const advice = await Promise.all(engines.map((e) => (e.rows.some((r) => r.hasData) ? draftAdvice(brand, e.engine, e.rows, apiKey).catch(() => []) : Promise.resolve([]))));
  engines.forEach((e, i) => e.rows.forEach((r, k) => (r.advice = r.hasData ? advice[i]?.[k] ?? '' : '')));

  return { brand, checkedAt: new Date().toISOString(), general, aboutBrand, engines, notes };
}
