// 下載版報告要離線也看得到各網站的小 Logo：產生檔案時先抓 favicon，轉成 data: 網址塞進去。
// 12-09 小積木：「圓形 icon 都色塊」——原本只畫字母圓圈。抓不到（Google 回 404＝沒有自己的圖示）就還是用字母。
export async function fetchFavicons(domains: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const list = [...new Set(domains.filter(Boolean))].slice(0, 120);
  let i = 0;
  const worker = async () => {
    while (i < list.length) {
      const d = list[i++];
      try {
        const res = await fetch(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&sz=64`, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) continue;
        const type = res.headers.get('content-type') ?? 'image/png';
        if (!type.startsWith('image/')) continue;
        out[d] = `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
      } catch {}
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return out;
}
