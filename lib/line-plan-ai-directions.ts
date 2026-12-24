// 作戰清單「大方向」AI 版（12-03 小積木：規則版每家都差不多，「你不能彙整所有資料後判斷？」）
// 做法：程式先把這次查到的東西整理成一張編號事實表（數字都由程式算），AI 讀完整張表寫 3 條大方向，
// 每條要標用了哪幾筆事實；程式再檢查——引用不存在的編號、或寫了事實表裡沒有的數字，那條就不出。
// AI 只負責判斷和寫字，不負責算數字（數字 AI 會亂算，見記憶「AI 打分數不可信」）。
import type { AuditJob } from './geo-audit-jobs';
import type { LinePlan, PlanDirection } from './line-plan-types';
import { hostnameOf } from './geo-brand-visibility';
import { mentionsBrand } from './brand-forms';
import { classifyCited, SOURCE_LABEL, type SourceType } from './geo-source-type';
import { FORUM_KINDS, forumKind, forumTopics, planForum, planSelfForms, rankText, rivalSentences } from './line-plan-view';
import { paidFetch } from './paid-fetch';
import { noteOpenRouterFailure } from './openrouter-health';
import { SITE_URL } from './site';

export const AI_DIRECTIONS_MODEL = 'openai/gpt-5.6-luna';

export interface Fact {
  id: string;
  text: string;
}

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const shortEngine = (e: string) => (e.startsWith('Google') ? 'Google AI 摘要' : e.split(/[ （(]/)[0]);
const STATE = { named: '有推你', not: '沒推你', failed: '查詢失敗', absent: '沒出摘要' } as const;

export function buildFacts(plan: LinePlan, report: Partial<AuditJob> = {}): Fact[] {
  const facts: string[] = [];
  const brand = plan.brand;
  const a = plan.analysis;

  // 關鍵字：Google 名次＋排在前面的＋三家 AI
  for (const k of plan.keywords) {
    const before = k.top.filter((t) => !t.isSelf && !t.isPlatform && (typeof k.rank !== 'number' || t.rank < k.rank)).slice(0, 3).map((t) => t.domain);
    facts.push(
      `關鍵字「${k.keyword}」（產品線：${k.line}）：Google ${rankText(k.rank)}${before.length ? `，排在前面的有 ${before.join('、')}` : ''}；${k.ai.map((x) => `${shortEngine(x.engine)}${STATE[x.state]}`).join('、')}`,
    );
  }
  // 每家 AI 推了幾個字
  const engines = [...new Set(plan.keywords.flatMap((k) => k.ai.map((x) => x.engine)))];
  for (const e of engines) {
    const asked = plan.keywords.filter((k) => k.ai.some((x) => x.engine === e && (x.state === 'named' || x.state === 'not')));
    const named = asked.filter((k) => k.ai.some((x) => x.engine === e && x.state === 'named'));
    if (asked.length) facts.push(`${shortEngine(e)}：問了 ${asked.length} 個關鍵字，有 ${named.length} 個推薦你${named.length ? `（${named.map((k) => k.keyword).join('、')}）` : ''}`);
  }
  // AI 怎麼介紹這個品牌
  const pf = a?.profile ?? report.recommendVisibility?.profile;
  const intro = pf?.summaries ?? pf?.intros ?? [];
  pf?.engines.forEach((e, i) => intro[i] && facts.push(`${shortEngine(e)} 介紹 ${brand}：「${short(intro[i], 110)}」`));
  // AI 推薦的其他品牌（只列名字，不用次數當依據）
  const rivals = (a?.names ?? []).filter((n) => !n.isSelf && n.kind !== 'channel');
  const others = rivals.map((n) => n.name);
  if (others.length) facts.push(`AI 回答這些關鍵字時推薦的其他品牌：${others.slice(0, 10).join('、')}`);
  // 引用來源分類
  const by: Record<SourceType, Map<string, number>> = { self: new Map(), competitor: new Map(), shop: new Map(), media: new Map(), social: new Map(), other: new Map() };
  for (const q of a?.questions ?? [])
    for (const r of q.results)
      for (const c of r.citations) {
        const h = hostnameOf(c.url);
        const m = by[classifyCited(h, c.isSelf, rivals)];
        m.set(h, (m.get(h) ?? 0) + 1);
      }
  for (const t of Object.keys(by) as SourceType[]) {
    const m = by[t];
    const n = [...m.values()].reduce((s, x) => s + x, 0);
    if (!n) continue;
    const top = [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([h]) => h);
    facts.push(`AI 回答時引用「${SOURCE_LABEL[t]}」共 ${n} 次，最常引用：${top.join('、')}`);
  }
  // AI 對這個品牌的評價
  for (const t of (a?.sentiment?.themes ?? []).slice(0, 8))
    facts.push(`AI 評價 ${brand}（${t.polarity === 'negative' ? '負面' : t.polarity === 'positive' ? '正面' : '中性'}）：${t.theme}。${shortEngine(t.quoteEngine)} 原話：「${short(t.quote, 70)}」`);
  // 跟對手官網比
  const { gaps, strongItems } = rivalSentences(plan);
  for (const g of gaps) facts.push(`對手官網有、${brand} 沒有：${g.item}（${g.who.map((w) => w.name).join('、')} 有）`);
  for (const s of strongItems) facts.push(`${brand} 有、對手官網大多沒有：${s}`);
  // 媒體、社群文章
  const mediaMiss = plan.media.filter((m) => !m.mentions.split('、').includes(brand) && m.mentions);
  if (mediaMiss.length)
    facts.push(
      `提到對手、沒提到 ${brand} 的外部文章 ${mediaMiss.length} 篇：${mediaMiss
        .slice(0, 5)
        .map((m) => `${m.site}（${m.type}，提到 ${short(m.mentions, 30)}${m.aiCited ? '，AI 有引用' : ''}）`)
        .join('；')}`,
    );
  const mediaHit = plan.media.filter((m) => m.mentions.split('、').includes(brand));
  if (mediaHit.length) facts.push(`有提到 ${brand} 的外部文章 ${mediaHit.length} 篇：${mediaHit.slice(0, 4).map((m) => `${m.site}（${m.type}）`).join('、')}`);
  // 網友在問什麼
  const forum = planForum(plan, report.recommendCandidates?.forumAll ?? []);
  if (forum.length) {
    const sites = [...new Set(forum.map((f) => f.site))].map((s) => `${s} ${forum.filter((f) => f.site === s).length} 則`);
    facts.push(`網友在論壇、社群發問 ${forum.length} 則，平台：${sites.join('、')}`);
    const kinds = FORUM_KINDS.map((k) => ({ k, n: forum.filter((f) => forumKind(f.title).id === k.id).length })).filter((x) => x.n && x.k.id !== 'other');
    if (kinds.length) facts.push(`網友發問類型：${kinds.map((x) => `${x.k.label} ${x.n} 則`).join('、')}`);
    const lines = [...new Set(plan.keywords.map((k) => k.line))];
    const topics = forumTopics(forum, [brand, ...lines]);
    if (topics.length) facts.push(`網友發問最常出現的詞：${topics.map((t) => `「${t.word}」${t.posts.length} 則（例：${short(t.posts[0].title, 30)}）`).join('、')}`);
    const self = forum.filter((f) => mentionsBrand(f.title, planSelfForms(plan))).length;
    facts.push(`網友發問標題提到 ${brand} 的有 ${self} 則`);
  }
  // 改善細項摘要
  if (plan.todos.length) {
    const cats = [...new Set(plan.todos.map((t) => t.category))].map((c) => `${c} ${plan.todos.filter((t) => t.category === c).length} 項`);
    facts.push(`改善細項共 ${plan.todos.length} 項：${cats.join('、')}`);
  }
  return facts.map((text, i) => ({ id: `F${i + 1}`, text }));
}

function prompt(plan: LinePlan, facts: Fact[]): string {
  const lines = [...new Set(plan.keywords.map((k) => k.line))];
  return `你是台灣的 AI 搜尋（GEO）與 SEO 顧問。這份作戰清單的目標：讓「${plan.brand}」的這幾條產品線在 Google 和 AI（ChatGPT、Perplexity、Google AI 摘要、Gemini）被推薦——${lines.join('、')}。
下面是這次查到的事實表，每筆有編號。請讀完整張表，判斷未來 3～6 個月最該做的 3 件大事（大方向），照影響大小排序。

要求：
1. 每條都要圍繞上面的產品線，而且是這個品牌才會有的判斷；換成別的品牌就不成立才算數。
2. 標題 30 字內，是一個動作：點名要在哪裡（事實表裡的網站、媒體、平台、哪家 AI）做什麼。
3. why 寫 2～3 句：第一句講事實表裡看到什麼問題（點名數字、對手、網站）；後面講具體做法——去哪裡、做什麼、給誰看。讀的人是不懂技術的老闆，用白話。
4. 禁止的空話：強化、提升、優化、加強、曝光度、能見度、專業形象、品牌形象、讓 AI 更容易抓到、拉開差距、搶佔、全面。也不要用 H1、meta、schema、結構化資料這類術語。
5. 只能用事實表裡出現過的數字，不准自己算或編新數字。
6. 不要把「AI 沒推薦你」歸因到 robots.txt、schema、網站技術設定；不要說現有文章寫得不好。
7. 做法只能從品牌真的做得到的事裡選：官網和商品頁的內容、投稿或寄樣給事實表裡的媒體、找 KOL 合作（要標明合作）、通路上架和商品說明、請真的買過的客人留評價、辦試用或活動、品牌帳號用自己身分回覆討論。
   不可以：用假帳號或寫手冒充網友發文發問、向 AI 平台「提交」或「回報」資料（沒有這種管道）、買排名。
8. facts 列出這條用到的事實編號（2～4 個）。
9. check：3 個月後看什麼，要能實際查得到（例如問哪家 AI 哪個關鍵字會不會推薦、在哪個平台搜得到幾篇）。

只回 JSON，格式：{"directions":[{"title":"","why":"","facts":["F1"],"check":""}]}

事實表：
${facts.map((f) => `${f.id}. ${f.text}`).join('\n')}`;
}

// 檢查：編號要存在；標題、說明、檢查點裡的數字要在引用的事實裡出現過
export function validate(raw: unknown, facts: Fact[], rejected?: string[]): PlanDirection[] {
  const byId = new Map(facts.map((f) => [f.id, f.text]));
  const all = facts.map((f) => f.text).join('\n');
  const list = (raw as { directions?: unknown })?.directions;
  if (!Array.isArray(list)) return [];
  const out: PlanDirection[] = [];
  for (const d of list as { title?: unknown; why?: unknown; facts?: unknown; check?: unknown }[]) {
    if (typeof d.title !== 'string' || typeof d.why !== 'string' || !Array.isArray(d.facts)) continue;
    const ids = (d.facts as unknown[]).filter((x): x is string => typeof x === 'string' && byId.has(x)).slice(0, 4);
    if (!ids.length) {
      rejected?.push(`${d.title}：沒有引用存在的事實`);
      continue;
    }
    // 數字要在事實表裡出現過（不限這條引用的那幾筆：AI 常順手提別筆的數字，那不算編造）；「F8」這種編號不算數字
    const nums = `${d.title} ${d.why} ${typeof d.check === 'string' ? d.check : ''}`.replace(/F\d+/g, '').match(/\d+/g) ?? [];
    const bad = nums.filter((n) => !new RegExp(`(^|\\D)${n}(\\D|$)`).test(all) && !['3', '6'].includes(n)); // 3～6 個月、3 個月後是固定說法
    if (bad.length) {
      rejected?.push(`${d.title}：數字 ${bad.join('、')} 事實表裡沒有`);
      continue;
    }
    out.push({ title: d.title.trim(), why: d.why.trim(), evidence: ids.map((id) => byId.get(id)!), check: typeof d.check === 'string' ? d.check.trim() : '' });
  }
  return out.slice(0, 3);
}

export async function aiDirections(
  plan: LinePlan,
  report: Partial<AuditJob>,
  apiKey: string,
): Promise<{ items: PlanDirection[]; rejected: string[]; costUsd: number | null; facts: Fact[]; raw: unknown }> {
  const facts = buildFacts(plan, report);
  const res = await paidFetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'HTTP-Referer': SITE_URL, 'X-Title': 'GEO Check Line Plan Directions' },
    body: JSON.stringify({
      model: AI_DIRECTIONS_MODEL,
      messages: [{ role: 'user', content: prompt(plan, facts) }],
      response_format: { type: 'json_object' },
      // 推理模型不吃 temperature；推理也吃 max_tokens，給寬一點（上次 1500 被推理吃光、回空的）
      reasoning: { effort: 'medium' },
      max_tokens: 6000,
      usage: { include: true },
    }),
    signal: AbortSignal.timeout(150000),
  });
  if (!res.ok) {
    const body = await res.text();
    noteOpenRouterFailure(res.status, body);
    throw new Error(`OpenRouter 錯誤：${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { cost?: number } };
  let raw: unknown = null;
  try {
    raw = JSON.parse(data.choices?.[0]?.message?.content ?? '');
  } catch {
    raw = null;
  }
  const rejected: string[] = [];
  const items = validate(raw, facts, rejected);
  return { items, rejected, costUsd: data.usage?.cost ?? null, facts, raw };
}
