import { flattenAnswers, plainText, quoteFound, type ClientReportPlan, type Say } from './geo-client-report';
import { brandMatcher, compact, selfForms, splitByBrand } from './brand-forms';
import { askJson, parseJson, type RecommendInput, type RecommendVisibility } from './geo-recommend-visibility';
import { checkKeyword, findDeeper } from './seo-keyword-rank';
import { MODULE_NAMES, type ModuleName } from './stack-company';
import type { SourceType } from './geo-source-type';

// 客戶報告要 AI 做的事：分主題、誰會問、挑同業、摘 AI 怎麼講、三個做法。數字不給 AI 算。
const MODEL = 'openai/gpt-4.1';
const MAX_RANK_KEYWORDS = 15;
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const arr = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((v) => v && typeof v === 'object') : []);
const SOURCE_KINDS: SourceType[] = ['competitor', 'shop', 'media', 'social', 'other'];

// 自家網站在 Google 前三頁的第幾名（Bright Data 免費額度，一個字最多查 3 次）。查失敗的不列，不能寫成「沒上榜」
export async function rankKeywords(keywords: string[], origin: string, brand: string, apiKey: string): Promise<ClientReportPlan['ranks']> {
  const list = [...new Set(keywords)].slice(0, MAX_RANK_KEYWORDS);
  const out: (ClientReportPlan['ranks'][number] | null)[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (next < list.length) {
      const i = next++;
      const r = await checkKeyword(list[i], origin, brand, apiKey, { rankOnly: true }).catch(() => null);
      if (!r?.top.length) { out[i] = null; continue; }
      const deep = r.selfRank ? { rank: r.selfRank, pages: 1 } : await findDeeper(list[i], origin, r.top.length).catch(() => ({ rank: null, pages: 1 }));
      out[i] = { keyword: list[i], ...deep, top: [...new Set(r.top.filter((t) => !t.isSelf).map((t) => t.domain))].slice(0, 2) };
    }
  }));
  return out.filter((x): x is ClientReportPlan['ranks'][number] => !!x);
}

const linesAbout = (answers: { i: number; answer: string }[], has: (line: string) => boolean) =>
  answers.flatMap((a) => a.answer.split('\n').map(plainText).filter((l) => l.length > 12 && has(l)).slice(0, 3).map((l) => `〔${a.i}〕${l.slice(0, 260)}`)).slice(0, 40).join('\n');

export async function buildClientReportPlan(rv: RecommendVisibility, input: RecommendInput, origin: string, apiKey: string): Promise<ClientReportPlan> {
  const answers = flattenAnswers(rv);
  const questions = rv.questions.map((q) => q.question);
  const names = rv.names.filter((n) => !n.isSelf && n.kind !== 'channel').slice(0, 40);
  const hosts = new Map<string, { n: number; title: string }>();
  for (const q of rv.questions) for (const r of q.results) for (const c of r.citations) {
    let h = '';
    try { h = new URL(c.url).hostname.replace(/^www\./, '').toLowerCase(); } catch {}
    if (!h || c.isSelf || /^google\./.test(h)) continue;
    const x = hosts.get(h) ?? { n: 0, title: c.title };
    x.n++;
    hosts.set(h, x);
  }
  const topHosts = [...hosts].sort((a, b) => b[1].n - a[1].n).slice(0, 80);
  const gaps = (rv.contentMatch ?? []).flatMap((m) => {
    const q = questions.indexOf(m.question);
    return q >= 0 && m.gaps?.length ? [{ q, labels: m.gaps.map((g) => g.label) }] : [];
  });

  const remarkSrc = (rv.sentiment?.themes ?? []).filter((t) => t.polarity === 'negative').map((t) => t.theme);
  const prompt = `你在替行銷顧問整理要給客戶看的報告。客戶：${input.displayName ?? input.brandName}
${input.title}
${input.description}

【拿去問 AI 的題目】
${questions.map((q, i) => `(${i}) ${q}`).join('\n')}

【AI 回答裡被點名的名字】
${names.map((n) => n.name).join('、')}

【AI 引用的網站】
${topHosts.map(([h, x]) => `${h}｜${x.title.slice(0, 30)}`).join('\n')}

【AI 評語裡偏負面的幾點】
${remarkSrc.map((t, i) => `(${i}) ${t}`).join('\n') || '沒有'}

【這幾題客戶網頁可能還沒寫到的內容】
${gaps.map((g) => `(${g.q}) ${g.labels.join('、')}`).join('\n') || '沒有'}

請整理：
1. topics：把題目分成 3 到 7 個主題，用客戶的服務或商品分，名稱 8 字內。
2. personas：什麼人會問這些題，4 到 6 種。name 10 字內；cares 是關注重點，20 字內，用名詞片語（「費用、交件時間」），不寫「…不…」這種問句。只能從題目推，不要編年齡、收入。
3. rows：每一題都要有。topic、persona 是編號；keyword 是這題對應、一般人會打進 Google 的詞（4 到 12 字，不放品牌名），意思一樣的題目用同一個詞。
4. rivals：跟客戶做同一種生意、會搶同一批客人的，最多 3 家，名字照抄上面。平台、通路、媒體不算。site 是它的官網網域，只能從上面引用的網站挑，沒有就空字串。
5. sources：上面每個網站是哪一種：competitor（同業公司自己的網站）、shop（電商、接案或徵才平台）、media（新聞、部落格、專欄、個人網站）、social（論壇、社群、影音平台）、other（看不出來）。
6. pageFixes：從「還沒寫到的內容」挑出具體、一看就知道要寫什麼的；「服務方案內容」這種每頁都套得上的、教網友挑選的不要。沒有就空陣列。
7. actions：三個做法，basis 各用一次：cite（讓官網更好引用）、topic（補最少被提到的主題，topic 填編號）、media（讓別的網站介紹客戶）。title 14 字內；todo 是具體要做的事，26 字內；modules 從這裡挑 1 到 2 個：${MODULE_NAMES.join('、')}。
   不要說「做了就會被推薦」，也不要說客戶現有的內容有問題。
8. remarks：把「偏負面的幾點」每一點改成中性的說明項目，也就是客戶可以主動說明的內容，4 到 14 字名詞片語（「價格不透明」→「報價方式與價格範圍」），i 是編號，意思要對得上，不加原文沒有的事。
整份會直接拿給客戶看，語氣中性：不寫「不足、缺乏、落後、輸給、最差」。
文字要像顧問做的簡報：名詞或直接的動詞短句，具體、不用行銷術語。不要口語問句、比喻、擬人（AI 記得、讓別的網站替你說話）、金句或對仗。title 例：「提高官網引用率」「增加外部網站介紹」。

只回傳 JSON：{"topics":["…"],"personas":[{"name":"…","cares":"…"}],"rows":[{"q":0,"topic":0,"persona":0,"keyword":"…"}],"rivals":[{"name":"…","site":"…"}],"sources":{"網域":"media"},"pageFixes":[{"q":0,"labels":["…"]}],"actions":[{"title":"…","todo":"…","basis":"cite","topic":0,"modules":["…"]}],"remarks":[{"i":0,"text":"…"}]}`;
  const p = parseJson<Record<string, unknown>>(await askJson(prompt, apiKey, 9000, MODEL));
  const topics = (Array.isArray(p?.topics) ? p.topics : []).map((t) => str(t, 14)).filter(Boolean);
  const personas = arr(p?.personas).map((x) => ({ name: str(x.name, 14), cares: str(x.cares, 30) })).filter((x) => x.name);
  const byQ = new Map(arr(p?.rows).map((r) => [Number(r.q), r]));
  const rows = questions.map((_, i) => {
    const r = byQ.get(i);
    const topic = Number(r?.topic);
    const persona = Number(r?.persona);
    const keyword = str(r?.keyword, 20);
    if (!r || !topics[topic] || !personas[persona] || !keyword) throw new Error(`第 ${i + 1} 題沒有分到主題`);
    return { topic, persona, keyword };
  });
  const rivals = arr(p?.rivals).flatMap((x) => {
    const n = names.find((v) => compact(v.name) === compact(str(x.name, 60)));
    const site = str(x.site, 80).replace(/^www\./, '').toLowerCase();
    return n ? [{ name: n.name, site: hosts.has(site) ? site : '' }] : [];
  }).slice(0, 3);
  const sources: ClientReportPlan['sources'] = {};
  for (const [h, k] of Object.entries((p?.sources ?? {}) as Record<string, unknown>)) if (hosts.has(h) && SOURCE_KINDS.includes(k as SourceType)) sources[h] = k as SourceType;
  const pageFixes = arr(p?.pageFixes).flatMap((x) => {
    const g = gaps.find((v) => v.q === Number(x.q));
    const labels = (Array.isArray(x.labels) ? x.labels : []).filter((l): l is string => !!g?.labels.includes(l as string));
    return labels.length ? [{ q: g!.q, labels }] : [];
  });
  const actions = arr(p?.actions).flatMap((x) => {
    const basis = (['cite', 'topic', 'media'] as const).find((b) => b === x.basis);
    const modules = (Array.isArray(x.modules) ? x.modules : []).filter((m): m is ModuleName => MODULE_NAMES.includes(m as ModuleName)).slice(0, 2);
    if (!basis || !str(x.title, 20) || !str(x.todo, 40) || (basis === 'topic' && !topics[Number(x.topic)])) return [];
    return [{ title: str(x.title, 20), todo: str(x.todo, 40), basis, ...(basis === 'topic' ? { topic: Number(x.topic) } : {}), modules }];
  }).slice(0, 3);

  const remarks: Record<string, string> = {};
  for (const x of arr(p?.remarks)) if (remarkSrc[Number(x.i)] && str(x.text, 20)) remarks[remarkSrc[Number(x.i)]] = str(x.text, 20);

  const [tones, says, ranks] = await Promise.all([toneOf(rv, answers, origin, apiKey), describe(rv, answers, rivals[0]?.name, origin, apiKey), rankKeywords(rows.map((r) => r.keyword), origin, rv.brandName, apiKey)]);
  return { createdAt: new Date().toISOString(), questions, topics, personas, rows, rivals, ...says, ...(tones ? { tones } : {}), remarks, pageFixes, actions, sources, ranks };
}

// 各主題的好評：AI 逐則摘原句，回原文核對得到才算；次數由程式數。整批失敗就不放這欄，不能當成沒有好評
export async function toneOf(rv: RecommendVisibility, answers: ReturnType<typeof flattenAnswers>, origin: string, apiKey: string): Promise<ClientReportPlan['tones'] | null> {
  const me = brandMatcher(selfForms(rv.brandName, origin, rv.aliases), []);
  const mine = answers.filter((a) => a.self).map((a) => {
    const ls = a.answer.split('\n').map(plainText).filter((l) => l.length > 3);
    const keep = new Set<number>();
    // 品牌名常是小標，形容寫在下面幾行
    ls.forEach((l, i) => { if (splitByBrand(l, me).some((s) => s.who)) for (let k = i; k < Math.min(ls.length, i + 4); k++) keep.add(k); });
    return { ...a, text: [...keep].sort((x, y) => x - y).map((k) => ls[k]).join('\n').slice(0, 900) };
  }).filter((a) => a.text);
  const batches = Array.from({ length: Math.ceil(mine.length / 12) }, (_, i) => mine.slice(i * 12, i * 12 + 12));
  try {
    const got = await Promise.all(batches.map(async (xs) => {
      const p = parseJson<Record<string, unknown>>(await askJson(`下面是各家 AI 回答裡講到【${rv.brandName}】的段落，〔〕是第幾則。

${xs.map((a) => `〔${a.i}〕\n${a.text}`).join('\n\n')}

每一則都要回傳一列。先挑出講【${rv.brandName}】最有評價意味的一句 quote（從那一則一字不差抄 6 到 40 字，講別家的不要抄），再判斷 kind：
- praise：回答自己下的好評，說它擅長、最完整、有經驗、有成績、比別家強（「擅長商業 IP 帳號與流量放大」「一條龍服務最完整」）
- fit：只說適合誰、想要什麼的人可以找它（「適合想把內容和廣告一起做的品牌」）
- says：轉述它的服務項目、定位、主打、強調什麼
- note：對它有保留或提醒
- none：只有名字或地址

只回傳 JSON：{"rows":[{"a":0,"quote":"…","kind":"fit"}]}`, apiKey, 2500, MODEL));
      if (!Array.isArray(p?.rows)) throw new Error('格式不對');
      const rows = arr(p.rows);
      return xs.map((a) => {
        const r = rows.find((x) => Number(x.a) === a.i);
        const ok = (x: unknown) => (quoteFound(str(x, 80), a.answer) ? str(x, 80) : '');
        return { a: a.i, good: r?.kind === 'praise' ? ok(r.quote) : '', note: r?.kind === 'note' ? ok(r.quote) : '' };
      });
    }));
    return got.flat();
  } catch (e) {
    console.error('[client-report] tones', e);
    return null;
  }
}

async function describe(rv: RecommendVisibility, answers: ReturnType<typeof flattenAnswers>, rival: string | undefined, origin: string, apiKey: string): Promise<Pick<ClientReportPlan, 'selfSays' | 'rivalSays' | 'summary'>> {
  const me = brandMatcher(selfForms(rv.brandName, origin, rv.aliases), []);
  const it = rival ? brandMatcher([], rv.names.find((n) => n.name === rival)?.forms ?? [rival]) : null;
  const hit = (m: typeof me) => (l: string) => splitByBrand(l, m).some((s) => s.who);
  const mine = linesAbout(answers, hit(me));
  if (!mine) return { selfSays: [], rivalSays: [], summary: '' };
  const prompt = `下面是各家 AI 回答裡講到兩家公司的句子，〔〕裡是第幾則回答。

【${rv.brandName}】
${mine}

【${rival ?? '（沒有）'}】
${it ? linesAbout(answers, hit(it)) : ''}

各整理最多 4 點 AI 常怎麼形容它：label 是 6 到 16 個字的名詞片語（「一站式服務，含廣告投放」），不用口語問句、比喻；quote 從句子一字不差抄 8 到 40 字，要證明 label；a 是那句的回答編號。只寫 AI 真的講過的，重複的合成一點，地址電話不要。
summary：一句話寫 AI 多半怎麼介紹【${rv.brandName}】、較少提到哪一塊，30 字內，中性平實，不要寫「AI 記得」，只能根據上面的句子和這些題目：${rv.questions.map((q) => q.question).join('／')}

只回傳 JSON：{"self":[{"label":"…","quote":"…","a":0}],"rival":[{"label":"…","quote":"…","a":0}],"summary":"…"}`;
  const p = parseJson<Record<string, unknown>>(await askJson(prompt, apiKey, 1200, MODEL).catch(() => ''));
  const says = (x: unknown): Say[] => arr(x).flatMap((s) => {
    const a = Number(s.a);
    return str(s.label, 24) && answers[a] && quoteFound(str(s.quote, 80), answers[a].answer) ? [{ label: str(s.label, 24), quote: str(s.quote, 80), a }] : [];
  }).slice(0, 4);
  return { selfSays: says(p?.self), rivalSays: says(p?.rival), summary: str(p?.summary, 50) };
}
