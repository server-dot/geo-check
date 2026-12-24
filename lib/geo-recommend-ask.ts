import type { VisibilityAnswer } from './geo-brand-visibility';
import { runRecommendVisibility, type PickedQuestion, type RecommendInput, type RecommendVisibility } from './geo-recommend-visibility';
import { addReasons, profileIntros } from './geo-reasons';
import { matchQuestionsToPages, type MatchPage } from './geo-content-match';
import { detectOwnedSources, markOwnedQuestions } from './geo-owned-sources';
import { extractSentiment, selfShortName, sentimentInputs, type SentimentResult } from './geo-sentiment';
import { extractPositioning, topRivals } from './geo-positioning';
import { buildRivalMap } from './geo-rival-map';
import { crawlSite, fetchWithTimeout } from './geo-audit-crawler';
import { hostnameOf, isSameSite } from './geo-brand-visibility';
import { parse } from 'node-html-parser';
import type { BrandProfile } from './geo-brand-profile';
import { rewriteBrandlessQuestions } from './geo-brandless';

// 使用者勾好推薦題、按「問 AI」之後跑的整段（2026-11-11 前這段在健檢流程裡自動跑）：
// 問 AI → 認出品牌自己的來源 → 比對網站上有沒有在回答這些題目（三關第 2 關）→
// 前幾名對手的定位 → 評價把推薦題回答也算進去重新歸納。
// 任何一個後段步驟失敗都只是少一塊，不讓整次問題白問。

type Sentiment = SentimentResult & { reviewQuery?: string; reviewAnswers?: VisibilityAnswer[] };

// 從檢測紀錄打開的報告，爬到的頁面早就清掉了（只留 1 小時）。重爬免費，趁等 AI 回答時跑；爬不到就讓這題顯示「判斷不出」
export async function sitePages(origin: string): Promise<{ pages: MatchPage[]; links: string[] }> {
  const crawl = await crawlSite(origin).catch(() => null);
  const ok = (crawl?.pages ?? []).filter((p) => p.ok && !p.nonHtml);
  return {
    pages: ok.map((p) => ({ url: p.url, title: p.title, text: p.mainText })),
    links: [...ok].sort((a, b) => Number(b.isHome) - Number(a.isHome)).flatMap((p) => p.externalLinks ?? []),
  };
}

export async function askPickedQuestions(args: {
  input: RecommendInput;
  origin: string;
  picked: PickedQuestion[];
  pages: MatchPage[]; // 空陣列＝健檢超過 1 小時、爬到的頁面已清掉 → 邊問 AI 邊重爬（12-23：沒重爬時「建議」框裡沒有建議）
  siteExternalLinks: string[];
  brandChecks: { engine: string; answer: string; citations: { url: string; title: string; isSelf: boolean }[]; wrongEntity?: string }[];
  insights: { sentiment: Sentiment | null; profile: BrandProfile | null } | null;
  apiKey: string;
  onStep?: (s: string) => void;
  skipRivals?: boolean; // 私人帳號：競爭對手分析、要補什麼內容都上鎖，不跑就不花錢
  aiMode?: boolean; // 多問 Google AI 模式
  rewriteBrandless?: boolean; // GEO 進度表：回答沒提到任何品牌的題，改成推薦問法重問
}): Promise<RecommendVisibility | null> {
  const { input, origin, picked, brandChecks, insights, apiKey, onStep } = args;
  const [asked, site] = await Promise.all([
    runRecommendVisibility(input, origin, picked, onStep, args.aiMode).catch(() => null),
    args.pages.length ? { pages: args.pages, links: args.siteExternalLinks } : sitePages(origin),
  ]);
  let rec = asked;
  const { pages, links: siteExternalLinks } = site;
  if (!rec) return null;
  if (args.rewriteBrandless) {
    const fixed = await rewriteBrandlessQuestions(rec, input, origin, apiKey, onStep).catch(() => null);
    if (fixed) rec = { ...fixed.rv, brandlessNotes: fixed.notes };
  }
  onStep?.('整理對手、評價、引用來源…');

  const selfName = selfShortName(rec.brandName);
  const reviewAnswers = insights?.sentiment?.reviewAnswers ?? [];
  const owned = await detectOwnedSources({
    brandNames: [rec.brandName, selfName],
    domain: origin,
    siteExternalLinks,
    citations: [
      ...rec.questions.flatMap((q) => q.results.flatMap((r) => r.citations)),
      ...brandChecks.flatMap((b) => b.citations),
      ...reviewAnswers.flatMap((a) => a.citations ?? []),
    ],
  }).catch(() => new Set<string>());
  const rv = { ...rec, ...markOwnedQuestions(rec.questions, owned) };

  const rightReviews = reviewAnswers.filter((a) => !a.wrongEntity);
  const rivals = topRivals(rv.names);
  const all = rv.questions.flatMap((q) => q.results.map((r) => ({ engine: r.engine, answer: r.answer })));
  const [contentMatch, sentiment] = await Promise.all([
    pages.length > 0 ? withCitedSelfPages(pages, rv.questions, origin).then((ps) => matchQuestionsToPages(rv.questions, ps, apiKey)).then((m) => (m && !args.skipRivals ? addReasons({ matches: m, questions: rv.questions, names: rv.names, input, origin, intros: profileIntros(insights?.profile), apiKey }) : m)).catch(() => null) : Promise.resolve(null),
    // 評價：推薦題裡點名你的回答也有描述你，加進去重新歸納；失敗就沿用健檢時那份
    extractSentiment(rv.brandName, [...sentimentInputs(rv, brandChecks), ...rightReviews], apiKey, owned)
      .then((s) => (s ? { ...s, reviewQuery: insights?.sentiment?.reviewQuery, reviewAnswers: insights?.sentiment?.reviewAnswers } : insights?.sentiment ?? null))
      .catch(() => insights?.sentiment ?? null),
  ]);
  const [positioning, rivalMap] = args.skipRivals ? [null, null] : await Promise.all([
    extractPositioning(selfName, rivals, [...all, ...rightReviews], apiKey).catch(() => null),
    buildRivalMap(rv, input, origin, apiKey).catch(() => null),
  ]);
  return { ...rv, contentMatch, sentiment, positioning, rivalMap, profile: insights?.profile ?? null };
}

// 健檢只爬首頁往下兩層、最多 40 頁，文章頁常常不在裡面。AI 實際引用過的自家頁一定要拿來比，放最前面
// （12-18 積木：「台灣 SEO 公司推薦」那篇正面回答這題、Perplexity 也引用了，沒爬到，報告卻叫他「另寫一頁」）
const MAX_CITED_SELF = 8;
export async function withCitedSelfPages(pages: MatchPage[], questions: RecommendVisibility['questions'], origin: string): Promise<MatchPage[]> {
  const domain = hostnameOf(origin);
  const key = (u: string) => {
    try {
      return decodeURI(u.split(/[?#]/)[0]).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').toLowerCase();
    } catch {
      return u.toLowerCase();
    }
  };
  const have = new Set(pages.map((p) => key(p.url)));
  const cited = [...new Set(questions.flatMap((q) => q.results.flatMap((r) => r.citations.filter((c) => c.isSelf || isSameSite(hostnameOf(c.url), domain)).map((c) => c.url.split('#')[0]))))];
  const todo = cited.filter((u) => !have.has(key(u))).filter((u, i, a) => a.findIndex((x) => key(x) === key(u)) === i).slice(0, MAX_CITED_SELF);
  const got = await Promise.all(
    todo.map(async (url) => {
      try {
        const res = await fetchWithTimeout(url, 10000);
        if (!res.ok || !/html/i.test(res.headers.get('content-type') ?? 'html')) return null;
        const root = parse(await res.text());
        const title = root.querySelector('title')?.textContent.trim() ?? url;
        root.querySelectorAll('script,style,noscript,nav,header,footer').forEach((n) => n.remove());
        const text = (root.querySelector('main, article') ?? root.querySelector('body') ?? root).textContent.replace(/\s+/g, ' ').trim();
        return text.length >= 100 ? { url, title, text } : null;
      } catch {
        return null;
      }
    }),
  );
  return [...got.filter((p): p is MatchPage => !!p), ...pages];
}

