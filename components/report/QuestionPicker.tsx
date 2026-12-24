"use client";

import { useState } from "react";
import { track } from "@/lib/ga";

// 推薦題勾選（2026-11-11 小積木：推薦題表現大改）
// 1. 列出網友在論壇真的問過的相關問題（全部，附原文連結）——只給人看，不能勾
// 2. AI 參考這些網友問題＋首頁產生 10 題長句，另從首頁商品分類抓 5 個短關鍵字（「私密清潔凝露推薦」）
// 3. 使用者從 AI 題裡勾（或自己寫），按「問 AI」才真的去問
// 一次最多 15 題（12-23 從 3 題放寬），剛好是 AI 題 10＋短關鍵字 5 全勾。

export interface QuestionCandidates {
  forum: { question: string; source: { site: string; title: string; link: string } }[];
  forumAll?: { site: string; title: string; link: string }[];
  forumFailed?: boolean;
  ai: string[];
  keywords?: string[]; // 短關鍵字「品項＋推薦」；11-11 前的紀錄沒有
  more?: string[]; // 換題時 AI 再出的
  input?: { brandName: string; displayName?: string; askName?: string };
}

export const MAX_PICK = 15;
// 公司帳號（12-08）：自己寫可以一次貼多題（一行一題），最多 90 題，題目可以有品牌名；
// 在背景跑（/api/geo/tracker），跑完同時產生 GEO 進度表
export const MAX_PICK_ADMIN = 90;
// 一題約多少（12-24）：12-23 xway 15 題實際錄音合計約 US$0.62（含補什麼內容、評價、對手定位），一題 0.04；
// 同一天加的七種原因實際帳單一題再加約 0.034、平台分類約 0.003，合計取 0.08。
// 網頁版抓不到、退回 API 的題會貴到 0.15 左右。
export const ASK_USD = 0.08;

// 伺服器在背景問，每 4 秒看好了沒；偶爾一次連不上不算失敗，連續 5 次才算
export async function askRecommend<R>(jobId: string, body: { questions: string[]; replace?: string }): Promise<R> {
  const res = await fetch("/api/geo/recommend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId, ...body }) });
  let data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "問 AI 失敗");
  for (let miss = 0; !data.recommendVisibility; ) {
    await new Promise((r) => setTimeout(r, 4000));
    const g = await fetch(`/api/geo/recommend?jobId=${encodeURIComponent(jobId)}`).catch(() => null);
    const d = await g?.json().catch(() => null);
    if (d?.error) throw new Error(d.error);
    if (d) [data, miss] = [d, 0];
    else if (++miss >= 5) throw new Error("連線中斷，結果會存進報告，過幾分鐘重新整理就看得到");
  }
  return data.recommendVisibility as R;
}

export function QuestionPicker<R>({
  jobId,
  candidates,
  initial,
  onDone,
  onCancel,
  admin = false,
}: {
  admin?: boolean;
  jobId: string | null;
  candidates: QuestionCandidates | null;
  initial?: string[]; // 換題重問時：先勾上目前問過的題
  onDone: (r: R) => void;
  onCancel?: () => void;
}) {
  const forum = candidates?.forum ?? [];
  const ai = candidates?.ai ?? [];
  const keywords = candidates?.keywords ?? [];
  const known = new Set([...ai, ...keywords]);
  const [custom, setCustom] = useState<string[]>(() => (initial ?? []).filter((q) => !known.has(q)));
  const max = admin ? MAX_PICK_ADMIN : MAX_PICK;
  const [picked, setPicked] = useState<string[]>(() => (initial ?? []).slice(0, max));
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [err, setErr] = useState("");
  if (!jobId) return null;

  const full = picked.length >= max;
  function toggle(q: string) {
    setPicked((prev) => (prev.includes(q) ? prev.filter((p) => p !== q) : prev.length >= max ? prev : [...prev, q]));
  }
  const suggested = [...ai, ...keywords];
  const allOn = suggested.every((q) => picked.includes(q));
  function toggleAll() {
    setPicked((prev) => (allOn ? prev.filter((q) => !known.has(q)) : [...prev, ...suggested.filter((q) => !prev.includes(q))].slice(0, max)));
  }
  function addCustom() {
    const lines = (admin ? draft.split("\n") : [draft]).map((l) => l.trim().replace(/^\d+[.、)）]\s*/, "")).filter(Boolean);
    const bad = lines.filter((q) => q.length < 4 || q.length > (admin ? 120 : 80));
    if (!lines.length || bad.length) {
      setErr(`自己寫的題目要 4 到 ${admin ? 120 : 80} 個字${bad.length ? `：「${bad[0]}」` : ""}`);
      return;
    }
    setErr("");
    const fresh = lines.filter((q, i) => lines.indexOf(q) === i);
    setCustom((prev) => [...prev, ...fresh.filter((q) => !known.has(q) && !prev.includes(q))]);
    setPicked((prev) => {
      const next = [...prev];
      for (const q of fresh) if (!next.includes(q) && next.length < max) next.push(q);
      return next;
    });
    if (picked.length + fresh.length > max) setErr(`最多勾 ${max} 題，超過的沒勾`);
    setDraft("");
  }
  // 公司帳號：背景跑，每 4 秒看一次進度
  async function submitAdmin() {
    const res = await fetch("/api/geo/tracker", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId, questions: picked }) });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error ?? "問 AI 失敗");
    for (;;) {
      await new Promise((r) => setTimeout(r, 4000));
      const g = await fetch(`/api/geo/tracker?jobId=${encodeURIComponent(jobId!)}`).then((r) => r.json());
      if (g.error) throw new Error(g.error);
      setStep(g.step ?? "");
      if (g.recommendVisibility && !g.running) {
        onDone(g.recommendVisibility as R);
        return;
      }
    }
  }
  async function submit() {
    if (picked.length === 0 || busy) return;
    setBusy(true);
    setErr("");
    try {
      if (admin) {
        await submitAdmin();
        return;
      }
      const rv = await askRecommend<R>(jobId!, { questions: picked });
      track("recommend_ask", {
        questions: picked.length,
        ai: picked.filter((q) => ai.includes(q)).length,
        keyword: picked.filter((q) => keywords.includes(q)).length,
        custom: picked.filter((q) => custom.includes(q)).length,
      });
      onDone(rv);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "問 AI 失敗");
    } finally {
      setBusy(false);
    }
  }

  const row = (q: string, extra?: React.ReactNode) => {
    const on = picked.includes(q);
    const off = busy || (!on && full);
    return (
      <li key={q}>
        <label className={`flex gap-3 rounded-lg px-3 py-2.5 ${off && !on ? "opacity-50" : "cursor-pointer hover:bg-paper"} ${on ? "bg-paper" : ""}`}>
          <input type="checkbox" checked={on} disabled={off} onChange={() => toggle(q)} className="mt-[5px] h-4 w-4 shrink-0 accent-ink" />
          <span className="min-w-0">
            <span className="text-[16px] text-ink">{q}</span>
            {extra}
          </span>
        </label>
      </li>
    );
  };

  return (
    <div className="rounded-[10px] border border-line bg-card p-5">
      <h3 className="text-[16px] font-semibold text-ink">
        網友問過的 <span className="font-normal text-ink3">{forum.length > 0 ? `${forum.length} 則・Dcard、PTT、Threads、Mobile01、FB 社團原文` : ""}</span>
      </h3>
      {forum.length > 0 ? (
        <ul className="mt-2 space-y-1.5 px-3">
          {forum.map((f) => (
            <li key={f.source.link} className="flex gap-2 text-[15px]">
              <span className="w-[72px] shrink-0 text-ink3">{f.source.site}</span>
              <a href={f.source.link} target="_blank" rel="noopener noreferrer" className="report-table-link min-w-0">
                {f.source.title} ↗
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[15px] text-ink3">
          {candidates?.forumFailed ? "這次論壇搜尋失敗，沒查到網友問過的問題（不代表沒人問）。" : "論壇上找不到網友問過的相關問題。"}
        </p>
      )}

      <h3 className="mt-6 text-[16px] font-semibold text-ink">
        AI 產生的 <span className="font-normal text-ink3">{ai.length > 0 ? `${ai.length} 題・${forum.length > 0 ? "參考上面網友的問題和你的首頁" : "讀你的首頁推估"}，勾最多 ${max} 題` : ""}</span>
        {suggested.length > 0 && (
          <button type="button" onClick={toggleAll} disabled={busy || (!allOn && full)} className="ml-3 rounded-lg border border-line px-3 py-1 text-[14px] font-semibold text-ink disabled:opacity-50">
            {allOn ? "全部取消" : "全選"}
          </button>
        )}
      </h3>
      {ai.length > 0 ? <ul className="mt-2 space-y-0.5">{ai.map((q) => row(q))}</ul> : <p className="mt-1 text-[15px] text-ink3">這次沒有產生題目。</p>}

      {keywords.length > 0 && (
        <>
          <h3 className="mt-6 text-[16px] font-semibold text-ink">
            短關鍵字 <span className="font-normal text-ink3">{keywords.length} 個・你主打的品項，像在搜尋框直接打的</span>
          </h3>
          <ul className="mt-2 space-y-0.5">{keywords.map((q) => row(q))}</ul>
        </>
      )}

      <h3 className="mt-6 text-[16px] font-semibold text-ink">自己寫</h3>
      {custom.length > 0 && <ul className="mt-2 space-y-0.5">{custom.map((q) => row(q))}</ul>}
      <div className="mt-2 flex gap-2">
        {admin ? (
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`一行一題，可以一次貼最多 ${MAX_PICK_ADMIN} 題（問到品牌本身的題也可以，會拿來核對 AI 講的品牌資訊對不對）`}
            rows={4}
            className="min-w-0 flex-1 rounded-lg border border-line bg-paper px-3 py-2 text-[15px] text-ink"
            disabled={busy}
          />
        ) : (
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              addCustom();
            }
          }}
          placeholder="客戶會怎麼問 AI，或直接打關鍵字（例如「雞粉推薦」，不要寫你的品牌名）"
          className="min-w-0 flex-1 rounded-lg border border-line bg-paper px-3 py-2 text-[15px] text-ink"
          maxLength={80}
          disabled={busy}
        />
        )}
        <button type="button" onClick={addCustom} disabled={busy || !draft.trim()} className="rounded-lg border border-line px-4 py-2 text-[15px] font-semibold text-ink disabled:opacity-50">
          加入
        </button>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <button type="button" onClick={submit} disabled={busy || picked.length === 0} className="rounded-lg bg-ink px-5 py-2.5 text-[15px] font-semibold text-paper disabled:opacity-50">
          {busy ? (admin ? step || "開始…" : `問 AI 中，最久約 ${Math.ceil(picked.length / 3) * 10} 分鐘，可以先關掉，晚點回來看…`) : `問 AI（已勾 ${picked.length}/${max}）${admin ? `・約 US$${(picked.length * ASK_USD).toFixed(2)}` : ""}`}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={busy} className="text-[15px] text-ink3">
            取消
          </button>
        )}
        {err && <p className="text-[15px] text-fail">✗ {err}</p>}
      </div>
    </div>
  );
}
