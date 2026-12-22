import { crawlSite } from './geo-audit-crawler';
import type { AuditJob } from './geo-audit-jobs';
import type { VisibilityAnswer } from './geo-brand-visibility';
import { merge } from './geo-brandless';
import { matchQuestionsToPages, type MatchPage } from './geo-content-match';
import { detectOwnedSources, markOwnedQuestions } from './geo-owned-sources';
import { withCitedSelfPages } from './geo-recommend-ask';
import { groupSameBrand, recheckNamedSelf, runRecommendVisibility, type PickedQuestion, type RecommendedName, type RecommendInput, type RecommendVisibility } from './geo-recommend-visibility';
import { extractSentiment, selfShortName, sentimentInputs, type SentimentResult } from './geo-sentiment';

// 只換一題（12-22 小積木：「有一題很不對味，我可以單獨拔掉抽換這題嗎」）：只問新的那題，其他題的回答一個字都不動。
// 跟著重算的只有會被這題影響的：推薦排名（程式算）、這題的「沒被推薦原因」、品牌評價（舊題或新題有提到你才重算）。
// 競爭對手分析（定位圖、AI 比較）不重跑：另外要花約 US$0.3，而且問的是「你和對手差在哪」，跟換掉哪題無關。

type Sentiment = SentimentResult & { reviewQuery?: string; reviewAnswers?: VisibilityAnswer[] };
type Data = { url?: string; recommendVisibility?: AuditJob['recommendVisibility']; engine?: AuditJob['engine']; brandInsights?: AuditJob['brandInsights'] };

// 從檢測紀錄打開的報告，爬到的頁面早就清掉了（只留 1 小時）。重爬免費，趁等 AI 回答時跑；爬不到就讓這題顯示「判斷不出」
async function sitePages(origin: string): Promise<{ pages: MatchPage[]; links: string[] }> {
  const crawl = await crawlSite(origin).catch(() => null);
  const ok = (crawl?.pages ?? []).filter((p) => p.ok && !p.nonHtml);
  return {
    pages: ok.map((p) => ({ url: p.url, title: p.title, text: p.mainText })),
    links: [...ok].sort((a, b) => Number(b.isHome) - Number(a.isHome)).flatMap((p) => p.externalLinks ?? []),
  };
}

// 新題冒出來的名字，可能是原本名單裡某一家的另一種寫法（「104學習／104課程中心」↔「104學習」），不併會拆成兩列、次數變少。
// 是不是同一家交給 AI 判斷；只把新的併進原本的，原本的名單彼此不動
async function joinNewNames(names: RecommendedName[], before: RecommendedName[], apiKey: string): Promise<RecommendedName[]> {
  const had = new Set(before.map((n) => n.name));
  if (!names.some((n) => !n.isSelf && !had.has(n.name)) || !names.some((n) => !n.isSelf && had.has(n.name))) return names;
  const rep = await groupSameBrand(names.filter((n) => !n.isSelf).map((n) => n.name), apiKey).catch(() => new Map<string, string>());
  const out: RecommendedName[] = names.filter((n) => n.isSelf || had.has(n.name)).map((n) => ({ ...n }));
  for (const n of names.filter((x) => !x.isSelf && !had.has(x.name))) {
    const g = rep.get(n.name);
    const host = g ? out.find((x) => !x.isSelf && rep.get(x.name) === g) : undefined;
    if (!host) {
      out.push(n);
      continue;
    }
    host.answers = [...new Set([...(host.answers ?? []), ...(n.answers ?? [])])].sort((a, b) => a - b);
    host.count = host.answers.length;
    host.engines = [...new Set([...host.engines, ...n.engines])];
    host.forms = [...new Set([...(host.forms ?? [host.name]), ...(n.forms ?? [n.name])])];
  }
  return out.sort((a, b) => b.count - a.count);
}

export async function swapQuestion(args: {
  data: Data;
  from: string;
  to: PickedQuestion;
  input: RecommendInput;
  origin: string;
  ctx?: { pages: MatchPage[]; siteExternalLinks: string[] };
  apiKey: string;
}): Promise<RecommendVisibility> {
  const { from, to, input, origin, apiKey } = args;
  const data = recheckNamedSelf({ ...args.data, recommendVisibility: args.data.recommendVisibility ?? null });
  const rv0 = data.recommendVisibility;
  const at = rv0?.questions.findIndex((q) => q.question === from) ?? -1;
  if (!rv0 || at < 0) throw new Error('找不到要換掉的題目');

  const [fresh, site] = await Promise.all([
    runRecommendVisibility(input, origin, [to]),
    args.ctx?.pages.length ? Promise.resolve({ pages: args.ctx.pages, links: args.ctx.siteExternalLinks }) : sitePages(origin),
  ]);
  if (!fresh?.questions.length) throw new Error('新題目沒有拿到任何回答');

  const merged = merge(rv0, fresh, new Map([[at, to.question]]));
  const names = await joinNewNames(merged.names, rv0.names, apiKey);
  const brandChecks = data.engine?.brandVisibility ?? [];
  const old: Sentiment | null = rv0.sentiment ?? data.brandInsights?.sentiment ?? null;
  const reviewAnswers = old?.reviewAnswers ?? (data.brandInsights?.sentiment as Sentiment | null | undefined)?.reviewAnswers ?? [];
  const owned = await detectOwnedSources({
    brandNames: [rv0.brandName, selfShortName(rv0.brandName)],
    domain: origin,
    siteExternalLinks: site.links,
    citations: [...merged.questions.flatMap((q) => q.results.flatMap((r) => r.citations)), ...brandChecks.flatMap((b) => b.citations), ...reviewAnswers.flatMap((a) => a.citations ?? [])],
  }).catch(() => new Set<string>());

  // 其他題原封不動，只有新題要標「引用的是不是你自己的網站」
  const [added] = markOwnedQuestions([fresh.questions[0]], owned).questions;
  const questions = merged.questions.map((q, i) => (i === at ? added : q));
  const results = questions.flatMap((q) => q.results);
  const aliases = [...new Set([...(rv0.aliases ?? []), ...(fresh.aliases ?? [])])];
  const rv: RecommendVisibility = {
    ...merged,
    ...(aliases.length ? { aliases } : {}),
    questions,
    // 哪些引擎點過名：照現在的回答重算，換掉的那題不能還留著
    names: names.map((n) => (n.answers ? { ...n, engines: [...new Set(n.answers.map((i) => results[i]?.engine).filter((e): e is string => !!e))] } : n)),
    askedAt: fresh.askedAt,
    citedSelfCount: results.filter((r) => r.citedSelf).length,
    customQuestions: questions.some((q) => q.origin === 'custom'),
  };

  const usesSelf = [...rv0.questions[at].results, ...added.results].some((r) => r.namedSelf);
  const [match, sentiment] = await Promise.all([
    site.pages.length
      ? withCitedSelfPages(site.pages, [added], origin).then((ps) => matchQuestionsToPages([added], ps, apiKey)).catch(() => null)
      : Promise.resolve(null),
    usesSelf
      ? extractSentiment(rv.brandName, [...sentimentInputs(rv, brandChecks), ...reviewAnswers.filter((a) => !a.wrongEntity)], apiKey, owned)
          .then((s) => (s ? { ...s, reviewQuery: old?.reviewQuery, reviewAnswers: old?.reviewAnswers } : old))
          .catch(() => old)
      : Promise.resolve(old),
  ]);
  const kept = (rv0.contentMatch ?? []).filter((m) => m.question !== from);
  return { ...rv, sentiment, contentMatch: rv0.contentMatch || match ? [...kept, ...(match ?? [])] : null };
}

export const swapNote = (rv: RecommendVisibility, from: string, to: string) =>
  `第 ${rv.questions.findIndex((q) => q.question === to) + 1} 題「${from}」已換成「${to}」，這份進度表還是換題前的數字，要更新請重算。`;
