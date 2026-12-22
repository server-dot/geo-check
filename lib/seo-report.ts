// SEO 健檢報告（12-03 小積木：照 m2 那份 PDF 的格式產出，之後跟 GEO 一起出）。
// 第一版全部用程式查，不叫 AI、不花錢：網站地圖、抽查頁面、首頁選單連結、結構化資料、
// 原始 HTML 跟程式跑完的字數差、圖片、Google PageSpeed（免費）。
// 分數也是程式算的：每類從 100 起扣，緊急 25、高 12、中 6、低 3（AI 不打分數，見 memory「AI 打分數不可信」）。
// 內容品質（商品描述寫錯、內部備註、法規用語）要 AI 讀頁，放第二版。

import { gunzipSync } from 'node:zlib';
import { parse } from 'node-html-parser';
import { fetchPastChallenge } from './challenge-page';
import { extractPageFacts, fetchWithTimeout, readTextCapped, type PageFacts } from './geo-audit-crawler';
import { guardedFetch } from './geo-url-guard';
import { renderedHtml } from './rendered-html';
import { measureSpeed } from './page-speed-local';
import { contentIssues, type ContentPage } from './seo-content';

export type SeoPriority = '緊急' | '高' | '中' | '低';
export interface SeoIssue {
  title: string;
  priority: SeoPriority;
  detail: string;
  fix: string;
  stage: 1 | 2 | 3 | 4; // 改善時程：1 優先修正、2 頁面優化、3 內容與權威、4 平台與追蹤
  quick?: boolean; // 馬上就能改、效果明顯
}
export interface SeoCategory {
  id: string;
  name: string;
  score: number | null; // null＝這類沒查到
  good: string[];
  issues: SeoIssue[];
}
export interface SeoReport {
  origin: string;
  host: string;
  checkedAt: string;
  siteKind: string;
  platform: string;
  categories: SeoCategory[];
  method: string;
}

const PENALTY: Record<SeoPriority, number> = { 緊急: 25, 高: 12, 中: 6, 低: 3 };
export const PRIORITY_ORDER: SeoPriority[] = ['緊急', '高', '中', '低'];
const scoreOf = (issues: SeoIssue[]) => Math.max(10, 100 - issues.reduce((s, i) => s + PENALTY[i.priority], 0));

// ── 網址分類 ─────────────────────────────
export type Kind = 'home' | 'product' | 'category' | 'article' | 'video' | 'search' | 'page';
const KIND_LABEL: Record<Kind, string> = { home: '首頁', product: '商品頁', category: '分類頁', article: '文章頁', video: '影片頁', search: '站內搜尋頁', page: '自訂頁' };
export function kindOf(u: string): Kind {
  let x: URL;
  try {
    x = new URL(u);
  } catch {
    return 'page';
  }
  const p = decodeURIComponent(x.pathname).toLowerCase();
  const full = `${p}${x.search.toLowerCase()}${x.hash.toLowerCase()}`;
  if (p.replace(/\/+$/, '') === '' && !x.search) return 'home';
  if (/\/search\b|[?&](q|keyword|s|query)=/.test(full)) return 'search';
  if (/video/.test(full)) return 'video';
  if (/newestsalepage|salepagecategory|\/categor|\/collections?\b|\/shop\/?$|\/product-category\//.test(p)) return 'category';
  if (/salepage\/|\/products?\/|\/item\/|\/goods\//.test(p)) return 'product';
  if (/article|infomodule|\/blog|\/posts?\/|\/news\/|\/column|\/knowledge/.test(full)) return 'article';
  return 'page';
}

// ── 抓頁面 ─────────────────────────────
interface Fetched {
  url: string;
  kind: Kind;
  status: number; // 0＝連不上
  finalUrl: string;
  html: string;
  facts: PageFacts | null;
}
async function fetchPage(url: string, origin: string, kind: Kind): Promise<Fetched> {
  try {
    const got = await fetchPastChallenge(() => fetchWithTimeout(url, 15000), readTextCapped);
    const res = got.res;
    // 重抓還是主機等待頁：內容留空，不拿來檢查，也不算打不開
    const html = got.challenged || !res.ok ? '' : got.html || (await readTextCapped(res).catch(() => ''));
    return { url, kind, status: res.status, finalUrl: res.url || url, html, facts: html ? extractPageFacts(html, url, 1, res.status, res.ok, origin) : null };
  } catch {
    return { url, kind, status: 0, finalUrl: url, html: '', facts: null };
  }
}
async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}
const text = async (url: string, ms = 10000) => {
  try {
    const r = await fetchWithTimeout(url, ms);
    return { status: r.status, body: r.ok ? await readTextCapped(r) : '' };
  } catch {
    return { status: 0, body: '' };
  }
};

// 網站地圖可能是 .xml.gz（91APP 的子地圖全是），伺服器不會幫忙解壓，要自己解
async function xmlOf(url: string): Promise<{ status: number; body: string }> {
  try {
    const r = await guardedFetch(url, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; StackSEOCheck/1.0)' } });
    if (!r.ok) return { status: r.status, body: '' };
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 30 * 1024 * 1024) return { status: r.status, body: '' };
    const raw = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf, { maxOutputLength: 60 * 1024 * 1024 }) : buf;
    return { status: r.status, body: raw.toString('utf8') };
  } catch {
    return { status: 0, body: '' };
  }
}

// 網站地圖：robots.txt 標的優先，沒有再試常見路徑；保留重複（要算重複幾筆）
async function readSitemaps(origin: string, declared: string[]): Promise<{ locs: string[]; files: string[]; standard: boolean }> {
  const std = await text(`${origin}/sitemap.xml`);
  const queue = [...declared, ...(std.status === 200 ? [`${origin}/sitemap.xml`] : []), ...(declared.length || std.status === 200 ? [] : [`${origin}/sitemap_index.xml`])];
  const seen = new Set<string>();
  const locs: string[] = [];
  const files: string[] = [];
  while (queue.length && seen.size < 30 && locs.length < 8000) {
    const sm = queue.shift()!;
    if (seen.has(sm)) continue;
    seen.add(sm);
    const r = await xmlOf(sm);
    if (r.status !== 200 || !/<(urlset|sitemapindex)/i.test(r.body)) continue;
    files.push(sm);
    const found = [...r.body.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
    if (/<sitemapindex/i.test(r.body)) queue.push(...found);
    else locs.push(...found);
  }
  return { locs, files, standard: std.status === 200 };
}

function platformOf(html: string): string {
  if (/91app|nineyi/i.test(html)) return '91APP';
  if (/shopline/i.test(html)) return 'SHOPLINE';
  if (/cyberbiz/i.test(html)) return 'CYBERBIZ';
  if (/cdn\.shopify|Shopify\.theme/i.test(html)) return 'Shopify';
  if (/wp-content|wp-includes/i.test(html)) return 'WordPress';
  if (/easystore/i.test(html)) return 'EasyStore';
  return '';
}

const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot', 'Google-Extended', 'CCBot'];
// robots.txt 有沒有把某個爬蟲整站擋掉（User-agent 區塊裡 Disallow: /）
function blockedBots(robots: string, bots: string[] = AI_BOTS): string[] {
  const groups: { agents: string[]; rules: string[] }[] = [];
  let cur: { agents: string[]; rules: string[] } | null = null;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const [, k, v] = m;
    if (/^user-agent$/i.test(k)) {
      if (!cur || cur.rules.length) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(v.trim().toLowerCase());
    } else if (cur && /^(dis)?allow$/i.test(k)) cur.rules.push(`${k.toLowerCase()}:${v.trim()}`);
  }
  const allBlocked = (g: { rules: string[] }) => g.rules.includes('disallow:/') && !g.rules.some((r) => r === 'allow:/');
  const star = groups.find((g) => g.agents.includes('*'));
  return bots.filter((b) => {
    const g = groups.find((x) => x.agents.includes(b.toLowerCase()));
    return g ? allBlocked(g) : !!star && allBlocked(star);
  });
}

// PageSpeed（手機）：免費，不帶金鑰會被限流，失敗就當沒查到
interface Speed {
  url: string;
  kind: Kind;
  score: number;
  lcp: number; // 秒
  bytes: number;
  third: { name: string; kb: number }[];
  biggest: { url: string; kb: number } | null;
}
async function pageSpeed(url: string, kind: Kind): Promise<Speed | null> {
  const key = process.env.PAGESPEED_API_KEY ? `&key=${process.env.PAGESPEED_API_KEY}` : '';
  try {
    const res = await guardedFetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=mobile&category=performance${key}`, { signal: AbortSignal.timeout(90000) });
    if (!res.ok) return null;
    const d = (await res.json()) as { lighthouseResult?: { categories?: { performance?: { score?: number } }; audits?: Record<string, { numericValue?: number; details?: { items?: Record<string, unknown>[] } }> } };
    const lh = d.lighthouseResult;
    const score = lh?.categories?.performance?.score;
    if (typeof score !== 'number') return null;
    const a = lh?.audits ?? {};
    const third = (a['third-party-summary']?.details?.items ?? [])
      .map((x) => ({ name: String((x.entity as { text?: string } | string | undefined) && typeof x.entity === 'object' ? (x.entity as { text?: string }).text : x.entity ?? ''), kb: Math.round(Number(x.transferSize ?? 0) / 1024) }))
      .filter((x) => x.name && x.kb > 0)
      .sort((x, y) => y.kb - x.kb)
      .slice(0, 5);
    const reqs = (a['network-requests']?.details?.items ?? []).map((x) => ({ url: String(x.url ?? ''), kb: Math.round(Number(x.transferSize ?? 0) / 1024), type: String(x.resourceType ?? '') }));
    const big = reqs.sort((x, y) => y.kb - x.kb)[0];
    return { url, kind, score: Math.round(score * 100), lcp: Math.round((a['largest-contentful-paint']?.numericValue ?? 0) / 100) / 10, bytes: Math.round((a['total-byte-weight']?.numericValue ?? 0) / 1024), third, biggest: big ? { url: big.url, kb: big.kb } : null };
  } catch {
    return null;
  }
}

// 外站資源的白話名稱
const THIRD: [RegExp, string][] = [
  [/googletagmanager|google-analytics|analytics\.google/, 'GTM／GA 追蹤碼'],
  [/facebook|fbcdn|connect\.facebook/, 'Facebook'],
  [/tiktok/, 'TikTok'],
  [/line-scdn|line\.me|linecorp/, 'LINE'],
  [/doubleclick|googlesyndication|googleadservices/, 'Google 廣告'],
  [/hotjar|clarity\.ms/, '熱點分析'],
  [/zendesk|tawk|crisp|intercom|livechat|chatbot|botbonnie|omnichat|messenger|superbot|cresclab|maac|chat-marketing/i, '聊天外掛'],
  [/youtube|ytimg/, 'YouTube'],
  [/fonts\.(googleapis|gstatic)/, 'Google 字型'],
  [/awswaf|cloudflare|recaptcha/, '防機器人驗證'],
];
const thirdName = (host: string) => THIRD.find(([re]) => re.test(host))?.[1] ?? host;

const pathOf = (u: string) => {
  try {
    const x = new URL(u);
    return decodeURIComponent(x.pathname + x.search + x.hash);
  } catch {
    return u;
  }
};
const short = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const visibleText = (html: string) => {
  const root = parse(html);
  const body = root.querySelector('body') ?? root;
  body.querySelectorAll('script, style, noscript, template').forEach((e) => e.remove());
  return body.textContent.replace(/\s+/g, ' ');
};
// 內文：挑字最多的 main／article／內容區，沒有就整頁（選單、頁尾會吃掉 AI 能讀的字數）
const mainText = (html: string) => {
  const root = parse(html);
  root.querySelectorAll('script, style, noscript, template, nav, header, footer').forEach((e) => e.remove());
  const body = root.querySelector('body') ?? root;
  const all = body.textContent.replace(/\s+/g, ' ').trim();
  const cands = root.querySelectorAll('main, article, [role="main"], [class*="content"], [class*="Content"], [id*="content"], [class*="detail"], [class*="Detail"]').map((e) => e.textContent.replace(/\s+/g, ' ').trim());
  const best = cands.filter((t) => t.length >= 200).sort((a, b) => b.length - a.length)[0];
  return best ?? all;
};
// 商品特色文字：結構化資料的商品說明，加上平台塞在網頁程式資料裡的商品特色（91APP 的 ShortDescription，原始 HTML 看不到內文）
function jsonString(html: string, key: string): string {
  const at = html.indexOf(`"${key}":"`);
  if (at < 0) return '';
  let i = at + key.length + 4;
  const start = i;
  while (i < html.length && i - start < 8000) {
    if (html[i] === '\\') i += 2;
    else if (html[i] === '"') break;
    else i++;
  }
  try {
    return JSON.parse(`"${html.slice(start, i)}"`) as string;
  } catch {
    return '';
  }
}
const htmlText = (h: string) => parse(h).textContent.replace(/\s+/g, ' ').trim();
function sellingPoints(p: Fetched): string {
  const prod = p.facts?.jsonLdNodes.find((n) => [n['@type']].flat().includes('Product'));
  return [typeof prod?.description === 'string' ? htmlText(prod.description) : '', htmlText(jsonString(p.html, 'ShortDescription'))].filter(Boolean).join(' ').slice(0, 1500);
}
const visibleLen = (html: string) => [...visibleText(html).replace(/\s/g, '')].length;
// 已下架／不存在／空分類：平台常回 200 但頁面寫著這些字
const DEAD = /商品頁已關閉|商品已下架|已關閉或不存在|找不到(?:此|這個|該)?(?:頁面|商品)|頁面不存在|共\s*0\s*項商品|page not found|404 not found/i;

export async function runSeoReport(origin: string, onStep: (s: string) => void = () => {}, apiKey = process.env.OPENROUTER_API_KEY ?? ''): Promise<SeoReport> {
  const host = new URL(origin).host;
  const notes: string[] = [];
  let contentRead = 0;
  let contentDescs = 0;

  onStep('讀 robots.txt 和網站地圖…');
  const robots = await text(`${origin}/robots.txt`);
  const declared = [...robots.body.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]);
  const sm = await readSitemaps(origin, declared);
  const norm = (u: string) => u.replace(/^http:/, 'https:').replace(/\/+(?=$|[?#])/, '').toLowerCase();
  const unique = [...new Map(sm.locs.map((u) => [norm(u), u])).values()];
  const byKind = new Map<Kind, string[]>();
  for (const u of unique) byKind.set(kindOf(u), [...(byKind.get(kindOf(u)) ?? []), u]);
  const rawByKind = new Map<Kind, number>();
  for (const u of sm.locs) rawByKind.set(kindOf(u), (rawByKind.get(kindOf(u)) ?? 0) + 1);

  onStep('抽查頁面…');
  const take = (k: Kind, n: number) => (byKind.get(k) ?? []).filter((u) => !u.includes('#')).slice(0, n);
  const sample: { url: string; kind: Kind }[] = [
    { url: `${origin}/`, kind: 'home' },
    ...take('product', 8).map((url) => ({ url, kind: 'product' as Kind })),
    ...take('article', 6).map((url) => ({ url, kind: 'article' as Kind })),
    ...take('video', 2).map((url) => ({ url, kind: 'video' as Kind })),
    ...take('page', 5).map((url) => ({ url, kind: 'page' as Kind })),
    ...take('category', 60).map((url) => ({ url, kind: 'category' as Kind })),
  ];
  const pages = await pool(sample, 4, (s) => fetchPage(s.url, origin, s.kind));
  const home = pages[0];
  const platform = platformOf(home.html);
  const where = platform ? `${platform} ` : '';
  const ok = pages.filter((p) => p.status === 200 && p.facts);
  const full = ok.filter((p) => p.kind !== 'category' || take('category', 6).includes(p.url)); // 分類頁全查只看收錄設定，其他檢查只算前 6 個

  onStep('讀首頁選單、比對程式跑完的內容…');
  const homeRendered = await renderedHtml(`${origin}/`);
  const firstOf = (k: Kind) => ok.find((p) => p.kind === k);
  const renderTargets = [home, firstOf('product'), firstOf('article')].filter((p): p is Fetched => !!p && p.status === 200);
  const rendered = new Map<string, string>();
  if (homeRendered) rendered.set(home.url, homeRendered);
  for (const p of renderTargets.slice(1)) {
    const h = await renderedHtml(p.url);
    if (h) rendered.set(p.url, h);
  }
  if (!homeRendered) notes.push('這台機器沒有瀏覽器，選單連結和「程式跑完才出現的內容」沒檢查');

  // 首頁選單上的站內連結（用程式跑完的首頁，91APP 選單是程式畫的）
  const menuLinks = homeRendered
    ? [...new Set(parse(homeRendered).querySelectorAll('a[href]').map((a) => {
        try {
          const u = new URL(a.getAttribute('href') ?? '', origin);
          return u.origin === origin ? u.href.split('#')[0] : '';
        } catch {
          return '';
        }
      }))]
        .filter((u) => u && kindOf(u) !== 'search' && !/cart|login|member|checkout|account|signin|register|order|coupon|logout|favorite|wishlist/i.test(new URL(u).pathname))
        .slice(0, 60)
    : [];
  const menuText = new Map<string, string>();
  if (homeRendered) for (const a of parse(homeRendered).querySelectorAll('a[href]')) {
    try {
      const u = new URL(a.getAttribute('href') ?? '', origin).href.split('#')[0];
      const t = a.textContent.replace(/\s+/g, ' ').trim();
      if (t && !menuText.has(u)) menuText.set(u, t);
    } catch {
      /* 略過 */
    }
  }
  const fetchedMap = new Map(pages.map((p) => [norm(p.url), p]));
  const menuChecked = await pool(menuLinks.filter((u) => !fetchedMap.has(norm(u))), 4, (u) => fetchPage(u, origin, kindOf(u)));
  const menuPages = [...menuLinks.map((u) => fetchedMap.get(norm(u))).filter((p): p is Fetched => !!p), ...menuChecked];

  // 內容品質：讀程式跑完後的文字（91APP 原始 HTML 內文是 0 字），AI 找問題、程式核對原文
  let content: SeoCategory = { id: 'content', name: '內容品質', score: null, good: [], issues: [] };
  if (apiKey && homeRendered) {
    onStep('讀商品頁和文章內容…');
    const readList = [...ok.filter((p) => p.kind === 'product').slice(0, 5), ...ok.filter((p) => p.kind === 'article').slice(0, 4)];
    const cps: ContentPage[] = [];
    for (const p of readList) {
      const h = rendered.get(p.url) ?? (await renderedHtml(p.url));
      if (!h) continue;
      rendered.set(p.url, h);
      const f = extractPageFacts(h, p.url, 1, 200, true, origin);
      cps.push({ url: p.url, label: KIND_LABEL[p.kind], title: f.title, description: f.description, text: mainText(h) });
    }
    const home2 = rendered.get(home.url);
    if (home2) cps.push({ url: home.url, label: '首頁', title: home.facts?.title ?? '', description: home.facts?.description ?? '', text: mainText(home2) });
    // 全部商品頁的原始 HTML：描述在 meta，內部備註常藏在網頁程式的資料裡
    const fetchedUrls = new Map(pages.map((p) => [norm(p.url), p]));
    const allProducts = await pool((byKind.get('product') ?? []).slice(0, 150), 6, async (u) => fetchedUrls.get(norm(u)) ?? fetchPage(u, origin, 'product'));
    const descs = allProducts.filter((p) => p.status === 200 && p.facts).map((p) => ({ url: p.url, title: p.facts!.title, description: p.facts!.description, points: sellingPoints(p) }));
    if (cps.length) {
      const c = await contentIssues(cps, apiKey, descs).catch((e) => (console.error('seo-content', e), null));
      if (c) content = { ...content, good: c.good, issues: c.issues, score: scoreOf(c.issues) };
      contentRead = cps.length;
      contentDescs = descs.length;
    }
  }
  if (content.score === null) notes.push('內容品質這次沒讀到頁面，沒有評分');

  onStep('量網站速度…');
  const speedTargets = [home, firstOf('product'), firstOf('article')].filter((p): p is Fetched => !!p && p.status === 200);
  // 有 PageSpeed 金鑰用 Google 的；沒有就自己開瀏覽器量（不帶金鑰會撞共用額度）
  const viaPsi = !!process.env.PAGESPEED_API_KEY;
  const speeds = (
    viaPsi
      ? await pool(speedTargets, 2, (p) => pageSpeed(p.url, p.kind))
      : await pool(speedTargets, 1, async (p) => {
          const m = await measureSpeed(p.url);
          return m ? { url: p.url, kind: p.kind, score: m.score, lcp: m.lcp, bytes: m.kb, third: m.third.filter((t) => !/91app|shopline|cyberbiz|shopify|easystore|wp\.com/i.test(t.host)).map((t) => ({ name: thirdName(t.host), kb: t.kb })), biggest: m.biggest } : null;
        })
  ).filter((s): s is Speed => !!s);
  if (speeds.length < speedTargets.length) notes.push(`網站速度有 ${speedTargets.length - speeds.length} 頁沒量到（Google PageSpeed 限流或逾時）`);

  // ═══ 1. 技術 SEO ═══
  const tech: SeoCategory = { id: 'tech', name: '技術 SEO', score: 0, good: [], issues: [] };
  const sampledN = pages.length;
  const broken = pages.filter((p) => p.status !== 200);
  const redirected = pages.filter((p) => p.status === 200 && norm(p.finalUrl) !== norm(p.url));
  if (broken.length === 0 && redirected.length === 0) tech.good.push(`抽查 ${sampledN} 個網址全部正常開啟，沒有轉址`);
  else if (broken.length)
    tech.issues.push({ title: `抽查的網址有 ${broken.length} 個打不開`, priority: '高', stage: 1, quick: true, detail: broken.slice(0, 4).map((p) => `${pathOf(p.url)}（${p.status || '連不上'}）`).join('、'), fix: '修好或轉址到相關頁面，並從網站地圖拿掉。' });
  if (redirected.length) tech.issues.push({ title: `網站地圖有 ${redirected.length} 個網址會轉址`, priority: '低', stage: 2, detail: redirected.slice(0, 3).map((p) => `${pathOf(p.url)} → ${pathOf(p.finalUrl)}`).join('、'), fix: '網站地圖直接放轉址後的網址。' });
  if (robots.status === 200) {
    const blocksAll = blockedBots(robots.body, ['*']).length > 0;
    if (blocksAll) tech.issues.push({ title: 'robots.txt 把整個網站擋掉了', priority: '緊急', stage: 1, quick: true, detail: 'robots.txt 寫了 Disallow: /，搜尋引擎不能收錄任何頁面。', fix: '只擋購物車、會員、結帳這類頁面。' });
    else tech.good.push(`robots.txt 設定合理${declared.length ? '，並有標示網站地圖位置' : ''}`);
  } else tech.issues.push({ title: '沒有 robots.txt', priority: '低', stage: 2, quick: true, detail: `${origin}/robots.txt 打不開（${robots.status || '連不上'}）。`, fix: '加一個 robots.txt，擋購物車、會員頁，並標示網站地圖位置。' });

  if (sm.files.length === 0) tech.issues.push({ title: '找不到網站地圖', priority: '中', stage: 2, quick: true, detail: 'robots.txt 沒標示，/sitemap.xml 也打不開。', fix: `${where}後台開啟網站地圖，並到 Google Search Console 提交。` });
  else {
    const searchN = rawByKind.get('search') ?? 0;
    if (searchN >= 5)
      tech.issues.push({ title: `網站地圖放了 ${searchN} 個站內搜尋結果頁`, priority: '高', stage: 2, quick: true, detail: `網站地圖 ${sm.locs.length} 個網址中有 ${searchN} 個是站內搜尋頁（例如 ${short(pathOf((byKind.get('search') ?? [])[0] ?? ''), 50)}），佔 ${pct(searchN, sm.locs.length)}%。這類頁只有商品格子、沒有獨立內容，會讓 Google 浪費時間爬低品質頁面。`, fix: `${platform ? `在 ${platform} 後台` : ''}把站內搜尋頁從網站地圖拿掉。` });
    const counts = new Map<string, number>();
    for (const u of sm.locs) counts.set(norm(u), (counts.get(norm(u)) ?? 0) + 1);
    const dupTotal = sm.locs.length - counts.size;
    if (dupTotal >= 10 || (sm.locs.length && dupTotal / sm.locs.length >= 0.05)) {
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      const catRaw = rawByKind.get('category') ?? 0;
      const catUniq = (byKind.get('category') ?? []).length;
      tech.issues.push({ title: `網站地圖有 ${dupTotal} 筆重複網址`, priority: '高', stage: 2, detail: `${catRaw > catUniq ? `分類頁列了 ${catRaw} 筆，實際只有 ${catUniq} 個不同頁面；` : ''}重複最多的是 ${short(pathOf(top[0]), 50)}，出現 ${top[1]} 次。`, fix: '確認重複網址的來源（多半是同一分類掛在多個選單位置），網站地圖每頁只列一次。' });
    }
    const hashGroups = new Map<string, string[]>();
    for (const u of unique.filter((x) => x.includes('#'))) hashGroups.set(u.split('#')[0], [...(hashGroups.get(u.split('#')[0]) ?? []), u]);
    const hashDup = [...hashGroups.values()].filter((g) => g.length > 1);
    if (hashDup.length) tech.issues.push({ title: `網站地圖有 ${hashDup.reduce((s, g) => s + g.length, 0)} 個網址其實是同一頁`, priority: '中', stage: 2, quick: true, detail: `${hashDup[0].map((u) => short(pathOf(u), 40)).join('、')} 用「#」區分，對 Google 來說是同一個網址。`, fix: '只保留一個。' });
    const httpN = sm.locs.filter((u) => u.startsWith('http:')).length;
    if (httpN && origin.startsWith('https')) tech.issues.push({ title: `網站地圖有 ${httpN} 個網址用 http`, priority: '中', stage: 2, detail: '網站是 https，網站地圖卻列 http 網址，Google 要多轉一次。', fix: '網站地圖一律用 https 網址。' });
    if (!sm.standard && declared.length) tech.issues.push({ title: '網站地圖位置不是標準路徑', priority: '低', stage: 4, detail: `網站地圖在 ${short(pathOf(declared[0]), 50)}，常見的 /sitemap.xml 打不開。robots.txt 有標示所以不影響 Google，但建議手動提交。`, fix: '到 Google Search Console 與 Bing Webmaster 手動提交網站地圖。' });
  }
  const inSitemap = new Set(sm.locs.map(norm));
  const noindexListed = ok.filter((p) => p.facts!.noindex && inSitemap.has(norm(p.url)));
  if (noindexListed.length)
    tech.issues.push({ title: `${noindexListed.length} 個頁面設定不收錄，卻列在網站地圖`, priority: '高', stage: 2, detail: `${noindexListed.slice(0, 4).map((p) => `${short(p.facts!.title || pathOf(p.url), 24)}（${pathOf(p.url)}）`).join('、')}設定「不讓 Google 收錄」（noindex），網站地圖卻要 Google 來收，訊號互相矛盾。`, fix: '要收錄就拿掉 noindex；不要收錄就從網站地圖移除（過期活動直接下架）。' });
  const withCanon = full.filter((p) => p.kind !== 'home' && p.facts!.canonical);
  const needCanon = full.filter((p) => p.kind !== 'home');
  if (needCanon.length && withCanon.length / needCanon.length >= 0.8) tech.good.push('大部分頁面有正確標示正本網址（canonical）');
  else if (needCanon.length) tech.issues.push({ title: `${needCanon.length - withCanon.length} 個頁面沒標示正本網址`, priority: '中', stage: 2, detail: `抽查的 ${needCanon.length} 頁中，${needCanon.filter((p) => !p.facts!.canonical).slice(0, 3).map((p) => KIND_LABEL[p.kind]).join('、')}等沒有 canonical；同一頁有多種網址時，Google 不知道該收哪個。`, fix: `${where}後台開啟正本網址設定，或請工程師加上。` });
  const dead = ok.filter((p) => DEAD.test(visibleText(p.html)) && p.kind !== 'home');
  if (dead.length) tech.issues.push({ title: `${dead.length} 個頁面已過期或空白，仍在網站上`, priority: '中', stage: 1, quick: true, detail: dead.slice(0, 4).map((p) => `${short(p.facts!.title || pathOf(p.url), 26)}（${pathOf(p.url)}）`).join('、') + '：頁面顯示已下架、找不到或 0 項商品。', fix: '活動結束後下架，或轉址到相關的常態分類。' });
  tech.score = scoreOf(tech.issues);

  // ═══ 2. 頁面 SEO ═══
  const onpage: SeoCategory = { id: 'onpage', name: '頁面 SEO', score: 0, good: [], issues: [] };
  // 一類頁面過半沒有 H1 才算這類沒有（91APP 商品頁有、分類頁沒有）
  const allKinds = [...new Set(full.map((p) => p.kind))];
  const noH1 = (k: Kind) => {
    const ps = full.filter((p) => p.kind === k);
    return ps.filter((p) => p.facts!.h1 === 0).length * 2 > ps.length;
  };
  const kindsNoH1 = allKinds.filter(noH1);
  const kindsH1 = allKinds.filter((k) => !noH1(k));
  if (kindsNoH1.length)
    onpage.issues.push({ title: `${kindsNoH1.map((k) => KIND_LABEL[k]).join('、')}沒有 H1 主標題`, priority: kindsNoH1.includes('home') ? '高' : '中', stage: 2, quick: true, detail: `${kindsNoH1.map((k) => KIND_LABEL[k]).join('、')}都沒有 H1${kindsH1.length ? `，只有${kindsH1.map((k) => KIND_LABEL[k]).join('、')}有` : ''}。首頁標題是「${short(home.facts?.title ?? '', 40)}」。`, fix: `${kindsNoH1.map((k) => KIND_LABEL[k]).slice(0, 2).join('、')}加 H1 主標題；首頁的 H1 和標題寫品牌名加主要品類，不要只有「${short(home.facts?.title || host, 20)}」。` });
  else if (full.length) onpage.good.push('抽查的頁面都有 H1 主標題');
  const noTitle = full.filter((p) => !p.facts!.title);
  if (noTitle.length) onpage.issues.push({ title: `${noTitle.length} 個頁面標題空白`, priority: '高', stage: 2, quick: true, detail: noTitle.slice(0, 4).map((p) => `${KIND_LABEL[p.kind]} ${pathOf(p.url)}`).join('、'), fix: '每頁標題寫頁面內容加品類詞。' });
  const titleCount = new Map<string, Fetched[]>();
  for (const p of full.filter((x) => x.facts!.title)) titleCount.set(p.facts!.title, [...(titleCount.get(p.facts!.title) ?? []), p]);
  const dupTitles = [...titleCount.entries()].filter(([, v]) => v.length > 1);
  const repeated = full.filter((p) => {
    const parts = p.facts!.title.split(/\s*[|｜]\s*/).map((s) => s.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()).filter((s) => s.length >= 4);
    return parts.some((a, i) => parts.some((b, j) => i !== j && (a.includes(b) || b.includes(a))));
  });
  if (dupTitles.length || repeated.length)
    onpage.issues.push({ title: '標題重複', priority: '中', stage: 2, quick: true, detail: [dupTitles.length ? `${dupTitles.reduce((s, [, v]) => s + v.length, 0)} 頁共用同樣標題，例如「${short(dupTitles[0][0], 30)}」` : '', repeated.length ? `標題裡同一句寫兩次：「${short(repeated[0].facts!.title, 60)}」` : ''].filter(Boolean).join('；') + '。', fix: '標題放頁面名稱與品類詞，每頁不同；促銷資訊放頁面內。' });
  const descCount = new Map<string, Fetched[]>();
  for (const p of full.filter((x) => x.facts!.description)) descCount.set(p.facts!.description, [...(descCount.get(p.facts!.description) ?? []), p]);
  const dupDesc = [...descCount.entries()].filter(([, v]) => v.length > 1 && v.some((p) => p.kind !== 'category'));
  if (dupDesc.length) onpage.issues.push({ title: `${dupDesc.reduce((s, [, v]) => s + v.length, 0)} 個頁面的描述一模一樣`, priority: '中', stage: 2, detail: `例如「${short(dupDesc[0][0], 40)}」同時用在 ${dupDesc[0][1].slice(0, 3).map((p) => short(p.facts!.title || pathOf(p.url), 18)).join('、')}。`, fix: '每頁描述各自寫符合該頁的內容。' });
  const noDesc = full.filter((p) => !p.facts!.description);
  if (noDesc.length >= 2) onpage.issues.push({ title: `${noDesc.length} 個頁面沒有描述`, priority: '低', stage: 2, detail: noDesc.slice(0, 4).map((p) => `${KIND_LABEL[p.kind]} ${short(pathOf(p.url), 30)}`).join('、'), fix: '補一句話說明這頁賣什麼或講什麼。' });
  // 連不上（0）多半是要登入或擋爬蟲的頁，不算失效
  const badMenu = menuPages.filter((p) => (p.status >= 400 && p.status !== 401 && p.status !== 403) || (p.status === 200 && DEAD.test(visibleText(p.html))));
  if (badMenu.length)
    onpage.issues.push({ title: '首頁選單有失效連結', priority: '中', stage: 1, quick: true, detail: badMenu.slice(0, 4).map((p) => `「${short(menuText.get(p.url.split('#')[0]) ?? pathOf(p.url), 20)}」連到 ${pathOf(p.url)}（${p.status !== 200 ? p.status || '連不上' : '頁面顯示已關閉或不存在'}）`).join('；') + '。', fix: '換成目前在架的商品或活動頁。' });
  else if (menuPages.length) onpage.good.push(`首頁選單 ${menuPages.length} 個連結都能正常開啟`);
  const goodArticles = full.filter((p) => p.kind === 'article' && p.facts!.title && p.facts!.h1 > 0 && p.facts!.canonical);
  if (goodArticles.length && goodArticles.length === full.filter((p) => p.kind === 'article').length) onpage.good.push('文章頁的標題、主標題、正本網址都正確');
  onpage.score = scoreOf(onpage.issues);

  // ═══ 3. 結構化資料 ═══
  const schema: SeoCategory = { id: 'schema', name: '結構化資料', score: 0, good: [], issues: [] };
  const prods = full.filter((p) => p.kind === 'product');
  const nodeOf = (p: Fetched, t: string) => p.facts!.jsonLdNodes.find((n) => [n['@type']].flat().includes(t));
  const prodWith = prods.filter((p) => nodeOf(p, 'Product'));
  // 電商才要求商品資料：平台是電商系統、商品頁已有 Product、或頁面有購物車按鈕（aiqkangber 的 /products 是自己的工具介紹，不是賣場）
  const shop = /91APP|SHOPLINE|CYBERBIZ|Shopify|EasyStore/.test(platform) || prods.some((p) => nodeOf(p, 'Product') || /加入購物車|立即購買|add to cart/i.test(visibleText(p.html)));
  if (prods.length && shop) {
    if (prodWith.length === prods.length) schema.good.push('商品頁有商品資料（名稱、價格、庫存），而且原始 HTML 就有');
    else schema.issues.push({ title: `${prods.length - prodWith.length} 個商品頁沒有商品資料`, priority: '高', stage: 2, detail: '搜尋結果不會顯示價格、庫存，AI 也不容易讀到商品規格。', fix: `${where}確認是否能加上 Product 結構化資料。` });
    const rated = prodWith.filter((p) => {
      const n = nodeOf(p, 'Product')!;
      return n.aggregateRating || n.review;
    });
    if (prodWith.length && rated.length === 0) schema.issues.push({ title: '商品頁沒有評價星星資料', priority: '高', stage: 3, detail: `抽查的 ${prodWith.length} 個商品頁都沒有評分資料，搜尋結果不會顯示星星；客人搜「品牌＋評價」時看到的會是外站。`, fix: '開放商品評價，有真實評價後再加上評分資料。' });
    const httpUrl = prodWith.filter((p) => String((nodeOf(p, 'Product')!.url as string) ?? '').startsWith('http:') || JSON.stringify((nodeOf(p, 'Product')!.offers as object) ?? '').includes('"http://'));
    if (httpUrl.length) schema.issues.push({ title: '商品資料裡的網址用 http', priority: '低', stage: 4, detail: `${httpUrl.length} 個商品頁的商品資料網址是 http，不是 https。`, fix: `向 ${platform || '網站平台'}確認是否可調整。` });
  }
  const homeTypes = home.facts?.jsonLdTypes ?? [];
  if (homeTypes.some((t) => /Organization|LocalBusiness|Store|Corporation/.test(t))) schema.good.push('有品牌或店家資料，搜尋引擎認得出你是誰');
  else schema.issues.push({ title: '首頁沒有品牌資料', priority: '中', stage: 2, detail: `首頁的結構化資料只有 ${homeTypes.join('、') || '（沒有）'}，沒有 Organization（品牌名稱、Logo、聯絡方式、社群帳號）。`, fix: '首頁加上品牌資料。' });
  const arts = full.filter((p) => p.kind === 'article');
  const artWith = arts.filter((p) => p.facts!.jsonLdTypes.some((t) => /Article|BlogPosting|NewsArticle/.test(t)));
  const vids = full.filter((p) => p.kind === 'video');
  const vidWith = vids.filter((p) => p.facts!.jsonLdTypes.includes('VideoObject'));
  if (arts.length && artWith.length < arts.length) schema.issues.push({ title: `${[arts.length > artWith.length ? '文章頁' : '', vids.length > vidWith.length ? '影片頁' : ''].filter(Boolean).join('、')}沒有對應的頁面類型`, priority: '中', stage: 3, detail: `抽查 ${arts.length} 篇文章有 ${arts.length - artWith.length} 篇沒標示「這是一篇文章」（Article）${vids.length > vidWith.length ? '，影片頁也沒有影片資料' : ''}。`, fix: `${platform ? `向 ${platform} 確認是否能加` : '請工程師加上'}；可行的話先補文章頁。` });
  else if (arts.length) schema.good.push('文章頁有標示文章資料（Article）');
  const crumbs = full.filter((p) => p.kind !== 'home' && p.facts!.jsonLdTypes.includes('BreadcrumbList'));
  if (full.length > 3 && crumbs.length === 0) schema.issues.push({ title: '沒有麵包屑資料', priority: '低', stage: 3, detail: '搜尋結果的網址列不會顯示「首頁 › 分類 › 商品」的路徑。', fix: '加上 BreadcrumbList。' });
  schema.score = scoreOf(schema.issues);

  // ═══ 4. AI 搜尋準備度 ═══
  const ai: SeoCategory = { id: 'ai', name: 'AI 搜尋準備度', score: 0, good: [], issues: [] };
  const blocked = robots.status === 200 ? blockedBots(robots.body) : [];
  if (blocked.length) ai.issues.push({ title: `robots.txt 擋掉了 ${blocked.length} 個 AI 爬蟲`, priority: blocked.some((b) => /GPTBot|OAI|Perplexity|Claude/.test(b)) ? '高' : '低', stage: 1, quick: true, detail: `${blocked.join('、')} 被擋，這些 AI 讀不到你的網站，回答時不會引用你。`, fix: '除非有特別理由，robots.txt 不要擋 AI 搜尋爬蟲。' });
  else ai.good.push('沒有封鎖 ChatGPT、Claude、Perplexity 等 AI 爬蟲');
  const gaps = renderTargets
    .map((p) => ({ p, raw: visibleLen(p.html), done: rendered.has(p.url) ? visibleLen(rendered.get(p.url)!) : null }))
    .filter((x): x is { p: Fetched; raw: number; done: number } => x.done !== null);
  const jsOnly = gaps.filter((x) => x.done >= 150 && x.raw < x.done * 0.4);
  if (jsOnly.length)
    ai.issues.push({ title: '內容要等程式執行後才出現', priority: '高', stage: 4, detail: `${jsOnly.map((x) => `${KIND_LABEL[x.p.kind]}原始 HTML 只有 ${x.raw} 個字，程式跑完後才有 ${x.done} 字`).join('；')}。Google 會執行程式所以看得到，但 ChatGPT、Perplexity 這類不執行程式的 AI 工具讀不到${platform ? `。這是 ${platform} 平台的架構` : ''}。`, fix: platform ? `向 ${platform} 詢問能否直接輸出內文（伺服器端渲染或預先渲染）；短期先把每頁的描述改成一句話直接回答問題。` : '請工程師改成伺服器端輸出內文（SSR 或預先渲染）。' });
  else if (gaps.length) ai.good.push(`${gaps.map((x) => KIND_LABEL[x.p.kind]).join('、')}的內文直接寫在原始 HTML，不執行程式的 AI 工具也讀得到`);
  const llms = await text(`${origin}/llms.txt`, 8000);
  if (llms.status === 200 && llms.body.trim() && !/<html/i.test(llms.body)) ai.good.push('有 llms.txt，給 AI 看的網站導覽');
  ai.score = scoreOf(ai.issues);

  // ═══ 5. 圖片 ═══
  const img: SeoCategory = { id: 'img', name: '圖片', score: 0, good: [], issues: [] };
  // 圖片多半是程式畫上去的（91APP 原始 HTML 幾乎沒有圖）：有程式跑完的版本就用那份算
  const imgPages = full
    .filter((p) => p.kind !== 'category')
    .map((p) => (rendered.has(p.url) ? { ...p, html: rendered.get(p.url)!, facts: extractPageFacts(rendered.get(p.url)!, p.url, 1, 200, true, origin) } : p));
  const totalImg = imgPages.reduce((s, p) => s + p.facts!.imgTotal, 0);
  // 只算網址明確是 .jpg/.png/.gif 的；/_next/image、CDN 轉檔網址看不出格式，不算舊格式（aiqkangber 被誤判 82%）
  const imgSrcs = imgPages.flatMap((p) => parse(p.html).querySelectorAll('img').map((i) => i.getAttribute('src') || i.getAttribute('data-src') || '').filter((x) => x && !x.startsWith('data:')));
  const legacy = imgSrcs.filter((x) => /\.(jpe?g|png|gif)$/i.test(x.split(/[?#]/)[0]) && !/[?&](format|fm|f)=(webp|avif|auto)/i.test(x)).length;
  if (totalImg >= 5) {
    if (imgSrcs.length && legacy / imgSrcs.length >= 0.5) {
      // 首頁大圖實際多大：抓前幾張的檔案大小
      const srcs = [...new Set(parse(homeRendered ?? home.html).querySelectorAll('img').map((i) => i.getAttribute('src') || i.getAttribute('data-src') || '').filter((s) => s && !s.startsWith('data:')))].slice(0, 12);
      const sizes = await pool(srcs, 4, async (s) => {
        try {
          const u = new URL(s, origin).href;
          const r = await guardedFetch(u, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
          return { u, kb: Math.round(Number(r.headers.get('content-length') ?? 0) / 1024) };
        } catch {
          return { u: s, kb: 0 };
        }
      });
      const big = sizes.filter((x) => x.kb >= 250).sort((a, b) => b.kb - a.kb);
      img.issues.push({ title: '圖片格式舊、尺寸過大', priority: '中', stage: 3, detail: `抽查頁面 ${imgSrcs.length} 張圖有 ${pct(legacy, imgSrcs.length)}% 是 JPEG、PNG、GIF，沒有用 WebP${big.length ? `；首頁最大一張 ${big[0].kb}KB` : ''}。`, fix: '上傳前先轉 WebP，並縮到實際顯示尺寸。' });
    } else img.good.push(`大部分圖片用 WebP 等新格式，或由網站自動轉檔`);
    const altMiss = imgPages.reduce((s, p) => s + p.facts!.imgAltEmpty, 0);
    const byK = (['product', 'article', 'home'] as Kind[])
      .map((k) => {
        const ps = imgPages.filter((p) => p.kind === k);
        const t = ps.reduce((s, p) => s + p.facts!.imgTotal, 0);
        return t >= 3 ? `${KIND_LABEL[k]}約 ${Math.round((ps.reduce((s, p) => s + p.facts!.imgAltEmpty, 0) / t) * 10)} 成` : '';
      })
      .filter((s) => s && !s.includes(' 0 成'));
    if (altMiss / totalImg >= 0.2) img.issues.push({ title: '部分圖片沒有替代文字（alt）', priority: altMiss / totalImg >= 0.5 ? '中' : '低', stage: 3, quick: true, detail: `${byK.join('、') || `約 ${pct(altMiss, totalImg)}%`}的圖片缺替代文字，Google 和 AI 看不懂圖片內容。`, fix: '先補商品主圖與文章內圖。' });
    else img.good.push('大部分圖片有替代文字');
    const noSize = imgPages.reduce((s, p) => s + parse(p.html).querySelectorAll('img').filter((i) => !i.getAttribute('width') || !i.getAttribute('height')).length, 0);
    if (noSize / totalImg >= 0.5 && img.issues[0]) img.issues[0].detail += `圖片也多半沒有標寬高（${pct(noSize, totalImg)}%），載入時版面會跳動。`;
  }
  img.score = totalImg >= 5 ? scoreOf(img.issues) : null;

  // ═══ 6. 網站速度 ═══
  const speed: SeoCategory = { id: 'speed', name: '網站速度', score: speeds.length ? Math.round(speeds.reduce((s, x) => s + x.score, 0) / speeds.length) : null, good: [], issues: [] };
  if (speeds.length) {
    const slow = speeds.filter((s) => s.score < 60);
    const sum = new Map<string, number>();
    for (const t of speeds.flatMap((x) => x.third)) sum.set(t.name, (sum.get(t.name) ?? 0) + t.kb);
    const thirds = [...sum.entries()].map(([name, kb]) => ({ name, kb })).sort((a, b) => b.kb - a.kb).slice(0, 4);
    const big = speeds.map((s) => s.biggest).filter((b): b is { url: string; kb: number } => !!b).sort((a, b) => b.kb - a.kb)[0];
    const line = `手機模擬測試：${speeds.map((s) => `${KIND_LABEL[s.kind]} ${s.score} 分（主要畫面 ${s.lcp} 秒、整頁 ${s.bytes >= 1024 ? `${(s.bytes / 1024).toFixed(1)}MB` : `${s.bytes}KB`}）`).join('、')}`;
    if (slow.length)
      speed.issues.push({ title: '手機版載入很慢', priority: slow.some((s) => s.score < 30) ? '高' : '中', stage: 4, detail: `${line}。${big && big.kb > 500 ? `最大的單一檔案約 ${big.kb >= 1024 ? `${(big.kb / 1024).toFixed(1)}MB` : `${big.kb}KB`}（${short(new URL(big.url).host + new URL(big.url).pathname, 50)}）。` : ''}${thirds.length ? `外掛程式載入最多的是 ${thirds.map((t) => t.name).join('、')}。` : ''}`, fix: `聊天外掛改成點擊後才載入；檢視不再使用的追蹤碼；${platform ? `平台程式檔向 ${platform} 反映` : '請工程師拆小程式檔、延後載入'}。` });
    else speed.good.push(line);
  }

  const categories = [tech, content, onpage, schema, ai, img, speed];
  const kinds = [...byKind.entries()].sort((a, b) => b[1].length - a[1].length);
  const siteKind = shop ? `電商網站${platform ? `（${platform} 平台）` : ''}` : `網站${platform ? `（${platform}）` : ''}`;
  const method = [
    sm.locs.length ? `網站地圖共列出 ${sm.locs.length} 個網址（${kinds.map(([k, v]) => `${KIND_LABEL[k]} ${rawByKind.get(k) ?? v.length}`).join('、')}）。` : '沒有找到網站地圖。',
    `本次抽樣檢測首頁、${[...new Set(full.map((p) => KIND_LABEL[p.kind]))].filter((k) => k !== '首頁').join('、')}共 ${full.length} 頁${(byKind.get('category')?.length ?? 0) > 6 ? `，分類頁 ${pages.filter((p) => p.kind === 'category').length} 筆全數檢查收錄設定` : ''}${menuPages.length ? `，首頁選單 ${menuPages.length} 個連結逐一點開` : ''}。`,
    speeds.length ? (viaPsi ? '網站速度為 Google PageSpeed 手機模擬單次測試，數字僅供參考方向。' : '網站速度為手機模擬單次測試（一般 4G 網速、手機 CPU 降速 4 倍），分數依主要畫面出現的秒數換算：2.5 秒內 90 分、4 秒內 60 分、更慢的往下扣；跟 PageSpeed 的分數算法不同，僅供參考方向。') : '',
    '各類分數由程式依檢查結果計算：每類從 100 分起，緊急扣 25、高扣 12、中扣 6、低扣 3。總分依權重加總：技術 22%、內容品質 23%、頁面 20%、結構化資料 10%、網站速度 10%、AI 搜尋準備度 10%、圖片 5%。優先度：緊急＝會擋收錄或被處罰，高＝明顯影響排名，中＝可以優化，低＝有空再做。',
    contentRead ? `內容品質由 AI 讀 ${contentRead} 頁內文${contentDescs ? `與全部 ${contentDescs} 個商品頁的描述` : ''}找出問題，每條都附頁面原文、程式核對原文確實存在才列出；是否違規仍以專業法規判斷為準。` : '',
    'Google 實際收錄與排名需要 Google Search Console 權限，本次未納入。',
    ...notes,
  ]
    .filter(Boolean)
    .join('');
  return { origin, host, checkedAt: new Date().toISOString(), siteKind, platform, categories, method };
}

// 總分照 claude-seo 的 seo-audit skill 權重（m2 那份 PDF 就是它做的）；沒查到的類別不算，其餘按比例放大
const WEIGHT: Record<string, number> = { tech: 22, content: 23, onpage: 20, schema: 10, speed: 10, ai: 10, img: 5 };
export const overallScore = (r: SeoReport) => {
  const s = r.categories.filter((c) => c.score !== null && WEIGHT[c.id]);
  const w = s.reduce((a, c) => a + WEIGHT[c.id], 0);
  return w ? Math.round(s.reduce((a, c) => a + c.score! * WEIGHT[c.id], 0) / w) : 0;
};
export const allIssues = (r: SeoReport) => r.categories.flatMap((c) => c.issues.map((i) => ({ ...i, cat: c.name }))).sort((a, b) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority));
