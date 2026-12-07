import { findQaCandidates, runQaSheet } from './qa-sheet';
import { selfShortName } from './geo-sentiment';
import { hostnameOf } from './geo-brand-visibility';
import type { AuditJob } from './geo-audit-jobs';
import type { QaFound, QaOptions, QaRequest, QaSheet, QaTopic } from './qa-sheet-types';

// QA 清單在背景跑，前端輪詢 GET 看進度。寫法跟作戰清單同一套（lib/line-plan-runner.ts）。
// 兩步共用一份狀態：find＝找候選題（便宜），write＝寫回答（主要花費）。
type RunState = { kind: 'find' | 'write'; step: string; error?: string; sheet?: QaSheet; found?: QaFound };
const running = new Map<string, RunState>();
const runKey = (email: string, jobId: string) => `${email}|${jobId}`;
export const getQaRun = (email: string, jobId: string) => running.get(runKey(email, jobId));
export const isQaRunning = (s: RunState | undefined) => !!s && !s.error && !s.sheet && !s.found;

function brandOf(data: Partial<AuditJob>) {
  const origin = new URL(data.url!).origin;
  const full = data.recommendCandidates?.input.brandName ?? data.recommendVisibility?.brandName ?? hostnameOf(origin);
  return { origin, full, brand: selfShortName(full) };
}

function track<T>(email: string, jobId: string, kind: RunState['kind'], work: (onStep: (s: string) => void) => Promise<T>, done: (r: T, state: RunState) => Promise<void>) {
  const key = runKey(email, jobId);
  const state: RunState = { kind, step: '開始…' };
  running.set(key, state);
  void work((s) => (state.step = s))
    .then((r) => done(r, state))
    .catch((e) => {
      console.error('qa-sheet', kind, jobId, e);
      state.error = '跑到一半出錯了，請稍後再試。';
    })
    .finally(() => setTimeout(() => running.get(key) === state && running.delete(key), 10 * 60_000));
}

export function startQaFind(email: string, jobId: string, data: Partial<AuditJob>, save: (patch: Partial<AuditJob>) => Promise<void>, topics: QaTopic[], options: QaOptions, apiKey: string): void {
  const { origin, brand } = brandOf(data);
  track(email, jobId, 'find', (onStep) => findQaCandidates(origin, brand, topics, options, data.recommendCandidates?.forumAll ?? [], apiKey, onStep), async (found, state) => {
    await save({ qaFound: found });
    state.found = found;
  });
}

export function startQaSheet(email: string, jobId: string, data: Partial<AuditJob>, save: (patch: Partial<AuditJob>) => Promise<void>, req: QaRequest, apiKey: string): void {
  const { origin, brand, full } = brandOf(data);
  track(email, jobId, 'write', (onStep) => runQaSheet(origin, brand, full, req, apiKey, onStep), async (sheet, state) => {
    await save({ qaSheet: sheet });
    state.sheet = sheet;
  });
}
