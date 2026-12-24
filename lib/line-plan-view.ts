import { pageName, type AskedRow, type LinePlan } from './line-plan-types';
import type { RealQuestionSource } from './geo-real-questions';
import { mentionsBrand, selfForms } from './brand-forms';

// 你自己的叫法（跟報告標黃底同一套），判斷標題有沒有提到你
export const planSelfForms = (plan: Pick<LinePlan, 'brand' | 'keywords' | 'analysis'>): string[] => [...new Set([plan.brand, ...selfForms(plan.brand, plan.keywords[0]?.page ?? '', plan.analysis?.aliases)])];

// 作戰清單畫面、下載的 HTML、Excel 共用的整理規則（不叫 AI、不花錢）。

// ── 網友在問什麼 ─────────────────────────────
// 分類看標題用字（跟報告「網友相關問題」同一套）
export const FORUM_KINDS = [
  { id: 'price', label: '在意價格', test: /價|多少錢|費用|預算|便宜|划算|收費/, color: '#8a5a12' },
  { id: 'recommend', label: '想找推薦', test: /推薦|介紹|哪家|哪間|哪一家|有誰/, color: '#1f7a4d' },
  { id: 'experience', label: '想聽別人的經驗', test: /覺得|心得|評價|好用|好嗎|大家|經驗|有人/, color: '#2a78d6' },
  { id: 'howto', label: '想知道怎麼做', test: /怎麼|怎樣|如何|哪些|什麼|方法|教學|軟體/, color: '#6550d2' },
  { id: 'other', label: '其他疑問', test: null, color: '#5f6a80' },
] as const;
export type ForumKindId = (typeof FORUM_KINDS)[number]['id'];

// 「[請益] 電商訂單管理系統」「#發問Line有電話客服嗎？」→ 去掉版上的分類標記
export const cleanForumTitle = (title: string) => title.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/^\s*(?:\[[^\]]*\]|【[^】]*】|#\S{2}(?=\S))\s*/, '').trim() || title;
export const forumKind = (title: string) => FORUM_KINDS.find((k) => k.test?.test(cleanForumTitle(title))) ?? FORUM_KINDS[FORUM_KINDS.length - 1];

export interface PlanForumPost extends RealQuestionSource {
  line: string; // 哪條產品線（看標題含哪條線的字）；對不到的是空字串
}

// 網友發問：作戰清單跑的時候照產品線搜到的，加上報告「網友相關問題」那份
export function planForum(plan: LinePlan, reportForum: RealQuestionSource[] = []): PlanForumPost[] {
  const lines = [...new Set(plan.keywords.map((k) => k.line))].map((line) => ({
    line,
    words: [...new Set(plan.keywords.filter((k) => k.line === line).flatMap((k) => [k.keyword, ...k.words]))].filter((w) => w.length >= 2),
  }));
  // 好幾條線都有的字（「巧克力」）不拿來比：12-02 妮娜那份會撈到「乳清巧克力口味」「巧克力胎」
  const count = new Map<string, number>();
  for (const l of lines) for (const w of l.words) count.set(w, (count.get(w) ?? 0) + 1);
  for (const l of lines) l.words = l.words.filter((w) => count.get(w) === 1);
  const lineOf = (title: string) => lines.find((l) => l.words.some((w) => title.includes(w)))?.line;
  const out = new Map<string, PlanForumPost>(); // 同一個標題只留一則（同一篇在不同看板）
  for (const f of plan.forum) if (!out.has(f.title)) out.set(f.title, { site: f.site, title: f.title, link: f.link, line: lineOf(f.title) ?? lineOf(f.question) ?? '' });
  // 12-02 小積木嫌只有十幾則：報告「網友相關問題」那份全部列（本來就是搜這個品牌的品類搜到的），對得到產品線的標上線名
  for (const f of reportForum) if (!out.has(f.title)) out.set(f.title, { ...f, line: lineOf(f.title) ?? '' });
  return [...out.values()];
}

export const FORUM_SITES: Record<string, { logo: string; color: string; small?: string }> = {
  Dcard: { logo: 'dcard', color: '#0b6a94' },
  PTT: { logo: 'ptt', color: '#303c54' },
  Threads: { logo: 'threads', color: '#111111' },
  Mobile01: { logo: 'mobile01', color: '#1f9a55' },
  FB: { logo: 'fb', color: '#0866ff' },
  BabyHome: { logo: 'babyhome', color: '#d9669b', small: '#ea80af' },
};

// ── 跟對手網站比 ─────────────────────────────
// 11-30 小積木看表格、看兩句摘要都說看不懂 → 每條寫成「誰的網站有什麼、你沒有」，對手名字連到他那頁當例子，
// 不放比例數字。比例差不到兩成、對手讀到不滿 3 頁的不算；讀不到的網站不提；問答標記是技術項不放。
const NONE = new Set(['讀不到', '選單沒看到']);
const SAY: Record<string, [string, string]> = {
  '教學／指南入口': ['的選單有「{x}」，客人點得到教學文章；你的選單沒有', '你的選單有教學文章入口，對手沒有'],
  段落小標: ['的商品頁會分小標題（像「適合誰」「怎麼用」），你的商品頁大多沒有', '你的商品頁有分小標題，對手大多沒有'],
  常見問題: ['的商品頁有常見問題，你的大多沒有', '你的商品頁有常見問題，對手大多沒有'],
  '怎麼選／比較': ['有教客人怎麼挑、怎麼比較款式，你沒有', '你有教客人怎麼挑，對手大多沒有'],
  '成分／規格說明': ['的商品頁有寫成分和規格，你的大多沒有', '你的商品頁有寫成分和規格，對手大多沒有'],
  實測或第三方檢驗: ['有放實測或檢驗報告，你的大多沒有', '你有放實測或檢驗報告，對手大多沒有'],
  評價資料: ['的商品頁有客人評價，你的大多沒有', '你的商品頁有客人評價，對手大多沒有'],
};
const ratio = (t: string) => {
  const m = t.match(/^(\d+)\/(\d+) 頁有$/);
  return m ? { a: +m[1], b: +m[2], r: +m[1] / +m[2] } : null;
};
export type RivalWho = { name: string; url: string; text: string };
export function rivalSentences(plan: LinePlan): { gaps: { item: string; who: RivalWho[]; say: string }[]; strong: string[]; strongItems: string[] } {
  const gaps: { item: string; who: RivalWho[]; say: string }[] = [];
  const strong: string[] = [];
  const strongItems: string[] = [];
  for (const row of plan.rivals) {
    const say = SAY[row.item];
    if (!say) continue;
    const cells: RivalWho[] = row.cells.map((c, i) => ({ name: plan.rivalSites[i]?.name ?? '', url: c.url, text: c.text })).filter((c) => c.text !== '讀不到');
    if (!cells.length || row.self === '讀不到') continue;
    const mine = ratio(row.self);
    if (!mine) {
      const has = cells.filter((c) => !NONE.has(c.text));
      if (NONE.has(row.self) && has.length) gaps.push({ item: row.item, who: has, say: say[0].replace('{x}', has[0].text.split(/[／、]/).slice(0, 3).join('、')) });
      else if (!NONE.has(row.self) && !has.length) {
        strong.push(say[1]);
        strongItems.push(row.item);
      }
      continue;
    }
    const nums = cells.map((c) => ({ ...c, v: ratio(c.text) })).filter((c) => c.v && c.v.b >= 3);
    const higher = nums.filter((c) => c.v!.r - mine.r >= 0.2);
    if (higher.length && higher.length * 2 >= nums.length) gaps.push({ item: row.item, who: higher, say: say[0] });
    else if (mine.a > 0 && nums.length && nums.every((c) => mine.r - c.v!.r >= 0.2)) {
      strong.push(say[1]);
      strongItems.push(row.item);
    }
  }
  return { gaps, strong, strongItems };
}

// ── 跟對手網站比：表格版（12-09 小積木：句子版看不懂、對手不只一家）───────
// 列＝客人買之前想看的內容（白話），欄＝你＋每一家讀得到的對手。報告頁和下載的 HTML 共用
export const RIVAL_CHECK_LABEL: Record<string, string> = {
  '教學／指南入口': '選單有教學、知識文章',
  段落小標: '商品頁分段寫（適合誰、怎麼用）',
  常見問題: '商品頁有常見問題',
  '怎麼選／比較': '有教客人怎麼挑、怎麼比',
  '成分／規格說明': '商品頁寫了成分、規格',
  實測或第三方檢驗: '有放實測或檢驗報告',
  評價資料: '商品頁有客人評價',
};
export type RivalMark = 'yes' | 'some' | 'no' | 'na';
export const RIVAL_MARK_TEXT: Record<RivalMark, string> = { yes: '✓', some: '△', no: '✗', na: '—' };
export const RIVAL_LEGEND = '✓ 大部分頁面有　△ 少數頁面有　✗ 沒有';
const rivalMark = (t: string): RivalMark => {
  if (t === '讀不到') return 'na';
  if (t === '選單沒看到') return 'no';
  const m = t.match(/^(\d+)\/(\d+)/);
  if (!m) return 'yes'; // 選單項目名
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 ? 'no' : a * 2 >= b ? 'yes' : 'some';
};
export function rivalMatrix(plan: LinePlan) {
  const rows = plan.rivals.filter((r) => RIVAL_CHECK_LABEL[r.item]);
  const cols = plan.rivalSites.map((r, i) => ({ name: r.name, url: r.url, i })).filter((c) => rows.some((row) => row.cells[c.i] && row.cells[c.i].text !== '讀不到'));
  const unread = plan.rivalSites.filter((r) => !cols.some((c) => c.name === r.name)).map((r) => r.name);
  return {
    selfUrl: rows[0]?.selfUrl || plan.keywords[0]?.page || '',
    cols,
    unread,
    rows: rows.map((r) => ({ label: RIVAL_CHECK_LABEL[r.item], self: { mark: rivalMark(r.self), text: r.self }, cells: cols.map((c) => ({ mark: rivalMark(r.cells[c.i]?.text ?? '讀不到'), text: r.cells[c.i]?.text ?? '' })) })),
  };
}

// ── 其他 ─────────────────────────────
export const pagePath = (u: string) => {
  try {
    const p = decodeURIComponent(new URL(u).pathname).replace(/\/+$/, '');
    return p ? p.split('/').pop()! : '首頁';
  } catch {
    return u;
  }
};
// 12-09 小積木：「查詢失敗」客戶看了像壞掉 → 改「這次沒查到」
// 12-09 再改：「這次沒查到」會被讀成「查了沒有你」→ 我們沒拿到資料一律「無資料」（表格下加說明）；Google 真的沒給 AI 摘要另外寫
// 同一頁的不同寫法（結尾斜線、/zh-TW 語系前綴）當同一頁，不要拆成兩張卡
export const samePage = (u: string) => u.replace(/\/+$/, '').replace(/^(https?:\/\/[^/]+)\/(zh-tw|zh-hant|zh-hk|zh-cn|zh|en|en-us)(?=\/|$)/i, '$1');
// 頁名：拿掉後面的品牌名（「水解乳清蛋白 ALL IN 乳清」→「水解乳清蛋白」）
export const cleanPageName = (title: string, url: string, brand: string) => {
  const n = pageName({ title, url });
  const i = brand ? n.toLowerCase().indexOf(brand.toLowerCase()) : -1;
  return i > 0 ? n.slice(0, i).replace(/[\s\-–—:：]+$/, '') : n;
};
// 12-09 小積木：「營養補給品的頁」很怪 → 看網址說是哪種頁（產品頁、分類頁、文章、常見問題頁）
export const pageKind = (u: string) => {
  let path = '';
  try {
    path = decodeURIComponent(new URL(u).pathname).toLowerCase();
  } catch {}
  if (/\/(faq|qa)(\/|$)|常見問題/.test(path)) return '常見問題頁';
  if (/\/products?\//.test(path)) return '產品頁';
  if (/\/(collections?|categor(y|ies)|catalog|shop)\b/.test(path)) return '分類頁';
  if (/\/(blogs?|posts?|articles?|news|column)\b/.test(path)) return '文章';
  return '頁面';
};
// 讀不到標題的頁：產品線＋頁種（營養補給品分類頁）；同名的再補負責的關鍵字分開（植物蛋白分類頁（大豆蛋白））
export const fallbackPageName = (url: string, t?: { keyword: string; line: string }) =>
  t && t.line && t.line !== '全部' ? `${t.line}${pageKind(url)}` : pagePath(url);
export function uniqueLabels<T extends { keyword: string }>(groups: [string, T[]][], label: (url: string, ts: T[]) => string): Map<string, string> {
  const raw = groups.map(([url, ts]) => [url, label(url, ts), ts[0]?.keyword ?? ''] as const);
  const n = new Map<string, number>();
  for (const [, l] of raw) n.set(l, (n.get(l) ?? 0) + 1);
  return new Map(raw.map(([url, l, kw]) => [url, (n.get(l) ?? 0) > 1 && kw && kw !== '—' ? `${l}（${kw}）` : l]));
}
export const rankText = (r: number | null | 'failed') => (r === 'failed' ? '無資料' : r === null ? '第一頁沒有' : `第 ${r} 名`);
export const AI_TEXT = { named: '✓ 有推', not: '✗ 沒推', failed: '無資料', absent: '沒出 AI 摘要' } as const;
export const NO_DATA_NOTE = '無資料：這次系統沒取得結果，不代表沒有你。沒出 AI 摘要：Google 這次搜尋沒有顯示 AI 摘要。';

// ── 網友在問什麼 → 建議（12-02 小積木：這塊要有自己的建議）──────────
// 全用規則：看標題用字分類、數則數、找最常出現的詞，不叫 AI。每條附幾則原文當例子。
export interface ForumAdvice {
  title: string;
  why: string;
  examples: PlanForumPost[];
}
const STOP = /^(請問|請益|問題|討論|大家|什麼|甚麼|推薦|有沒|沒有|可以|一下|有人|嗎|呢|吧|好嗎|怎麼|如何|哪裡|哪家|今年|一個|這個|那個|你們|我們|自己|分享|看板|精華|第二|第三)$/;
const cjk = (t: string) => (cleanForumTitle(t).match(/[一-鿿]+/g) ?? []).join(' ');
// 最常出現的詞：3～6 個中文字優先（沒有才用 2 個字），至少出現在 4 則標題；短詞被長詞蓋掉就不列（「交換」被「交換禮物」蓋掉）
export function forumTopics(forum: PlanForumPost[], skip: string[] = []): { word: string; posts: PlanForumPost[] }[] {
  const count = new Map<string, Set<number>>();
  forum.forEach((f, i) => {
    const t = cjk(f.title);
    for (let n = 2; n <= 6; n++)
      for (let k = 0; k + n <= t.length; k++) {
        const w = t.slice(k, k + n);
        if (/\s/.test(w) || STOP.test(w) || skip.some((s) => s.includes(w))) continue;
        (count.get(w) ?? count.set(w, new Set()).get(w)!).add(i);
      }
  });
  const list = [...count.entries()].map(([word, ids]) => ({ word, n: ids.size, ids })).filter((x) => x.n >= 4);
  const kept = list.filter((x) => !list.some((y) => y.word !== x.word && y.word.includes(x.word) && y.n >= x.n * 0.7));
  // 兩個字的詞太籠統（「禮物」「聖誕」），有 3 個字以上的就先用
  const long = kept.filter((x) => x.word.length >= 3);
  return (long.length ? long : kept)
    .sort((a, b) => b.n - a.n || b.word.length - a.word.length)
    .slice(0, 3)
    .map((x) => ({ word: x.word, posts: [...x.ids].map((i) => forum[i]) }));
}

export function forumAdvice(forum: PlanForumPost[], brand: string, lines: string[], self: string[]): ForumAdvice[] {
  if (forum.length < 3) return [];
  const out: ForumAdvice[] = [];
  const byKind = (id: ForumKindId) => forum.filter((f) => forumKind(f.title).id === id);
  const lineHit = forum.filter((f) => f.line);

  // 1. 網友最常聊的話題 → 寫成文章或專區
  const topics = forumTopics(forum, [brand, ...lines.flatMap((l) => [l])]);
  if (topics.length)
    out.push({
      title: `網友最常問「${topics.map((t) => t.word).join('」「')}」，寫成文章或專區回答`,
      why: `${topics.map((t) => `「${t.word}」${t.posts.length} 則`).join('、')}。把這些問題的答案寫進文章或商品專區，連到對應商品頁；AI 和 Google 都會拿這種頁來回答。`,
      examples: [...topics.map((t) => t.posts.find((p) => !topics.some((o) => o !== t && o.posts.includes(p))) ?? t.posts[0]), ...topics.flatMap((t) => t.posts)].filter((f, k, all) => all.indexOf(f) === k),
    });

  // 2. 想找推薦：網友正在問買哪家
  const rec = byKind('recommend');
  if (rec.length >= 3)
    out.push({
      title: `${rec.length} 則在問「推薦哪家」，讓真的買過的客人在這類討論出現`,
      why: '這些討論串會被 AI 讀到。做試用、請買過的客人分享心得；品牌帳號回覆要標明身分，不要用假帳號。',
      examples: rec,
    });

  // 3. 想知道怎麼做／怎麼挑 → 常見問題
  const how = byKind('howto');
  if (how.length >= 3)
    out.push({
      title: `${how.length} 則在問「怎麼挑、送什麼」，整理成常見問題`,
      why: '把這些問題原樣當成常見問題的題目，答案放在商品頁或文章裡。',
      examples: how,
    });

  // 4. 在意價格
  const price = byKind('price');
  if (price.length >= 2)
    out.push({
      title: `${price.length} 則在問價格、預算，商品頁把價位帶講清楚`,
      why: '例如「500 元內」「1000 元左右」這種預算，商品頁或專區直接分價位列，網友和 AI 都比較好引用。',
      examples: price,
    });

  // 5. 跟產品線直接有關的討論
  if (lineHit.length)
    out.push({
      title: `${lineHit.length} 則直接在講${[...new Set(lineHit.map((f) => f.line))].slice(0, 3).join('、')}，先顧這幾串`,
      why: `這些跟你的產品線最相關，${forum.some((f) => mentionsBrand(f.title, self)) ? '' : `目前都沒提到 ${brand}。`}優先看這幾串在問什麼、別家怎麼被推薦。`,
      examples: lineHit,
    });

  // 6. 先經營哪個平台
  const sites = [...new Set(forum.map((f) => f.site))].map((s) => ({ s, n: forum.filter((f) => f.site === s).length })).sort((a, b) => b.n - a.n);
  if (sites.length >= 2 && sites[0].n >= forum.length * 0.25)
    out.push({
      title: `討論最多在 ${sites[0].s}（${sites[0].n} 則），先從這裡開始`,
      why: `${sites.slice(0, 3).map((x) => `${x.s} ${x.n} 則`).join('、')}。人力有限時先顧討論最多的平台。`,
      examples: forum.filter((f) => f.site === sites[0].s),
    });
  // 同一則不要在好幾條建議裡重複當例子
  const used = new Set<string>();
  return out.map((a) => {
    // 第一條（熱門話題）每個詞各挑一則，其他條挑 3 則
    const fresh = a.examples.filter((f) => !used.has(f.link)).slice(0, 3);
    fresh.forEach((f) => used.add(f.link));
    return { ...a, examples: fresh };
  });
}

// 12-03 小積木：「Google 前面是誰」只列網域，看起來像在跟 manus、microsoft 比 → 改列標題＋連結，點了看原文；前 3 名直接列，其他收在「前 10 名」
export type TopHit = { rank: number; domain: string; url: string; title: string; isSelf: boolean; isPlatform: boolean };
// 12-09 小積木：一堆「沒抓到標題」、點了連到錯的地方 → 沒標題就用網站名稱叫它（例：momoshop.com.tw 的頁面）
export const topTitle = (t: TopHit) => {
  if (!t.title || /^https?:\/\//.test(t.title)) return `${t.domain.replace(/^(www|m)\./, '')} 的頁面`;
  const x = (t.title || '').replace(/\s*[|｜–—-]\s*[^|｜–—-]{1,30}$/, '').trim() || t.title || t.domain;
  return x.length > 34 ? `${x.slice(0, 33)}…` : x;
};
// Google 轉址解不開時 url 只剩網站首頁（seo-keyword-rank），點了會落在首頁找不到那篇
// → 改連 Google 搜那篇的標題＋網站，第一筆就是原文
export const topHref = (t: TopHit) => {
  try {
    const u = new URL(t.url);
    const rootOnly = u.pathname.replace(/\/+$/, '') === '' && !u.search;
    const hasTitle = t.title && !/^https?:\/\//.test(t.title);
    if (rootOnly && !t.isSelf && hasTitle) return `https://www.google.com/search?q=${encodeURIComponent(`${t.title} site:${t.domain}`)}`;
  } catch {}
  return t.url;
};
export const topSplit = (top: TopHit[]) => ({ first: top.slice(0, 3), rest: top.slice(3, 10) });

// 12-03 小積木：「怎可能都 0」——作戰清單只看新查的關鍵字，健檢時問過、Perplexity 有推他的題目沒列進來。
// 健檢那幾題直接帶進「現在的位置」，不重問、不花錢。
// 12-15 加 Gemini：之前跑的清單沒有這一家，有資料才多一欄，不要整欄「無資料」
export const PLAN_ENGINES = ['Perplexity', 'ChatGPT', 'Google', 'Gemini'] as const;
type AiRow = { ai: { engine: string; state: keyof typeof AI_TEXT }[] };
export function planEngines(rows: AiRow[]): string[] {
  return PLAN_ENGINES.filter((e) => e !== 'Gemini' || rows.some((r) => r.ai.some((a) => a.engine === e && a.state !== 'failed')));
}
export const aiStateOf = (row: AiRow, engine: string): keyof typeof AI_TEXT => row.ai.find((a) => a.engine.startsWith(engine))?.state ?? 'failed';

type AskedSource = { questions: { question: string; google?: string; results: { engine: string; namedSelf: boolean }[] }[] } | null | undefined;
export function askedRows(rv: AskedSource, skip: string[] = []): AskedRow[] {
  return (rv?.questions ?? [])
    .filter((q) => !skip.includes(q.question))
    .map((q) => ({
      question: q.question,
      ai: PLAN_ENGINES.map((e) => {
        const a = q.results.find((x) => x.engine.startsWith(e) && x.engine !== 'Google AI 模式');
        return { engine: e === 'Google' ? 'Google AI 摘要' : e, state: a ? (a.namedSelf ? 'named' : 'not') : e === 'Google' && q.google === 'absent' ? 'absent' : 'failed' } as AskedRow['ai'][number];
      }),
    }));
}
