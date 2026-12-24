// ── Google Search Console：生成式 AI 成效（GEO 成效報告用，只給公司帳號）────────
// 2026-12-14 小積木：Relove 合約「以 Search Console 生成式 AI 數據為驗收依據」，要用 API 抓。
// Google 2026-12-09 在 searchAnalytics.query 加了 scope: 'generativeAi'：回 AI 摘要＋AI 模式合計的點擊、曝光、點閱率，
// 兩者分不開、沒有平均排名、不能用查詢詞拆，只能用 page／date／country／device 拆；資料從 2026-05-18 起。
//
// 授權：公司帳號在報告頁按「連接 Search Console」→ Google 同意畫面（只讀權限 webmasters.readonly）→
// refresh token 正式站存 Postgres gc_gsc_tokens（容器每次部署都是新的，存檔案會不見），本機存 .data/gsc-tokens.json（不進 git）。哪個 Google 帳號有那個資源的權限就用哪個連（通常是 seo@）。
// 查詢時把每個連過的帳號都試一遍，誰的資源清單有這個網站就用誰的。

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import { pg } from './quota';

const FILE = path.join(process.cwd(), '.data', 'gsc-tokens.json');
export const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

type Tokens = Record<string, { refreshToken: string; connectedBy: string; at: string }>; // key：同意授權的 Google 帳號

let ready: Promise<unknown> | null = null;
async function db(): Promise<Pool | null> {
  const p = await pg();
  if (!p) return null;
  ready ??= p
    .query(
      `CREATE TABLE IF NOT EXISTS gc_gsc_tokens (
         account TEXT PRIMARY KEY,
         refresh_token TEXT NOT NULL,
         connected_by TEXT NOT NULL DEFAULT '',
         at TIMESTAMPTZ NOT NULL DEFAULT now()
       )`,
    )
    .catch((e) => {
      ready = null; // 建表失敗下次再試，不要一直記著失敗
      throw e;
    });
  await ready;
  return p;
}

async function load(): Promise<Tokens> {
  const p = await db();
  if (p) {
    const { rows } = await p.query<{ account: string; refresh_token: string; connected_by: string; at: Date }>('SELECT account, refresh_token, connected_by, at FROM gc_gsc_tokens ORDER BY account');
    return Object.fromEntries(rows.map((r) => [r.account, { refreshToken: r.refresh_token, connectedBy: r.connected_by, at: r.at.toISOString() }]));
  }
  try {
    return JSON.parse(await readFile(FILE, 'utf8')) as Tokens;
  } catch {
    return {};
  }
}

export async function saveGscToken(googleEmail: string, refreshToken: string, connectedBy: string): Promise<void> {
  const p = await db();
  if (p) {
    await p.query(
      `INSERT INTO gc_gsc_tokens (account, refresh_token, connected_by) VALUES ($1, $2, $3)
       ON CONFLICT (account) DO UPDATE SET refresh_token = EXCLUDED.refresh_token, connected_by = EXCLUDED.connected_by, at = now()`,
      [googleEmail, refreshToken, connectedBy],
    );
    return;
  }
  const all = await load();
  all[googleEmail] = { refreshToken, connectedBy, at: new Date().toISOString() };
  await mkdir(path.dirname(FILE), { recursive: true });
  await writeFile(FILE, JSON.stringify(all, null, 2));
}

export async function gscAccounts(): Promise<string[]> {
  return Object.keys(await load());
}

async function accessToken(refreshToken: string): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const d = (await res.json()) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !d.access_token) throw new Error(`Search Console 授權失效，請重新連接（${d.error_description ?? d.error ?? res.status}）`);
  return d.access_token;
}

async function gsc<T>(token: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Search Console API ${res.status}：${text.slice(0, 300)}`);
  return JSON.parse(text) as T;
}

export interface GscSite {
  siteUrl: string;
  permissionLevel: string;
  account: string;
}

// 所有連過的帳號看得到的資源
export async function listSites(): Promise<GscSite[]> {
  const all = await load();
  const out: GscSite[] = [];
  for (const [account, t] of Object.entries(all)) {
    try {
      const token = await accessToken(t.refreshToken);
      const d = await gsc<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>(token, 'https://www.googleapis.com/webmasters/v3/sites');
      for (const s of d.siteEntry ?? []) if (s.permissionLevel !== 'siteUnverifiedUser') out.push({ ...s, account });
    } catch {
      // 這個帳號授權失效就跳過，別的帳號照查
    }
  }
  return out;
}

// 找得到這個網站的帳號 → 拿 access token
async function tokenFor(siteUrl: string): Promise<string> {
  const all = await load();
  if (!Object.keys(all).length) throw new Error('還沒連接 Search Console');
  const errors: string[] = [];
  for (const [account, t] of Object.entries(all)) {
    try {
      const token = await accessToken(t.refreshToken);
      const d = await gsc<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>(token, 'https://www.googleapis.com/webmasters/v3/sites');
      if ((d.siteEntry ?? []).some((s) => s.siteUrl === siteUrl && s.permissionLevel !== 'siteUnverifiedUser')) return token;
    } catch (e) {
      errors.push(`${account}：${e instanceof Error ? e.message : e}`);
    }
  }
  throw new Error(`連過的帳號都沒有「${siteUrl}」的權限${errors.length ? `（${errors.join('；')}）` : ''}`);
}

export interface GscRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
}

// 生成式 AI 成效：dimensions 可用 page、date、country、device（不能用 query）
export async function genAiRows(siteUrl: string, startDate: string, endDate: string, dimensions: ('page' | 'date' | 'country' | 'device')[], pages?: string[]): Promise<GscRow[]> {
  const token = await tokenFor(siteUrl);
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const rows: GscRow[] = [];
  for (let startRow = 0; ; startRow += 25000) {
    const d = await gsc<{ rows?: GscRow[] }>(token, url, {
      startDate,
      endDate,
      type: 'web',
      scope: 'generativeAi',
      dimensions,
      rowLimit: 25000,
      startRow,
      ...(pages?.length === 1 ? { dimensionFilterGroups: [{ filters: [{ dimension: 'page', operator: 'equals', expression: pages[0] }] }] } : {}),
    });
    rows.push(...(d.rows ?? []));
    if ((d.rows?.length ?? 0) < 25000) break;
  }
  // 多頁時不在 API 端篩（一個 filter group 只能 AND），抓全部再挑
  if (pages && pages.length > 1 && dimensions[0] === 'page') {
    const want = new Set(pages.map(normPage));
    return rows.filter((r) => want.has(normPage(r.keys[0])));
  }
  return rows;
}

// 比對網址：中文網址有的編碼、有的沒編碼，結尾斜線、#、? 都不算
export function normPage(u: string): string {
  try {
    const x = new URL(u);
    return `${x.hostname.replace(/^www\./, '')}${decodeURIComponent(x.pathname).replace(/\/$/, '')}`;
  } catch {
    return u;
  }
}
