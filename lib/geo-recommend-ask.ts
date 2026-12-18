import type { VisibilityAnswer } from './geo-brand-visibility';
import { runRecommendVisibility, type PickedQuestion, type RecommendInput, type RecommendVisibility } from './geo-recommend-visibility';
import { matchQuestionsToPages, rivalPoints, type ContentMatch, type MatchPage } from './geo-content-match';
import { detectOwnedSources, markOwnedQuestions } from './geo-owned-sources';
import { extractSentiment, selfShortName, sentimentInputs, type SentimentResult } from './geo-sentiment';
import { extractPositioning, topRivals } from './geo-positioning';
import { buildRivalMap } from './geo-rival-map';
import { fetchWithTimeout } from './geo-audit-crawler';
import { hostnameOf, isSameSite } from './geo-brand-visibility';
import { parse } from 'node-html-parser';
import type { BrandProfile } from './geo-brand-profile';
import { rewriteBrandlessQuestions } from './geo-brandless';

// 使用者勾好推薦題、按「問 AI」之後跑的整段（2026-11-11 前這段在健檢流程裡自動跑）：
// 問 AI → 認出品牌自己的來源 → 比對網站上有沒有在回答這些題目（三關第 2 關）→
// 前幾名對手的定位 → 評價把推薦題回答也算進去重新歸納。
// 任何一個後段步驟失敗都只是少一塊，不讓整次問題白問。

type Sentiment = SentimentResult & { reviewQuery?: string; reviewAnswers?: VisibilityAnswer[] };

export async function askPickedQuestions(args: {
  input: RecommendInput;
  origin: string;
  picked: PickedQuestion[];
  pages: MatchPage[]; // 從檢測紀錄打開的報告沒有爬到的頁面（只存在記憶體 1 小時）→ 空陣列，第 2 關就不判斷
  siteExternalLinks: string[];
  brandChecks: { engine: string; answer: string; citations: { url: string; title: string; isSelf: boolean }[]; wrongEntity?: string }[];
  insights: { sentiment: Sentiment | null; profile: BrandProfile | null } | null;
  apiKey: string;
  onStep?: (s: string) => void;
  skipRivals?: boolean; // 私人帳號：競爭對手分析上鎖，不跑就不花錢
  rewriteBrandless?: boolean; // GEO 進度表：回答沒提到任何品牌的題，改成推薦問法重問
}): Promise<RecommendVisibility | null> {
  const { input, origin, picked, pages, siteExternalLinks, brandChecks, insights, apiKey, onStep } = args;
  let rec = await runRecommendVisibility(input, origin, picked, onStep).catch(() => null);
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
    pages.length > 0 ? withCitedSelfPages(pages, rv.questions, origin).then(async (ps) => addRivalPoints(rv, await matchQuestionsToPages(rv.questions, ps, apiKey), ps, apiKey)).catch(() => null) : Promise.resolve(null),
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

// 每題前兩名對手（跟「沒被推薦的題目」同一套挑法：不含自己和通路，被點名次數多的先）＋AI 讀原文列出可以補的內容
export async function addRivalPoints(rv: RecommendVisibility, cm: ContentMatch[] | null, pages: MatchPage[], apiKey: string): Promise<ContentMatch[] | null> {
  if (!cm) return cm;
  let offset = 0;
  const ranges = rv.questions.map((q) => {
    const r = [offset, offset + q.results.length] as const;
    offset += q.results.length;
    return r;
  });
  return Promise.all(
    cm.map(async (m) => {
      const qi = rv.questions.findIndex((q) => q.question === m.question);
      if (qi < 0 || m.verdict === 'yes' && rv.questions[qi].results.every((r) => r.namedSelf)) return m;
      const [s, e] = ranges[qi];
      const rivals = rv.names
        .filter((n) => !n.isSelf && n.kind !== 'channel')
        .map((n) => ({ name: n.name, hits: (n.answers ?? []).filter((i) => i >= s && i < e).length }))
        .filter((n) => n.hits > 0)
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 2)
        .map((n) => n.name);
      const page = pages.find((p) => p.url === m.pageUrl) ?? null;
      const points = await rivalPoints(rv.brandName, m.question, rivals, rv.questions[qi].results.map((r) => r.answer), page, apiKey);
      return { ...m, points };
    }),
  );
}
