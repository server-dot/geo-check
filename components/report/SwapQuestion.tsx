"use client";

import { useState } from "react";
import { track } from "@/lib/ga";
import { askRecommend, type QuestionCandidates } from "@/components/report/QuestionPicker";

const OWN = "__own";
const MORE = "__more";
const box = "min-w-0 w-full rounded-lg border border-line bg-card px-3 py-2 text-[15px] text-ink disabled:opacity-50";

// 只換一題（12-22）：其他題的回答不動、不重新花錢。
// 小積木：不要每題下面攤開一大塊，表格下方一顆按鈕、預設收合，打開才選換哪一題
export function SwapQuestion<R>({
  jobId,
  asked,
  candidates,
  admin,
  onDone,
}: {
  jobId: string;
  asked: string[];
  candidates: QuestionCandidates;
  admin: boolean;
  onDone: (r: R) => void;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [pick, setPick] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [more, setMore] = useState<string[]>(candidates.more ?? []);
  const [loading, setLoading] = useState(false);
  const options = (list: string[]) => list.filter((q, i, a) => !asked.includes(q) && a.indexOf(q) === i);
  const ai = options([...candidates.ai, ...more]);
  const keywords = options(candidates.keywords ?? []).filter((q) => !ai.includes(q));
  const next = pick === OWN ? draft.trim() : pick;

  // 15 題全問過就沒有題可換：讓 AI 再出 10 題，不用自己想
  async function loadMore() {
    setErr("");
    setPick("");
    setLoading(true);
    try {
      const res = await fetch("/api/geo/recommend", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId }) });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? "出題失敗");
      setMore(d.more);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "出題失敗");
    } finally {
      setLoading(false);
    }
  }

  async function submit() {
    if (!from || !next || busy) return;
    setErr("");
    setBusy(true);
    try {
      const rv = await askRecommend<R>(jobId, { questions: [next], replace: from });
      track("recommend_swap", { custom: pick === OWN ? 1 : 0 });
      onDone(rv);
      setOpen(false);
      setFrom("");
      setPick("");
      setDraft("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "問 AI 失敗");
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-line bg-card px-3.5 py-1.5 text-[14px] font-semibold text-ink hover:border-ink">
        ⇄ 換一題
      </button>
    );
  return (
    <div className="rounded-[10px] border border-line bg-card p-3">
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <select value={from} onChange={(e) => setFrom(e.target.value)} disabled={busy} aria-label="換掉哪一題" className={box}>
          <option value="">換掉哪一題？</option>
          {asked.map((q) => (
            <option key={q} value={q}>{q}</option>
          ))}
        </select>
        <span aria-hidden className="hidden shrink-0 text-ink3 md:inline">→</span>
        <select value={pick} onChange={(e) => (e.target.value === MORE ? loadMore() : setPick(e.target.value))} disabled={busy || loading} aria-label="換成哪一題" className={box}>
          <option value="">{loading ? "AI 出題中…" : "換成哪一題？"}</option>
          {ai.length > 0 && <optgroup label="AI 產生的">{ai.map((q) => <option key={q} value={q}>{q}</option>)}</optgroup>}
          {keywords.length > 0 && <optgroup label="短關鍵字">{keywords.map((q) => <option key={q} value={q}>{q}</option>)}</optgroup>}
          <option value={MORE}>AI 再出 10 題…</option>
          <option value={OWN}>自己寫…</option>
        </select>
        <div className="flex shrink-0 items-center gap-3">
          <button type="button" onClick={submit} disabled={busy || !from || !next} className="whitespace-nowrap rounded-lg bg-ink px-4 py-2 text-[15px] font-semibold text-paper disabled:opacity-50">
            {busy ? "問 AI 中…" : `換題${admin ? "・約 US$0.08" : ""}`}
          </button>
          {!busy && (
            <button type="button" onClick={() => { setOpen(false); setErr(""); }} className="whitespace-nowrap text-[15px] text-ink3">
              取消
            </button>
          )}
        </div>
      </div>
      {pick === OWN && (
        <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={80} disabled={busy} aria-label="自己寫一題" placeholder="客戶會怎麼問 AI（不要寫品牌名）" className={`mt-2 ${box}`} />
      )}
      {busy && <p className="mt-2 text-[14px] text-ink3">約 5～10 分鐘，可以先關掉，好了會存進報告。</p>}
      {err && <p className="mt-2 text-[14px] text-fail">✗ {err}</p>}
    </div>
  );
}
