import { tmpdir } from 'node:os';
import { assertPublicUrl } from './geo-url-guard';
import { chromePath } from './wcag-shots';

// 91APP、Shopline 這類網站的選單是網頁程式畫的，直接抓首頁只拿到十幾個連結（12-02 妮娜巧克力只抓到 1 條產品線）。
// 正式站的瀏覽器用沒權限的 shot 帳號跑，要給它自己的資料夾（跟截圖分開，免得兩個同時開互鎖）。
// 這時開瀏覽器、讓網頁程式跑完再拿整頁 HTML。每個請求都先過 assertPublicUrl；沒有瀏覽器就回 null。
let busy: Promise<unknown> = Promise.resolve();
export function renderedHtml(url: string): Promise<string | null> {
  const run = busy.then(() => render(url)).catch((e) => (console.error('rendered-html', e), null));
  busy = run;
  return run;
}

async function render(url: string): Promise<string | null> {
  const executablePath = chromePath();
  if (!executablePath) return null;
  const { default: puppeteer } = await import('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath, headless: true, ...(process.env.WCAG_CHROME_DATA ? { userDataDir: `${process.env.WCAG_CHROME_DATA}-render` } : {}), env: { PATH: process.env.PATH ?? '', HOME: tmpdir() }, args: ['--disable-extensions', '--disable-background-networking', '--disable-dev-shm-usage', '--mute-audio'], timeout: 20_000 });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    const ok = new Map<string, Promise<boolean>>();
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const u = r.url();
      if (/^data:/.test(u)) return void r.continue().catch(() => {});
      if (!/^https?:/.test(u) || /^(media|websocket|image|font)$/.test(r.resourceType())) return void r.abort().catch(() => {});
      const host = new URL(u).host;
      if (!ok.has(host)) ok.set(host, assertPublicUrl(u).then(() => true, () => false));
      void ok.get(host)!.then((y) => (y ? r.continue() : r.abort())).catch(() => {});
    });
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 30_000 }).catch(() => null);
    await new Promise((r) => setTimeout(r, 1500));
    return await page.content();
  } finally {
    await browser.close().catch(() => {});
  }
}
