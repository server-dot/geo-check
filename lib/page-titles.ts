// 作戰清單下載時，存檔裡沒有標題的頁（91APP／Shopline 靠網頁程式畫）先抓一次頁名，不要秀網址尾巴（wheyprotein）。
// 12-09 小積木看到「wheyprotein ↗」打問號。優先 og:title（Shopline 的 <title> 常是多行空白），抓不到就不給。
import { parse } from 'node-html-parser';

export async function fetchPageTitles(urls: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const list = [...new Set(urls.filter((u) => /^https?:\/\//.test(u)))].slice(0, 40);
  let i = 0;
  const worker = async () => {
    while (i < list.length) {
      const u = list[i++];
      try {
        const res = await fetch(u, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36', 'Accept-Language': 'zh-TW,zh;q=0.9' },
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok || !(res.headers.get('content-type') ?? '').includes('html')) continue;
        const root = parse(await res.text());
        const t = (root.querySelector('meta[property="og:title"]')?.getAttribute('content') || root.querySelector('title')?.text || '').replace(/\s+/g, ' ').trim();
        if (t) out[u] = t;
      } catch {}
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}
