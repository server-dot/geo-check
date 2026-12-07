// QA 清單（公司內部用）：前後端共用的型別。
// 12-07 小積木：客戶給約 60 題想在 AI 搜尋被回答到的題目 → 每題產出回答、推薦產品、建議放哪頁。
// 欄位照 Relove QA 20 題範本（Drive 試算表 1hesySUaE2nyt8WHV6TT4Izh4TkA_FU9c0g_we7ExgAk）。

export const QA_PAGES = ['首頁', '關於我們', '商品頁', '消費者評測頁', '文章', 'FAQ 頁'] as const;
export type QaPage = (typeof QA_PAGES)[number];

export interface QaInput {
  question: string;
  link?: string; // 客戶給的出處；沒給就自己搜 PTT／Dcard
  topic?: string; // 從需求找來的題目：客戶寫的主題（「臉部保養」），當分類用
  title?: string; // 原串標題（從論壇找來的才有）
  snippet?: string; // 搜尋摘要（原串讀不到時拿來當網友說法）
}

// 找題目和寫回答分兩步（12-07 小積木：找到的題目要能篩）：先多找一些候選給人勾，勾完才寫回答
export interface QaCandidate extends QaInput {
  link: string;
  topic: string;
  title: string;
  snippet: string;
  site: string;
  aboutBrand: boolean; // 用品牌名搜到、在問品牌本身的
  suggested: boolean; // AI 排在前面、預設勾的
  fromReport?: boolean; // 健檢時已經找到的（網友相關問題），不是補搜的
}
export interface QaFound {
  checkedAt: string;
  targets: QaTopic[]; // 客戶要的主題和題數
  candidates: QaCandidate[];
  notes: string[];
  options: QaOptions;
}

// 客戶通常給需求不給題目（12-07 小積木：「臉部保養五題 私密處保養五題」），題目我們去 PTT／Dcard 找
export interface QaTopic {
  topic: string;
  count: number;
  brandCount?: number; // 其中幾題要是直接問到品牌的（範本 20 題裡 5 題）
  self?: boolean; // 「品牌本身」：問品牌是誰、評價、哪裡買、價格、適合誰，不限主題（12-07 小積木要能選）
}
export const SELF_TOPIC = '品牌本身';
export interface QaRequest {
  topics: QaTopic[];
  questions: QaInput[];
  options?: QaOptions;
}

// ── 客戶可能想設定的（12-07 小積木：全部先做，之後再減）────────
export const QA_PLATFORMS = {
  PTT: { domain: 'ptt.cc', post: /ptt\.cc\/bbs\/[^/]+\/M\./ },
  Dcard: { domain: 'dcard.tw', post: /dcard\.tw\/f\/[^/]+\/p\// },
  Mobile01: { domain: 'mobile01.com', post: /mobile01\.com\/topicdetail/ },
  Threads: { domain: 'threads.com', post: /threads\.(com|net)\/@[^/]+\/post\// },
  FB: { domain: 'facebook.com/groups', post: /facebook\.com\/groups\/[^/]+\/(posts|permalink)\// },
  BabyHome: { domain: 'babyhome.com.tw', post: /babyhome\.com\.tw\/(topic|article)\// },
} as const;
export type QaPlatform = keyof typeof QA_PLATFORMS;
export const QA_SINCE = { any: '不限', '1y': '近 1 年', '2y': '近 2 年', '3y': '近 3 年' } as const;
export type QaSince = keyof typeof QA_SINCE;
export const QA_MEDICAL = { auto: '跟身體有關才加', always: '每題都加', never: '不加' } as const;
export type QaMedical = keyof typeof QA_MEDICAL;

export interface QaOptions {
  platforms: QaPlatform[]; // 題目從哪些平台找
  since: QaSince; // 只要多久以內的貼文
  focusProducts: string; // 優先帶的產品（名稱片段，逗號隔開）
  skipProducts: string; // 不要帶的產品
  legal: boolean; // 照食品／化妝品法規，不寫療效
  bannedWords: string; // 客戶另外不准出現的字（逗號隔開）
  medical: QaMedical; // 就醫提醒
  noRivals: boolean; // 回答不提其他品牌
  pages: QaPage[]; // 客戶網站有的頁（建議放哪頁只從這裡挑）
}
export const DEFAULT_QA_OPTIONS: QaOptions = {
  platforms: ['PTT', 'Dcard'],
  since: '2y',
  focusProducts: '',
  skipProducts: '',
  legal: true,
  bannedWords: '',
  medical: 'auto',
  noRivals: true,
  pages: [...QA_PAGES],
};
// 前端送來的設定：不認得的值一律換回預設
export function cleanQaOptions(x: unknown): QaOptions {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const d = DEFAULT_QA_OPTIONS;
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const platforms = (Array.isArray(o.platforms) ? o.platforms : []).filter((p): p is QaPlatform => typeof p === 'string' && p in QA_PLATFORMS);
  const pages = (Array.isArray(o.pages) ? o.pages : []).filter((p): p is QaPage => (QA_PAGES as readonly unknown[]).includes(p));
  return {
    platforms: platforms.length ? [...new Set(platforms)] : d.platforms,
    since: typeof o.since === 'string' && o.since in QA_SINCE ? (o.since as QaSince) : d.since,
    focusProducts: str(o.focusProducts, 300),
    skipProducts: str(o.skipProducts, 300),
    legal: typeof o.legal === 'boolean' ? o.legal : d.legal,
    bannedWords: str(o.bannedWords, 300),
    medical: typeof o.medical === 'string' && o.medical in QA_MEDICAL ? (o.medical as QaMedical) : d.medical,
    noRivals: typeof o.noRivals === 'boolean' ? o.noRivals : d.noRivals,
    pages: pages.length ? [...new Set(pages)] : d.pages,
  };
}
export const splitWords = (s: string) => s.split(/[,，、;；\n]+/).map((w) => w.trim()).filter((w) => w.length >= 1);

export interface QaRow {
  question: string;
  category: string; // 產品線，例如「頭髮」
  type: '一般問題' | '問到品牌';
  source: { site: string; title: string; link: string } | null; // 回答有用到的網友原串
  answer: string;
  products: { name: string; url: string }[];
  pages: QaPage[];
  note: string; // 沒用到原串、沒對到產品之類
}

export interface QaSheet {
  brand: string;
  checkedAt: string;
  products: number; // 讀到幾個商品頁
  rows: QaRow[];
  notes: string[];
  options?: QaOptions; // 這次用的設定
}

export const MAX_QA = 60;
// 估價（12-07）：每題找原串 Serper 約 0.001、gpt-4.1 寫回答約 0.012、挑產品攤下來約 0.002；抓商品頁不花錢
// 找題目：先從健檢已找到的挑（gpt-4.1 每個主題約 0.01）；不夠才補搜（每平台 2 次 Serper 約 0.002＋再挑一次 0.01）。
// 按鈕寫最多會花多少（全部都要補搜的情況）
export const estimateFindUsd = (topics: number, platforms = 2, brandTopics = 0) => Math.round((topics * 0.01 + (topics + brandTopics) * (0.01 + platforms * 0.002)) * 100) / 100;
export const estimateQaUsd = (n: number, topics = 0, platforms = 2) => Math.round((n * 0.02 + topics * (0.01 + platforms * 0.003) + 0.02) * 100) / 100;
export const qaCount = (r: QaRequest) => r.questions.length + r.topics.reduce((n, t) => n + t.count, 0);

const CN: Record<string, number> = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const toNum = (s: string) => {
  if (/^\d+$/.test(s)) return Number(s);
  // 十、十五、二十、二十五
  const m = s.match(/^([二三四五六七八九兩])?十([一二三四五六七八九])?$/);
  if (m) return (m[1] ? CN[m[1]] : 1) * 10 + (m[2] ? CN[m[2]] : 0);
  return CN[s] ?? 0;
};
// 「臉部保養五題」「私密處保養 5 題」：一行可以好幾個，用空白、頓號、逗號隔開。整行都是這種寫法才算需求，不然當題目
const TOPIC = /([^\s、，,；;]+?)\s*(\d{1,2}|[一二三四五六七八九十兩]{1,3})\s*題/g;
function topicsOf(line: string): QaTopic[] | null {
  // 「頭髮、臉部各 5 題」
  const each = line.match(/^(.+?)各\s*(\d{1,2}|[一二三四五六七八九十兩]{1,3})\s*題[。]?$/);
  if (each) {
    const list = each[1].split(/[\s、，,；;和跟及]+/).map((t) => t.trim()).filter((t) => t.length >= 2);
    return list.length ? list.map((topic) => ({ topic, count: toNum(each[2]) })) : null;
  }
  const found = [...line.matchAll(TOPIC)].map((m) => ({ topic: m[1].replace(/^[:：]/, '').trim(), count: toNum(m[2]) }));
  if (!found.length || line.replace(TOPIC, '').replace(/[\s、，,；;。]/g, '') !== '') return null;
  return found.filter((t) => t.topic.length >= 2 && t.count > 0);
}

export function parseQaRequest(text: string): QaRequest {
  const topics: QaTopic[] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = topicsOf(line.trim());
    if (t) topics.push(...t);
  }
  const merged = [...topics.reduce((m, t) => m.set(t.topic, (m.get(t.topic) ?? 0) + t.count), new Map<string, number>())].map(([topic, count]) => ({ topic, count }));
  return { topics: merged, questions: parseQaInput(text.split(/\r?\n/).filter((l) => !topicsOf(l.trim())).join('\n')) };
}

// 貼上的題目：一行一題；從試算表複製時「問題<Tab>連結」也吃
export function parseQaInput(text: string): QaInput[] {
  const out: QaInput[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const link = line.match(/https?:\/\/\S+/)?.[0] ?? '';
    // 整列從範本複製（編號、分類、題型、問題…）：拿第一個像句子的格子
    const cell = line.includes('\t') ? line.split('\t').find((c) => c.trim().length >= 6 && !/^https?:\/\//.test(c.trim())) ?? '' : line;
    // 「1. 」「2、」這種編號拿掉；「107 酵萃洗髮精…」開頭的數字是品名，不能拿
    const question = cell.replace(/https?:\/\/\S+/g, ' ').replace(/^\s*\d{1,2}\s*[.、)）]\s*/, '').replace(/\s+/g, ' ').trim();
    if (question.length < 4 || seen.has(question)) continue;
    seen.add(question);
    out.push(link ? { question: question.slice(0, 120), link } : { question: question.slice(0, 120) });
  }
  return out;
}
