import { parse } from 'node-html-parser';
import { paidFetch } from './paid-fetch';
import { hostnameOf, isSameSite } from './geo-brand-visibility';
import { askJson, parseJson } from './geo-recommend-visibility';
import { isHomeUrl } from './seo-new-page';

// ── SEO 健檢：關鍵字排名＋為什麼排不上去 ─────────────────────
// 11-18 小積木：「目前 SEO 還是很陽春」——站內 23 項規則只告訴你有沒有做對，不告訴你在 Google 贏不贏得了。
// 照 GEO 的流程做一遍：使用者自己填 ≤3 個關鍵字 → Bright Data 用台灣 IP 查 Google 第一頁 →
// 你排第幾、前 10 名是誰 → 拿你最接近的那頁跟前 3 名比標題、段落、字數 → 寫出這頁具體要補什麼。
// 建議要像 GEO「未被推薦原因」一樣具體（「補一段導入流程：第一週做什麼…」），不要「優化關鍵字密度」這種空話。

export interface SerpItem {
  resolved?: boolean; // 真正的網址拿到了沒（沒拿到的不拿來比內容）
  rank: number;
  url: string;
  domain: string;
  title: string;
  isSelf: boolean;
  isPlatform: boolean; // 論壇、社群、接案平台、影音——排名表照列，但不拿來跟你的頁比
}

// 11-18「n8n 自動化 接案」前 3 名是 Tasker 案件列表、Reddit、Facebook 貼文，拿你的服務頁去跟討論串比，建議變成「加 Q&A 互動」這種廢話
const PLATFORM = /(^|\.)(reddit\.com|facebook\.com|threads\.(net|com)|instagram\.com|youtube\.com|ptt\.cc|dcard\.tw|mobile01\.com|tasker\.com\.tw|104\.com\.tw|518\.com\.tw|1111\.com\.tw|pro360\.com\.tw|linkedin\.com|medium\.com|vocus\.cc|wikipedia\.org|shopee\.tw|momoshop\.com\.tw|pchome\.com\.tw|google\.com(\.tw)?)$|^(Facebook|Threads|Instagram|YouTube|Reddit|LinkedIn)$/i;
export interface PageOutline {
  url: string;
  title: string;
  description: string;
  h1: string;
  headings: string[]; // H2／H3
  words: number; // 內文字數（中文一字算一）
}
export interface KeywordTodo {
  what: string; // 具體要寫／改什麼
  basis: string; // 依據：前幾名誰有
}
export interface KeywordRank {
  keyword: string;
  selfRank: number | null; // 第一頁沒有你＝null
  top: SerpItem[];
  selfPage: PageOutline | null; // 你最接近這個關鍵字的頁（有排名就是那頁，沒有就用 site: 查）
  rivals: PageOutline[]; // 前 3 名（不含你）
  verdict: string; // 一句話：為什麼排不上去／為什麼排得上
  todos: KeywordTodo[];
  titleSuggestion: string;
  direction?: Direction; // 12-11 起才有；舊報告沒有
  altKeywords?: string[]; // direction=switch：改查哪些字
  checkedAt: string;
}

// 12-11 小積木：「他抓到的網址本來就是社群，可能不一定我們錯」「（寫死門檻）會不會太侷限」
// 建議不再只有「改這頁」：AI 看完整個第一頁，選一個最值得做的方向
export type Direction = 'write' | 'fix' | 'community' | 'switch';

const GAP_MODEL = 'openai/gpt-4.1';

// Google 第 3 名之後的連結是 google.com.tw/goto?url=…（加密的轉址），網域要看 display_link（「https://ohya.co › Blog」），
// 社群貼文的 display_link 不是網址（「6 則留言 · 1 年前」），就用 source（「Facebook · 外包網」）
type Organic = { url: string; title: string; domain: string; resolved: boolean };
const isGoto = (u: string) => /^https?:\/\/www\.google\.[a-z.]+\/goto\?/.test(u);

// 轉址連結跟著 302 拿到真正的網址（不抓內容）
async function resolveGoto(u: string): Promise<string> {
  if (!isGoto(u)) return u;
  try {
    const res = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
    return res.headers.get('location') || u;
  } catch {
    return u;
  }
}

async function googleOrganic(q: string, page = 1): Promise<Organic[] | null> {
  const key = process.env.BRIGHTDATA_API_KEY;
  const zone = process.env.BRIGHTDATA_SERP_ZONE || 'serp_api1';
  if (!key) return null;
  const url = `https://www.google.com.tw/search?q=${encodeURIComponent(q)}&hl=zh-TW&gl=tw${page > 1 ? `&start=${(page - 1) * 10}` : ''}&brd_json=1`;
  for (let attempt = 0; attempt < 2; attempt++) {
    // Bright Data 失敗時會回 200＋「This query recently failed… try again after 15 seconds」，要等過才能重試
    if (attempt > 0) await new Promise((r) => setTimeout(r, 16_000));
    try {
      const res = await paidFetch('https://api.brightdata.com/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ zone, url, country: 'tw', format: 'raw' }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) continue;
      const text = await res.text();
      if (!text.trim()) continue;
      let j: { organic?: { link?: string; title?: string; source?: string; display_link?: string }[] };
      try {
        j = JSON.parse(text);
      } catch {
        continue;
      }
      if (!Array.isArray(j.organic)) continue;
      const rows = j.organic.filter((o) => o.link && o.title);
      const urls = await Promise.all(rows.map((o) => resolveGoto(o.link!)));
      return rows.map((o, i) => {
        const raw = urls[i].replace(/[?&]srsltid=[^&]+/, '');
        const shown = (o.display_link ?? '').match(/^https?:\/\/[^\s›]+/)?.[0];
        const resolved = !isGoto(raw);
        const domain = resolved ? hostnameOf(raw) : shown ? hostnameOf(shown) : (o.source ?? '').split('·')[0].trim();
        // 轉址解不開（帶 gsessionid 的會回 16 秒的等待頁，不是 302）：連結改指到那個網站首頁，也不拿來比內容
        const url = resolved ? raw : shown ? `https://${hostnameOf(shown)}` : raw;
        return { url, title: o.title!, domain, resolved };
      });
    } catch {
      // 再試一次
    }
  }
  return null;
}

// 第一頁沒有才往後找（客戶報告用）：before＝前面幾頁一共列了幾個。查失敗就停在那頁，pages 記真的查到第幾頁，不能說成「都沒有」
export async function findDeeper(q: string, origin: string, before: number, maxPage = 3): Promise<{ rank: number | null; pages: number }> {
  let seen = before;
  for (let page = 2; page <= maxPage; page++) {
    const rows = await googleOrganic(q, page);
    if (!rows) return { rank: null, pages: page - 1 };
    const i = rows.findIndex((o) => isSameSite(o.domain, hostnameOf(origin)));
    if (i >= 0) return { rank: seen + i + 1, pages: page };
    seen += rows.length;
  }
  return { rank: null, pages: maxPage };
}

async function outline(input: string): Promise<PageOutline | null> {
  let url = input;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36', 'Accept-Language': 'zh-TW,zh;q=0.9' },
      signal: AbortSignal.timeout(15_000),
      redirect: 'follow',
    });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('html')) return null;
    url = res.url || url;
    if (/(^|\.)google\.[a-z.]+$/.test(hostnameOf(url))) return null; // 跳到 Google 自己的等待頁＝沒拿到
    const root = parse(await res.text());
    root.querySelectorAll('script,style,noscript,nav,footer,header,svg').forEach((n) => n.remove());
    const t = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const body = t(root.querySelector('main')?.text || root.querySelector('body')?.text);
    const words = (body.match(/[一-鿿]/g)?.length ?? 0) + (body.match(/[A-Za-z0-9]+/g)?.length ?? 0);
    return {
      url,
      title: t(root.querySelector('title')?.text).slice(0, 120),
      description: t(root.querySelector('meta[name="description"]')?.getAttribute('content')).slice(0, 200),
      h1: t(root.querySelector('h1')?.text).slice(0, 100),
      headings: root
        .querySelectorAll('h2,h3')
        .map((h) => t(h.text).slice(0, 60))
        .filter(Boolean)
        .slice(0, 25),
      words,
    };
  } catch {
    return null;
  }
}

// 品牌名：首頁標題用「｜」「|」「-」切開，取不是服務清單（沒有「・、，」）的最短那段
// （「Q kangber AI 工作室｜n8n 自動化・AI 導入・系統開發」→ Q kangber AI 工作室；11-18 取最後一段取到服務清單）
export async function guessBrand(origin: string): Promise<string> {
  const home = await outline(origin);
  const parts = (home?.title ?? '').split(/[｜|]|\s[—–-]\s/).map((x) => x.trim()).filter(Boolean);
  const named = parts.filter((p) => !/[・、，,]/.test(p)).sort((a, b) => a.length - b.length);
  return named[0] || parts[0] || hostnameOf(origin);
}

export const MAX_KEYWORDS = 3;

// 候選關鍵字：11-18 小積木：「我的客戶是小白，哪有關鍵字的概念」——不能叫人自己填。
// 讀首頁和服務頁，列出「想買這個網站賣的東西的客人」會打進 Google 的字，每個附一句白話說明，給人勾。
export interface KeywordCandidate {
  keyword: string;
  who: string; // 誰會這樣搜，白話一句
}

export async function suggestKeywords(origin: string, apiKey: string): Promise<KeywordCandidate[]> {
  const home = await outline(origin);
  if (!home) return [];
  const prompt = `下面是一個台灣網站的首頁。請列 8 個「想買這個網站賣的東西或服務的客人」會打進 Google 的搜尋字。

標題：${home.title}
說明：${home.description}
H1：${home.h1}
段落標題：${home.headings.join('／')}

規則：
- 要是客人（買方）會搜的字，不是同業、求職者、想接案的人會搜的（例如接案工作室不要「n8n 接案」，那是找案子的人在搜）。
- 2～12 字，像真人打的（「n8n 自動化 外包」「台中 原木桌板」「私密處清潔 推薦」），不要整句話，不要品牌名。
- 平均分到這個網站的各項服務或商品，不要全擠在同一項。
- 有「推薦」「價格」「怎麼選」這類找廠商的字優先。
- who：誰會這樣搜，白話 20 字內，例如「想把訂單整理交給系統的電商老闆」。

只回傳 JSON：{"keywords":[{"keyword":"…","who":"…"}]}`;
  try {
    const p = parseJson<{ keywords?: { keyword?: string; who?: string }[] }>(await askJson(prompt, apiKey, 600));
    return (p?.keywords ?? [])
      .filter((k) => k?.keyword?.trim())
      .map((k) => ({ keyword: k.keyword!.trim().slice(0, 40), who: (k.who ?? '').trim().slice(0, 40) }))
      .slice(0, 8);
  } catch {
    return [];
  }
}

const brief = (p: PageOutline) =>
  `標題：${p.title}\n說明：${p.description || '（沒有）'}\nH1：${p.h1 || '（沒有）'}\n段落標題：${p.headings.length ? p.headings.join('／') : '（沒有）'}\n內文約 ${p.words} 字`;

interface DirectionInput {
  keyword: string;
  brandName: string;
  top: SerpItem[];
  selfPage: PageOutline;
  read: { p: PageOutline; rank: number }[];
  selfRank: number | null;
}
type Advice = Pick<KeywordRank, 'verdict' | 'todos' | 'titleSuggestion' | 'direction' | 'altKeywords'>;

async function adviseDirection(d: DirectionInput, apiKey: string): Promise<Advice> {
  const home = isHomeUrl(d.selfPage.url);
  const prompt = `「${d.brandName}」想知道關鍵字「${d.keyword}」在台灣 Google 該怎麼做。${d.selfRank ? `現在排第 ${d.selfRank} 名。` : '現在不在第一頁。'}

【Google 第一頁】
${d.top.map((t) => `${t.rank}. ${t.domain}${t.isPlatform ? '（討論區／平台）' : ''}｜${t.title}${t.isSelf ? '（就是你）' : ''}`).join('\n')}

【讀到內容的同業頁】${d.read.length ? '' : '（都沒讀到，只有上面的標題）'}
${d.read.map((x) => `第 ${x.rank} 名\n${brief(x.p)}`).join('\n\n')}

【${d.brandName} 最接近的頁】${d.selfPage.url}${home ? '（這是首頁，代表網站沒有專門講這個的頁）' : ''}
${brief(d.selfPage)}

先從第一頁的標題判斷：搜這個字的人想要什麼？會不會是這家的客人？第一頁排得上的是哪種網頁？再選一個最值得做的方向：
- write：另外寫一篇新文章。一般網站排得上、搜的人也可能是客人，而網站沒有對應的頁。
- fix：改現有那一頁。那一頁本來就在講這個主題。${home && !d.selfRank ? '（最接近的是首頁，不能選這個）' : ''}
- community：去討論區分享經驗。第一頁主要是討論文，搜的人想看真人經驗，而且可能是客人。
- switch：換一個字。搜這個字的人多半不是這家的客人（例如想自學、想找工作），或這個字的第一頁排不進去也沒有用。

只回傳 JSON：
{"searcher":"搜的人是誰、想要什麼（30 字內）","direction":"write|fix|community|switch","verdict":"一句話講為什麼選這個方向，40 字內。沒上榜不一定是網站的錯，第一頁本來就是討論區在排的，就直說","titleSuggestion":"write／fix：文章或網頁的標題，28 字內，有關鍵字，不放品牌名；community：分享文的題目；switch：空字串","altKeywords":["switch 才填：2～3 個這家的客人真的會搜、正在找廠商或要買的字，每個 12 字內，不放品牌名"],"todos":[{"what":"具體要寫哪一段、寫什麼","ranks":[1,2]}]}

todos 最多 4 點，switch 給空陣列。
ranks：這一點是看到第幾名的標題或段落才寫的。只有上面真的看得到的才能填，沒有就給空陣列；不要寫「前幾名都有」這種沒看到的話。
community 的 todos 寫分享什麼真實經驗，要表明自己是業者，不能假裝網友。
要寫的內容必須是這家本來就做得到的。看的人是不懂網路行銷的老闆：不用 SEO 術語，用台灣人平常講話的方式寫，句子短。`;
  const none: Advice = { verdict: '', todos: [], titleSuggestion: '' };
  try {
    const p = parseJson<{ direction?: string; verdict?: string; titleSuggestion?: string; altKeywords?: unknown[]; todos?: { what?: string; ranks?: unknown[] }[] }>(await askJson(prompt, apiKey, 900, GAP_MODEL));
    const direction = (['write', 'fix', 'community', 'switch'] as const).find((x) => x === p?.direction);
    if (!p || !direction) return none;
    return {
      direction,
      verdict: (p.verdict ?? '').trim(),
      titleSuggestion: direction === 'switch' ? '' : (p.titleSuggestion ?? '').trim(),
      altKeywords: direction === 'switch' ? (p.altKeywords ?? []).filter((k): k is string => typeof k === 'string' && !!k.trim()).map((k) => k.trim()).slice(0, 3) : undefined,
      // 依據由程式寫：只留第一頁真的有的名次，不讓 AI 自己寫「前幾名都有」
      todos: (p.todos ?? [])
        .filter((t) => t?.what?.trim())
        .slice(0, 4)
        .map((t) => {
          const ranks = [...new Set((t.ranks ?? []).filter((n): n is number => typeof n === 'number' && d.top.some((x) => x.rank === n && !x.isSelf)))].sort((a, b) => a - b);
          return { what: t.what!.trim(), basis: ranks.length ? `參考第 ${ranks.join('、')} 名` : '' };
        }),
    };
  } catch {
    return none; // 沒有建議，排名照樣給
  }
}

export async function checkKeyword(keyword: string, origin: string, brandName: string, apiKey: string, opts: { page?: string; rule?: string; rankOnly?: boolean } = {}): Promise<KeywordRank | null> {
  const self = hostnameOf(origin);
  const organic = await googleOrganic(keyword);
  if (!organic) return null;
  const top: SerpItem[] = organic.slice(0, 10).map((o, i) => ({
    rank: i + 1,
    url: o.url,
    domain: o.domain,
    title: o.title,
    isSelf: isSameSite(o.domain, self),
    isPlatform: PLATFORM.test(o.domain),
    resolved: o.resolved,
  }));
  const mine = top.find((t) => t.isSelf);
  // 私人帳號只看名次，建議上鎖（lib/report-lock.ts）：不讀頁面、不問 AI
  if (opts.rankOnly) return { keyword, selfRank: mine?.rank ?? null, top, selfPage: null, rivals: [], verdict: '', todos: [], titleSuggestion: '', checkedAt: new Date().toISOString() };
  // 你最接近的那頁：有排名就是那頁；沒有就在你網站裡搜這個關鍵字，取第一筆；再沒有就首頁
  // opts.page：呼叫的人已經知道由哪頁負責，就不用再猜
  // 排上的是首頁：首頁本來就不會寫「黑巧克力怎麼挑」，拿首頁跟前幾名比會叫人在首頁塞教學（12-02 妮娜巧克力）。
  // 呼叫的人有指定負責頁就比那頁——排上首頁不代表該改首頁
  let selfUrl = (mine && opts.page && isHomeUrl(mine.url) ? opts.page : mine?.url) ?? opts.page;
  if (!selfUrl) {
    const site = await googleOrganic(`site:${self} ${keyword}`);
    selfUrl = site?.find((o) => o.resolved && isSameSite(o.domain, self))?.url ?? origin;
  }
  // 比較對象：排在前面的同業網站（不含你、不含平台）
  const free = !opts.page && !opts.rule; // SEO 報告；作戰清單有自己指定的頁和規則，照舊
  const rivalItems = top.filter((t) => !t.isSelf && !t.isPlatform && t.resolved !== false).slice(0, free ? 6 : 3); // 有些網站讀不到，多讀幾個備著
  const [selfPage, ...rivalPages] = await Promise.all([outline(selfUrl), ...rivalItems.map((r) => outline(r.url))]);
  // 抓不到內容的跳過；名次跟著頁面走（不然少一頁之後「第幾名」會對錯）
  const pairs = rivalPages.map((p, i) => ({ p, rank: rivalItems[i].rank })).filter((x): x is { p: PageOutline; rank: number } => !!x.p).slice(0, 3);
  const rivals = pairs.map((x) => x.p);

  if (free && selfPage) {
    const a = await adviseDirection({ keyword, brandName, top, selfPage, read: pairs, selfRank: mine?.rank ?? null }, apiKey);
    return { keyword, selfRank: mine?.rank ?? null, top, selfPage, rivals, ...a, checkedAt: new Date().toISOString() };
  }

  let verdict = '';
  let todos: KeywordTodo[] = [];
  let titleSuggestion = '';
  if (selfPage && rivals.length > 0) {
    const prompt = `關鍵字「${keyword}」在台灣 Google 搜尋，${mine ? `「${brandName}」排第 ${mine.rank} 名` : `「${brandName}」不在第一頁`}。
下面是「${brandName}」最接近這個關鍵字的頁，跟排在前面的 ${rivals.length} 個同業網站（論壇、社群、接案平台已排除）。

【${brandName}】${selfPage.url}
${brief(selfPage)}

${pairs.map((x) => `【第 ${x.rank} 名】${x.p.url}\n${brief(x.p)}`).join('\n\n')}

請比較後寫：
- verdict：一句話講為什麼${mine ? '還沒排到更前面' : '排不上第一頁'}，40 字內，講具體差在哪（例如「前 3 名都是整理 10 家以上的比較文，你這頁只介紹自己的服務」）。
- todos：這頁具體要補或改什麼，最多 5 點。每點 what 寫要加哪一段、寫什麼內容（例如「加一段『n8n 跟 Make 差在哪』，用表格比價格、彈性、適合誰」），basis 寫依據（例如「第 1、2 名都有這段」）。不要寫「優化關鍵字密度」「提升內容品質」這種空話；要加的內容必須是這個網站本來就做得到的。${opts.rule ? `\n- ${opts.rule}` : ''}
- titleSuggestion：這頁建議的新標題，28 字內，要有關鍵字，不要放品牌名（品牌名我們自己加）。

看的人是不懂網路行銷的老闆：不要用 SEO 術語（H1、H2、meta、標題標籤、關鍵字密度、反向連結、內部連結、權重、SERP），用一般人聽得懂的話（「段落標題」「網頁標題」「別的網站連到你」）。
用台灣人平常講話的方式寫。只回傳 JSON：{"verdict":"…","todos":[{"what":"…","basis":"…"}],"titleSuggestion":"…"}`;
    try {
      const p = parseJson<{ verdict?: string; todos?: { what?: string; basis?: string }[]; titleSuggestion?: string }>(await askJson(prompt, apiKey, 900, GAP_MODEL));
      verdict = (p?.verdict ?? '').trim();
      todos = (p?.todos ?? []).filter((t) => t?.what?.trim()).slice(0, 5).map((t) => ({ what: t.what!.trim(), basis: (t.basis ?? '').trim() }));
      titleSuggestion = (p?.titleSuggestion ?? '').trim();
    } catch {
      // 比對失敗只少建議，排名照樣給
    }
  } else if (selfPage) {
    // 12-03 小積木：「真的都沒有推薦」——前面都是討論區、平台時原本不給建議。
    // 改成看第一頁的標題（網友在問什麼、平台在賣什麼），講你這頁要補什麼才接得住這些人
    const prompt = `關鍵字「${keyword}」在台灣 Google 搜尋，「${brandName}」${mine ? `排第 ${mine.rank} 名` : '不在第一頁'}。第一頁大多是討論區、社群或購物平台，沒有同業網站：
${top.map((t) => `${t.rank}. ${t.domain}｜${t.title}`).join('\n')}

【${brandName}】最接近這個關鍵字的頁 ${selfPage.url}
${brief(selfPage)}

從第一頁的標題看搜這個字的人想知道什麼，寫：
- verdict：一句話，40 字內，講搜這個字的人在找什麼、你這頁缺什麼（例如「搜的人想看真實使用心得和比較，你這頁只有商品介紹」）。
- todos：這頁具體要補什麼，最多 5 點。what 寫要加哪一段、寫什麼；basis 寫依據（例如「第 1、3 名的 Dcard 文都在問材質安不安全」）。要加的內容必須是這個網站做得到的；不要叫人去論壇發文。${opts.rule ? `\n- ${opts.rule}` : ''}
- titleSuggestion：這頁建議的新標題，28 字內，要有關鍵字，不放品牌名。

看的人是不懂網路行銷的老闆：不要用 SEO 術語，用台灣人平常講話的方式寫。只回傳 JSON：{"verdict":"…","todos":[{"what":"…","basis":"…"}],"titleSuggestion":"…"}`;
    try {
      const p = parseJson<{ verdict?: string; todos?: { what?: string; basis?: string }[]; titleSuggestion?: string }>(await askJson(prompt, apiKey, 900, GAP_MODEL));
      verdict = (p?.verdict ?? '').trim();
      todos = (p?.todos ?? []).filter((t) => t?.what?.trim()).slice(0, 5).map((t) => ({ what: t.what!.trim(), basis: (t.basis ?? '').trim() }));
      titleSuggestion = (p?.titleSuggestion ?? '').trim();
    } catch {
      // 同上
    }
  }
  return { keyword, selfRank: mine?.rank ?? null, top, selfPage, rivals, verdict, todos, titleSuggestion, checkedAt: new Date().toISOString() };
}
