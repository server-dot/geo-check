// 網站速度自己量（12-03）：Google PageSpeed 不帶金鑰會撞共用額度（m2 那次三頁全 429），
// 開金鑰要登入公司 Google Cloud，裝 Lighthouse 也不行 → 用工具本來就有的瀏覽器量。
// 模擬手機：Moto G 尺寸、一般 4G（下載 9Mbps、延遲 60ms）、CPU 降速 4 倍。
// 試過照 PageSpeed 的慢速 4G（1.6Mbps）真的限速，m2 商品頁量出 64 秒：PageSpeed 是用模擬推算、不是真的限速，真限速會把晚載入的圖也算進去，慢得不合理。
// 量的是「主要畫面幾秒出現」（LCP）、整頁傳了多少、哪些外站程式最重。分數照 Google 的門檻換算：
// 2.5 秒內 90、4 秒內 60、超過 4 秒從 45 往下扣到 10 秒 10 分。跟 PageSpeed 的分數算法不同，報告上會寫清楚。

import { tmpdir } from 'node:os';
import { assertPublicUrl } from './geo-url-guard';
import { chromePath } from './wcag-shots';

export interface LocalSpeed {
  url: string;
  lcp: number; // 秒
  kb: number; // 整頁傳輸量
  third: { host: string; kb: number }[]; // 外站資源（追蹤碼、聊天外掛…）依大小排
  biggest: { url: string; kb: number } | null;
  score: number;
}

export const speedScore = (lcp: number) => (lcp <= 2.5 ? 90 : lcp <= 4 ? 60 : Math.max(10, Math.round(45 - ((lcp - 4) / 6) * 35)));

let busy: Promise<unknown> = Promise.resolve();
export function measureSpeed(url: string): Promise<LocalSpeed | null> {
  const run = busy.then(() => measure(url)).catch((e) => (console.error('page-speed-local', e), null));
  busy = run;
  return run;
}

async function measure(url: string): Promise<LocalSpeed | null> {
  const executablePath = chromePath();
  if (!executablePath) return null;
  const site = new URL(url).hostname.replace(/^www\./, '');
  const { default: puppeteer } = await import('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath, headless: true, ...(process.env.WCAG_CHROME_DATA ? { userDataDir: `${process.env.WCAG_CHROME_DATA}-speed` } : {}), env: { PATH: process.env.PATH ?? '', HOME: tmpdir() }, args: ['--disable-extensions', '--disable-background-networking', '--disable-dev-shm-usage', '--mute-audio'], timeout: 20_000 });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 412, height: 823, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true });
    await page.setUserAgent('Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36');
    const cdp = await page.createCDPSession();
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const urls = new Map<string, string>();
    const sizes = new Map<string, number>();
    cdp.on('Network.requestWillBeSent', (e: { requestId: string; request: { url: string } }) => void urls.set(e.requestId, e.request.url));
    cdp.on('Network.loadingFinished', (e: { requestId: string; encodedDataLength: number }) => void sizes.set(e.requestId, e.encodedDataLength));
    // 每個外連都先確認是公開網址（同 rendered-html）
    const ok = new Map<string, Promise<boolean>>();
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const u = r.url();
      if (/^data:|^blob:/.test(u)) return void r.continue().catch(() => {});
      if (!/^https?:/.test(u)) return void r.abort().catch(() => {});
      const host = new URL(u).host;
      if (!ok.has(host)) ok.set(host, assertPublicUrl(u).then(() => true, () => false));
      void ok.get(host)!.then((y) => (y ? r.continue() : r.abort())).catch(() => {});
    });
    await page.evaluateOnNewDocument(() => {
      (window as unknown as { __lcp: number }).__lcp = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) (window as unknown as { __lcp: number }).__lcp = e.startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    });
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'load', timeout: 60_000 }).catch(() => null);
    await new Promise((r) => setTimeout(r, 4000));
    const lcpMs = await page.evaluate(() => (window as unknown as { __lcp: number }).__lcp).catch(() => 0);
    const lcp = Math.round((lcpMs || Date.now() - t0) / 100) / 10;
    const res = [...sizes.entries()].map(([id, b]) => ({ url: urls.get(id) ?? '', kb: Math.round(b / 1024) })).filter((x) => x.url);
    const byHost = new Map<string, number>();
    for (const r of res) {
      const h = new URL(r.url).hostname;
      if (h.replace(/^www\./, '').endsWith(site)) continue;
      byHost.set(h, (byHost.get(h) ?? 0) + r.kb);
    }
    const biggest = [...res].sort((a, b) => b.kb - a.kb)[0] ?? null;
    return {
      url,
      lcp,
      kb: res.reduce((s, r) => s + r.kb, 0),
      third: [...byHost.entries()].map(([host, kb]) => ({ host, kb })).sort((a, b) => b.kb - a.kb).slice(0, 12),
      biggest,
      score: speedScore(lcp),
    };
  } finally {
    await browser.close().catch(() => {});
  }
}
