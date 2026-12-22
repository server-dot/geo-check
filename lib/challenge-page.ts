import { parse } from 'node-html-parser';

// 主機防護的等待頁（「One moment, please…」「Just a moment…」）：狀態碼常是 200，看起來像正常首頁。
// 12-22 stack.com.tw 首頁剛好抓到這頁，標題被當成品牌名，整份報告都在講「One moment」。
// 要同時符合兩件事才算：整頁幾乎沒有字，而且寫著等待／驗證的話；一般文章提到這些字不會中。
const WAITING = /one moment,? please|just a moment|attention required|checking (if the site|your browser)|request is being verified|verif(y|ying) (that )?you are (a )?human|正在(驗證|檢查)您|驗證您是(真人|人類)/i;
const MAX_TEXT = 400;

export function isChallengePage(html: string): boolean {
  if (!WAITING.test(html)) return false;
  const root = parse(html);
  const title = root.querySelector('title')?.text ?? '';
  root.querySelectorAll('script, style, noscript, title').forEach((n) => n.remove());
  const text = root.text.replace(/\s+/g, ' ').trim();
  return text.length <= MAX_TEXT && WAITING.test(`${title} ${text}`);
}

// 等待頁多半是偶發，隔幾秒重抓就好；重抓完還是等待頁就回 challenged，由呼叫端當成「沒讀到」
export async function fetchPastChallenge(
  get: () => Promise<Response>,
  read: (res: Response) => Promise<string>,
  waits: number[] = [3000, 6000],
): Promise<{ res: Response; html: string; challenged: boolean }> {
  for (let i = 0; ; i++) {
    const res = await get();
    const isHtml = (res.headers.get('content-type') ?? '').includes('html');
    const html = isHtml ? await read(res) : '';
    const challenged = isHtml && isChallengePage(html);
    if (!challenged || i >= waits.length) return { res, html, challenged };
    await new Promise((r) => setTimeout(r, waits[i]));
  }
}
