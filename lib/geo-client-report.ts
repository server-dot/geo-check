// 客戶報告（12-23，公司帳號）：照提案簡報的格式把一份健檢變成可以直接拿去講的投影片。
// 這支是純函式、前後端共用：AI 只負責分類（這題屬於哪個主題、誰會問）和摘原話，數字全部在這裡算。
import { brandMatcher, compact, selfForms, splitByBrand } from './brand-forms';
import type { RecommendVisibility } from './geo-recommend-visibility';
import { classifyCited, hostIsBrand, type SourceType } from './geo-source-type';
import type { ModuleName } from './stack-company';

export interface ClientReportPlan {
  createdAt: string;
  questions: string[]; // 產生當下的題目；之後換過題就對不上，要重新產生
  topics: string[];
  personas: { name: string; cares: string }[];
  rows: { topic: number; persona: number; keyword: string }[]; // 跟 questions 同順序
  rivals: { name: string; site: string }[]; // 同一種生意的對手，site＝AI 引用過的那家官網網域，沒有就空字串
  selfSays: Say[];
  rivalSays: Say[]; // 講的是 rivals[0]
  remarks?: Record<string, string>; // 評價裡偏負面的那幾點，換成中性的說明項目（「報價方式」）；線上報告仍放原文
  tones?: { a: number; good: string; note: string }[]; // 每則提到客戶的回答：好評原句、有保留的原句（沒有就空字串，回原文核對過）
  summary: string; // 一句話：AI 記得你什麼、哪塊沒講到
  pageFixes: { q: number; labels: string[] }[];
  actions: { title: string; todo: string; basis: 'cite' | 'topic' | 'media'; topic?: number; modules: ModuleName[] }[];
  sources: Record<string, SourceType>; // 網域規則認不出來的，AI 補分類
  ranks: { keyword: string; rank: number | null; top: string[]; pages?: number }[]; // null＝查過的頁都沒有；pages＝查到（或找到）第幾頁，沒有這欄＝只查第一頁
  // Google 關鍵字規劃工具查的，只給範圍。原字太長查無資料時改查較短或同義的詞，term＝實際查的那個詞
  volumes?: { period: string; terms: Record<string, { term: string; low: number; high: number }> };
}
export interface Say { label: string; quote: string; a: number } // a＝第幾則回答（題目依序攤平），quote 一定找得到

export const shortEngineName = (e: string) => e.split(/[（(]/)[0].trim();
export const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 1000) / 10}%` : '—');
const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};
// Google 摘要有些來源只給 google.com 的轉址，看不出是哪個網站，不能算成「其他網站」
const isGoogleHop = (h: string) => /^google\.[a-z.]+$/.test(h);

export interface FlatAnswer { i: number; q: number; engine: string; answer: string; self: boolean; cited: boolean; hosts: { host: string; self: boolean }[] }
export const flattenAnswers = (rv: RecommendVisibility): FlatAnswer[] =>
  rv.questions.flatMap((q, qi) => q.results.map((r) => ({ q: qi, r }))).map(({ q, r }, i) => ({
    i, q, engine: shortEngineName(r.engine), answer: r.answer, self: !!r.namedSelf, cited: r.citations.some((c) => c.isSelf),
    hosts: r.citations.map((c) => ({ host: hostOf(c.url), self: c.isSelf })).filter((c) => c.host),
  }));

// 去掉引用編號、連結、粗體再比，AI 原話裡常夾 [1][3]
export const plainText = (s: string) => s.replace(/\]\([^)]*\)/g, ']').replace(/\[\d+\]/g, '').replace(/[*_`#|[\]]/g, '').replace(/<https?:[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const flat = (s: string) => plainText(s).normalize('NFKC').replace(/[\s\p{P}]/gu, '').toLowerCase();
export const quoteFound = (quote: string, answer: string) => flat(quote).length >= 5 && flat(answer).includes(flat(quote));

// 同一組題目重問過也要重新產生：摘的原話是上一次回答的
export const planFits = (p: ClientReportPlan, rv: RecommendVisibility) => p.createdAt >= rv.askedAt && p.questions.length === rv.questions.length && p.questions.every((q, i) => q === rv.questions[i].question);

// 「幾則裡有幾則」：畫面上百分比旁邊一定要一起放
export interface Part { n: number; of: number }
const part = <T,>(xs: T[], f: (x: T) => boolean): Part => ({ n: xs.filter(f).length, of: xs.length });
export const share = (p: Part) => (p.of ? p.n / p.of : 0);

export function computeClientReport(rv: RecommendVisibility, plan: ClientReportPlan, origin: string) {
  // 題目裡就寫了品牌名的不算：AI 一定會講到你，放進來數字會虛高
  const answers = flattenAnswers(rv).filter((a) => !rv.questions[a.q].aboutBrand);
  const counted = new Set(answers.map((a) => a.i));
  const mention = part(answers, (a) => a.self);
  const cite = part(answers, (a) => a.cited);
  const brands = rv.names.filter((n) => n.kind !== 'channel');
  const others = brands.filter((n) => !n.isSelf);
  const hits = (n: { answers?: number[] }) => new Set((n.answers ?? []).filter((i) => counted.has(i)));

  // 第一次出現的位置排第幾：只跟同一則回答裡也被點名的品牌比
  const mine = selfForms(rv.brandName, origin, rv.aliases);
  const firstAt = (text: string, forms: string[], self: boolean) => {
    let at = 0;
    for (const s of splitByBrand(text, self ? brandMatcher(forms, []) : brandMatcher([], forms))) {
      if (s.who) return at;
      at += s.text.length;
    }
    return -1;
  };
  const position = (who: { forms: string[]; self: boolean; name: string }, a: FlatAnswer): number | null => {
    const me = firstAt(a.answer, who.forms, who.self);
    if (me < 0) return null;
    const rest = [
      ...others.filter((n) => n.name !== who.name && hits(n).has(a.i)).map((n) => firstAt(a.answer, n.forms ?? [n.name], false)),
      ...(who.self || !a.self ? [] : [firstAt(a.answer, mine, true)]),
    ];
    return 1 + rest.filter((x) => x >= 0 && x < me).length;
  };
  const avgPos = (who: { forms: string[]; self: boolean; name: string }, idx: Set<number>) => {
    const ps = answers.filter((a) => idx.has(a.i)).map((a) => position(who, a)).filter((x): x is number => x !== null);
    return ps.length ? { avg: Math.round((ps.reduce((s, x) => s + x, 0) / ps.length) * 10) / 10, n: ps.length } : null;
  };

  const selfIdx = new Set(answers.filter((a) => a.self).map((a) => a.i));
  const voices = mention.n + others.reduce((s, n) => s + hits(n).size, 0);
  const selfPos = avgPos({ forms: mine, self: true, name: '' }, selfIdx);
  const rivals = plan.rivals.flatMap((r) => {
    const n = others.find((x) => compact(x.name) === compact(r.name));
    if (!n) return [];
    const idx = hits(n);
    const site = r.site.replace(/^www\./, '');
    const citedBy = (a: FlatAnswer) => a.hosts.some((h) => !h.self && (site ? h.host === site || h.host.endsWith(`.${site}`) : hostIsBrand(h.host, n.name, n.forms ?? [n.name])));
    return [{ name: n.name, idx, mention: { n: idx.size, of: answers.length }, cite: part(answers, citedBy), pos: avgPos({ forms: n.forms ?? [n.name], self: false, name: n.name }, idx), citedBy }];
  });

  const engines = [...new Set(answers.map((a) => a.engine))].map((engine) => {
    const xs = answers.filter((a) => a.engine === engine);
    const hosts = new Map<string, number>();
    for (const a of xs) for (const h of new Set(a.hosts.map((x) => x.host))) if (!isGoogleHop(h)) hosts.set(h, (hosts.get(h) ?? 0) + 1);
    return { engine, mention: part(xs, (a) => a.self), cite: part(xs, (a) => a.cited), links: xs.reduce((s, a) => s + a.hosts.length, 0), top: [...hosts].sort((x, y) => y[1] - x[1]).slice(0, 3) };
  });
  const byQ = (qs: number[]) => answers.filter((a) => qs.includes(a.q));
  const group = (pick: (r: ClientReportPlan['rows'][number]) => boolean) => {
    const qs = plan.rows.flatMap((r, i) => (pick(r) && !rv.questions[i].aboutBrand ? [i] : []));
    const xs = byQ(qs);
    const idx = new Set(xs.map((a) => a.i));
    const own = new Set(xs.filter((a) => a.self).map((a) => a.i));
    return { qs, mention: part(xs, (a) => a.self), cite: part(xs, (a) => a.cited), idx,
      voice: { n: own.size, of: own.size + others.reduce((s, n) => s + [...hits(n)].filter((i) => idx.has(i)).length, 0) } as Part,
      pos: avgPos({ forms: mine, self: true, name: '' }, own),
      praise: plan.tones ? { n: plan.tones.filter((t) => t.good && own.has(t.a)).length, of: own.size } as Part : null,
    };
  };
  const topics = plan.topics.map((name, t) => {
    const g = group((r) => r.topic === t);
    // 這個主題 AI 最常講到誰
    const top = others.map((n) => ({ name: n.name, n: [...hits(n)].filter((i) => g.idx.has(i)).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 2);
    return { name, ...g, top };
  }).filter((t) => t.qs.length);
  const personas = plan.personas.map((p, i) => ({ ...p, ...group((r) => r.persona === i) })).filter((p) => p.qs.length);
  const keywords = [...new Set(plan.rows.map((r) => r.keyword))].map((k) => ({ keyword: k, persona: plan.rows.find((r) => r.keyword === k)!.persona, topic: plan.rows.find((r) => r.keyword === k)!.topic, volume: plan.volumes?.terms[k], ...group((r) => r.keyword === k) })).filter((k) => k.qs.length);

  const versus = rv.questions.map((q, qi) => {
    const xs = byQ([qi]);
    return {
      question: q.question, keyword: plan.rows[qi].keyword,
      self: { m: xs.filter((a) => a.self).length, c: xs.filter((a) => a.cited).length },
      rivals: rivals.map((r) => ({ name: r.name, m: xs.filter((a) => r.idx.has(a.i)).length, c: xs.filter(r.citedBy).length })),
      // 這題 AI 最常講到誰（不限上面挑的同業）
      top: others.map((n) => ({ name: n.name, m: xs.filter((a) => hits(n).has(a.i)).length })).filter((x) => x.m > 0).sort((a, b) => b.m - a.m).slice(0, 3),
      of: xs.length,
    };
  }).filter((v) => v.of > 0);

  // 每個網站被幾家 AI 引用過：說明「為什麼要問好幾家」用
  const byHost = new Map<string, Set<string>>();
  for (const a of answers) for (const h of a.hosts) if (!isGoogleHop(h.host)) byHost.set(h.host, (byHost.get(h.host) ?? new Set()).add(a.engine));
  const hostSpread = { all: byHost.size, one: [...byHost.values()].filter((s) => s.size === 1).length };

  const links = answers.flatMap((a) => a.hosts);
  const known = links.filter((h) => !isGoogleHop(h.host));
  const kinds = new Map<SourceType, number>();
  const hostCount = new Map<string, number>();
  for (const h of known) {
    const byRule = classifyCited(h.host, h.self, others);
    const k = byRule === 'other' ? plan.sources[h.host] ?? 'other' : byRule;
    kinds.set(k, (kinds.get(k) ?? 0) + 1);
    hostCount.set(h.host, (hostCount.get(h.host) ?? 0) + 1);
  }
  return {
    answers, selfAt: (a: FlatAnswer) => position({ forms: mine, self: true, name: '' }, a), mention, cite, hostSpread, engines, topics, personas, keywords, versus, rivals, selfPos,
    voice: { n: mention.n, of: voices } as Part,
    sources: { total: known.length, hops: links.length - known.length, kinds: [...kinds].sort((a, b) => b[1] - a[1]), media: kinds.get('media') ?? 0, top: [...hostCount].sort((a, b) => b[1] - a[1]).slice(0, 3) },
  };
}
export type ClientReportData = ReturnType<typeof computeClientReport>;
