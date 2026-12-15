import { hostnameOf, isSameSite } from './geo-brand-visibility';
import { askJson, parseJson, type RecommendVisibility } from './geo-recommend-visibility';
import type { MatchPage } from './geo-content-match';
import { extractPageFacts, fetchWithTimeout } from './geo-audit-crawler';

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
    for (const r of q.results) out.push({ idx: idx++, engine: r.engine, aboutBrand: !!q.aboutBrand, question: q.question, answer: r.answer, namedSelf: r.namedSelf, citations: r.citations });
  }
  return out;
}

// 官網上跟這則回答最相關的幾頁（看回答裡的兩字詞在頁面出現幾次），給 AI 對答案用
function relevantPages(answer: string, pages: MatchPage[], n = 3): MatchPage[] {
  const grams = new Set<string>();
  const t = answer.replace(/\s+/g, '');
  for (let i = 0; i < t.length - 1; i++) grams.add(t.slice(i, i + 2));
  return pages
    .map((p) => {
      const body = (p.title + p.text).replace(/\s+/g, '');
      let hit = 0;
      for (const g of grams) if (body.includes(g)) hit++;
      return { p, hit };
    })
    .sort((a, b) => b.hit - a.hit)
    .slice(0, n)
    .map((x) => x.p);
}

type Accuracy = { right: number; wrong: number; unknown: number; wrongs: string[] };

// 一則回答講到品牌的事，逐句對官網：對／錯／官網查不到
async function checkAccuracy(brand: string, a: Flat, pages: MatchPage[], fallback: string, apiKey: string): Promise<Accuracy> {
  // 這則回答自己引用的官網頁優先（品牌常有兩個網域：形象站＋購物站），再補最相關的
  const cited = new Set(a.citations.map((c) => c.url.split('#')[0]));
  const own = pages.filter((p) => cited.has(p.url));
  const site = pages.length
    ? [...own, ...relevantPages(a.answer, pages.filter((p) => !cited.has(p.url)), Math.max(1, 4 - own.length))]
        .slice(0, 5)
        .map((p) => `【${p.title || p.url}】${p.url}\n${p.text.slice(0, 2500)}`)
        .join('\n\n')
    : fallback;
  const prompt = `下面是 AI 回答網友問「${a.question}」的內容，和「${brand}」官網的內容。
把回答裡講到 ${brand} 的具體資訊一句一句挑出來（商品名、成分、規格、價格、功效說法、哪裡買、品牌背景…），每一句對官網判斷：
- right：官網有寫，而且一致
- wrong：官網明確寫了不一樣的內容（例如同一個商品的規格、價格、成分不同）。官網只是沒提到，不算 wrong，算 unknown
- unknown：官網沒寫到，沒辦法確認（網友心得、評價、別家網站的說法都算這類）
不要把一般常識或建議（「敏感肌要選溫和的」）算進來。

【AI 回答】
${a.answer.slice(0, 3000)}

【官網內容】
${site.slice(0, 8000)}

只回傳 JSON：{"claims":[{"text":"回答裡的那句（20 字內）","verdict":"right|wrong|unknown","why":"錯的話官網怎麼寫（20 字內）"}]}`;
  const r = parseJson<{ claims?: { text?: unknown; verdict?: unknown; why?: unknown }[] }>(await askJson(prompt, apiKey, 1200, 'openai/gpt-4.1').catch(() => ''));
  const acc: Accuracy = { right: 0, wrong: 0, unknown: 0, wrongs: [] };
  for (const c of r?.claims ?? []) {
    if (c.verdict === 'right') acc.right++;
    else if (c.verdict === 'wrong') {
      acc.wrong++;
      if (typeof c.text === 'string') acc.wrongs.push(`${c.text}${typeof c.why === 'string' && c.why ? `（官網：${c.why}）` : ''}`);
    } else if (c.verdict === 'unknown') acc.unknown++;
  }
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

async function fetchOwnPages(origin: string, answers: Flat[], domain: string, have: Set<string>): Promise<MatchPage[]> {
  const urls = [...new Set([origin + '/', ...answers.flatMap((a) => a.citations.filter((c) => c.isSelf || isSameSite(hostnameOf(c.url), domain)).map((c) => c.url.split('#')[0]))])].filter((u) => !have.has(u)).slice(0, 20);
  const got = await Promise.all(
    urls.map(async (u) => {
      try {
        const res = await fetchWithTimeout(u, 10000);
        if (!res.ok) return null;
        const f = extractPageFacts(await res.text(), u, 0, res.status, true, origin);
        return f.mainText ? { url: u, title: f.title, text: f.mainText } : null;
      } catch {
        return null;
      }
    }),
  );
  return got.filter((p): p is MatchPage => !!p);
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
  // 從檢測紀錄打開的報告沒有爬到的頁（只留 1 小時）：直接抓官網首頁＋問到品牌的回答引用的官網頁（免費，只是 HTTP）
  // 有爬到的頁也補抓：回答引用的官網頁常在另一個網域（Relove 的購物站 reloveshop.com.tw），爬蟲沒爬到
  if (brandAnswers.length) {
    const have = new Set(pages.map((p) => p.url));
    pages = [...pages, ...(await fetchOwnPages(origin, brandAnswers, domain, have))];
  }
  const accByIdx = new Map<number, Accuracy>();
  for (let i = 0; i < brandAnswers.length; i += 5) {
    const part = brandAnswers.slice(i, i + 5);
    const got = await Promise.all(part.map((a) => checkAccuracy(brand, a, pages, siteText, apiKey).catch(() => null)));
    part.forEach((a, k) => got[k] && accByIdx.set(a.idx, got[k]!));
  }
  if (!pages.length && brandAnswers.length) notes.push('官網頁面抓不到，品牌資訊沒辦法核對。');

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
          : right + wrong === 0
            ? `問到品牌的 ${own.length} 則回答，講的資訊官網都查不到（${unknown} 句）`
            : `${pct(right, right + wrong)}：對 ${right} 句、錯 ${wrong} 句、官網查不到 ${unknown} 句${wrongs.length ? `\n錯的：${wrongs.join('；')}` : ''}`,
      },
    ];
    engines.push({ engine: e.label, date, rows: hasData ? rows : rows.map((r) => ({ ...r, hasData: false, detail: '—' })) });
  }

  onStep?.('起草建議事項…');
  const advice = await Promise.all(engines.map((e) => (e.rows.some((r) => r.hasData) ? draftAdvice(brand, e.engine, e.rows, apiKey).catch(() => []) : Promise.resolve([]))));
  engines.forEach((e, i) => e.rows.forEach((r, k) => (r.advice = r.hasData ? advice[i]?.[k] ?? '' : '')));

  return { brand, checkedAt: new Date().toISOString(), general, aboutBrand, engines, notes };
}
