import { formsIn, mentionsBrand, selfForms, shareForm } from './brand-forms';
import { channelsOf, pickPrice, shopItems, type ChannelFact, type PriceFact, type ShopItem } from './geo-rival-facts';
import { askJson, brandForms, parseJson, type RecommendInput, type RecommendVisibility } from './geo-recommend-visibility';
import { applyStance, findStanceHits, pickStanceAxis, stanceIsFlat, type FormsOf, type StanceAxis, type StanceStatus } from './geo-rival-stance';
import { askCompare, type AiCompare } from './geo-compare';
import { selfShortName } from './geo-brand-visibility';

// ── 競爭對手分析：市場定位圖 ───────────────────────────────
// 11-18 起用兩軸定位圖，不用被推幾次。11-25 小積木：Relove 被歸到低價、怕其他點也錯——逐點核對後整個換做法：
//   1. gpt-4.1 只挑同類同業、定出要比價的同類商品
//   2. 圖只畫程式算得出來的：同類單品每 100ml 單價、購物搜尋看得到的通路數
//   3. 其他面向（成分、適合誰、優缺點）用文字比較，見 geo-compare.ts
// 試過讓 AI 從原文選邊（台灣製／醫療路線…），逐點核對仍錯一成以上（「應先諮詢醫師」被當成醫療路線），整個拿掉。
// 服務業沒有容量可比，不畫圖。
// 11-27 小積木：「單價為何是比某個產品，這是總體評分」→ v4：
//   橫軸＝品牌全系列每 100ml 中間價（購物搜尋「品牌＋類別」和「品牌＋主力商品」合起來算）
//   縱軸＝品牌整體定位分數（geo-rival-stance.ts：AI 只列訴求清單，程式數每家提到幾項）；算不出來才退回通路數

export interface MapAxis {
  low: string; // 軸的 -2 端
  high: string; // 軸的 +2 端
  kind?: 'price' | 'channel' | 'stance';
}
// 每個軸的位置＋依據（右邊「你 vs 它」對照表用；沒查到是 null）
export interface DimScore {
  v: number;
  why: string;
  label?: string; // 放在哪一邊、或每 100ml 多少
  url?: string; // 原文出處
}
export interface MapPoint {
  name: string;
  dims?: (DimScore | null)[];
  x: number; // -2～2
  y: number;
  type: string;
  quote: string;
  url?: string;
}
export interface RivalMap {
  v?: number; // 3＝11-25 新做法；沒有這欄的舊圖不可信，不畫
  x: MapAxis;
  y: MapAxis;
  self: { x: number; y: number; why: string; url?: string; type?: string; dims?: (DimScore | null)[]; off?: boolean }; // off＝你自己的資料不足，不畫點
  points: MapPoint[];
  axes?: MapAxis[];
  missing?: string[]; // 查過但證據不夠、沒畫的業者
  product?: string; // 比價的商品
  topic?: string; // 類別字（私密清潔、n8n 自動化），問 AI 比較時用
  peers?: string[]; // 挑出來的同業，像你的排前面
  stanceAxis?: StanceAxis; // 定位軸＋偏 high 端的訴求清單（程式照這份算分數，重算也用同一份）
  stanceSelf?: string; // 你在 AI 回答裡的名字（算定位分數時找段落用）
  allPoints?: MapPoint[]; // 換成定位軸前的全部點
  unsure?: { name: string; status: StanceStatus; quotes: StanceQuoteLike[] }[]; // 有價格但定位分數說法不一／只有一家給分，沒畫
  selfUnsure?: StanceStatus; // 你自己的定位不確定：點放中線
  selfQuotes?: StanceQuoteLike[];
}
export const RIVAL_MAP_VERSION = 4;
export interface StanceQuoteLike { engine: string; quote: string; score?: number }

const MAX_POINTS = 10;
const AXIS_MODEL = 'openai/gpt-4.1';

const clean = (s: string) => s.replace(/\*\*|__|`/g, '').replace(/\[\d+\]/g, '').replace(/\s+/g, ' ');

// 每家的叫法：讀報告裡 AI 判好的 forms；12-22 以前的報告沒有就現在判一次（約 US$0.01），不拆名字猜
type RvNames = Pick<RecommendVisibility, 'brandName' | 'questions' | 'names' | 'aliases'>;
async function formsFor(rv: RvNames, me: string, origin: string, apiKey: string): Promise<FormsOf> {
  let names = rv.names.filter((n) => !n.isSelf);
  if (names.length && !names.some((n) => n.forms)) {
    const got = await brandForms(names, rv.questions.flatMap((q) => q.results.map((r) => r.answer ?? '')), apiKey).catch(() => new Map<string, string[]>());
    names = names.map((n) => (got.has(n.name) ? { ...n, forms: got.get(n.name) } : n));
  }
  const mine = [...new Set([me, ...selfForms(rv.brandName, origin, rv.aliases)])];
  return (b) => (b === me ? mine : formsIn(names, b));
}

// AI 在推薦題回答裡講這家的那幾行，給模型認清是哪一家（同名的很多）
function describe(answers: string[], forms: string[]): string {
  const out: string[] = [];
  for (const a of answers) {
    const lines = a.split('\n');
    lines.forEach((line, i) => {
      if (!mentionsBrand(line, forms)) return;
      out.push(line);
      if (line.replace(/[#*\-\d.\s|]/g, '').length <= 30) out.push(lines[i + 1] ?? '', lines[i + 2] ?? '');
    });
  }
  return clean([...new Set(out.filter(Boolean))].join(' ')).trim().slice(0, 200);
}

// 賣場標題的寫法常跟 AI 回答裡不同（「HH Herb & Health」↔「HH Hreb & Health HH私密…」）：叫法一筆都對不上的那幾家，
// 才把標題拿給 AI 認這家在標題裡怎麼寫；程式核對真的出現在標題裡。都對得上就不問
export async function titleForms(brands: { name: string; items: ShopItem[]; forms: string[] }[], topic: string, apiKey: string): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const lost = brands.filter((b) => b.items.length > 0 && !b.items.some((it) => mentionsBrand(it.title, b.forms)));
  if (lost.length === 0) return out;
  const titles = (b: (typeof lost)[number]) => [...new Set(b.items.map((it) => it.title))].slice(0, 15);
  const prompt = `下面每一家品牌（賣${topic}）後面是購物搜尋「品牌＋商品」找到的商品標題。有些是它的商品，有些是別家的。請找出這個品牌在標題裡的寫法。

${lost.map((b) => `【${b.name}】\n${titles(b).map((t) => `- ${t}`).join('\n')}`).join('\n\n')}

規則：
- 只列確定是這個品牌的寫法，從標題照抄；拼錯字、縮寫也算。
- 只抄品牌名，不要帶商品名、類別、容量、促銷字。
- 標題都是別家的商品就給空陣列。每一家都要回答。

只回傳 JSON：{"brands":[{"name":"照抄【】裡的名字","forms":["…"]}]}`;
  const p = parseJson<{ brands?: { name?: unknown; forms?: unknown }[] }>(await askJson(prompt, apiKey, 700, AXIS_MODEL).catch(() => ''));
  for (const b of lost) {
    const got = (Array.isArray(p?.brands) ? p!.brands! : []).find((x) => x.name === b.name)?.forms;
    const ok = (Array.isArray(got) ? got : []).filter((f): f is string => typeof f === 'string' && f.trim().length >= 2 && b.items.some((it) => it.title.includes(f.trim()))).map((f) => f.trim());
    if (ok.length) out.set(b.name, [...new Set([...b.forms, ...ok])]);
  }
  return out;
}

interface Plan { peers: number[]; topic: string; product: string; words: string[]; skip: string[] }

// 11-18 小積木：「怎麼都是大公司，這很諷刺，因為我就是競品分析」——請模型從 AI 推過的全部業者裡，挑規模和服務最像你的。
async function makePlan(brandName: string, self: string, all: { name: string; text: string }[], apiKey: string): Promise<Plan | null> {
  const prompt = `我們要替「${brandName}」畫市場定位圖，只放查得到證據的位置。請做兩件事：
1. 從「AI 推薦過的業者」挑最多 ${MAX_POINTS} 家規模和內容最像${brandName}、客人會拿來比的同類業者。大公司、平台、只有人名的不要挑。
2. 這些業者如果都賣有容量的消費品（保養、清潔、食品），指定一種大家都有賣的主力商品來比價；服務業、家具、軟體等沒有容量可比的，product 給空字串。

「${brandName}」官網介紹：
${self}

AI 推薦過的業者：
${all.map((r, i) => `[${i}] ${r.name}${r.text ? `：${r.text.slice(0, 80)}` : ''}`).join('\n')}

topic：搜尋這些業者時加的類別字，6 字內（例如「私密清潔」「n8n 自動化」）。
product：比價的商品類別，8 字內（例如「私密清潔凝露」）。words：這種商品標題會出現的字 3～8 個（例如 凝露、潔淨露、潔膚露、慕斯、沐浴露）。skip：標題有就代表不是同一種或不同用途的字（例如清潔類要排除擦的保養：緊實、美白凝露、精華；也排除 噴霧、濕紙巾、美白凝膠、男、洗衣、手洗精、除毛）。

只回傳 JSON：{"peers":[編號],"topic":"","product":"","words":[""],"skip":[""]}`;
  try {
    const p = parseJson<{ peers?: unknown[]; topic?: unknown; product?: unknown; words?: unknown[]; skip?: unknown[] }>(await askJson(prompt, apiKey, 900, AXIS_MODEL));
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const peers = [...new Set((p?.peers ?? []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < all.length))].slice(0, MAX_POINTS);
    const list = (v?: unknown[]) => (v ?? []).map(str).filter((x) => x.length >= 1).slice(0, 12);
    return peers.length >= 2 ? { peers, topic: str(p?.topic).slice(0, 12), product: str(p?.product).slice(0, 14), words: list(p?.words), skip: list(p?.skip) } : null;
  } catch {
    return null;
  }
}

export async function buildRivalMap(
  rv: RvNames,
  input: Pick<RecommendInput, 'title' | 'description' | 'services'>,
  origin: string,
  apiKey: string,
  extra: { engine: string; answer: string }[] = [], // 另外問過的回答（AI 比較題），定位多一點原文可看
): Promise<RivalMap | null> {
  const answers = rv.questions.flatMap((q) => q.results.map((r) => r.answer ?? ''));
  const rivals = rv.names.filter((n) => !n.isSelf && n.kind !== 'channel').slice(0, 60);
  if (rivals.length < 3 || !process.env.SERPER_API_KEY) return null;
  const me = rv.brandName.split(/[｜|]/)[0].trim().slice(0, 24);
  const formsOf = await formsFor(rv, me, origin, apiKey);
  const all = rivals.map((n) => ({ name: n.name, text: describe(answers, formsOf(n.name)) }));

  const self = [input.title, input.description, input.services?.slice(0, 600)].filter(Boolean).join('\n').slice(0, 900);
  const plan = await makePlan(rv.brandName, self, all, apiKey);
  if (!plan) return null;
  const names = [me, ...plan.peers.map((i) => all[i].name).filter((n, i, l) => !shareForm(formsOf(n), formsOf(me)) && l.findIndex((x) => shareForm(formsOf(x), formsOf(n))) === i)];

  // 全系列：「品牌＋類別」和「品牌＋主力商品」兩次購物搜尋合起來（同一筆只算一次）
  const shops = plan.product
    ? await Promise.all(
        names.map(async (n) => {
          const [a, b] = await Promise.all([shopItems(n, plan.topic || plan.product), shopItems(n, plan.product)]);
          return [...new Map([...a, ...b].map((it) => [`${it.source}|${it.title}|${it.price}`, it])).values()];
        }),
      )
    : names.map(() => []);

  const more = await titleForms(names.map((n, i) => ({ name: n, items: shops[i], forms: formsOf(n) })), plan.topic || plan.product, apiKey);
  const shopForms = (n: string) => more.get(n) ?? formsOf(n);
  const prices = names.map((n, i) => pickPrice(shops[i], n, shopForms(n), [], plan.skip, (plan.topic || plan.product).slice(0, 2)));
  const priced = prices.filter((p): p is PriceFact => !!p);
  const usePrice = !!prices[0] && priced.length >= 4;
  const logs = priced.map((p) => Math.log(p.per));
  const [lo, hi] = [Math.min(...logs), Math.max(...logs)];
  const priceDim = (p: PriceFact | null): DimScore | null =>
    p ? { v: hi > lo ? -1.8 + (3.6 * (Math.log(p.per) - lo)) / (hi - lo) : 0, label: `每 ${p.unit} 約 ${p.per} 元`, why: `${p.n} 件商品取中間值，例如 ${p.price.toLocaleString()} 元／${p.size}ml（${p.source}）` } : null;

  // 通路：購物搜尋實際看得到幾個
  const channels = names.map((n, i) => channelsOf(shops[i], shopForms(n)));
  const withCh = channels.filter((c): c is ChannelFact => !!c);
  const useChannel = usePrice && !!channels[0] && withCh.length >= 4;
  const cs = withCh.map((c) => c.n);
  const [c0, c1] = [Math.min(...cs), Math.max(...cs)];
  const channelDim = (c: ChannelFact | null): DimScore | null => (c ? { v: c1 > c0 ? -1.8 + (3.6 * (c.n - c0)) / (c1 - c0) : 0, label: `${c.n} 個通路`, why: c.names.slice(0, 5).join('、') + (c.n > 5 ? '…' : '') } : null);

  // 定位軸：先挑好，問 AI 比較時請它照這個軸打分數
  const pricedNames = names.filter((_, i) => prices[i]);
  const texts = [...rv.questions.flatMap((q) => q.results.map((r) => ({ engine: r.engine, answer: r.answer ?? '' }))), ...extra];
  const topicName = plan.topic || plan.product;
  const stanceAxis = usePrice ? await pickStanceAxis(topicName, pricedNames, texts, formsOf, apiKey).catch(() => null) : null;

  const x: MapAxis = { low: '價位低', high: '價位高', kind: 'price' };
  const y: MapAxis = { low: '通路少', high: '通路多', kind: 'channel' };
  const dims = names.map((_, i) => [usePrice ? priceDim(prices[i]) : null, useChannel ? channelDim(channels[i]) : null]);
  const ok = usePrice && useChannel && !!dims[0][0] && !!dims[0][1];
  const on = ok ? names.map((_, i) => i).slice(1).filter((r) => dims[r][0] && dims[r][1]) : [];
  const map: RivalMap = {
    v: RIVAL_MAP_VERSION,
    x,
    y,
    self: { x: dims[0][0]?.v ?? 0, y: dims[0][1]?.v ?? 0, why: '', dims: dims[0], off: !ok },
    points: on.map((r) => ({ name: names[r], x: dims[r][0]!.v, y: dims[r][1]!.v, type: '', quote: '', dims: dims[r] })),
    axes: [x, y],
    missing: names.slice(1).filter((_, i) => !on.includes(i + 1)),
    ...(stanceAxis ? { stanceAxis, stanceSelf: me } : {}),
    ...(usePrice ? { product: plan.topic || plan.product } : {}),
    topic: plan.topic,
    peers: names.slice(1),
  };
  const first = applyStance(map, await findStanceHits(map, texts, formsOf, apiKey).catch(() => null));
  // 12-09：AI 挑的軸算出來大家同分（分不開）→ 告訴它這條不行，再挑一次；第二次還是分不開就用第一次的
  if (!stanceAxis || !stanceIsFlat(first)) return first;
  const again = await pickStanceAxis(topicName, pricedNames, texts, formsOf, apiKey, [stanceAxis]).catch(() => null);
  if (!again) return first;
  const base: RivalMap = { ...map, stanceAxis: again };
  const second = applyStance(base, await findStanceHits(base, texts, formsOf, apiKey).catch(() => null));
  return second.y.kind === 'stance' && !stanceIsFlat(second) ? second : first;
}

// 問三家 AI 比較圖上的對手，再用比較的回答重算定位分數（rival-map 的「問三家 AI 比較」和 GEO 進度表重問題目後共用）
// 12-09：進度表整批重問會換掉推薦題結果，AI 比較跟著不見，客戶只看到一顆按鈕 → 原本有比較的，重問完自動再比一次
export async function askRivalCompare(rv: RecommendVisibility, rivalMap: RivalMap, origin: string, apiKey: string): Promise<{ rivalMap: RivalMap; aiCompare: AiCompare | null }> {
  const onMap = rivalMap.points.map((p) => p.name);
  // 圖上的全部一起問（11-27：只問 4 家，沒被問到的 AI 講得少、定位分數會偏低）
  const peers = [...onMap, ...(rivalMap.peers ?? []).filter((n) => !onMap.includes(n))].slice(0, Math.max(4, onMap.length));
  const aiCompare = peers.length >= 2 ? await askCompare(selfShortName(rv.brandName), peers, rivalMap.topic ?? '', !!rivalMap.product, origin, apiKey).catch(() => null) : null;
  if (!aiCompare) return { rivalMap, aiCompare: null };
  // 比較題的回答也拿來重算定位分數（原文越多越準）
  const texts = [...rv.questions.flatMap((q) => q.results.map((x) => ({ engine: x.engine, answer: x.answer ?? '' }))), ...aiCompare.answers];
  const formsOf = await formsFor(rv, rivalMap.stanceSelf ?? selfShortName(rv.brandName), origin, apiKey);
  return { rivalMap: applyStance(rivalMap, await findStanceHits(rivalMap, texts, formsOf, apiKey).catch(() => null)), aiCompare };
}
