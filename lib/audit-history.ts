// ── 檢測紀錄：每次健檢完成就把整份結果存起來 ─────────────────────────────
// 健檢 job 本身放在記憶體、一小時就清掉，重新整理或過幾天回來就看不到了。
// 完成時把 status API 會回的那包 JSON 原樣存下（含檢測時間），報告頁用 ?report=<id> 直接載回。
//   - 有 DATABASE_URL → Postgres gc_audits（表在 quota.ts 一起建）
//   - 沒有（本機）→ .data/audits/<id>.json

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pg, type AuditKind } from './quota';
import { canViewAllReports } from './auth';

export interface HistoryItem {
  id: string;
  kind: AuditKind;
  url: string;
  createdAt: string;
  finishedAt: string;
  /** 誰跑的：只有看得到所有人報告的帳號才會拿到 */
  email?: string;
}

interface FileRecord extends HistoryItem {
  email: string;
  data: unknown;
}

const DIR = path.join(process.cwd(), '.data', 'audits');
const SAFE_ID = /^geo_[a-z0-9_]+$/;

// 同一份報告可能存不只一次（完成時一次、之後改題重問又一次），以最後一次為準，時間保留第一次完成的
export async function saveAuditHistory(rec: {
  id: string;
  email: string;
  kind: AuditKind;
  url: string;
  createdAt: number;
  data: unknown;
}): Promise<void> {
  if (!SAFE_ID.test(rec.id)) return;
  const p = await pg();
  if (p) {
    await p.query(
      `INSERT INTO gc_audits (id, email, kind, url, created_at, data) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
      [rec.id, rec.email, rec.kind, rec.url, new Date(rec.createdAt), JSON.stringify(rec.data)],
    );
    return;
  }
  const file = path.join(DIR, `${rec.id}.json`);
  let finishedAt = new Date().toISOString();
  let owner = rec.email; // 別人（看得到全部的帳號）改了報告再存，擁有人不換（Postgres 那邊 ON CONFLICT 本來就不改 email）
  try {
    const prev = JSON.parse(await readFile(file, 'utf8')) as FileRecord;
    finishedAt = prev.finishedAt;
    owner = prev.email || owner;
  } catch {}
  const out: FileRecord = {
    id: rec.id,
    email: owner,
    kind: rec.kind,
    url: rec.url,
    createdAt: new Date(rec.createdAt).toISOString(),
    finishedAt,
    data: rec.data,
  };
  await mkdir(DIR, { recursive: true });
  await writeFile(file, JSON.stringify(out));
}

export async function listAuditHistory(email: string, limit = 50): Promise<HistoryItem[]> {
  const all = canViewAllReports(email);
  if (all) limit = Math.max(limit, 200);
  const p = await pg();
  if (p) {
    const { rows } = await p.query<{ id: string; kind: AuditKind; url: string; created_at: Date; finished_at: Date; email: string }>(
      all
        ? 'SELECT id, kind, url, created_at, finished_at, email FROM gc_audits ORDER BY created_at DESC LIMIT $1'
        : 'SELECT id, kind, url, created_at, finished_at, email FROM gc_audits WHERE email = $1 ORDER BY created_at DESC LIMIT $2',
      all ? [limit] : [email, limit],
    );
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      url: r.url,
      createdAt: r.created_at.toISOString(),
      finishedAt: r.finished_at.toISOString(),
      ...(all ? { email: r.email } : {}),
    }));
  }
  let names: string[] = [];
  try {
    names = await readdir(DIR);
  } catch {
    return [];
  }
  const items: HistoryItem[] = [];
  for (const n of names) {
    try {
      const r = JSON.parse(await readFile(path.join(DIR, n), 'utf8')) as FileRecord;
      if (all || r.email === email) items.push({ id: r.id, kind: r.kind, url: r.url, createdAt: r.createdAt, finishedAt: r.finishedAt, ...(all ? { email: r.email } : {}) });
    } catch {}
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
}

// 只回給本人（看得到所有人報告的帳號例外）
export async function getAuditHistory(id: string, email: string): Promise<{ item: HistoryItem; data: unknown } | null> {
  if (!SAFE_ID.test(id)) return null;
  const p = await pg();
  if (p) {
    const all = canViewAllReports(email);
    const { rows } = await p.query<{ id: string; kind: AuditKind; url: string; created_at: Date; finished_at: Date; data: unknown }>(
      all
        ? 'SELECT id, kind, url, created_at, finished_at, data FROM gc_audits WHERE id = $1'
        : 'SELECT id, kind, url, created_at, finished_at, data FROM gc_audits WHERE id = $1 AND email = $2',
      all ? [id] : [id, email],
    );
    const r = rows[0];
    if (!r) return null;
    return {
      item: { id: r.id, kind: r.kind, url: r.url, createdAt: r.created_at.toISOString(), finishedAt: r.finished_at.toISOString() },
      data: r.data,
    };
  }
  try {
    const r = JSON.parse(await readFile(path.join(DIR, `${id}.json`), 'utf8')) as FileRecord;
    if (r.email !== email && !canViewAllReports(email)) return null;
    return { item: { id: r.id, kind: r.kind, url: r.url, createdAt: r.createdAt, finishedAt: r.finishedAt }, data: r.data };
  } catch {
    return null;
  }
}

// ── 給 AI 助理連接用（lib/ai-link.ts）：沒有登入的人，權限由專屬網址決定 ──
// 這兩支不看 canViewAllReports：擁有人是看得到全部報告的帳號時，客戶的連結也只能拿到「同一個人跑的、同一個網站」
export interface OwnedReport { id: string; url: string; email: string; createdAt: string; data: unknown }
type OwnedRow = { id: string; url: string; email: string; created_at: Date; data: unknown };
const owned = (r: OwnedRow): OwnedReport => ({ id: r.id, url: r.url, email: r.email, createdAt: r.created_at.toISOString(), data: r.data });
const siteOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};

export async function readReportById(id: string): Promise<OwnedReport | null> {
  if (!SAFE_ID.test(id)) return null;
  const p = await pg();
  if (p) {
    const { rows } = await p.query<OwnedRow>('SELECT id, url, email, created_at, data FROM gc_audits WHERE id = $1', [id]);
    return rows[0] ? owned(rows[0]) : null;
  }
  try {
    return JSON.parse(await readFile(path.join(DIR, `${id}.json`), 'utf8')) as FileRecord;
  } catch {
    return null;
  }
}

export async function listSiteReports(email: string, url: string, limit = 24): Promise<OwnedReport[]> {
  const site = siteOf(url);
  if (!site) return [];
  const p = await pg();
  if (p) {
    // 先只拿網址挑出同網站的，再讀內容：一份報告好幾 MB
    const { rows } = await p.query<{ id: string; url: string }>("SELECT id, url FROM gc_audits WHERE email = $1 AND kind = 'geo' ORDER BY created_at DESC", [email]);
    const ids = rows.filter((r) => siteOf(r.url) === site).slice(0, limit).map((r) => r.id);
    if (!ids.length) return [];
    const got = await p.query<OwnedRow>('SELECT id, url, email, created_at, data FROM gc_audits WHERE id = ANY($1) ORDER BY created_at DESC', [ids]);
    return got.rows.map(owned);
  }
  const names = await readdir(DIR).catch(() => [] as string[]);
  const all = await Promise.all(names.map((n) => readFile(path.join(DIR, n), 'utf8').then((t) => JSON.parse(t) as FileRecord).catch(() => null)));
  return all.filter((r): r is FileRecord => !!r && r.kind === 'geo' && r.email === email && siteOf(r.url) === site).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
}

// 打開每月自動更新的報告（lib/auto-ask.ts）。另存的舊月份不會有 autoAsk
export async function listAutoReports(): Promise<{ id: string; auto: import('./auto-ask').AutoAsk }[]> {
  const p = await pg();
  if (p) {
    const { rows } = await p.query<{ id: string; auto: import('./auto-ask').AutoAsk }>("SELECT id, data->'autoAsk' AS auto FROM gc_audits WHERE kind = 'geo' AND data->'autoAsk'->>'next' IS NOT NULL");
    return rows;
  }
  const names = await readdir(DIR).catch(() => [] as string[]);
  const all = await Promise.all(names.map((n) => readFile(path.join(DIR, n), 'utf8').then((t) => JSON.parse(t) as FileRecord).catch(() => null)));
  return all.flatMap((r) => {
    const auto = (r?.data as { autoAsk?: import('./auto-ask').AutoAsk | null } | undefined)?.autoAsk;
    return r && auto?.next ? [{ id: r.id, auto }] : [];
  });
}
