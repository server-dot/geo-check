import { brandMatcher, compact, selfForms, splitByBrand } from './brand-forms';
import { askAiMode, runVisibilityQueries, hostnameOf, isSameSite, cleanBrandName, siteStem, selfShortName, type VisibilityAnswer } from './geo-brand-visibility';
import type { RealQuestionSource } from './geo-real-questions';
import { SITE_URL } from '@/lib/site';
import type { ContentMatch } from './geo-content-match';
import { fetchGoogleAio } from './geo-google-aio';
import type { SentimentResult } from './geo-sentiment';
import type { BrandPositioning } from './geo-positioning';
import type { RivalMap } from './geo-rival-map';
import type { BrandProfile } from './geo-brand-profile';
import { noteOpenRouterFailure } from './openrouter-health';
import { paidFetch } from './paid-fetch';

// ── GEO：推薦題自動查詢 ──────────────────────────────────
// 品牌能見度（geo-brand-visibility.ts）問的是「AI 認不認得你」；關鍵字能見度
// （geo-keyword-visibility.ts）問的是「這個主題底下 AI 推不推你」，但要使用者自己
// 點關鍵字才會跑——實際上大多數人不會點，報告就停在「AI 認得你」，看不到最關鍵
// 的那一頁：客戶問「有沒有推薦的 XX」時，AI 推的是誰、有沒有你。
//
// 2026-11-11 改成三步：健檢時列出候選題（網友在論壇問過的全部列出＋AI 讀首頁產生的，見 geo-real-questions.ts），
// 使用者在報告上勾最多 15 題（或自己寫），勾完才拿去問即時搜尋引擎，再從回答裡把「被點名推薦的名字」抽出來彙總。
// 網友問過＝知道有人這樣問，不知道多少人問；AI 產生的是推估——都不能包裝成需求量。
//
// 成本：每題 Perplexity、ChatGPT、Google 各問一次（11-12 起不換說法），加 1 次抽名字。
// 沒設 API key 或任一步失敗時回 null，健檢照常完成，不因為這段掛掉整份報告。

export interface RecommendQuestionResult {
  question: string;
  // 同一個意思的另一種問法（2026-11-03 數字要穩又不想每天問：每題換兩種問法一起問，
  // 樣本加倍，也才測得出「客戶不管怎麼問 AI 都會推你」）。舊結果沒有這欄。
  altQuestion?: string;
  // 題目取自網友在論壇真的問過的問題（見 geo-real-questions.ts）；沒有＝AI 產生的或使用者自己寫的
  source?: RealQuestionSource;
  // 題目從哪來：forum＝網友問過、ai＝AI 讀首頁產生、custom＝使用者自己寫。11-11 前的結果沒有這欄
  origin?: QuestionOrigin;
  // Google 這題的狀態：absent＝Google 真的沒給 AI 摘要（很多題本來就不出）、failed＝查詢失敗（逾時、額度）。
  // 原本兩種都只顯示「—」，看不出是沒有還是壞了（11-12 aiqkangber 第一題）。11-12 前的結果沒有這欄
  google?: 'present' | 'absent' | 'failed';
  aboutBrand?: boolean; // 見 PickedQuestion
  rewrittenFrom?: string; // 原題的回答一個品牌都沒提到，改成推薦問法重問（見 geo-brandless.ts）
  results: RecommendAnswer[];
}

// keyword＝短關鍵字（「私密清潔凝露推薦」），11-11 加：ChatGPT 長句題都不推 Relove，問到主力品項的短關鍵字才排第一
export type QuestionOrigin = 'forum' | 'ai' | 'keyword' | 'custom';

// 使用者在報告上勾的題目（2026-11-11 起健檢不再自動問推薦題，先列候選題讓人勾）
export interface PickedQuestion {
  question: string;
  origin: QuestionOrigin;
  source?: RealQuestionSource;
  // 題目裡就有品牌名（「Relove 凝露好用嗎」）：公司帳號做 GEO 進度表才收，用來看 AI 講的品牌資訊對不對
  aboutBrand?: boolean;
}

// 健檢時先準備好的候選題：網友在論壇問過的（全部列出，只給人看、不能勾）＋ AI 參考網友問題與首頁產生的（給人勾）
export interface RecommendCandidates {
  forum: { question: string; source: RealQuestionSource }[];
  forumAll?: RealQuestionSource[]; // 「網友相關問題」那頁：所有相關的發問（11-25 前的報告沒有）
  forumFailed?: boolean; // 論壇搜尋本身失敗（Serper 額度用完、逾時），不是沒人問
  ai: string[];
  // 短關鍵字：從首頁商品／服務分類抓「品項＋推薦」，一般人打進搜尋框的那種。11-11 前的紀錄沒有這欄
  keywords?: string[];
  more?: string[]; // 換題時按「AI 再出 10 題」加出來的（12-23：15 題全問完就沒有題可換）
  // 從檢測紀錄打開的報告也要能勾題來問：問題要拿品牌名、首頁資訊當原料，跟著存進紀錄
  input: RecommendInput;
}

export interface RecommendAnswer extends VisibilityAnswer {
  advice: string;
  // 回答「正文」裡有沒有真的點名你。citedSelf 只代表你的網址出現在引用清單裡——
  // Perplexity 一個回答會列二十筆來源，其中大多數只是它查過的資料，不是它推薦的對象。
  // 只看 citedSelf 會把「查過你」講成「推薦你」，這是整份報告最容易講錯的一句話。
  namedSelf: boolean;
}

export interface RecommendedName {
  name: string;
  count: number;      // 幾個回答裡點名了它（同一回答重複提到只算一次）
  engines: string[];  // 哪些引擎點過名
  isSelf: boolean;
  // brand＝跟你搶客人的那一家；channel＝去哪裡買／找的管道（電商、通路、評論網站、媒體）。
  // 通路不是對手，報告的排名表跟聲量佔比不算它。舊的快取結果沒有這欄，當成 brand。
  kind?: 'brand' | 'channel';
  // 點名它的回答在「題目依序攤平」之後的位置（questions[0].results 先、再 questions[1]…）。
  // 報告要做「每題你 vs 對手」「各引擎點名幾次」都靠這個；舊的快取結果沒有這欄。
  answers?: number[];
  // 哪些寫法單獨出現就確定是這家（AI 判定，見 brandForms）。畫面標示、挑理由句、認官網都用這份，不要自己拆字。
  // 12-22 以前的報告沒有，第一次打開時補（見 geo-backfill-name）
  forms?: string[];
}

export interface RecommendVisibility {
  brandName: string;
  namesV?: number; // 2＝對手以品牌計次（12-11）；沒有的舊報告第一次打開時重算，見 geo-backfill-name
  aliases?: string[]; // 見 RecommendInput.aliases
  questions: RecommendQuestionResult[];
  names: RecommendedName[];
  askedAt: string;    // ISO 時間，畫面上要標「這是幾點問的」——AI 回答會隨時間變
  totalAnswers: number;
  citedSelfCount: number;  // 引用清單裡出現你的網址的次數（寬鬆）
  namedSelfCount: number;  // 回答正文真的點名你的次數（嚴格，畫面上的標題用這個）
  // 「AI 為什麼沒推薦你」第 2 關：每題你網站上最接近的一頁（見 geo-content-match.ts）。
  // 要等爬蟲跑完才算得出來，所以是後補的；null／undefined 代表沒算出來，畫面上第 2 關就不給判斷。
  contentMatch?: ContentMatch[] | null;
  // 題目是使用者自己改過的，不是 AI 猜的——畫面上的說明文字要跟著換
  customQuestions?: boolean;
  // AI 怎麼評價你（見 geo-sentiment.ts）；跟 contentMatch 一樣是後補的
  sentiment?: SentimentResult | null;
  // AI 怎麼定位你跟前幾名對手（見 geo-positioning.ts）
  positioning?: BrandPositioning[] | null;
  // 競爭對手分析的市場定位圖：兩個軸看 AI 怎麼描述每家（見 geo-rival-map.ts）。11-17 試過的 peers（同類業者）、swot 已拿掉，舊紀錄的欄位不讀
  rivalMap?: RivalMap | null;
  aiCompare?: import('./geo-compare').AiCompare | null;
  // 11-12 拿掉「你跟某對手哪個好」的直接比較（只問得到一家、其他家沒問，畫面不一致；答案多半是「看需求」）。
  // 舊紀錄裡的 compare／compares 欄位留著不讀。
  profile?: BrandProfile | null;
  brandlessNotes?: string[]; // 哪幾題因為回答沒提到品牌被改寫重問（GEO 進度表的備註）
}

export interface RecommendInput {
  brandName: string;
  displayName?: string; // AI 讀官網判斷的品牌名（「Simply 新普利」），報告上一律用這個稱呼客戶；12-11 以前的報告沒有
  // 12-10：拿去問 AI 的寫法（「Simply 新普利」，不是只寫「Simply」）和其他也算你的叫法（「新普利」），見 identifyBrand。舊紀錄沒有
  askName?: string;
  aliases?: string[];
  title: string;
  description: string;
  h1: string[];
  leadParagraphs: string[];
  // 首頁純文字開頭。電商站的 <title> 常是「XX 線上購物」這種空話，靠標題猜出來的
  // 題目會變成「有沒有推薦的線上購物平台」；商品分類名多半在正文裡，要一起餵。
  preview: string;
  // 服務／產品頁的內文。11-11 aiqkangber.com：首頁幾乎都在講 n8n，題目全擠在 n8n，
  // LINE 機器人、AI Agent、遊戲開發這些服務只寫在服務頁。爬蟲跑完才有，舊紀錄沒有
  services?: string;
}

// 出題三處共用：服務頁內文
export function servicesBlock(input: RecommendInput): string {
  return input.services ? `\n【服務／產品頁】\n${input.services.slice(0, 2000)}\n` : '';
}

// 出題三處共用：題目要分散到不同服務
export const SPREAD_SERVICES = `- 這個網站如果有好幾種服務或產品線，題目要平均分到各項（看服務／產品頁），同一個服務、工具或品項最多佔三分之一，不要全擠在首頁最常出現的那一項。`;

const MODEL = 'openai/gpt-4.1-mini';
// 一次最多勾幾題。12-23 從 3 題改 15 題：ChatGPT、Gemini 改抓網頁版後一題問四家約 US$0.01，3 題換一題結果就翻掉，太少
export const MAX_PICKED_QUESTIONS = 15;
// 公司帳號一次最多問幾題（12-23 從 60 改 90）
export const MAX_PICKED_QUESTIONS_ADMIN = 90;
// AI 產生的候選題數量（使用者從中勾）
const AI_CANDIDATE_COUNT = 10;
const KEYWORD_COUNT = 5;

export async function askJson(prompt: string, apiKey: string, maxTokens: number, model = MODEL): Promise<string> {
  const res = await paidFetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': SITE_URL,
      'X-Title': 'GEO Check Recommend Query',
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: maxTokens,
      // 推理模型（gpt-5.x）不吃 temperature，推理要時間
      ...(model.startsWith('openai/gpt-5') ? { reasoning: { effort: 'low' } } : { temperature: 0.3 }),
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(model.startsWith('openai/gpt-5') ? 60000 : 30000),
  });
  if (!res.ok) {
    const body = await res.text();
    noteOpenRouterFailure(res.status, body);
    throw new Error(`OpenRouter 錯誤（${model}）：${body}`);
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content ?? '';
}

export function parseJson<T>(text: string): T | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]) as T;
  } catch {
    return null;
  }
}

// 題目一定不能含品牌名——含了就變成「AI 認不認得你」，不是「AI 推不推你」。
// 三種題型分開要求，避免模型三題都生「有沒有推薦的 XX」這種同型題。
function buildQuestionPrompt(input: RecommendInput, count: number, forum: string[], avoid: string[] = []): string {
  const lead = input.leadParagraphs.slice(0, 3).join('\n');
  const ref = forum.length
    ? `
【台灣網友在論壇真的問過的問題（參考用）】
${forum.map((q) => `- ${q}`).join('\n')}

這些是真人問過的。跟網站服務對得上的網友問題，要優先延伸：保留網友在意的條件（洗感、預算、在哪買、想換品牌、症狀、族群…）和他們的用字，不要換成網站的商品名或成分名。
網友沒問到的服務也要出題，不能因為網友只問了其中一項，題目就全擠在那一項。網友的條件比題型規則優先：題型分配可以不平均。
`
    : '';
  return `下面是一個網站的資訊。請站在「還不認識這個網站的一般台灣消費者」的角度，寫出 ${count} 個他們在找這類服務或資源時，會拿去問 ChatGPT 的問題。
${ref}
【網站標題】${input.title || '（無）'}
【網站描述】${input.description || '（無）'}
【主標題】${input.h1.join('／') || '（無）'}
【首頁內文摘錄】
${lead || '（無）'}
【首頁純文字開頭】
${input.preview.slice(0, 800) || '（無）'}
${servicesBlock(input)}
規則：
- 問題裡絕對不可以出現這個品牌的名稱「${input.brandName}」、網址，或任何能指向這個網站的字眼。要問的是「這一類」，不是「這一家」。
- 每一題都必須是在找「人、公司、網站、頻道、課程或服務」——也就是 AI 回答時會列出一串名字的那種問題。不要問技術怎麼做、工具怎麼選、服務要怎麼挑（例如「A 跟 B 該怎麼選」「怎麼設定 X」「XX 服務要怎麼挑」），那種題目 AI 只會講方法，不會推薦任何人。
${SPREAD_SERVICES}
- 用台灣人的口語，像真的在跟 AI 聊天，每題 15 到 40 字。
- 題型平均分配成三種，每種 ${Math.ceil(count / 3)} 題左右；同一種題型也要問不同的需求或情境，不要只換幾個字：
  1. 推薦型：「有沒有推薦的…」
  2. 選擇型：「台灣哪幾個…比較好」「…要怎麼挑」
  3. 情境型：「我是…（一個具體身分或處境），想…，有什麼推薦」
- 先判斷這個網站是哪一種，再決定題目要 AI 列出哪一種名字：
  - 賣商品的品牌或網路商店（保養品、服飾、食品、3C…）：問「哪個牌子／哪些品牌／哪裡買」，不要問「哪些人」「工作室」——那樣 AI 會列診所、店家或達人，商品品牌根本不會出現。
  - 個人品牌、工作室、顧問、講師、接案者：問「誰／哪些人／顧問／工作室」，不要寫成「公司」——寫成公司 AI 只列公司行號，個人和小工作室問不出來。
  - 公司或店家提供的服務（餐廳、診所、代理商、系統商…）：問「哪幾家／哪間」。
  - 看不出來就用「哪些」「有什麼推薦」這種不限型態的說法。
- 主題要貼著這個網站實際在賣、在做的東西（看內文與商品分類，不要只看標題），不要泛到「AI 工具推薦」「線上購物平台」這種太大的題。
${PRODUCT_NOT_CONTENT}
${avoid.length ? `- 下面這些題已經有了，不要重複，也不要只換幾個字；要問別的需求、別的服務項目或別種客人：
${avoid.map((q) => `  ・${q}`).join('\n')}
` : ''}- 上面網友的問題如果在問食譜、做法、心得，跟這個網站賣的東西無關，就不要跟著問。

只回傳 JSON：{"questions":["問題一","問題二","…"]}`;
}

// forum：網友在論壇問過的問題，給 AI 參考（11-11 小積木：網友題只列出來看，勾的是 AI 參考它們產生的題目）
export async function generateRecommendQuestions(input: RecommendInput, apiKey: string, count = AI_CANDIDATE_COUNT, forum: string[] = [], avoid: string[] = []): Promise<string[]> {
  const raw = await askJson(buildQuestionPrompt(input, count, forum, avoid), apiKey, 2000);
  const parsed = parseJson<{ questions?: unknown }>(raw);
  const list = Array.isArray(parsed?.questions) ? parsed!.questions : [];
  const brand = input.brandName.toLowerCase();
  return list
    .filter((q): q is string => typeof q === 'string')
    .map((q) => q.trim())
    .filter((q) => q.length >= 8 && q.length <= 80)
    // 模型偶爾還是會把品牌名塞進去，塞了就丟掉這題，不要拿去問
    .filter((q) => !brand || !brandTokens(input.brandName).some((t) => q.toLowerCase().includes(t)))
    // 只問「怎麼挑／怎麼選」、沒要名單的題，AI 只會講方法（規則寫了模型還是會出，11-11 aiqkangber 兩題）
    .filter((q) => !/(怎麼|如何|要怎樣)(挑|選)/.test(q) || /推薦|哪(幾|些|家|間|個|裡)|誰/.test(q))
    .filter((q, i, arr) => arr.indexOf(q) === i && !avoid.includes(q))
    .slice(0, count);
}

// 品牌官網常放大量食譜、文章、教學（康寶首頁幾乎都是食譜），那是行銷內容，不是它賣的東西。
// 11-11 康寶實測：題目全變成「家常菜食譜網站推薦」「洋蔥切法推薦」，AI 當然不會推一個調味料品牌。出題三處共用這條
export const PRODUCT_NOT_CONTENT = `- 品牌官網上的食譜、文章、教學、部落格、實測心得是行銷內容，不是它賣的東西（例如網站寫了一篇「AI 短劇怎麼做」，不代表它賣 AI 短劇製作）。要找的是這個品牌實際販售的商品或服務類別（看選單或分類裡的「產品」「商品」「服務」，以及商品名，例如調味料品牌→「雞粉」「高湯塊」「濃湯」，不是「家常菜食譜」）。`;

// 品牌要怎麼寫去問 AI 才不會被認成別的東西、還有哪些叫法算你。
// 12-10 Simply 新普利：程式把名字切成「Simply」去問，Google 回「簡單地、簡直、只不過」；m2 美度變成貨幣供給量和 Apple M2 晶片，
// HH、ALL IN、X 也一樣。AI 只寫「新普利」時又認不出是自家。哪段是品牌名、哪段是品類詞要看內容，交給 AI 判斷，不用規則切。
// 失敗時回空物件，後面照舊用短名。
export async function identifyBrand(
  vis: { title: string; orgName?: string; description: string; h1: string[]; preview: string },
  origin: string,
  brandName: string,
  apiKey: string | undefined,
): Promise<{ displayName?: string; askName?: string; aliases?: string[]; notSite?: string; failed?: boolean }> {
  if (!apiKey) return {};
  const site = [vis.title, vis.orgName, vis.description, vis.h1.join('／'), vis.preview.slice(0, 1200)].filter(Boolean).join('\n');
  const prompt = `下面是一個台灣品牌的官網資訊。我要拿品牌名去問 AI 和 Google「○○ 是什麼」，名字不能被認成別的東西。

【網址】${origin}
【官網文字】
${site}

先判斷 page：抓到的這頁是不是這個品牌真正的網站內容。
- 錯誤頁（404、找不到網頁）、主機的等待或驗證頁、維護中、網域停放或出售、伺服器預設頁：page 寫 "no"，why 用 10 個字以內說是什麼頁，其他欄位留空。
- 只要標題或文字看得出是哪個品牌的網站，就算文字很少，也是 "yes"。品牌名剛好像錯誤訊息，但內容是在介紹自己的商品或服務，也是 "yes"。

page 是 yes 才回傳下面三項：
0. name：這個品牌叫什麼名字，會直接當成報告標題給品牌自己的人看。
- 讀官網文字判斷，不要整段照抄網頁標題，標題常黏著標語和別的字。
- 只要品牌名本身。它賣的東西（品類詞）、商品名、系列名、型號、標語、「官網」都不是品牌名（「晨禾Morni燕麥官方網站」→「晨禾 Morni」）。
- 但品類詞本來就是店名或公司名的一部分、拿掉就不是這家的，要留著（「鼎泰豐小籠包」→「鼎泰豐」；「阿明髮廊」→「阿明髮廊」）。
- 官網上同時有中文名和英文名就一起寫，中間空一格。
1. ask：拿去問的寫法。
- 用一般台灣人叫這個品牌的名字，不加「官網」「官方網站」、不加標語。
- 名字單獨看就知道是這個品牌（例如「晨禾」「Morni」）：只寫名字。
- 名字是常見英文單字、一兩個字母、或跟別的東西同名：官網上有另一個語言的品牌名就一起寫（例如「晨禾 Morni」）；沒有的話，在名字後面空一格加上它最主要賣的東西（例如「ABC 鞋店」）。
2. aliases：AI 回答裡可能單獨出現、看到就能確定是這個品牌的其他叫法（中文名、英文全名、簡稱）。
- 先去掉名字後面的品類詞，再把中文名和英文名拆開各列一個（「晨禾Morni燕麥」→「晨禾」「Morni」），因為 AI 常只寫其中一個。
- 每一個都要檢查：一篇沒提到這個品牌的文章，會不會也出現這個詞？會就不要放（品類詞、成分、商品種類一定會，例如「燕麥」「保養品」；常見英文單字也會）。
- 不要放商品名、公司名、網址。沒有就給空陣列。
- 三項用到的品牌名都要是官網文字裡真的有出現的。

只回傳 JSON：{"page":"yes|no","why":"…","name":"…","ask":"…","aliases":["…"]}`;
  // 沒回應就再問一次；兩次都沒有就回 failed，由呼叫端停下來，不拿標題切出來的字頂替（12-22「One moment」就是這樣變成品牌名）
  for (let i = 0; i < 2; i++) {
    try {
      const p = parseJson<{ page?: unknown; why?: unknown; name?: unknown; ask?: unknown; aliases?: unknown }>(await askJson(prompt, apiKey, 250, 'openai/gpt-4.1')); // mini 會把「乳清」這種品類詞當成別名（12-10 實測）
      if (p?.page === 'no') return { notSite: typeof p.why === 'string' && p.why.trim() ? p.why.trim().slice(0, 20) : '不是官網內容' };
      if (p?.page === 'yes' && typeof p.name === 'string' && p.name.trim()) return checkedIdentity(p, brandName, `${site}\n${brandName}`);
    } catch {}
  }
  return { failed: true };
}

// AI 回的名字要對得上官網：ask 至少有一段出現在官網文字裡，aliases 每個都要整段出現；英文太短（HH、m2）的叫法會誤中別的字，不收
export function checkedIdentity(p: { name?: unknown; ask?: unknown; aliases?: unknown } | null, brandName: string, site: string): { displayName?: string; askName?: string; aliases?: string[] } {
  const text = compact(site);
  // 品牌名由 AI 判斷，程式不否決、不改它的答案
  const name = typeof p?.name === 'string' ? p.name.trim() : '';
  const nameOk = name.length > 0;
  const ask = typeof p?.ask === 'string' ? cleanBrandName(p.ask.trim()) : '';
  const first = compact(selfShortName(brandName || name));
  const askOk = ask.length >= 2 && [...ask].length <= 24 && ask.split(/\s+/).some((w) => compact(w).length >= 2 && (compact(w) === first || text.includes(compact(w))));
  const aliases = (Array.isArray(p?.aliases) ? p.aliases : [])
    .filter((a): a is string => typeof a === 'string')
    .map((a) => a.trim())
    .filter((a) => [...a].length <= 24 && text.includes(compact(a)) && (/[^\x00-\x7f]/.test(a) ? compact(a).length >= 2 : compact(a).length >= 4));
  return { ...(nameOk ? { displayName: name } : {}), ...(askOk ? { askName: ask } : {}), ...(aliases.length ? { aliases: [...new Set(aliases)].slice(0, 6) } : {}) };
}

// 短關鍵字：一般人在 Google、ChatGPT 打的「品項＋推薦」。要抓網站實際在賣的具體品項（凝露、慕斯、植牙），
// 不要大類（保養品、清潔用品）——11-11 實測 ChatGPT 問「私密保養品推薦」不推 Relove，問「私密清潔凝露推薦」排第一。
export async function generateKeywordQuestions(input: RecommendInput, apiKey: string, count = KEYWORD_COUNT): Promise<string[]> {
  const prompt = `下面是一個網站的資訊。請列出 ${count} 個台灣人在 Google 或 ChatGPT 找這類東西時會直接打的短關鍵字，格式是「品項＋推薦」。

【網站標題】${input.title || '（無）'}
【網站描述】${input.description || '（無）'}
【主標題】${input.h1.join('／') || '（無）'}
【首頁內文摘錄】
${input.leadParagraphs.slice(0, 3).join('\n') || '（無）'}
【首頁純文字開頭】
${input.preview.slice(0, 1200) || '（無）'}
${servicesBlock(input)}
規則：
- 品項要是這個網站實際在賣、在做的具體東西（看商品分類、商品名裡的品項字，例如「私密清潔凝露」「私密處清潔慕斯」「台北植牙」），不要大類（「保養品」「清潔用品」「服務」）。
- 用一般人會打的通稱：把商品名去掉品牌系列名、成分、功效字，只留「用途＋品項」。例如商品「胺基酸私密潔淨凝露」→「私密清潔凝露推薦」；「緊依偎私密修護精華」是系列名，不能用「緊依偎」。不要出現成分（胺基酸、益生菌、蛋白酵素…）。
- 主力品項優先：服務／產品頁列的、首頁放最前面的那幾種。
${SPREAD_SERVICES}
${PRODUCT_NOT_CONTENT}
- 不能有品牌名「${input.brandName}」或任何品牌名、型號；不要行銷形容詞。
- 每個 4 到 16 字，結尾是「推薦」（服務業可用「推薦」或「哪裡好」）。
- 這個網站是接案、客製、顧問、工作室這類「找人幫你做」的服務時，關鍵字要帶出「找人做」：用「接案」「代做」「顧問」「工作室」「外包」這類字（例如「n8n 接案推薦」「LINE 機器人開發外包推薦」「AI 自動化顧問推薦」），不要只寫「客服自動回覆推薦」「電商訂單自動化推薦」——那種問法 AI 推的是現成軟體（ERP、客服系統），不是同業。
- 不要重複同一個品項。

只回傳 JSON：{"keywords":["…","…"]}`;
  const parsed = parseJson<{ keywords?: unknown }>(await askJson(prompt, apiKey, 300));
  const brand = input.brandName.toLowerCase();
  return (Array.isArray(parsed?.keywords) ? parsed!.keywords : [])
    .filter((k): k is string => typeof k === 'string')
    .map((k) => k.replace(/[「」"']/g, '').trim())
    .filter((k) => k.length >= 4 && k.length <= 20 && (!brand || !k.toLowerCase().includes(brand)))
    .filter((k, i, arr) => arr.indexOf(k) === i)
    .slice(0, count);
}

// 每題再生一種「意思一樣、說法不同」的問法。一次便宜呼叫；失敗就只用原本的問法。
// 兩句最長的共同連續字數。換說法要真的換：11-11 小積木抓到「預算有限」→「預算不多」這種只換一兩個字的
function longestCommonRun(a: string, b: string): number {
  let best = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      let k = 0;
      while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) k++;
      if (k > best) best = k;
    }
  }
  return best;
}
const MAX_SHARED_RUN = 5; // 跟原句連續 6 字以上相同就算沒換
const PARAPHRASE_MODEL = 'openai/gpt-5.6-luna';

export async function paraphraseQuestions(questions: string[], brandName: string, apiKey: string): Promise<(string | null)[]> {
  if (questions.length === 0) return [];
  const prompt = `下面是幾個一般台灣消費者會拿去問 AI 的問題。請替每一題寫一個「意思一樣、但像另一個人問」的問法。

規則：
- 意思不能變：問的對象、條件（地區、族群、預算、需求）都要保留。
- 要真的換：
  1. 主要名詞換一種說法（例如「清潔品」→「洗劑」，「預算有限」→「錢不多」，「平價」→「便宜」）
  2. 句型換掉（「有沒有推薦的…」→「…哪個牌子好」；「我是學生…有推薦嗎」→「學生黨…用哪款」）
  3. 跟原句不能有連續 6 個字一樣
- 不能出現「${brandName}」或任何能指向特定品牌的字。
- 台灣口語，10 到 40 字。

例（別的領域，只示範換法）：
原：我是上班族，預算有限，想找台北好的植牙診所，有推薦嗎？
換：小資族在台北要做植牙，哪間診所便宜又不會踩雷？

${questions.map((q, i) => `[${i}] ${q}`).join('\n')}

只回傳 JSON：{"alts":["…","…"]}，順序跟上面一樣。`;
  const brand = brandName.toLowerCase();
  const ok = (q: string, a: string) =>
    a.length >= 8 && a.length <= 80 && a !== q && !(brand && a.toLowerCase().includes(brand)) && longestCommonRun(q, a) <= MAX_SHARED_RUN;
  const once = async (): Promise<(string | null)[]> => {
    // gpt-4.1-mini 換說法只會換一兩個字（11-11 實測連「不能有連續 6 字相同」都做不到），用推理模型寫
    const parsed = parseJson<{ alts?: unknown }>(await askJson(prompt, apiKey, 4000, PARAPHRASE_MODEL));
    const alts = Array.isArray(parsed?.alts) ? parsed!.alts : [];
    return questions.map((q, i) => {
      const a = typeof alts[i] === 'string' ? (alts[i] as string).trim() : '';
      return ok(q, a) ? a : null;
    });
  };
  try {
    // 沒換夠的再重寫一次（temperature 0.3，第二次會不一樣）；還是不夠就這題只問原問法
    const first = await once();
    if (first.every((a) => a !== null)) return first;
    const second = await once().catch(() => questions.map(() => null));
    return first.map((a, i) => a ?? second[i]);
  } catch {
    return questions.map(() => null);
  }
}

// 從回答文字抽「被具體點名推薦的名字」。引用來源的網域彙總（geo-cited-domains.ts）
// 是客觀的，但 youtube.com、vocus.cc 這種平台網域看不出 AI 到底推了誰——
// 回答正文裡寫的「AI 說人話」「雷蒙」才是客戶會記得的名字，這一步就是抓那個。
// 主觀判斷，所以畫面上要保留回答原文讓人核對。
// 12-24 小積木定案：AI 點名的都是品牌，都進排名；只有「平台」拿出來（出任務是品牌沒錯，但它是平台）。
// 在這之前現成軟體、開店系統也被拿出來，戰國策、Cyberbiz、Zapier 都不在排名裡。
const PLATFORM_DEF = `讓人在上面找別人的服務、買別家的東西、看別人內容的地方——接案媒合平台、人力銀行、網路商城（蝦皮、momo）、連鎖通路和百貨（屈臣氏、寶雅）、社群平台、論壇、媒體、部落格、評比網站；以及只是被引用意見的醫師、專家、網紅。`;

function buildNamePrompt(answers: { engine: string; question: string; answer: string }[], brandName: string, domain: string, about: string): string {
  const blocks = answers
    .map((a, i) => `[${i}] 引擎：${a.engine}\n問題：${a.question}\n回答：\n${a.answer}`)
    .join('\n\n---\n\n');
  return `我們在幫「${brandName}」（${domain}）做檢測：拿推薦類問題去問 AI，看 AI 推了誰。下面是幾個 AI 搜尋引擎的回答。請從每個回答裡，抽出「被具體推薦或點名的對象」，並標出它是哪一種。
${about ? `\n${brandName} 的官網這樣介紹自己（用來判斷誰跟它是同一類）：\n${about}\n` : ''}
三種類型：
- "self"：就是 ${brandName}（${domain}）這個網站自己。中文名、英文名、日文名、簡稱、分店、它自己的商品系列都算（AI 常只寫簡稱或另一種語言的名字）。名字裡只是剛好有同樣的字（例如都有 Hair Salon）但是別家店，不算；它代理或販售的別家品牌，也不算。
- "brand"：公司、工作室、店家、顧問、課程、商品的牌子、軟體或系統的牌子（開店系統、ERP、客服系統、排程工具都算）。
- "channel"：只是平台或通路，不是品牌對手：${PLATFORM_DEF}

規則：
- 絕對不要抽：軟體／工具／技術名稱（n8n、OpenAI、Claude、Zapier 這類）、成分或原料名、泛稱（「線上課程平台」「藥妝店」「官方文件」）、文章標題。
- 抽的是「誰」，不是「哪篇文章」：回答寫「TheAI學院的 n8n 完整教學」就抽「TheAI學院」；寫「【n8n 中文教學】從零打造…」這種標題，要抽發這篇的網站或作者，抽不出來就跳過。
- 抽品牌，不是抽商品：回答寫「晨禾Morni 高纖燕麥飲EX」就抽「晨禾Morni」，商品名、系列名、型號、規格都不要帶。只有商品名、看不出是哪個品牌的才寫商品名。同一個品牌推了好幾款商品，只列一次。
- 同一個對象的不同寫法（「屈臣氏 Watsons」「屈臣氏台灣（Watsons）Blog」）只算一個，用最短、最常見的那個名字。
- 名字照回答裡的寫法，不要翻譯；同一回答重複出現只列一次。
- 分不清時就是 brand。
- 沒有具體點名就給空陣列。

${blocks}

只回傳 JSON：{"answers":[{"index":0,"names":[{"name":"…","type":"brand"},{"name":"…","type":"channel"},{"name":"…","type":"self"}]},{"index":1,"names":[]}]}`;
}

// 同一個對象常被不同回答寫成不同長度的名字（「AIJOB」vs「AIJOB 企業 AI 導入顧問」、
// 「智賦 AI 科技」vs「智賦 AI 科技的企業流程自動化顧問」）。分成兩列會讓名單看起來
// 又長又重複，而且次數被拆開，等於低估了真正常被推的那幾家。這裡把「短的是長的
// 子字串」視為同一個對象，保留較短的寫法當代表。
function normalizeForMerge(name: string): string {
  return name.toLowerCase().replace(/[\s·・、,，.。（）()【】「」《》:：\-—–_]/g, '');
}

// 中英並列的品牌，不同批次會寫成不同順序（「婦潔 (VIGILL)」「VIGILL 婦潔」、「施巴 SEBAMED」「Sebamed 施巴」）
// 或多帶一段系列名（「HH」「HH 草本新淨界」），子字串比對抓不到。拆成中文段＋英文字，
// 短名的每一段都出現在長名裡就算同一個。
function nameTokens(name: string): string[] {
  return (name.toLowerCase().match(/[\u4e00-\u9fff]+|[a-z0-9]+/g) ?? []).filter(Boolean);
}
function tokenSubset(short: string, long: string): boolean {
  const a = nameTokens(short);
  const b = new Set(nameTokens(long));
  return a.length > 0 && a.every((t) => b.has(t));
}

// 每份回答分開抽，同一家會出現好幾種寫法（「船井」「船井生醫」「MIHONG 米鴻」「MIHONG」）。是不是同一家要看意思，
// 交給 AI 一次看完整份名單；12-11 Simply 那份 MIHONG 3 次被算成 2 次。回傳「寫法 → 代表名」，失敗回空表，照舊用字面合併。
export async function groupSameBrand(names: string[], apiKey: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (names.length < 2) return out;
  const prompt = `下面是從幾份 AI 回答抽出來的品牌名單。請找出「同一個品牌的不同寫法」（中文名／英文名、簡稱／全名、有沒有帶公司或商品字）。

${names.map((n, i) => `(${i}) ${n}`).join('\n')}

規則：
- 確定是同一個品牌才放一組；只是名字像、同一個品類、同集團的不同品牌，都不算。不確定就不要放。
- 只列有兩個以上寫法的組。name 從那一組的寫法裡挑一個：品牌名完整、不帶商品名的。

只回傳 JSON：{"groups":[{"ids":[0,3],"name":"…"}]}`;
  const p = parseJson<{ groups?: { ids?: unknown; name?: unknown }[] }>(await askJson(prompt, apiKey, 3000, 'openai/gpt-4.1').catch(() => ''));
  for (const g of Array.isArray(p?.groups) ? p!.groups! : []) {
    const members = [...new Set((Array.isArray(g.ids) ? g.ids : []).map(Number))].map((i) => names[i]).filter(Boolean);
    if (members.length < 2 || members.some((m) => out.has(m))) continue;
    const rep = members.find((m) => m === g.name) ?? members[0];
    for (const m of members) out.set(m, rep);
  }
  return out;
}

// 每一家的叫法：哪些寫法單獨出現，就確定是在講它。「亞瑞特數位社群行銷 Arete」的 Arete 算，「Pinpoint 行銷」的「行銷」不算——
// 這要看懂意思才分得出來，交給 AI；程式只核對這個寫法真的是名字的一部分、也真的出現在回答裡（防編造）。
// 失敗回空表：報告沒有 forms，畫面只認全名，下次打開再補。
export async function brandForms(brands: { name: string; seen?: string[] }[], answers: string[], apiKey: string): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const BATCH = 40;
  const texts = answers.map(compact);
  const starts: number[] = [];
  for (let s = 0; s < brands.length; s += BATCH) starts.push(s);
  await Promise.all(
    starts.map(async (start) => {
      const part = brands.slice(start, start + BATCH);
      const spell = part.map((b) => [...new Set([b.name, ...(b.seen ?? [])])]);
      const prompt = `下面是 AI 回答裡提到的品牌、公司、人或網站，斜線隔開的是同一家的不同寫法。請替每一家列出「單獨出現在文章裡，讀者就能確定是在講這一家」的叫法。

${spell.map((s, i) => `(${i}) ${s.join(' / ')}`).join('\n')}

規則：
- 叫法只能從上面的寫法取：整個名字、其中的中文名、英文名、去掉公司或行業字的簡稱、括號裡的別名或人名。照抄，不要翻譯、不要自己造。
- 一般字詞不能單獨當叫法：行業字（行銷、數位、科技、設計、影像、學院）、品類字（線上課程、短影音、凝露）、通用英文字（Digital、Studio、Marketing、Cross、Academy、Group）、地名。去掉這些字之後如果只剩一般字詞，就只列整個名字。
- 名字裡借用了別家大品牌或平台的字（「TikTok Academy」的 TikTok、「Meta 官方認證資源」的 Meta），那個字不能單獨當叫法。
- 不確定就不要列，寧可少列。
- 每一家都要回，整個名字一定要列。

只回傳 JSON：{"brands":[{"id":0,"forms":["…","…"]}]}`;
      const p = parseJson<{ brands?: { id?: unknown; forms?: unknown }[] }>(await askJson(prompt, apiKey, 3500, 'openai/gpt-4.1').catch(() => ''));
      for (const r of Array.isArray(p?.brands) ? p!.brands! : []) {
        const i = Number(r.id);
        if (!part[i] || !Array.isArray(r.forms)) continue;
        const whole = spell[i].map(compact);
        const ok = r.forms
          .filter((f): f is string => typeof f === 'string')
          .map((f) => f.trim())
          .filter((f) => compact(f).length >= 2 && whole.some((w) => w.includes(compact(f))) && texts.some((t) => t.includes(compact(f))));
        out.set(part[i].name, [...new Set([...spell[i], ...ok])]);
      }
    }),
  );
  return dropMisreads(out, answers, apiKey);
}

// 短叫法會撞到一般句子（店名「有木」↔「已經有木桌板」），光看名字判斷不出來：把它單獨出現的句子拿給 AI 看，
// 只要有一處不是在講那家，這個叫法就不用（寧可少標）。這一步失敗，短叫法全部不用。
const SHORT_FORM = 4;
async function dropMisreads(forms: Map<string, string[]>, answers: string[], apiKey: string): Promise<Map<string, string[]>> {
  const text = answers.join('\n').replace(/\s+/g, ' ');
  const items: { brand: string; form: string; at: string }[] = [];
  for (const [brand, list] of forms) {
    for (const form of list) {
      // 全名只有兩個字的也要看（店名就叫「有木」）
      if ([...compact(form)].length > (form === brand ? 2 : SHORT_FORM)) continue;
      const longer = list.filter((x) => x !== form && x.toLowerCase().includes(form.toLowerCase()));
      const seen = new Set<string>();
      for (const s of splitByBrand(text, brandMatcher([], [form, ...longer])).reduce<{ pos: number; hits: number[] }>((acc, seg) => {
        if (seg.who && compact(seg.text) === compact(form)) acc.hits.push(acc.pos);
        return { pos: acc.pos + seg.text.length, hits: acc.hits };
      }, { pos: 0, hits: [] }).hits) {
        const at = `${text.slice(Math.max(0, s - 12), s)}【${text.slice(s, s + form.length)}】${text.slice(s + form.length, s + form.length + 12)}`;
        if (!seen.has(at)) items.push({ brand, form, at });
        seen.add(at);
      }
    }
  }
  if (items.length === 0) return forms;
  const bad = new Set<string>();
  const checked = new Set<number>();
  const BATCH = 80;
  const starts: number[] = [];
  for (let s = 0; s < items.length; s += BATCH) starts.push(s);
  await Promise.all(
    starts.map(async (start) => {
      const part = items.slice(start, start + BATCH);
      const prompt = `下面每一條是文章裡的一小段，【】框起來的字，是不是在指後面寫的那個品牌（公司、人、網站）？

${part.map((x, i) => `(${i}) …${x.at}… ← ${x.brand}`).join('\n')}

- 框起來的字其實是一般詞、是前後字剛好連在一起、或是在講別的東西，算「不是」。
- 網址裡出現、或是品牌名後面接商品名，仍然算「是」。

每一條都要回：read 寫把【】連同前後字讀順之後，那個位置實際是什麼詞（10 字內），ok 填 true（是在指那個品牌）或 false。
只回傳 JSON：{"rows":[{"id":編號,"read":"…","ok":布林值}]}`;
      // 12-22 不要在格式裡放編號範例：原本寫 {"no":[3,8]}，模型每次都照抄 3 和 8
      const p = parseJson<{ rows?: { id?: unknown; ok?: unknown }[] }>(await askJson(prompt, apiKey, 4000, 'openai/gpt-4.1').catch(() => ''));
      for (const r of Array.isArray(p?.rows) ? p!.rows! : []) {
        const x = part[Number(r.id)];
        if (!x || typeof r.ok !== 'boolean') continue;
        checked.add(start + Number(r.id));
        if (!r.ok) bad.add(`${x.brand}\n${x.form}`);
      }
    }),
  );
  // 沒回到的那幾條當作沒確認過，也不用
  items.forEach((x, i) => {
    if (!checked.has(i)) bad.add(`${x.brand}\n${x.form}`);
  });
  return new Map([...forms].map(([brand, list]) => [brand, list.filter((f) => !bad.has(`${brand}\n${f}`))]));
}

// 哪些是平台：整份名單合併好再分，一家只判一次。每則回答分開判時同一家會判成不同類（出任務 5 次平台、2 次品牌，
// 程式又只採第一次的，結果排名第 1）。只叫 AI「挑出平台」會把自稱平台的工具（Buffer）挑走、漏掉出任務，
// 所以每一家都要它說是哪一類。回傳平台的名字；失敗回 null，退回逐則判斷的多數決。
const PLATFORM_TYPES = ['媒合', '求職', '賣場', '社群', '媒體', '專家'];
export async function findPlatforms(names: string[], answers: string[], brandName: string, about: string, apiKey: string): Promise<Set<string> | null> {
  // 只看名字會猜錯（出任務被猜成公司），附上回答裡講到它的那段；引用網址也留著，看得出是在哪個網站上
  const said = (name: string) => {
    const hit = answers.find((a) => a.includes(name));
    const at = hit?.indexOf(name) ?? -1;
    return hit ? hit.slice(Math.max(0, at - 30), at + name.length + 90).replace(/\s+/g, ' ') : '';
  };
  const BATCH = 60;
  const starts: number[] = [];
  for (let s = 0; s < names.length; s += BATCH) starts.push(s);
  const parts = await Promise.all(
    starts.map(async (start) => {
      const part = names.slice(start, start + BATCH);
      const prompt = `下面是 AI 回答推薦類問題時點名的對象，請逐一判斷它是哪一類。
${about ? `\n這些問題是替「${brandName}」問的，它的官網這樣介紹自己：\n${about}\n` : ''}
${part.map((n, i) => `(${i}) ${n}${said(n) ? `｜回答原文：…${said(n)}…` : ''}`).join('\n')}

類別（只看它本身做什麼生意，不看名字裡有沒有「平台」兩個字）：
- 公司：自己提供服務的公司、工作室、店家、診所、顧問、個人接案者、課程或補習班
- 商品：實體商品的牌子
- 軟體：軟體、系統、線上工具的牌子，包含 AI 工具、自動化工具、社群排程工具、ERP、客服系統、開店系統
- 媒合：讓人在上面找接案者、找店家、找專家的平台（出任務 Tasker、PRO360、Upwork）。在平台上接案的那個人或工作室，本身是「公司」
- 求職：人力銀行、求職和職涯網站
- 賣場：賣很多家品牌的網路商城、連鎖通路、百貨
- 社群：社群網站、論壇
- 媒體：新聞、雜誌、部落格、評比網站、內容訂閱平台
- 專家：問的是商品，回答引用他意見的醫師、學者、網紅。自己接案、開課、當顧問的人，填「公司」
不認得的，從名字看比較像哪一類就填哪一類，看不出來填「公司」。

每一個都要回，me 填「${brandName}」自己是哪一類。
只回傳 JSON：{"me":"類別","rows":[{"id":編號,"type":"類別"}]}`;
      const p = parseJson<{ me?: unknown; rows?: { id?: unknown; type?: unknown }[] }>(await askJson(prompt, apiKey, 2500, 'openai/gpt-4.1').catch(() => ''));
      if (!Array.isArray(p?.rows) || p.rows.length < part.length) return null;
      // 客戶自己就是平台或媒體時，同類的是對手，不拿掉
      return p.rows.filter((r) => PLATFORM_TYPES.includes(String(r.type)) && r.type !== p.me).map((r) => part[Number(r.id)]).filter(Boolean);
    }),
  );
  return parts.some((x) => x === null) ? null : new Set(parts.flatMap((x) => x!));
}

export async function extractRecommendedNames(
  answers: { engine: string; question: string; answer: string; citations: { url: string; isSelf: boolean }[] }[],
  brandName: string,
  domain: string,
  apiKey: string,
  about = '',
  aliases: string[] = [],
): Promise<RecommendedName[]> {
  if (answers.length === 0) return [];
  // 2026-11-10 每題加了第二種問法後一次是 15 份回答，整包丟給模型會把所有名字塞進 index 0
  // （Relove：40 個名字全部 count 1、answers [0]，排名變成照字母排，大牌跟小牌一樣 1 次）。
  // 改成每 5 份一批平行抽，index 再加回批次起點；某一批失敗只少那幾份，不會整份名單變空。
  // 11-17 aiqkangber：5 份一批時模型把編號對錯——Google 第 3 題的品牌（橙設、戰國策、PeakQi）被記到前一份 ChatGPT，
  // Google 那欄變成「—」，ChatGPT 那欄顯示的其實是 Google 的名單；長回答裡的表格、分隔線讓模型數錯塊。
  // 改成一份回答一次（平行），不用靠模型回對編號；多出來的成本是每份多送一次指示文字，gpt-4.1-mini 一次健檢多不到 US$0.01。
  const BATCH = 1;
  const batches: number[] = [];
  for (let s = 0; s < answers.length; s += BATCH) batches.push(s);
  const rows = (
    await Promise.all(
      batches.map(async (start) => {
        try {
          const raw = await askJson(buildNamePrompt(answers.slice(start, start + BATCH), brandName, domain, about), apiKey, 1600);
          const parsed = parseJson<{ answers?: { index?: number; names?: unknown }[] }>(raw);
          const got = Array.isArray(parsed?.answers) ? parsed!.answers : [];
          // 一批只有一份：模型回什麼 index 都算這一份（它偶爾回 1），名字全收
          return got.map((r) => ({ ...r, index: start }));
        } catch {
          return [];
        }
      }),
    )
  ).flat();

  // 先逐筆收集，count 用「出現在哪幾個回答」的集合大小算，不是出現次數累加——
  // 合併同義名稱時才不會把同一個回答裡的兩種寫法算成兩次。
  type Entry = { name: string; norm: string; answers: Set<number>; engines: Set<string>; isSelf: boolean; platformVotes: number; votes: number; seen: Set<string> };
  const entries: Entry[] = [];
  const byNorm = new Map<string, Entry>();
  // 題目裡本來就在問的東西（n8n、Pinecone…）不是「被推薦的人」，模型再怎麼交代
  // 還是會抽出來，這裡用題目文字反過來擋掉；超過 24 字的多半是文章標題，也不要
  // （括號補充不算字數：「XX 工作室（某平台接案團隊）」先去掉括號，不然名字會被當成標題丟掉）。
  const questionText = answers.map((a) => a.question.toLowerCase()).join('\n');
  const MAX_NAME_CHARS = 24;
  for (const row of rows) {
    const idx = typeof row.index === 'number' ? row.index : -1;
    const engine = answers[idx]?.engine;
    if (!engine || !Array.isArray(row.names)) continue;
    for (const n of row.names) {
      // 新格式是 {name, type}；舊 prompt 回的是純字串，當成 brand
      const rawName = typeof n === 'string' ? n : typeof n?.name === 'string' ? n.name : null;
      if (rawName === null) continue;
      const saysPlatform = typeof n === 'object' && n?.type === 'channel';
      // AI 讀了官網介紹和回答，判斷這個名字就是你（朗貳 ↔ Round2 Hair Salon 這種字面對不上的也認得出來）
      const aiSaysSelf = typeof n === 'object' && n?.type === 'self';
      let name = rawName.trim();
      if ([...name].length > MAX_NAME_CHARS) name = name.replace(/\s*[（(][^（()）]*[)）]\s*/g, ' ').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if ([...name].length > MAX_NAME_CHARS) continue;
      // 題目裡有品牌名（問到品牌的題）時，你自己的名字還是要收
      if (key.length >= 2 && questionText.includes(key) && !nameIsSelf(name, brandName, domain, aliases) && !(typeof n === 'object' && n?.type === 'self')) continue;
      const norm = normalizeForMerge(name);
      if (!norm) continue;
      // 12-18 拿掉「那一行的引用標記指到你的網址就算你」：stack.com.tw 自己寫了「SEO 公司推薦」整理文，
      // AI 引用它介紹 awoo、Welly，這幾家全被當成積木，再擴散到每則提到它們的回答（18 則算成 17 則有推薦，實際 0）。
      // 12-10 起貼網址時 AI 已讀官網判定品牌名和其他叫法（aliases），是不是你只看名字。
      // 有判定好的叫法時 AI 抽名字標的 self 也不採用（12-02 妮娜那份 AI 把金莎、歐維氏說成是你）；沒有的舊報告才退回看 AI 標記
      const isSelf =
        (aiSaysSelf && aliases.length === 0) ||
        nameIsSelf(name, brandName, domain, aliases) ||
        isSameSite(hostnameOf(name.startsWith('http') ? name : `https://${name}`), domain);
      // 抽名字的模型會自己補上品牌名（12-18 積木：ChatGPT 回答裡沒有「積木」，名單卻有「積木行銷」），回答裡沒寫到的不收
      if (isSelf && !compact(answers[idx].answer).includes(compact(name))) continue;
      let entry = byNorm.get(norm);
      if (!entry) {
        entry = { name, norm, answers: new Set(), engines: new Set(), isSelf, platformVotes: 0, votes: 0, seen: new Set() };
        byNorm.set(norm, entry);
        entries.push(entry);
      }
      entry.answers.add(idx);
      entry.votes++;
      if (saysPlatform) entry.platformVotes++;
      entry.seen.add(name);
      entry.engines.add(engine);
      if (isSelf) entry.isSelf = true;
    }
  }

  // 先照 AI 判斷的同一家合併（自家另外算，不跟對手混）
  const rep = await groupSameBrand(entries.filter((e) => !e.isSelf).map((e) => e.name), apiKey);
  const grouped: Entry[] = [];
  for (const e of entries) {
    const name = e.isSelf ? undefined : rep.get(e.name);
    const host = name ? grouped.find((g) => !g.isSelf && rep.get(g.name) === name) : undefined;
    if (!host) {
      grouped.push(name ? { ...e, name, norm: normalizeForMerge(name) } : e);
      continue;
    }
    for (const i of e.answers) host.answers.add(i);
    for (const g of e.engines) host.engines.add(g);
    for (const s of e.seen) host.seen.add(s);
    host.votes += e.votes;
    host.platformVotes += e.platformVotes;
  }

  // 再照字面合併：短名優先當代表，長名的回答／引擎併進去
  const sortedByLength = [...grouped].sort((a, b) => a.norm.length - b.norm.length);
  const merged: Entry[] = [];
  for (const e of sortedByLength) {
    const host = merged.find((m) => (m.norm.length >= 3 && e.norm.includes(m.norm)) || tokenSubset(m.name, e.name));
    if (host) {
      for (const i of e.answers) host.answers.add(i);
      for (const g of e.engines) host.engines.add(g);
      for (const s of e.seen) host.seen.add(s);
      host.votes += e.votes;
      host.platformVotes += e.platformVotes;
      if (e.isSelf) host.isSelf = true;
    } else {
      merged.push(e);
    }
  }

  const others = merged.filter((e) => !e.isSelf);
  const [forms, platforms] = await Promise.all([
    brandForms(others.map((e) => ({ name: e.name, seen: [...e.seen] })), answers.map((a) => a.answer), apiKey),
    findPlatforms(others.map((e) => e.name), answers.map((a) => a.answer), brandName, about, apiKey),
  ]);
  const isPlatform = (e: Entry) => !e.isSelf && (platforms ? platforms.has(e.name) : e.platformVotes * 2 > e.votes);
  return merged
    .map((e) => ({
      ...(forms.has(e.name) ? { forms: forms.get(e.name) } : {}),
      name: e.name,
      count: e.answers.size,
      engines: [...e.engines],
      isSelf: e.isSelf,
      kind: isPlatform(e) ? ('channel' as const) : ('brand' as const),
      answers: [...e.answers].sort((a, b) => a - b),
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hant'));
}

// 三態，不是兩態：「引用清單有你」跟「答案裡推薦你」差很多，混在一起講會變成報喜不報憂。
// 卡片標題已經寫了燈號、下面也貼了實際問題跟回答，這裡不再把題目跟結論重講一遍
// （09-29 小積木：「下面不是有實際回答了嗎」）。只有🟡要補一句，因為光看標題看不出「查過你」是什麼意思。
function adviceFor(a: VisibilityAnswer, namedSelf: boolean): string {
  if (!namedSelf && a.citedSelf) return '你的網址在它的引用來源裡，但答案沒有推薦你。';
  return '';
}

// 回答正文有沒有真的推薦你。三種證據，任一成立就算：
// 1. 正文出現猜到的品牌名
// 2. 正文出現自家網域（AI 常直接把網址寫進正文）
// 3. 正文的引用標記 [n] 指到你的網址——這條最重要。品牌名是從 <title>／Organization
//    猜的，猜到的是「任嚴選線上購物」，但 AI 推的是它賣的「HH」；只比品牌名會把明明
//    推薦了你的回答判成「查過你但沒推薦」（2026-09-15 小積木用 beauty-win.com 抓到）。
//    Perplexity 的 [n] 對應引用清單第 n 筆，跟前端 renderInlineMarkdown 用同一套對法。
// 猜到的站名常常是一整串（「Relove私密及全身保養 官方網站」），AI 寫的只有「Relove」。
// 除了整串，也拿開頭的英文字跟第一段（空白／｜前）去比。太短的（<3 字）不算，
// 「HH」這種兩個字母會誤中一堆東西，那種靠下面的引用標記判。
const englishPhrases = (full: string) => full.match(/[a-z][a-z0-9\-]{3,}(?:\s+[a-z0-9][a-z0-9\-]*)*/g) ?? [];
// 舊規則拆出來的單字（hair、salon），只用來找出舊報告被誤判成你的地方
function legacyWords(brandName: string): string[] {
  const now = new Set(brandTokens(brandName));
  return cleanBrandName(brandName.trim()).toLowerCase().split(' ').filter((w) => w.length >= 4 && !now.has(w));
}

export function brandTokens(brandName: string): string[] {
  const full = cleanBrandName(brandName.trim()).toLowerCase();
  const out = new Set<string>();
  if (full.length >= 2) out.add(full);
  const latin = full.match(/^[a-z0-9][a-z0-9\-]{2,}/)?.[0];
  if (latin) out.add(latin);
  const head = full.split(/[\s|｜\-–—:：]/)[0]?.trim();
  // 中文兩個字就是完整品牌名（康寶、婦潔），英文兩個字母（HH）才會誤中一堆東西
  if (head && (head.length >= 3 || (head.length === 2 && /^[\u4e00-\u9fff]{2}$/.test(head)))) out.add(head);
  // 「康寶 Knorr」後面的英文名也要比。整段英文一起拿，不拆成單字：
  // 12-08「Round2 Hair Salon」拆出 hair、salon，結果「Oppa Korea Hair Salon」和所有寫到 hair salon 的回答都被當成你
  for (const w of englishPhrases(full)) out.add(w);
  // 英文黏著中文（「Cona's妮娜巧克力」）：AI 常只寫中文那段，也拿去比
  const glued = full.match(/^[a-z0-9][a-z0-9&.'’\-]*([\u4e00-\u9fff]{3,6})$/)?.[1];
  if (glued) out.add(glued);
  return [...out];
}

// 網域就是品牌：m2.com.tw 的品牌名是「m2 美度」，AI 常只寫「m2」。上面的切法丟掉了 2 個字的英文（怕 HH 誤中），
// 但網域第一段也出現在品牌名裡，就確定是自家的名字，2 個字也算（12-04 同事測 m2 被拆成兩家）。
// 比對時前後不能接英數字，免得 120m2、gm2 這種誤中。
export function domainBrandKey(brandName: string, domain: string): string | null {
  const stem = siteStem(domain);
  if (stem.length < 2 || !/^[a-z0-9-]+$/.test(stem)) return null;
  return cleanBrandName(brandName).toLowerCase().replace(/\s+/g, '').includes(stem) ? stem : null;
}
// 4 個字以上的網域名，AI 寫成中間有空白或符號也算（eatbliss ↔「EAT BLISS」、「Eat-Bliss」，12-04）；2～3 個字（m2）照字面比
const SEP = '[\\s\\-_.·・]?';
export function hasDomainKey(text: string, key: string | null): boolean {
  if (!key) return false;
  const body = key.length >= 4 ? [...key.replace(/-/g, '')].join(SEP) : key.replace(/[-]/g, '\\-');
  return new RegExp(`(^|[^a-z0-9])${body}($|[^a-z0-9])`).test(text.toLowerCase());
}
// 這個名字是不是你：只拿「整個品牌名」和「網址名」比，不把品牌名拆成單字
// （12-08 Round2 Hair Salon 被拆出 hair、salon，Oppa Korea Hair Salon 就被當成你）。
// - 名字裡有完整品牌名或網址名：「朗貳 Round2 Hair Salon」、「EAT BLISS 益生菌」
// - 名字是品牌名或網址名的開頭：AI 只寫「Round2」「Relove」「m2」
// - 名字是品牌名的一段（3 字以上）：「Cona's妮娜巧克力」AI 只寫「妮娜巧克力」
export function nameIsSelf(name: string, brandName: string, domain: string, aliases: string[] = []): boolean {
  const n = compact(name);
  if (aliases.some((a) => n.includes(compact(a)))) return true;
  const b = compact(cleanBrandName(brandName));
  const stem = siteStem(domain);
  if (n.length < 2) return false;
  if ((b.length >= 2 && n.includes(b)) || (stem.length >= 3 && n.includes(stem)) || n === stem) return true;
  if (b.startsWith(n) || stem.startsWith(n)) return n.length >= 3 || /[^\x00-\x7f]/.test(n) || n === stem;
  return [...n].length >= 3 && b.includes(n) && /[^\x00-\x7f]/.test(n);
}

// 自家被拆成好幾筆時併成一筆（次數最多的那個名字當代表），排名表才不會出現兩個「你」
function mergeSelfNames(names: RecommendedName[]): RecommendedName[] {
  const self = names.filter((n) => n.isSelf && n.kind !== 'channel');
  if (self.length < 2) return names;
  const answers = [...new Set(self.flatMap((n) => n.answers ?? []))].sort((a, b) => a - b);
  const host: RecommendedName = { ...self.sort((a, b) => b.count - a.count)[0], answers, count: answers.length || self.reduce((t, n) => t + n.count, 0), engines: [...new Set(self.flatMap((n) => n.engines))] };
  return [host, ...names.filter((n) => !self.includes(n))].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hant'));
}

// AI 抽名字時說「這是你」的名字，跟你的品牌名對得上（一個包含另一個）才採用：
// 12-02 妮娜巧克力那份 AI 也把金莎、歐維氏說成是你，只看 AI 會多出假的「有推」
function aiSelfNames(rv: { brandName: string; names: RecommendedName[] }): { name: string; answers: number[] }[] {
  return rv.names
    .filter((n) => n.isSelf && n.name.trim().length >= 2)
    .map((n) => ({ name: n.name.trim().toLowerCase(), answers: n.answers ?? [] }));
}

// 舊報告存的 namedSelf 是當時的比對規則算的；讀出時用現在的規則再看一次正文有沒有點名（只會從沒有改成有）
// 12-02 以前的報告存的品牌名沒清過（妮娜：「Cona&#x27;s妮娜巧克力官方線上購物」），讀出時每個 brandName 欄位都過一次 cleanBrandName
function cleanStoredBrandNames<T>(v: T): T {
  if (Array.isArray(v)) return v.map(cleanStoredBrandNames) as T;
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'brandName' && typeof x === 'string' ? cleanBrandName(x) : cleanStoredBrandNames(x)])) as T;
}

export function recheckNamedSelf<T extends { recommendVisibility?: RecommendVisibility | null; url?: string }>(raw: T): T {
  const data = cleanStoredBrandNames(raw);
  const rv = data.recommendVisibility;
  if (!rv?.brandName || !data.url) return data;
  const domain = hostnameOf(data.url);
  const ai = aiSelfNames(rv);
  let changed = 0;
  let idx = 0;
  const questions = rv.questions.map((q) => ({
    ...q,
    results: q.results.map((r) => {
      const i = idx++;
      const byAi = ai.some((n) => n.answers.includes(i) && r.answer.toLowerCase().includes(n.name));
      if (r.namedSelf || !(byAi || namesSelfInText(r.answer, rv.brandName, domain, rv.aliases))) return r;
      changed++;
      return { ...r, namedSelf: true, advice: adviceFor(r, true) };
    }),
  }));
  // 品牌清單也重判：舊報告裡「EAT BLISS」被當別家的，讀出時改回是你
  // 反過來：舊規則靠 hair、salon 這種單字判成你的（12-08 朗貳的 Oppa Korea Hair Salon），改回別家
  const legacy = legacyWords(rv.brandName);
  const wrongSelf = (n: RecommendedName) =>
    n.isSelf && legacy.some((w) => n.name.toLowerCase().includes(w)) && !nameIsSelf(n.name, rv.brandName, domain, rv.aliases) && !isSameSite(hostnameOf(n.name.startsWith('http') ? n.name : `https://${n.name}`), domain);
  const marked = rv.names.map((n) =>
    wrongSelf(n) ? (changed++, { ...n, isSelf: false }) : n.isSelf || !nameIsSelf(n.name, rv.brandName, domain, rv.aliases) ? n : (changed++, { ...n, isSelf: true }),
  );
  const selfAnswers = new Set(marked.filter((n) => n.isSelf).flatMap((n) => n.answers ?? []));
  idx = 0;
  for (const q of questions) {
    q.results = q.results.map((r) => {
      const i = idx++;
      const text = r.answer.toLowerCase();
      if (!r.namedSelf || !legacy.some((w) => text.includes(w)) || namesSelfInText(r.answer, rv.brandName, domain, rv.aliases) || selfAnswers.has(i)) return r;
      changed++;
      return { ...r, namedSelf: false, advice: adviceFor(r, false) };
    });
  }
  // 12-18 有判定好的品牌叫法（12-10 以後的報告）：是不是你只看名字，舊規則（引用標記、AI 標 self）認錯的改回別家，
  // 每則回答的「有推薦」也照名字重算（積木那份 awoo、Welly 被當成積木，18 則算成 17 則有推薦）
  if (rv.aliases?.length) {
    const strict = (n: RecommendedName) => nameIsSelf(n.name, rv.brandName, domain, rv.aliases) || isSameSite(hostnameOf(n.name.startsWith('http') ? n.name : `https://${n.name}`), domain);
    marked.forEach((n, k) => {
      if (n.isSelf && !strict(n)) (changed++, (marked[k] = { ...n, isSelf: false }));
    });
    const selfNames = marked.filter((n) => n.isSelf && n.kind !== 'channel');
    idx = 0;
    for (const q of questions) {
      q.results = q.results.map((r) => {
        const i = idx++;
        // 名單說這則有你，回答裡也要真的寫到那個名字（模型會自己補）
        const named = selfNames.some((n) => (n.answers ?? []).includes(i) && compact(r.answer).includes(compact(n.name))) || namesSelfInText(r.answer, rv.brandName, domain, rv.aliases);
        if (named === r.namedSelf) return r;
        changed++;
        return { ...r, namedSelf: named, advice: adviceFor(r, named) };
      });
    }
  }
  const names = changed ? mergeSelfNames(marked) : rv.names;
  if (!changed) return data;
  return { ...data, recommendVisibility: { ...rv, names, questions, namedSelfCount: questions.reduce((n, q) => n + q.results.filter((r) => r.namedSelf).length, 0) } };
}

export function mentionsSelf(
  answer: string,
  brandName: string,
  domain: string,
  citations: { url: string; isSelf: boolean }[],
  aliases: string[] = [],
): boolean {
  // 引用了你的網址不等於點名你（12-18 積木：引用自家「SEO 公司推薦」文，推的是別家），只看正文有沒有寫到名字
  void citations;
  return namesSelfInText(answer, brandName, domain, aliases);
}

// 一段文字有沒有寫到你：完整品牌名、網址名（4 字以上，太短的像 m2 會誤中 120m2）、網域。
// AI 只寫簡稱（Round2）的，靠抽名字那步認出來再補（selfAnswers）
// 網址裡的字不算「寫到你」：12-10 Simply，回答引用別家網址 …/simply-… 被算成有提到。自己的網域另外用原文比
const URL_IN_TEXT = /https?:\/\/[^\s)\]）」]+|[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|tw|jp|cn|hk|io|co|shop|store)(?:\/[^\s)\]）」]*)?/gi;
export function namesSelfInText(answer: string, brandName: string, domain: string, aliases: string[] = []): boolean {
  const text = compact(answer.replace(URL_IN_TEXT, ' '));
  const root = domain.toLowerCase().replace(/^www\./, '');
  return selfForms(brandName, domain, aliases).some((f) => text.includes(f)) || (root.length >= 4 && answer.toLowerCase().includes(root));
}

// 使用者自己改的題目：長度跟品牌名的規則跟 AI 生的題目一樣。含品牌名就變成「AI 認不認得你」，不是「推不推你」。
export function sanitizeCustomQuestions(raw: unknown[], brandName: string): string[] {
  const brand = brandName.toLowerCase();
  return raw
    .filter((q): q is string => typeof q === 'string')
    .map((q) => q.trim())
    .filter((q) => q.length >= 4 && q.length <= 80)
    // 用拆開的品牌字比：「康寶 Knorr」整串比不到「康寶雞粉推薦」
    .filter((q) => !brand || !brandTokens(brandName).some((t) => q.toLowerCase().includes(t)))
    .slice(0, MAX_PICKED_QUESTIONS);
}

// 拿使用者勾好的題目去問 AI。2026-11-11 起健檢不自動問：題目由使用者從候選題（網友問過的、AI 產生的）勾，
// 或自己寫，勾完才問。
// AI 抽名字時標成「你」、又是品牌名其中一段的叫法（「Simply新普利酵素」裡的「新普利」），整份回答都拿來認。
// 抽名字偶爾漏掉某一則，有這個就補得回來
export function learnedAliases(names: RecommendedName[], brandName: string, aliases: string[] = []): string[] {
  const b = compact(cleanBrandName(brandName));
  const learned = names
    .filter((n) => n.isSelf && n.kind !== 'channel')
    .map((n) => n.name.trim())
    .filter((n) => b.includes(compact(n)) && (/[^\x00-\x7f]/.test(n) ? [...compact(n)].length >= 2 : compact(n).length >= 4));
  return [...new Set([...aliases, ...learned])];
}

export async function runRecommendVisibility(
  input: RecommendInput,
  origin: string,
  picked: PickedQuestion[],
  onStep?: (s: string) => void,
  aiMode = false, // 多問 Google AI 模式：只有公司帳號的推薦題開，進度表、作戰清單維持四家才能跟之前比
): Promise<RecommendVisibility | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey || !input.brandName) return null;

  const questions = picked.map((p) => p.question);
  const byQuestion = new Map(picked.map((p) => [p.question, p]));
  if (questions.length === 0) return null;

  const askedAt = new Date().toISOString();
  const domain = hostnameOf(origin);
  // 2026-11-12 拿掉「換個說法」：使用者已經自己勾了 3 題，每題再多問一個換句版本等於花兩倍錢，
  // 小積木覺得沒用。只問勾的原句。（paraphraseQuestions 先留著不刪，舊紀錄的 altQuestion 畫面照常顯示）
  // 問到品牌本身的題（「Relove 凝露好用嗎」）不要叫它推薦幾個，照原題問
  const ask = (q: string) => runVisibilityQueries(byQuestion.get(q)?.aboutBrand ? `${q} 請附上來源網址。` : `${q} 請具體推薦幾個，並附上來源網址。`, origin, 1800, q);
  const askOne = async (question: string) => {
      // Google 用原題直接搜（一般人就是這樣打進 Google 的），不加「請附來源網址」那串
      const [answers, google, mode] = await Promise.all([ask(question), fetchGoogleAio(question, origin), aiMode ? askAiMode(question, origin) : null]);
      const tagged = [
        ...(answers ?? []).map((a) => ({ a, q: question })),
        ...(google?.status === 'present' ? [{ a: google.answer, q: question }] : []),
        ...(mode ? [{ a: mode, q: question }] : []),
      ];
      const results: RecommendAnswer[] = tagged.map(({ a, q }) => {
        const named = mentionsSelf(a.answer, input.brandName, domain, a.citations, input.aliases);
        return { ...a, query: q, namedSelf: named, advice: adviceFor(a, named) };
      });
      const p = byQuestion.get(question);
      const googleState: 'present' | 'absent' | 'failed' = google?.status ?? 'failed';
      return { question, ...(p?.source ? { source: p.source } : {}), ...(p?.aboutBrand ? { aboutBrand: true } : {}), origin: p?.origin ?? 'custom', google: googleState, results };
  };
  // 一次最多同時問 3 題：作戰清單一次 8 題，全部一起送會撞代查服務的同時查詢上限
  // 12-23 改成問完一題就補下一題：網頁版快慢差很多，整批等最慢那題的話 15 題要多等很久
  const perQuestion: RecommendQuestionResult[] = new Array(questions.length);
  let next = 0;
  let done = 0;
  onStep?.(`問 AI 0/${questions.length} 題…`);
  const worker = async () => {
    while (next < questions.length) {
      const i = next++;
      perQuestion[i] = await askOne(questions[i]);
      onStep?.(`問 AI ${++done}/${questions.length} 題…`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, questions.length) }, worker));
  onStep?.('整理 AI 推薦了誰…');
  const questionsWithAnswers = perQuestion.filter((q) => q.results.length > 0);
  if (questionsWithAnswers.length === 0) return null;

  const flat = questionsWithAnswers.flatMap((q) =>
    q.results.map((r) => ({ engine: r.engine, question: r.query || q.question, answer: r.answer, citations: r.citations })),
  );
  let names: RecommendedName[] = [];
  try {
    // 告訴抽名字的模型這個站在賣什麼：11-12 aiqkangber（接案做自動化）問「電商訂單自動化推薦」，
    // 鼎新 A1、91APP、CYBERBIZ 這些賣現成系統的全被當成對手，競爭對手表看起來對手超強
    const about = [input.title, input.description, input.preview?.slice(0, 300), input.services?.slice(0, 400)].filter(Boolean).join('\n').slice(0, 1000);
    names = await extractRecommendedNames(flat, input.brandName, domain, apiKey, about, input.aliases);
  } catch {
    names = []; // 抽名字失敗不影響前面的結果，畫面上還有引用網域可看
  }
  const aliases = learnedAliases(names, input.brandName, input.aliases);
  // 只靠引用標記算「點名你」的回答，用抽出來的名字再確認一次（抽名字失敗就維持原判斷）
  if (names.length > 0) {
    const selfAnswers = new Set(names.filter((n) => n.isSelf).flatMap((n) => n.answers));
    const ai = aiSelfNames({ brandName: input.brandName, names });
    let i = 0;
    for (const q of questionsWithAnswers) {
      for (const r of q.results) {
        const idx = i++;
        const inText = namesSelfInText(r.answer, input.brandName, domain, aliases);
        if (r.namedSelf && !inText && !selfAnswers.has(idx)) {
          r.namedSelf = false;
          r.advice = adviceFor(r, false);
        }
        else if (!r.namedSelf && (inText || selfAnswers.has(idx) || ai.some((n) => n.answers.includes(idx) && r.answer.toLowerCase().includes(n.name)))) {
          r.namedSelf = true;
          r.advice = adviceFor(r, true);
        }
      }
    }
  }

  return {
    brandName: input.brandName,
    ...(aliases.length ? { aliases } : {}),
    questions: questionsWithAnswers,
    names,
    ...(names.length ? { namesV: 2 } : {}),
    askedAt,
    totalAnswers: flat.length,
    citedSelfCount: questionsWithAnswers.reduce((n, q) => n + q.results.filter((r) => r.citedSelf).length, 0),
    namedSelfCount: questionsWithAnswers.reduce((n, q) => n + q.results.filter((r) => r.namedSelf).length, 0),
    customQuestions: picked.some((p) => p.origin === 'custom'),
  };
}
