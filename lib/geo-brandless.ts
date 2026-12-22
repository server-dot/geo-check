import { askJson, parseJson, runRecommendVisibility, type RecommendInput, type RecommendVisibility, type RecommendedName } from './geo-recommend-visibility';

// 12-09 小積木：AI 回答「一個品牌都沒提到」的題目，代表問法太像知識問答（「私密處常常癢跟清潔有關係嗎」），
// 量不出 AI 會不會推你。這種題改寫成「推薦產品／品牌比較」的問法重問一次，換掉原題（原題留在 rewrittenFrom）。
// 第一版要三家都沒品牌才改，Relove 還有 7 題是某一家沒提到任何品牌，小積木說還是太多 → 改成任何一家沒提到就改。
// 已經改寫過的題不再改（只改一輪，不然會一直重問花錢）。

// 一般題（題目沒寫品牌名）裡，有任何一家 AI 的回答沒點名任何品牌（通路不算）、也沒寫到你的題目
export function brandlessQuestions(rv: RecommendVisibility): number[] {
  return [...brandlessEngines(rv).keys()];
}

// 題號 → 哪幾家 AI 的回答沒提到任何品牌（備註要寫清楚是哪家，12-09「AI 都沒提到」不對，只有其中幾家）
function brandlessEngines(rv: RecommendVisibility): Map<number, string[]> {
  const named = new Set(rv.names.filter((n) => n.kind !== 'channel').flatMap((n) => n.answers ?? []));
  const out = new Map<number, string[]>();
  let idx = 0;
  rv.questions.forEach((q, qi) => {
    const ids = q.results.map(() => idx++);
    if (q.aboutBrand || q.rewrittenFrom || !q.results.length) return;
    const miss = q.results.filter((r, k) => !named.has(ids[k]) && !r.namedSelf).map((r) => r.engine.split(/[（(]/)[0].trim());
    if (miss.length) out.set(qi, miss);
  });
  return out;
}

async function rewriteQuestions(questions: string[], about: string, apiKey: string): Promise<string[]> {
  const prompt = `這個網站在賣：${about.slice(0, 400)}

下面這些題目拿去問 AI，有 AI 的回答沒有提到任何品牌或產品（題目太像知識問答，或問得不夠直接）。
把每題改成會讓 AI 直接點名產品或品牌的問法：
- 保留原本的症狀、情境、需求，改成「有哪些牌子的…推薦」「哪幾款…比較好用」這類，要明確問到品牌或產品。
- 不要寫出任何品牌名，30 字內，像網友會打的口語。

${questions.map((q, i) => `(${i}) ${q}`).join('\n')}

只回傳 JSON：{"questions":["改好的第 0 題","…"]}，順序跟上面一樣，共 ${questions.length} 題。`;
  const r = parseJson<{ questions?: unknown }>(await askJson(prompt, apiKey, 600, 'openai/gpt-4.1').catch(() => ''));
  const list = Array.isArray(r?.questions) ? r!.questions : [];
  return questions.map((_, i) => (typeof list[i] === 'string' ? (list[i] as string).trim().slice(0, 120) : ''));
}

// 把 bad 這幾題換成新問到的結果；名字清單的 answers 是「題目攤平後的位置」，換題後要重新編號
export function merge(rv: RecommendVisibility, rv2: RecommendVisibility, repl: Map<number, string>): RecommendVisibility {
  const byText = new Map<string, { q: RecommendVisibility['questions'][number]; start: number }>();
  let s = 0;
  for (const q of rv2.questions) {
    byText.set(q.question, { q, start: s });
    s += q.results.length;
  }
  const oldMap = new Map<number, number>();
  const newMap = new Map<number, number>();
  const questions: RecommendVisibility['questions'] = [];
  let oldI = 0;
  let outI = 0;
  rv.questions.forEach((q, qi) => {
    const got = repl.has(qi) ? byText.get(repl.get(qi)!) : undefined;
    if (got) {
      oldI += q.results.length;
      got.q.results.forEach((_, k) => newMap.set(got.start + k, outI++));
      questions.push({ ...got.q, origin: q.origin, rewrittenFrom: q.question });
    } else {
      q.results.forEach(() => oldMap.set(oldI++, outI++));
      questions.push(q);
    }
  });
  const merged = new Map<string, RecommendedName>();
  const add = (n: RecommendedName, map: Map<number, number>) => {
    const answers = n.answers?.map((i) => map.get(i)).filter((i): i is number => i !== undefined);
    if (n.answers && !answers?.length) return; // 只出現在被換掉的題目裡
    // 同一家在兩批回答裡寫法不同（「亞瑞特」「亞瑞特數位社群行銷 Arete」）：AI 判定的叫法（forms）對得上就算同一筆，不然次數會被拆開
    const name = n.name.trim().toLowerCase();
    const says = (x: RecommendedName, w: string) => !!x.forms?.some((f) => f.trim().toLowerCase() === w);
    const k = merged.has(name) || n.isSelf ? name : ([...merged].find(([key, x]) => !x.isSelf && (says(x, name) || says(n, key)))?.[0] ?? name);
    const cur = merged.get(k);
    if (!cur) merged.set(k, { ...n, ...(answers ? { answers, count: answers.length } : {}) });
    else {
      const all = [...new Set([...(cur.answers ?? []), ...(answers ?? [])])].sort((a, b) => a - b);
      merged.set(k, { ...cur, isSelf: cur.isSelf || n.isSelf, engines: [...new Set([...cur.engines, ...n.engines])], answers: all, count: all.length, ...(cur.forms || n.forms ? { forms: [...new Set([...(cur.forms ?? []), ...(n.forms ?? [])])] } : {}) });
    }
  };
  rv.names.forEach((n) => add(n, oldMap));
  rv2.names.forEach((n) => add(n, newMap));
  const results = questions.flatMap((q) => q.results);
  return {
    ...rv,
    questions,
    names: [...merged.values()].sort((a, b) => b.count - a.count),
    totalAnswers: results.length,
    citedSelfCount: results.filter((r) => r.citedSelf).length,
    namedSelfCount: results.filter((r) => r.namedSelf).length,
  };
}

export async function rewriteBrandlessQuestions(
  rv: RecommendVisibility,
  input: RecommendInput,
  origin: string,
  apiKey: string,
  onStep?: (s: string) => void,
): Promise<{ rv: RecommendVisibility; notes: string[] }> {
  const who = brandlessEngines(rv);
  const bad = [...who.keys()];
  if (!bad.length) return { rv, notes: [] };
  onStep?.(`${bad.length} 題的回答沒提到任何品牌，改成推薦問法重問…`);
  const about = [input.title, input.description, input.preview?.slice(0, 300)].filter(Boolean).join('\n');
  const rewritten = await rewriteQuestions(bad.map((i) => rv.questions[i].question), about, apiKey);
  const repl = new Map<number, string>();
  bad.forEach((qi, k) => rewritten[k] && !rv.questions.some((q) => q.question === rewritten[k]) && repl.set(qi, rewritten[k]));
  if (!repl.size) return { rv, notes: [] };
  const rv2 = await runRecommendVisibility(input, origin, [...repl.values()].map((question) => ({ question, origin: 'custom' as const }))).catch(() => null);
  if (!rv2) return { rv, notes: ['沒提到品牌的題目改寫後重問失敗，沿用原題。'] };
  const out = merge(rv, rv2, repl);
  const notes = [...repl].filter(([, q]) => out.questions.some((x) => x.question === q)).map(([qi, q]) => `第 ${qi + 1} 題「${rv.questions[qi].question}」${(who.get(qi) ?? []).length >= rv.questions[qi].results.length ? '每家 AI 都' : (who.get(qi) ?? []).join('、')}沒提到任何品牌，改問「${q}」`);
  return { rv: out, notes };
}
