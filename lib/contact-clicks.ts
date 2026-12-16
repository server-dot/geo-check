// ── 誰按了「聯絡積木行銷」（12-16）──────────────────────────────
// 私人帳號上鎖的四塊都有這顆按鈕。記下誰、測哪個網站、從哪一塊按的，公司帳號在 /leads 看。
// 同一個人在同一份報告的同一塊重複按，只累加次數，不多一列。
//   - 有 DATABASE_URL → Postgres gc_contact_clicks
//   - 沒有（本機）→ .data/contact-clicks.json

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import { CONTACT_SOURCES, type ContactSource } from './contact-sources';
import { pg } from './quota';

export interface ContactClick {
  email: string;
  name: string;
  reportId: string;
  url: string;
  source: ContactSource;
  clicks: number;
  lastAt: string;
}

export function isContactSource(v: unknown): v is ContactSource {
  return typeof v === 'string' && Object.hasOwn(CONTACT_SOURCES, v);
}

let ready: Promise<unknown> | null = null;
async function db(): Promise<Pool | null> {
  const p = await pg();
  if (!p) return null;
  ready ??= p
    .query(
      `CREATE TABLE IF NOT EXISTS gc_contact_clicks (
         email TEXT NOT NULL,
         report_id TEXT NOT NULL,
         source TEXT NOT NULL,
         name TEXT NOT NULL DEFAULT '',
         url TEXT NOT NULL,
         clicks INTEGER NOT NULL DEFAULT 1,
         last_at TIMESTAMPTZ NOT NULL DEFAULT now(),
         PRIMARY KEY (email, report_id, source)
       )`,
    )
    .catch((e) => {
      ready = null; // 建表失敗下次再試，不要一直記著失敗
      throw e;
    });
  await ready;
  return p;
}

const FILE = path.join(process.cwd(), '.data', 'contact-clicks.json');
let lock: Promise<unknown> = Promise.resolve();

async function readFileRows(): Promise<ContactClick[]> {
  try {
    return JSON.parse(await readFile(FILE, 'utf8')) as ContactClick[];
  } catch {
    return [];
  }
}

export async function recordContactClick(c: Pick<ContactClick, 'email' | 'name' | 'reportId' | 'url' | 'source'>): Promise<void> {
  const p = await db();
  if (p) {
    await p.query(
      `INSERT INTO gc_contact_clicks (email, report_id, source, name, url) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email, report_id, source) DO UPDATE SET clicks = gc_contact_clicks.clicks + 1, last_at = now(), name = EXCLUDED.name`,
      [c.email, c.reportId, c.source, c.name, c.url],
    );
    return;
  }
  const run = lock.then(async () => {
    const rows = await readFileRows();
    const lastAt = new Date().toISOString();
    const old = rows.find((r) => r.email === c.email && r.reportId === c.reportId && r.source === c.source);
    if (old) Object.assign(old, { clicks: old.clicks + 1, lastAt, name: c.name });
    else rows.push({ ...c, clicks: 1, lastAt });
    await mkdir(path.dirname(FILE), { recursive: true });
    await writeFile(FILE, JSON.stringify(rows, null, 2));
  });
  lock = run.catch(() => {});
  await run;
}

export async function listContactClicks(limit = 200): Promise<ContactClick[]> {
  const p = await db();
  if (p) {
    const { rows } = await p.query<{ email: string; name: string; report_id: string; url: string; source: ContactSource; clicks: number; last_at: Date }>(
      'SELECT email, name, report_id, url, source, clicks, last_at FROM gc_contact_clicks ORDER BY last_at DESC LIMIT $1',
      [limit],
    );
    return rows.map((r) => ({ email: r.email, name: r.name, reportId: r.report_id, url: r.url, source: r.source, clicks: r.clicks, lastAt: r.last_at.toISOString() }));
  }
  return (await readFileRows()).sort((a, b) => b.lastAt.localeCompare(a.lastAt)).slice(0, limit);
}
