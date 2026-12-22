import { runVisibilityQueries, type VisibilityAnswer } from './geo-brand-visibility';
import { fetchGoogleAio } from './geo-google-aio';
import { askJson, parseJson } from './geo-recommend-visibility';
import { trimLeadIn } from './geo-compare-text';

// ── AI 怎麼比較你和對手（11-25）──────────────────────────────
// 直接問三家 AI「差在哪、各適合誰」，列原文；這是 AI 的看法，不當成事實、不打分數。
// 整理那步只准抄原文。講的是哪一家、算不算有內容都由 AI 判斷；程式只核對引文真的在回答裡（防編造）。
// 12-22 穿透行銷：原本程式還會往上找品牌名核對是哪一家，88 句丟掉 39 句，幾乎都是 AI 對、程式錯（ChatGPT、Gemini 列的優點整欄不見）。
export const GOODS = ['價格', '成分配方', '適合誰', '優點', '缺點或限制'];
export const SERVICE = ['價格', '服務內容', '適合誰', '優點', '缺點或限制'];
export interface CompareCell { brand: string; aspect: string; engine: string; quote: string }
export interface AiCompare {
  aspects?: string[];
  askedAt?: string;
  question: string;
  brands: string[]; // 第一個是你
  answers: VisibilityAnswer[];
  cells: CompareCell[];
  dropped: number; // 回答裡找不到這句，沒放的
}

export const bare = (s: string) => s.replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase();
async function extract(a: VisibilityAnswer, brands: string[], aspects: string[], apiKey: string): Promise<{ cells: CompareCell[]; dropped: number }> {
  const prompt = `下面是 AI 回答「這幾家品牌差在哪」的內容。請把它對每一家的說法抄出來，只抄原文。

品牌：${brands.join('、')}
面向：${aspects.join('、')}

回答：
${a.answer.slice(0, 16000)}

規則：
- quote 從回答照抄 4～60 字，一字不差，要看得懂在講什麼；不要抄品牌名標題。
- brand 看這句所在的段落標題、表格的列或欄、句子本身在講誰；講全部品牌的通則不要抄。
- 回答只是說「查不到、資料不足、要先問官方」的不要抄，那不是這家的特色或缺點；「官網沒有公開價格」可以放在價格。
- 條列有好幾點時，抄最具體的那一點，不要把好幾點合成一句。
- 沒講到的面向就不列。每家每個面向最多 2 句。
- 缺點或限制：回答有講不適合、要注意、較貴、香味、刺激等才列。
只回傳 JSON：{"rows":[{"brand":"照抄上面的品牌","aspect":"價格","quote":"…"}]}`;
  const p = parseJson<{ rows?: { brand?: unknown; aspect?: unknown; quote?: unknown }[] }>(await askJson(prompt, apiKey, 3000, 'openai/gpt-4.1').catch(() => ''));
  const cells: CompareCell[] = [];
  let dropped = 0;
  const whole = bare(a.answer);
  for (const r of p?.rows ?? []) {
    const brand = brands.find((b) => b === r.brand);
    const aspect = aspects.find((x) => x === r.aspect);
    const quote = typeof r.quote === 'string' ? trimLeadIn(r.quote.trim()) : '';
    if (!brand || !aspect || bare(quote).length < 3) continue;
    if (!whole.includes(bare(quote))) {
      dropped++;
      if (process.env.CMP_DEBUG) console.log('DROP', a.engine.slice(0, 10), brand, aspect, quote.slice(0, 40));
      continue;
    }
    // 同一句（或它的一部分）不重複放在別的面向
    if (!cells.some((c) => c.brand === brand && (bare(c.quote).includes(bare(quote)) || bare(quote).includes(bare(c.quote))))) cells.push({ brand, aspect, engine: a.engine, quote: quote.replace(/\[\d+\]|\*\*/g, '').trim() });
  }
  return { cells, dropped };
}

export async function askCompare(brand: string, rivals: string[], topic: string, goods: boolean, origin: string, apiKey: string): Promise<AiCompare | null> {
  const brands = [brand, ...rivals];
  const aspects = goods ? GOODS : SERVICE;
  const base = goods ? `${brands.join('、')}的${topic}產品差在哪裡？請逐一比較價格、主要成分、適合誰、優點和缺點，並附上來源網址。` : `做${topic}的${brands.join('、')}差在哪裡？請逐一比較價格、服務內容、適合誰、優點和缺點，並附上來源網址。`;
  const question = base;
  const [llm, google] = await Promise.all([
    runVisibilityQueries(question, origin, 8000), // 上限只防失控，照實際字數計費
    fetchGoogleAio(`${brands.join(' ')} ${topic} 比較`, origin).catch(() => null),
  ]);
  const answers = [...(llm ?? []), ...(google?.status === 'present' ? [google.answer] : [])];
  if (answers.length === 0) return null;
  const got = await Promise.all(answers.map((a) => extract(a, brands, aspects, apiKey)));
  return { question, brands, aspects, askedAt: new Date().toISOString(), answers, cells: got.flatMap((g) => g.cells), dropped: got.reduce((n, g) => n + g.dropped, 0) };
}
