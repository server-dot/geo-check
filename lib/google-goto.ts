// Google 把別人的網站包成 google.com.tw/goto?url=…（加密轉址）：AI 摘要的來源、搜尋結果都會遇到。
// 不還原的話來源會變成「google.com.tw」（12-24 Q kangber 有 86 個），引用到自己網站的也會漏算。
// 跟著 302 拿真正的網址，不抓內容、不花錢；一個多月前的轉址實測還解得開。
const GOTO = /^https?:\/\/www\.google\.[a-z.]+\/goto\?/;
export const isGoto = (u: string) => GOTO.test(u);

export async function resolveGoto(u: string): Promise<string> {
  if (!isGoto(u)) return u;
  try {
    const res = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
    const to = res.headers.get('location');
    return to && /^https?:\/\//.test(to) && !/^https?:\/\/([a-z0-9-]+\.)*google\.[a-z.]+\//.test(to) ? to : u;
  } catch {
    return u;
  }
}

// 一次還原很多個，同時最多 10 個；解不開的不在結果裡
export async function resolveGotos(urls: string[]): Promise<Map<string, string>> {
  const todo = [...new Set(urls.filter(isGoto))];
  const out = new Map<string, string>();
  await Promise.all(
    Array.from({ length: Math.min(10, todo.length) }, async () => {
      for (let u = todo.pop(); u; u = todo.pop()) {
        const to = await resolveGoto(u);
        if (to !== u) out.set(u, to);
      }
    }),
  );
  return out;
}

// 整包資料裡（不管在哪一欄）的轉址
export function findGotos(o: unknown, out: string[] = []): string[] {
  if (typeof o === 'string') {
    if (isGoto(o)) out.push(o);
  } else if (o && typeof o === 'object') for (const v of Object.values(o)) findGotos(v, out);
  return out;
}

export function replaceGotos<T>(o: T, map: Map<string, string>): T {
  if (typeof o === 'string') return (map.get(o) ?? o) as T;
  if (Array.isArray(o)) return o.map((v) => replaceGotos(v, map)) as T;
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, replaceGotos(v, map)])) as T;
  return o;
}
