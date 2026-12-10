// ── GEO：品牌能見度即時查詢 ─────────────────────────────
// 前面的檢測都是「AI 讀不讀得到你的網站」（技術可達性），這裡回答的是更直接的問題：
// 「AI 真的知道你是誰嗎？」——拿偵測到的品牌名稱，實際去問會即時上網搜尋的 AI 模型
// （都走 OpenRouter），看它答不答得出來、回答時引用的來源是不是你自己的網站。
//
// 多引擎並列而不是只問一家：同一個品牌，Perplexity 找得到不代表 ChatGPT 也找得到，
// 兩者背後的索引、排序邏輯完全不同——只測一家會讓使用者誤以為「AI」是單一個東西。
//
// 老實講的限制：這只代表這幾個引擎當下的回答，不是「所有 AI 都這樣」；
// 沒設 API key、抓不到品牌名稱、或呼叫失敗時該引擎回 null，不硬湊一個答案出來。
//
// 這一層的查詢邏輯（呼叫引擎、解析引用來源）跟 geo-keyword-visibility.ts
// 共用——差別只在問的問題內容跟怎麼解讀結果，所以下面把「問一個引擎、拿引用
// 結果」這件事抽成可以共用的 runVisibilityQueries()。

import { SITE_URL } from "@/lib/site";
import { fetchGoogleAio } from "@/lib/geo-google-aio";
import { profileGoogleQuery, profileQuery } from "@/lib/geo-brand-profile";
import { noteOpenRouterFailure } from './openrouter-health';
import { paidFetch } from './paid-fetch';
export interface VisibilityAnswer {
  truncated?: boolean; // 到字數上限被截斷（報告要標，不然像話沒講完）
  engine: string;
  query: string;
  answer: string;
  citedSelf: boolean;
  wrongEntity?: string; // 用品牌名問、回答卻在講別人時，那個對象的名字（見 geo-answer-subject.ts）
  citations: { url: string; title: string; isSelf: boolean }[];
}

export interface BrandVisibilityResult extends VisibilityAnswer {
  brandName: string;
  advice: string;
}

interface UrlCitation {
  type?: string;
  url_citation?: { url?: string; title?: string };
}

// 目前接的兩個即時網頁搜尋模型，都用 OpenRouter 標準化過的 annotations 格式回傳引用來源，
// 所以可以共用同一套解析邏輯。Gemini 的 Google Search grounding 用的是不同的回應格式
// （tools/groundingMetadata，不是 annotations），之後要加得另外處理，先不硬湊。
//
// ChatGPT 這條 2026-11-11 前接的是 `openai/gpt-4o:online`——`:online` 是 OpenRouter 自己的搜尋外掛（Exa），
// 不是 ChatGPT 的搜尋，找到的來源跟 chatgpt.com 不同。11-11 拿 Relove 三題在 chatgpt.com 實問比對：
// 網頁版三題都沒推 Relove，gpt-4o:online 第一題卻推了；換成 OpenAI 原生搜尋（plugins web engine native）
// 比了 gpt-5.6-terra／luna、gpt-5.5，luna 推的品牌跟網頁版重疊最多（3／2／2 個），一題約 US$0.03、27 秒。
// 推理模型的推理也算在 max_tokens 裡，要另外加預算（REASONING_TOKENS），不然答案會被截斷。
// 2026-11-12 搜尋內容量從預設（medium）調成 low：11-11 實際紀錄每題平均讀進 2.7 萬 token 搜尋結果、US$0.037，
// 是成本大宗。low 沒另外花錢驗證跟網頁版的一致度，之後正常問題目時順便看。
const ENGINES: { engine: string; model: string; extra?: Record<string, unknown>; reasoning?: boolean }[] = [
  { engine: 'Perplexity', model: 'perplexity/sonar' },
  {
    engine: 'ChatGPT（GPT-5.6＋即時搜尋）',
    model: 'openai/gpt-5.6-luna',
    extra: {
      plugins: [{ id: 'web', engine: 'native' }],
      web_search_options: { search_context_size: 'low' },
      reasoning: { effort: 'medium' },
    },
    reasoning: true,
  },
];
const REASONING_TOKENS = 6000;

// 題目沒寫「台灣」時，兩家引擎的搜尋會抓進簡中、日本網站（2026-09-23 實測 Perplexity 引到
// persol-group.co.jp、genee.jp）。system prompt 跟 web_search_options.user_location 對 Perplexity
// 的搜尋都沒效——它只拿使用者訊息去搜——所以直接接在題目後面。報告上顯示的題目不含這句。
const LOCALE_SUFFIX = '（我在台灣，請找台灣的資料，用繁體中文回答）';

type EngineConfig = (typeof ENGINES)[number];

async function askModel(
  cfg: EngineConfig,
  query: string,
  apiKey: string,
  maxTokens: number,
): Promise<{ content: string; citations: UrlCitation[]; truncated: boolean }> {
  const model = cfg.model;
  const res = await paidFetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': SITE_URL,
      'X-Title': 'GEO Check Visibility Query',
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: query + LOCALE_SUFFIX }],
      // 推理模型不吃 temperature；推理用掉的 token 也算在 max_tokens 裡，另外加預算
      ...(cfg.reasoning ? { max_tokens: maxTokens + REASONING_TOKENS } : { max_tokens: maxTokens, temperature: 0.2 }),
      ...cfg.extra,
    }),
    // 原生搜尋＋推理一題約 25～50 秒
    signal: AbortSignal.timeout(cfg.reasoning ? 120000 : 60000),
  });
  if (!res.ok) {
    const body = await res.text();
    noteOpenRouterFailure(res.status, body);
    throw new Error(`OpenRouter 錯誤（${model}）：${body}`);
  }
  const data = (await res.json()) as {
    choices?: { finish_reason?: string; message?: { content?: string; annotations?: UrlCitation[] } }[];
  };
  const msg = data.choices?.[0]?.message ?? {};
  return { content: msg.content ?? '', citations: msg.annotations ?? [], truncated: data.choices?.[0]?.finish_reason === 'length' };
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// 網址的主名稱：shop.conas.com.tw → conas、m2.com.tw → m2、foreverrelove.com.tw → foreverrelove（12-04）
// 不抓第一段，免得 shop／tw／m 這種子網域被當成品牌名
export function siteStem(url: string): string {
  const labels = hostnameOf(url.startsWith('http') ? url : `https://${url}`).toLowerCase().split('.').filter(Boolean);
  if (labels.length < 2) return labels[0] ?? '';
  labels.pop();
  if (labels.length >= 2 && /^(com|org|net|edu|gov|co|idv|ac|or|ne|go)$/.test(labels[labels.length - 1])) labels.pop();
  return labels[labels.length - 1] ?? '';
}

// 引用的網址算不算「自己的」：同一個主機名，或者其中一邊是另一邊的子網域。
// 受檢的是 geo.stack.com.tw、AI 引用 stack.com.tw/關於我們，那明明就是同一家——
// 2026-09-11 拿範例站自測時兩家引擎都被判成「沒有引用你」，就是只比對完整主機名害的。
export function isSameSite(a: string, b: string): boolean {
  if (!a || !b) return false;
  return a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
}

async function runOne(
  cfg: EngineConfig,
  query: string,
  domain: string,
  apiKey: string,
  maxTokens: number,
): Promise<VisibilityAnswer | null> {
  let content: string;
  let rawCitations: UrlCitation[];
  let truncated = false;
  try {
    const r = await askModel(cfg, query, apiKey, maxTokens);
    content = r.content;
    rawCitations = r.citations;
    truncated = r.truncated;
  } catch {
    return null;
  }
  if (!content) return null;

  const citations = rawCitations
    .filter((c): c is Required<UrlCitation> => c.type === 'url_citation' && !!c.url_citation?.url)
    .map((c) => ({
      url: c.url_citation.url!,
      title: c.url_citation.title || c.url_citation.url!,
      isSelf: isSameSite(hostnameOf(c.url_citation.url!), domain),
    }));

  return { engine: cfg.engine, query, answer: content, citedSelf: citations.some((c) => c.isSelf), citations, ...(truncated ? { truncated } : {}) };
}

// 對每個接好的引擎並行查詢同一個問題，個別失敗不影響其他引擎——
// 一家 API 掛了，使用者還是看得到另一家的結果，不會整組開天窗。回傳
// null 代表沒設 API key，呼叫端要自己決定怎麼呈現「沒查」跟「查了沒結果」的差別。
// maxTokens 預設 500 夠品牌題（一句介紹＋官網）用；推薦題會列好幾個對象、還常常
// 回一張表格，500 會在表格中間被截斷，呼叫端要自己加大。
export async function runVisibilityQueries(
  query: string,
  origin: string,
  maxTokens = 500,
): Promise<VisibilityAnswer[] | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;
  const domain = hostnameOf(origin);
  const results = await Promise.all(ENGINES.map((e) => runOne(e, query, domain, apiKey, maxTokens)));
  return results.filter((r): r is VisibilityAnswer => r !== null);
}

// 從一段文字猜一個能拿去問 AI 的品牌名稱：中文站標題／機構名常見「品牌｜賣點｜賣點」這種疊法，
// 取第一段最接近真實品牌名稱；沒有分隔符就整段用（截斷避免整句拿去問）。
function firstSegment(text: string): string {
  const first = text.split(/[|｜\-–—:：·・•]/)[0]?.trim() ?? '';  // 「Round2 Hair Salon · 質感美髮沙龍」
  return (first || text.trim()).slice(0, 30);
}

// <title> 是 SEO 文案，常把行銷詞疊在品牌名前面（例如「SEO GEO專業團隊｜...｜積木媒體行銷」），
// 猜出來的「品牌名」其實是句廣告詞。JSON-LD 的 Organization/LocalBusiness.name 是站方明確
// 標記給機器看的機構名，順序通常才是「品牌在前」，可信度高於 <title>，優先使用。
export function guessBrandName(title: string, orgName?: string): string {
  const org = orgName?.trim() ? cleanBrandName(firstSegment(orgName)) : '';
  if (org && !isGenericName(org)) return org;
  const t = cleanBrandName(firstSegment(title));
  return isGenericName(t) ? '' : t;
}

// 12-02 妮娜巧克力：JSON-LD 機構名是「Cona&#x27;s妮娜巧克力官方線上購物」，撇號沒還原、後面黏著「官方線上購物」，
// AI 寫「妮娜巧克力」比不到，明明有推卻判成沒推。還原 HTML 字元、拿掉結尾的「官方線上購物／官網」這類字。
export function cleanBrandName(name: string): string {
  const decoded = name
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  const cut = decoded.replace(/\s*(官方)?(線上|网上|網路)?(購物網?|商城|網站|网站|官網|官网|旗艦店|門市|購物中心)\s*$/, '').trim();
  return cut.length >= 2 ? cut : decoded.trim();
}

// 品牌的短名（「Relove私密及全身保養 官方網站」→「Relove」）：英文開頭取整段英文，不然取第一段
export function selfShortName(brandName: string): string {
  // 舊報告存的品牌名可能還是「Cona&#x27;s…」，先還原，不然會切成「Cona&」
  const name = brandName.trim().replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
  const latin = name.match(/^[A-Za-z0-9][A-Za-z0-9&.'\-]*(?:\s+[A-Za-z0-9][A-Za-z0-9&.'\-]*)*/)?.[0]?.trim();
  const head = name.split(/[\s|｜\-–—:：]/)[0]?.trim();
  const short = latin || head || name;
  return short.length >= 2 ? short : name;
}

// 「主頁」「首頁」「官方網站」不是品牌名。11-11 康寶 knorr.com/tw 的 <title> 跟機構名都只寫「主頁」，
// 拿去問 AI 變成「主頁是什麼品牌」。這種要另外判斷（geo-recommend-visibility resolveBrandName）
export function isGenericName(name: string): boolean {
  return /^(主頁|首頁|首页|主页|home|home ?page|index|首頁 ?\/ ?home|官方網站|官方网站|官網|官网|網站首頁|welcome|歡迎光臨|untitled)$/i.test(name.trim());
}

export async function checkBrandVisibility(brandName: string, origin: string, askName?: string): Promise<BrandVisibilityResult[]> {
  if (!brandName) return [];

  // 問題改成要 AI 介紹品類、產品、特色、價格、通路（品牌輪廓用），Google 另外查一次 AI 摘要。
  // 問的時候用短品牌名：<title> 猜出來的常帶「官方網站」之類的字，一般人不會這樣打。
  const short = selfShortName(brandName);
  // askName：不會被認成別的東西的寫法（identifyBrand），「Simply」單獨問會變成英文單字
  const asked = askName || short;
  const query = profileQuery(asked);
  const [llm, google] = await Promise.all([
    runVisibilityQueries(query, origin, 1800),
    fetchGoogleAio(profileGoogleQuery(asked), origin).catch(() => null),
  ]);
  if (!llm) return [];
  const answers = [...llm, ...(google?.status === 'present' ? [google.answer] : [])];

  return answers.map((a) => {
    const mentionsBrand = a.answer.includes(short);
    // 卡片標題已經寫了有沒有引用你、下面也貼了實際回答，只補標題看不出來的那種情況
    const advice = !a.citedSelf && mentionsBrand ? '它認得這個名字，但引用的是別的網站，不是你的。' : '';
    return { ...a, brandName, advice };
  });
}
