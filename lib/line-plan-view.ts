import type { LinePlan } from './line-plan-types';
import type { RealQuestionSource } from './geo-real-questions';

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
  依客人狀況逛的選單: ['的網站可以照膚況挑產品（{x}），你的網站只能照產品類別挑', '你的網站可以照膚況挑產品，對手沒有'],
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

// ── 其他 ─────────────────────────────
export const pagePath = (u: string) => {
  try {
    const p = decodeURIComponent(new URL(u).pathname).replace(/\/+$/, '');
    return p ? p.split('/').pop()! : '首頁';
  } catch {
    return u;
  }
};
export const rankText = (r: number | null | 'failed') => (r === 'failed' ? '查詢失敗' : r === null ? '第一頁沒有' : `第 ${r} 名`);
export const AI_TEXT = { named: '✓ 有推', not: '✗ 沒推', failed: '查詢失敗', absent: '沒出摘要' } as const;
