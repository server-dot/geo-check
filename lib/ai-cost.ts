import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { getSessionUser } from './auth';

// ── AI 花費回報（12-23）──────────────────────────────────
// 每次呼叫 OpenRouter 花多少、哪個功能、誰按的，送到工具箱的「AI 花費」頁一起看。
// 入口用 withAiCost 標功能名，中間的函式都不用改：背景跑的工作也會帶著同一份標籤。
// 記帳壞掉只印 log，不影響健檢。沒設 AI_COST_URL／AI_COST_KEY 就不送。

type Tag = { feature: string; user: string };
type Entry = Tag & { id: string; ts: number; model: string; cost: number | null; tokensIn: number | null; tokensOut: number | null; ok: boolean; ms: number; keyId: string };

const tag = new AsyncLocalStorage<Tag>();

export function withAiCost(feature: string, handler: (req: NextRequest) => Promise<Response>) {
  return (req: NextRequest) => tag.run({ feature, user: getSessionUser(req)?.email ?? '' }, () => handler(req));
}

// 沒有人按、伺服器自己跑的
export const runWithAiCost = <T>(feature: string, user: string, fn: () => Promise<T>): Promise<T> => tag.run({ feature, user }, fn);

// 同一個入口做兩種事時（問 AI／換一題）中途改名
export function setAiFeature(feature: string): void {
  const t = tag.getStore();
  if (t) t.feature = feature;
}

const MAX_QUEUE = 2000;
let queue: Entry[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function schedule(ms: number) {
  timer ??= setTimeout(() => {
    timer = null;
    void flush();
  }, ms);
}

async function flush() {
  const batch = queue.slice(0, 200);
  if (!batch.length) return;
  try {
    const res = await fetch(`${process.env.AI_COST_URL}/api/ai-cost/geo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.AI_COST_KEY! },
      body: JSON.stringify({ calls: batch }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const sent = new Set(batch.map((e) => e.id));
    queue = queue.filter((e) => !sent.has(e.id));
    if (queue.length) schedule(500);
  } catch (e) {
    // 工具箱剛好在換版或斷線：留著一分鐘後再送，重送不會重複記（工具箱用 id 擋）
    console.error('[ai-cost] 花費沒送出去，稍後再試', e);
    schedule(60_000);
  }
}

// 跟 fetch 一樣用；OpenRouter 以外的網址原樣放行。回應給呼叫的人一字不動，記帳讀副本
export async function trackedFetch(url: string, init: RequestInit): Promise<Response> {
  if (!process.env.AI_COST_URL || !process.env.AI_COST_KEY || !url.startsWith('https://openrouter.ai/')) return fetch(url, init);
  const ts = Date.now();
  const { feature, user } = tag.getStore() ?? { feature: 'GEO 其他', user: '' };
  let model = '';
  try {
    model = (JSON.parse(String(init.body)) as { model?: string }).model ?? '';
  } catch {}
  const key = (new Headers(init.headers).get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const save = (e: Pick<Entry, 'ok' | 'cost'> & Partial<Entry>) => {
    queue.push({
      id: randomUUID(), ts, model, tokensIn: null, tokensOut: null, user, ms: Date.now() - ts,
      feature: process.env.NODE_ENV === 'development' ? `${feature}（本機測試）` : feature,
      keyId: createHash('sha256').update(key).digest('hex').slice(0, 10), // 只送雜湊，跟工具箱對帳用同一種算法
      ...e,
    });
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
    schedule(2000);
  };

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    save({ ok: false, cost: null }); // 逾時或斷線：可能已經扣錢，但查不到金額
    throw e;
  }
  void res
    .clone()
    .json()
    .then(
      (d: { id?: string; model?: string; usage?: { cost?: number; prompt_tokens?: number; completion_tokens?: number } }) =>
        save({
          ok: res.ok,
          // 被拒絕的請求（餘額不足、格式錯）不收錢
          cost: typeof d.usage?.cost === 'number' ? d.usage.cost : res.ok ? null : 0,
          tokensIn: d.usage?.prompt_tokens ?? null,
          tokensOut: d.usage?.completion_tokens ?? null,
          ...(d.id ? { id: d.id } : {}),
          ...(d.model ? { model: d.model } : {}),
        }),
      () => save({ ok: false, cost: null }),
    );
  return res;
}
