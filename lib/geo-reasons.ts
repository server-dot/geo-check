import { fetchWithTimeout } from './geo-audit-crawler';
import { hostnameOf, isSameSite } from './geo-brand-visibility';
import type { BrandProfile } from './geo-brand-profile';
import type { ContentMatch, PageGap, QuestionReason } from './geo-content-match';
import { extractFactText, relevantPassages } from './geo-fact-text';
import { serper } from './geo-real-questions';
import { askJson, parseJson, type RecommendInput, type RecommendQuestionResult, type RecommendedName } from './geo-recommend-visibility';

// 「沒被推薦的題目」：每題最可能的原因＋對應的建議（12-24 小積木：「判定這麼單一嗎」「可能性很多，比如內容不對、
// 網站主題不被 AI 認可、權重不夠、需要第三方認證」）。之前每題都只問「對手有寫、你沒寫什麼」，建議就永遠是「補內容」。
//
// 七種原因，每種都要有看得到的證據才列，不讓 AI 自己猜原因：
//   misfit   題目不適合你   AI 推的是另一種東西（你接案、它推軟體）
//   no-page  沒有對應的頁   geo-content-match 找不到
//   mismatch 內容不對題     題目的條件（地區、對象、平台）那頁沒講
//   thin     內容不夠具體   AI 讀過你卻沒推，它講到對手的價格、功能，你那頁沒寫
//   topic    主題不夠清楚   直接問 AI 你是做什麼的，它沒提到這項服務
//   proof    缺第三方佐證   AI 講到對手的認證、客戶數、媒體、評價，你沒有
//   weight   網站權重不夠   AI 沒讀到你，Google 搜同一題前 10 名也沒有你（沒有外部連結資料，只能這樣推估）
//
// 每題最多列 2 個。頁面一律重抓全文，要列的項目再核對一次：已經寫了的不列（12-18、12-23、12-24 三次叫人補已有的價格）。
// 任何一步失敗就不給（reasons 不填），畫面只寫現況。

const MAX_GAPS = 3;
const MAX_REASONS = 2;
const MAX_PAGE_CHARS = 12000;
const GOOGLE_TOP = 10;
const flat = (s: string) => s.normalize('NFKC').replace(/[\s\p{P}*#`|]/gu, '').toLowerCase();
const str = (x: unknown, max = 60) => (typeof x === 'string' ? x.trim().slice(0, max) : '');

// 模型偶爾把好幾家串在一起或寫「回答2」：不是回答裡單獨出現的一個名字就留空
const oneRival = (x: unknown, answer: string) => (typeof x === 'string' && x.trim() && flat(answer).includes(flat(x)) && !/[、,，]/.test(x) ? x.trim() : '');

// 各家 AI 怎麼介紹你：第一句＋摘要＋產品服務那格。只看第一句會漏（「也做 LINE 客服」常寫在後面）
export function profileIntros(profile: BrandProfile | null | undefined): string[] {
  if (!profile) return [];
  return profile.engines
    .map((e, i) => [profile.intros?.[i], profile.summaries?.[i], ...profile.rows.filter((r) => r.key !== 'price').map((r) => r.cells.find((c) => c.engine === e)?.quote)].filter(Boolean).join(' '))
    .filter(Boolean);
}

interface Page { url: string; title: string; text: string }
// 只要讀者看得到的字。extractFactText 會連 <script> 裡的字串一起收（給成分表那種藏在程式裡的內容用），
// Next.js 網站因此一頁 3.6 萬字裡只有 1,800 字是內文：貴 5 倍，頁面寫了的價格也被淹沒。看得到的字太少（整頁靠程式畫）才用全部
function pageText(html: string): string {
  const seen = extractFactText(html.replace(/<script\b[\s\S]*?<\/script>/gi, ''));
  return seen.length >= 500 ? seen : extractFactText(html);
}

interface Judged {
  misfit: { pushed: string; yours: string } | null;
  service: string; // AI 介紹客戶時沒提到的服務，空字串＝有提到
  unanswered: string[];
  gaps: PageGap[];
  proof: PageGap[];
}

async function judge(q: RecommendQuestionResult, rivals: string[], page: Page | null, about: string, intros: string[], apiKey: string): Promise<Judged> {
  const answers = q.results.filter((r) => r.answer);
  const text = !page ? '' : page.text.length <= MAX_PAGE_CHARS ? page.text : `${page.text.slice(0, 4000)}\n…\n${relevantPassages(answers.map((a) => a.answer).join('\n'), [page], new Set(), MAX_PAGE_CHARS - 4000)}`;
  const prompt = `你在幫客戶看：網友問 AI「${q.question}」，為什麼有的 AI 沒推客戶、推了別家（${rivals.join('、')}）。
只整理下面資料裡看得到的事，不要猜。

【客戶在做什麼】
${about}

【客戶網站上最接近的一頁】${page ? `${page.title}\n${text}` : '沒有'}

【直接問 AI「客戶是做什麼的」，各家的介紹】
${intros.map((x) => `- ${x}`).join('\n') || '沒有資料'}

【AI 對這題的回答】
${answers.map((a, i) => `〔回答${i}〕\n${a.answer.slice(0, 3500)}`).join('\n\n')}

請填五件事：

1. fit：多數回答推的，跟客戶賣的是不是同一種東西？推的是現成軟體或工具、客戶是接案幫人做的，same 填 false；推的是公司、工作室，跟客戶做一樣的事，填 true。混在一起或看不出來填 true。
   pushed 用 4～10 個字說它們推的是什麼（「現成排程軟體」），yours 用 4～10 個字說客戶賣的是什麼（「自動化代做服務」）。

2. service：這題在找的服務，上面各家介紹客戶時有沒有任何一家提到（換個說法也算）？有提到、或沒有介紹資料，填空字串；一家都沒提到，寫出那項服務的名稱（4～12 個字）。

3. unanswered：題目裡明講的條件（指定的平台、產業、對象、功能），客戶這一頁完全沒講到的，每個 2～10 個字，最多 2 個。「推薦」「哪家好」「台灣」「公司」「工作室」「顧問」「接案」這種字不算條件。沒有頁就給空陣列。

4. items：AI 講到別家、網友做決定用得上、而客戶這一頁沒寫的「服務內容」，最多 ${MAX_GAPS} 項。
   - 選具體的：費用、方案、支援的平台、流程、交付什麼、維護方式。對手是另一種生意時，它的平台功能不要選。
   - 要合客戶的業務。這一頁用任何說法寫過的都不要選，先在全文找一遍。
   - 不要選：選購教學、「服務說明」這種每頁都套得上的、描述對手身分的話、地址、時間、公司名、認證和客戶數（那些放 proof）。寧缺勿濫。

5. proof：AI 拿來證明別家可信的事，而且是別人給的或查得到的：官方認證、合作夥伴等級、得獎、媒體報導、評價星等與則數、服務過的客戶數、點名的知名客戶。最多 2 項。
   自己說的「經驗豐富」「專業」、團隊人數、成立年份不算，功能和價格不算。沒有就空陣列。

items 和 proof 每一項：
- label：4～12 個字的名詞，客戶一看就知道是什麼（「LINE 官方認證夥伴」「Google 評價則數」）。
- answer、quote：哪一份回答、從那份回答一字不差抄出來的一小段（8～40 字，只抄一行），要直接證明 label 這件事。
- rival：quote 在講哪一家，只寫一家，照回答裡的名字；沒在講哪一家給空字串。

只回傳 JSON：{"fit":{"same":true,"pushed":"…","yours":"…"},"service":"","unanswered":["…"],"items":[{"label":"…","rival":"…","answer":0,"quote":"…"}],"proof":[{"label":"…","rival":"…","answer":0,"quote":"…"}]}`;
  const p = parseJson<{ fit?: { same?: unknown; pushed?: unknown; yours?: unknown }; service?: unknown; unanswered?: unknown; items?: unknown; proof?: unknown }>(await askJson(prompt, apiKey, 1100, 'openai/gpt-4.1'));
  if (!p?.fit) throw new Error('沒有判斷結果');
  const quoted = (list: unknown): PageGap[] =>
    (Array.isArray(list) ? (list as { answer?: unknown; rival?: unknown; label?: unknown; quote?: unknown }[]) : []).flatMap((x) => {
      const a = typeof x?.answer === 'number' ? answers[x.answer] : undefined;
      if (!a || !str(x.label) || typeof x.quote !== 'string') return [];
      if (x.quote.length > 120 || flat(x.quote).length < 5 || !flat(a.answer).includes(flat(x.quote))) return []; // 原話對不上就是編的
      if (/^\[[^\]]*\]\(\S+\)$/.test(x.quote.trim())) return []; // 整句只是一個連結，證明不了什麼
      return [{ label: str(x.label, 20), rival: oneRival(x.rival, a.answer), quote: x.quote.trim().replace(/\s*\n+[-•\s]*/g, '；'), engine: a.engine }];
    });
  return {
    misfit: p.fit.same === false && str(p.fit.pushed) && str(p.fit.yours) ? { pushed: str(p.fit.pushed, 16), yours: str(p.fit.yours, 16) } : null,
    service: intros.length ? str(p.service, 16) : '',
    unanswered: page && Array.isArray(p.unanswered) ? p.unanswered.map((x) => str(x, 12)).filter((x) => x && flat(q.question).includes(flat(x))) // 題目裡真的寫到的才算條件
      .slice(0, 2) : [],
    gaps: page ? quoted(p.items).slice(0, MAX_GAPS) : [],
    proof: quoted(p.proof).filter((x) => x.rival).slice(0, 2),
  };
}

// 要列的每一項再拿全文核對一次：頁面已經寫了的、原話證明不了的都拿掉。核對失敗就全部不列
async function verify(j: Judged, page: Page | null, home: string, apiKey: string): Promise<Judged> {
  const items = [
    ...j.unanswered.map((label) => ({ label, quote: '' })),
    ...j.gaps.map((g) => ({ label: g.label, quote: g.quote })),
    ...j.proof.map((g) => ({ label: g.label, quote: g.quote })),
  ];
  if (!items.length) return j;
  const site = [page && `【${page.title}】\n${page.text.slice(0, MAX_PAGE_CHARS)}`, home && `【首頁】\n${home.slice(0, 5000)}`].filter(Boolean).join('\n\n');
  const prompt = `下面是客戶網站的文字，和幾個「據說客戶沒寫」的項目。請逐項核對。

${site}

【項目】
${items.map((x, i) => `(${i}) ${x.label}${x.quote ? `｜別家的例子：「${x.quote}」` : ''}`).join('\n')}

每一項：
- found：客戶網站上講到同一件事的原文，照抄 4～40 字；換個說法、寫得比較簡單也算有寫。例如項目是「服務起價」，網站寫「NT$ 6,000 起」就是有寫；項目是「多平台整合」，網站寫「LINE、IG」就是有寫。真的沒有才給空字串。
- about：「別家的例子」這句話本身在講什麼，10 字內。
- match：about 跟項目名稱是不是同一件事（跟客戶網站有沒有寫無關）。項目「ISO 資安認證」、例子「有 ISO 27001 認證」是 true；項目「客戶數量」、例子裡沒有數量是 false；沒有例子的填 true。

每一項都要回。只回傳 JSON：{"rows":[{"id":編號,"found":"…","about":"…","match":布林值}]}`;
  const p = parseJson<{ rows?: { id?: unknown; found?: unknown; match?: unknown }[] }>(await askJson(prompt, apiKey, 1200));
  const keep = new Set((Array.isArray(p?.rows) ? p.rows : []).filter((r) => r.match === true && r.found === '').map((r) => Number(r.id)));
  const a = j.unanswered.length;
  const b = a + j.gaps.length;
  return {
    ...j,
    unanswered: j.unanswered.filter((_, i) => keep.has(i)),
    gaps: j.gaps.filter((_, i) => keep.has(a + i)),
    proof: j.proof.filter((_, i) => keep.has(b + i)),
  };
}

// Google 搜同一題，你的網站在前 10 名的第幾名。null＝不在，undefined＝沒查到（不能拿來下判斷）
async function googleRank(question: string, domain: string): Promise<number | null | undefined> {
  const key = process.env.SERPER_API_KEY;
  if (!key) return undefined;
  try {
    const list = (await serper(question, key)).organic?.slice(0, GOOGLE_TOP) ?? [];
    if (!list.length) return undefined;
    const at = list.findIndex((x) => isSameSite(hostnameOf(x.link), domain));
    return at < 0 ? null : at + 1;
  } catch {
    return undefined;
  }
}

function pickReasons(q: RecommendQuestionResult, m: ContentMatch, j: Judged, rank: number | null | undefined, introCount: number): QuestionReason[] {
  const others = q.results.filter((r) => !r.namedSelf);
  const seen = others.filter((r) => r.citations.some((c) => c.isSelf));
  // 沒附來源的回答看不出有沒有讀到你，不算
  const missed = others.filter((r) => r.citations.length > 0 && !r.citations.some((c) => c.isSelf));
  // 有 AI 推過你，就不能說題目不適合你
  if (j.misfit && others.length === q.results.length) return [{ kind: 'misfit', pushed: j.misfit.pushed, yours: j.misfit.yours }];
  const proof: QuestionReason[] = j.proof.length ? [{ kind: 'proof', items: j.proof }] : [];
  if (!m.pageUrl || m.verdict === 'no') return [{ kind: 'no-page' } as QuestionReason, ...proof].slice(0, MAX_REASONS);
  const mismatch: QuestionReason[] = j.unanswered.length ? [{ kind: 'mismatch', labels: j.unanswered }] : [];
  const thin: QuestionReason[] = seen.length && j.gaps.length ? [{ kind: 'thin', items: j.gaps, engines: seen.map((r) => r.engine) }] : [];
  const topic: QuestionReason[] = j.service ? [{ kind: 'topic', service: j.service, asked: introCount }] : [];
  const weight: QuestionReason[] = missed.length && rank === null ? [{ kind: 'weight', engines: missed.map((r) => r.engine) }] : [];
  // 沒推你的 AI 多半讀過你 → 先看內容；多半沒讀到你 → 先看找不找得到
  const order = seen.length >= missed.length ? [mismatch, thin, proof, topic, weight] : [topic, mismatch, proof, weight, thin]; // weight 是推估的，有更具體的先列
  return order.flat().slice(0, MAX_REASONS);
}

export async function addReasons(args: {
  matches: ContentMatch[];
  questions: RecommendQuestionResult[]; // 整份報告的題目（names[].answers 是「依序攤平」之後的位置）
  names: RecommendedName[];
  input: RecommendInput;
  origin: string;
  intros: string[]; // 用品牌名問 AI 時各家的介紹，看 AI 知不知道你做這項服務
  apiKey: string;
}): Promise<ContentMatch[]> {
  const { matches, questions, names, input, origin, intros, apiKey } = args;
  const texts = new Map<string, Promise<string>>(); // 好幾題常對到同一頁，只抓一次
  const textOf = (url: string) => {
    if (!texts.has(url))
      texts.set(url, fetchWithTimeout(url, 15000).then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return pageText(await r.text());
      }));
    return texts.get(url)!;
  };
  const domain = hostnameOf(origin);
  const about = [input.title, input.description, input.services?.slice(0, 800) ?? input.preview?.slice(0, 500)].filter(Boolean).join('\n');
  const starts: number[] = [];
  questions.reduce((n, q) => (starts.push(n), n + q.results.length), 0);
  return Promise.all(matches.map(async (m) => {
    const qi = questions.findIndex((q) => q.question === m.question);
    const q = questions[qi];
    if (!q || q.results.every((r) => r.namedSelf)) return m;
    const rivals = names
      .filter((n) => !n.isSelf && n.kind !== 'channel')
      .map((n) => ({ name: n.name, hits: (n.answers ?? []).filter((i) => i >= starts[qi] && i < starts[qi] + q.results.length).length }))
      .filter((n) => n.hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 3)
      .map((n) => n.name);
    if (!rivals.length) return m;
    try {
      const page = m.pageUrl && m.verdict !== 'no' ? { url: m.pageUrl, title: m.pageTitle, text: await textOf(m.pageUrl) } : null;
      if (page && page.text.trim().length < 100) return m; // 頁面讀不到字，不能說它沒寫
      const home = await textOf(origin).catch(() => '');
      const [raw, rank] = await Promise.all([judge(q, rivals, page, about, intros, apiKey), googleRank(q.question, domain)]);
      const j = await verify(raw, page, home, apiKey);
      return { ...m, ...(page ? { gaps: j.gaps } : {}), reasons: pickReasons(q, m, j, rank, intros.length) };
    } catch (e) {
      console.error('geo-reasons', m.question, e instanceof Error ? e.message : e);
      return m;
    }
  }));
}
