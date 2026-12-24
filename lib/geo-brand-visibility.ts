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

import { cleanBrandName, selfShortName } from './geo-self-name';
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

// 目前接的三個即時網頁搜尋模型，都用 OpenRouter 標準化過的 annotations 格式回傳引用來源，
// 所以可以共用同一套解析邏輯。
// Gemini 2026-12-15 加入（Google 原生搜尋，一題約 US$0.04）：引用網址是 vertexaisearch 的轉址、title 只有網域，
// 要先還原成真網址（resolveGeminiCitations），不然認不出官網、來源分類也會全部算成 Google。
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
  {
    engine: 'Gemini',
    model: 'google/gemini-3.8-flash',
    extra: { plugins: [{ id: 'web', engine: 'native' }] },
    reasoning: true,
  },
];
const REASONING_TOKENS = 6000;

// ── ChatGPT、Gemini 網頁版（12-16 起優先用，上面的 API 那兩條變成備援）──
// Bright Data 從台灣打開 chatgpt.com 問，一次約 US$0.0015（API 一題約 US$0.042）。12-16 拿 Relove 5 題跟
// 瀏覽器實問的 30 個品牌比：API 兩輪各中 10、7 個，網頁版抓取中 9 個，準度差不多，換它是因為便宜。
// 同題問 3 次做過，小積木說問一次就好。沒設 BRIGHTDATA_API_KEY 或抓取失敗才退回 API。
//
// Gemini 同一天也換（API 一題 US$0.041，是四家最貴）。只問原句時 5 題有 3 題沒附來源（它憑記憶答），
// 加「請附上來源網址」後 5 題都有 5～17 筆台灣來源，所以 Gemini 用加了那句的問法；ChatGPT 原句就有來源，用原句。
// Perplexity 沒換：Bright Data 停用它的抓取器，API 一題也才 US$0.006。
interface WebTarget {
  label: string;
  dataset: string;
  url: string;
  extra?: Record<string, unknown>;
  rawPrompt?: boolean; // 用客人會打的原句問
  bad?: RegExp; // 回來的不是 AI 回答，要重抓
}
const BRIGHTDATA_BASE = 'https://api.brightdata.com/datasets/v3';
const WEB_TARGETS: Record<string, WebTarget> = {
  ChatGPT: { label: 'ChatGPT（網頁版）', dataset: 'gd_m7aof0k82r803d5bjm', url: 'https://chatgpt.com/', extra: { web_search: true }, rawPrompt: true },
  Gemini: { label: 'Gemini（網頁版）', dataset: 'gd_mbz66arm2mf9cu856y', url: 'https://gemini.google.com/' },
};

// Google AI 模式（12-23 加，公司帳號的推薦題才問）：跟 AI 摘要是兩回事，Ahrefs 比過引用網址只有 13.7% 相同。
// 三個坑：有時不給 AI 回答、改給搜尋結果清單（實測 3 題 1 題）；引用只給到網站首頁；正文夾來源標籤和 Google 轉址。沒有 API 備援
export const AI_MODE = 'Google AI 模式';
export async function askAiMode(question: string, origin: string): Promise<VisibilityAnswer | null> {
  const url = `https://www.google.com/search?udm=50&q=${encodeURIComponent(question)}`;
  const got = await askWeb({ label: AI_MODE, dataset: 'gd_mcswdt6z2elth3zqr2', url, extra: { hl: 'zh-TW' }, bad: /^[\s\S]{0,60}熱門網路搜尋結果/ }, question, hostnameOf(origin));
  if (!got) return null;
  const citations = got.citations.filter((c) => !/^google\./.test(hostnameOf(c.url).replace(/^www\./, '')));
  return { ...got, citations, citedSelf: citations.some((c) => c.isSelf) };
}
const DATA_IMG = /!\[[^\]]*\]\(data:[^)]*\)/g;
function cleanAiMode(s: string): string {
  return s
    .replace(/\\?\[醒目顯示(?:開始|結束)\\?\]/g, '')
    .replace(/\u2060?[ \u00a0]*([^\n\u2060|]{1,40}?)[ \u00a0]*(?:\+\d+)?[ \u00a0]*!\[\]\(data:[^)]*\)[ \u00a0]*\1[ \u00a0]*(?:\+\d+)?/g, '')
    .replace(DATA_IMG, '')
    .replace(/\[([^\]]+)\]\(\/goto\?[^)]*\)/g, '$1')
    .replace(/[\u2060\u00a0]+/g, ' ')
    .replace(/(\S) {2,}/g, '$1 ');
}

interface WebRow {
  answer_text_markdown?: string | null;
  answer_text?: string | null;
  citations?: { url?: string; title?: string; position?: number }[] | null;
  links_attached?: { url?: string; text?: string }[] | null; // Gemini 正文裡的連結，有些沒列在 citations
}

// 表格的一格裡有換行時，一列會被拆成好多行，畫面就認不出是表格：接回同一行
function joinTableRows(s: string): string {
  const out: string[] = [];
  let row = '';
  for (const line of s.split('\n')) {
    if (row) row += ` ${line.trim()}`;
    else if (/^\s*\|/.test(line)) row = line.trim();
    else {
      out.push(line);
      continue;
    }
    if (row.length > 1 && /\|\s*$/.test(row) && cells(row) >= headCells(out, row)) {
      out.push(row.replace(/\s+/g, ' '));
      row = '';
    }
  }
  if (row) out.push(row);
  return out.join('\n');
}
const cells = (row: string) => row.split('|').length;
// 這張表上一列有幾格；第一列就看它自己
const headCells = (out: string[], row: string) => (out.at(-1)?.startsWith('|') ? cells(out.at(-1)!) : Math.min(cells(row), 3));

// 標題底線和 # 標題改粗體、拿掉跳脫字元，「[1, 2]」拆成「[1][2]」（報告和「引用指到你」都認這種寫法）
function cleanWebMarkdown(s: string): string {
  return joinTableRows(s)
    .replace(/\\([\\`*_{}[\]()#+\-.!~>|])/g, '$1')
    .replace(/^(\S.*)\n(?:-{3,}|={3,})[ \t]*$/gm, '**$1**')
    .replace(/\[(\d+(?:\s*,\s*\d+)+)\]/g, (_, n: string) => n.split(',').map((x) => `[${x.trim()}]`).join(''))
    .replace(/^#{1,6}[ \t]+(.+?)[ \t]*$/gm, (_, t: string) => `**${t.replace(/\*\*/g, '')}**`)
    .replace(/^([ \t]*)\*[ \t]+/gm, '$1- ')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ChatGPT 會在引用網址後面加 utm_source=chatgpt.com、Gemini 會加「#:~:text=引用的那句」，拿掉才跟別家引用的同一頁對得起來
function cleanCitedUrl(url: string): string {
  return url.replace(/#?:~:text=.*$/, '').replace(/([?&])utm_source=chatgpt\.com(&|(?=#)|$)/, (_, a: string, b: string) => (b === '&' ? a : ''));
}

// 回應有時是 JSON 陣列、有時一行一筆
function parseRows(text: string): WebRow[] {
  try {
    const j = JSON.parse(text) as WebRow | WebRow[];
    return Array.isArray(j) ? j : [j];
  } catch {
    return text.split('\n').flatMap((l) => {
      try {
        return l.trim() ? [JSON.parse(l) as WebRow] : [];
      } catch {
        return [];
      }
    });
  }
}

// 12-16 實測單題：ChatGPT 最久 5 分半回來；Gemini 回得來的都在 3 分半內，其他卡 20 分鐘以上都沒好，乾等沒用。
// 所以 WEB_RETRY_MS 還沒回來就同一題再送一次，兩次誰先好用誰；到 WEB_WAIT_MS 都沒有就改問 API。
const WEB_RETRY_MS = 5 * 60_000;
const WEB_WAIT_MS = 10 * 60_000;

// 送出一題：{ text }＝1 分鐘內就好了；{ id }＝還在跑，要再來問；null＝這次失敗
async function submitWeb(t: WebTarget, prompt: string, headers: Record<string, string>): Promise<{ text?: string; id?: string } | null> {
  try {
    const res = await paidFetch(`${BRIGHTDATA_BASE}/scrape?dataset_id=${t.dataset}&include_errors=true`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        input: [{ url: t.url, prompt, country: 'TW', index: 1, ...t.extra }],
        // 不要整頁 HTML（一筆 1MB 多）
        custom_output_fields: ['answer_text_markdown', 'answer_text', 'citations', 'links_attached', 'index'],
      }),
      signal: AbortSignal.timeout(120_000),
    });
    const text = await res.text();
    if (res.status === 200) return { text };
    if (res.status === 202) return { id: (JSON.parse(text) as { snapshot_id?: string }).snapshot_id };
    console.error(`[${t.label}] ${res.status} ${text.slice(0, 200)}`);
  } catch (e) {
    console.error(`[${t.label}]`, e instanceof Error ? e.message : e);
  }
  return null;
}

async function fetchWebText(t: WebTarget, prompt: string, headers: Record<string, string>): Promise<string | null> {
  const isBad = (text: string) => !!t.bad && !parseRows(text).some((r) => {
    const a = (r.answer_text_markdown || r.answer_text || '').replace(DATA_IMG, ''); // 前面常先放一排網站小圖示
    return !!a.trim() && !t.bad!.test(a);
  });
  const start = Date.now();
  const ids: string[] = [];
  const submit = async () => {
    const got = await submitWeb(t, prompt, headers);
    if (got?.id) ids.push(got.id);
    return got?.text && !isBad(got.text) ? got.text : undefined;
  };
  const first = await submit();
  if (first) return first;
  let retried = false;
  while (Date.now() - start < WEB_WAIT_MS) {
    if (!retried && (!ids.length || Date.now() - start > WEB_RETRY_MS)) {
      retried = true;
      const again = await submit();
      if (again) return again;
    }
    if (!ids.length) return null; // 兩次都送不出去或都失敗
    await new Promise((r) => setTimeout(r, 8000));
    for (const id of [...ids]) {
      // 偶爾一次連不上就下一輪再問
      const res = await paidFetch(`${BRIGHTDATA_BASE}/snapshot/${id}?format=json`, { headers, signal: AbortSignal.timeout(60_000) }).catch(() => null);
      if (res?.status === 200) {
        const text = await res.text();
        if (parseRows(text).some((r) => r.answer_text_markdown || r.answer_text) && !isBad(text)) return text;
        ids.splice(ids.indexOf(id), 1); // 跑完但沒有回答
      } else if (res && res.status !== 202 && res.status < 500 && res.status !== 429) ids.splice(ids.indexOf(id), 1);
    }
  }
  console.error(`[${t.label}] 等了 ${WEB_WAIT_MS / 60_000} 分鐘沒回來`);
  return null;
}

// null＝沒設金鑰、抓取失敗或等太久
async function askWeb(t: WebTarget, prompt: string, domain: string): Promise<VisibilityAnswer | null> {
  const key = process.env.BRIGHTDATA_API_KEY;
  if (!key) return null;
  try {
    const text = await fetchWebText(t, prompt, { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' });
    if (!text) return null;
    const r = parseRows(text)[0];
    const raw = r?.answer_text_markdown || r?.answer_text || '';
    const answer = cleanWebMarkdown(t.label === AI_MODE ? cleanAiMode(raw) : raw);
    if (!answer) return null;
    const seen = new Set<string>(); // Gemini 同一頁引用幾句就列幾次；它的正文沒有 [n]，合併不影響編號
    const citations = [...(r.citations ?? [])]
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .concat(t.rawPrompt ? [] : (r.links_attached ?? []).map((l) => ({ url: l.url, title: l.text })))
      .filter((c) => c.url)
      .map((c) => {
        const url = cleanCitedUrl(c.url!);
        return { url, title: c.title || url, isSelf: isSameSite(hostnameOf(url), domain) };
      })
      .filter((c) => t.rawPrompt || (!seen.has(c.url) && !!seen.add(c.url)));
    return { engine: t.label, query: prompt, answer, citedSelf: citations.some((c) => c.isSelf), citations };
  } catch (e) {
    console.error(`[${t.label}]`, e instanceof Error ? e.message : e);
    return null;
  }
}

// 題目沒寫「台灣」時，引擎的搜尋會抓進簡中、日本網站（2026-09-23 實測 Perplexity 引到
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

const GEMINI_REDIRECT_HOST = 'vertexaisearch.cloud.google.com';

// 轉址只回 302＋真網址，不用真的打開對方網站，也不花錢。轉址會過期，
// 還原不了就退回 title 寫的網域首頁；連網域都沒有才留原本的轉址。
async function resolveGeminiCitation(c: UrlCitation): Promise<UrlCitation> {
  const url = c.url_citation?.url ?? '';
  if (hostnameOf(url) !== GEMINI_REDIRECT_HOST) return c;
  const title = c.url_citation?.title?.trim() ?? '';
  let real = '';
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
    const loc = res.headers.get('location') ?? '';
    if (/^https?:\/\//.test(loc)) real = loc;
  } catch {}
  if (!real && /^[\w-]+(\.[\w-]+)+$/.test(title)) real = `https://${title}/`;
  return real ? { ...c, url_citation: { url: real, title: title || real } } : c;
}

// 同一個來源 Gemini 會依引用的段落重複列好幾次，還原後合併（它的回答沒有 [n] 標記，不影響編號）
async function resolveGeminiCitations(list: UrlCitation[]): Promise<UrlCitation[]> {
  const uniq = [...new Map(list.map((c) => [c.url_citation?.url, c])).values()];
  const real = await Promise.all(uniq.map(resolveGeminiCitation));
  return [...new Map(real.map((c) => [c.url_citation?.url, c])).values()];
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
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
    rawCitations = cfg.engine === 'Gemini' ? await resolveGeminiCitations(r.citations) : r.citations;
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
  // ChatGPT 網頁版用客人會打的原句問（不加「請附上來源」那串），沒給就用 query。
  // 12-24 起健檢、評價、AI 比較也都先問網頁版（原本走 API，佔了一半花費）；要等幾分鐘，呼叫端要在背景跑
  webPrompt = query,
): Promise<VisibilityAnswer[] | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;
  const domain = hostnameOf(origin);
  const results = await Promise.all(
    ENGINES.map(async (e) => {
      const web = WEB_TARGETS[e.engine.split('（')[0]];
      const got = web && (await askWeb(web, web.rawPrompt ? webPrompt : query, domain));
      return got ? { ...got, query } : runOne(e, query, domain, apiKey, maxTokens);
    }),
  );
  return results.filter((r): r is VisibilityAnswer => r !== null);
}

export { siteStem } from './brand-forms';
export { cleanBrandName, selfShortName }; // 搬到 geo-self-name（前端也要用，那支不能碰到 node:fs）

export async function checkBrandVisibility(brandName: string, origin: string, askName?: string, aiMode = false): Promise<BrandVisibilityResult[]> {
  if (!brandName) return [];

  // 問題改成要 AI 介紹品類、產品、特色、價格、通路（品牌輪廓用），Google 另外查一次 AI 摘要。
  // 問的時候用短品牌名：<title> 猜出來的常帶「官方網站」之類的字，一般人不會這樣打。
  const short = selfShortName(brandName);
  // askName：不會被認成別的東西的寫法（identifyBrand），「Simply」單獨問會變成英文單字
  const asked = askName || short;
  const query = profileQuery(asked);
  const [llm, google, mode] = await Promise.all([
    runVisibilityQueries(query, origin, 1800),
    fetchGoogleAio(profileGoogleQuery(asked), origin).catch(() => null),
    aiMode ? askAiMode(query, origin).catch(() => null) : null, // 公司帳號才問（12-23），跟推薦題一致
  ]);
  if (!llm) return [];
  const answers = [...llm, ...(google?.status === 'present' ? [google.answer] : []), ...(mode ? [mode] : [])];

  return answers.map((a) => {
    const mentionsBrand = a.answer.includes(short);
    // 卡片標題已經寫了有沒有引用你、下面也貼了實際回答，只補標題看不出來的那種情況
    const advice = !a.citedSelf && mentionsBrand ? '它認得這個名字，但引用的是別的網站，不是你的。' : '';
    return { ...a, brandName, advice };
  });
}
