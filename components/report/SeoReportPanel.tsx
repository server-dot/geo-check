"use client";

// SEO 健檢報告（12-03 小積木：照 m2 那份 PDF 的格式；之後跟 GEO 一起出）。
// 12-04 起按「產生 SEO 報告」才跑（不再健檢完自動跑）；SEO 總覽、深度健檢明細兩頁都用這份。
// 總覽：總分、7 類分數條、最需要先處理（紅框）、馬上就能改（綠框）、下載。明細：各類做得好／需要改善，每條附原文和建議做法。

import { useEffect, useState } from "react";
import type { SeoIssue, SeoReport } from "@/lib/seo-report";

export type Report = SeoReport & { overall: number };
const color = (n: number) => (n >= 80 ? "#1f8a4c" : n >= 60 ? "#c26a12" : "#c0392b");
const ORDER = ["緊急", "高", "中", "低"];
const TAG: Record<SeoIssue["priority"], string> = { 緊急: "#c0392b", 高: "#d35400", 中: "#9a7d0a", 低: "#6b7480" };
const todo = (i: SeoIssue) => {
  const f = i.fix.split("。")[0].replace(/[；;].*$/, "");
  return f.length < 12 ? `${i.title}：${f}` : f;
};

export interface SeoReportState {
  report: Report | null;
  busy: "" | "load" | "run";
  step: string;
  err: string;
  start: () => Promise<void>;
}

// 兩頁共用一份狀態（在 HomeClient 呼叫一次）
export function useSeoReport(jobId: string | null): SeoReportState {
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState<"" | "load" | "run">("load");
  const [step, setStep] = useState("");
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    fetch(`/api/seo/report?jobId=${encodeURIComponent(jobId)}`)
      .then((r) => r.json())
      .then((d: { running?: boolean; step?: string; error?: string; report?: Report | null }) => {
        if (!alive) return;
        if (d.running) {
          setBusy("run");
          setStep(d.step ?? "");
          t = setTimeout(() => setTick((n) => n + 1), 3000);
          return;
        }
        setBusy("");
        setErr(d.error ?? "");
        setReport(d.report ?? null);
      })
      .catch(() => alive && (t = setTimeout(() => setTick((n) => n + 1), 6000)));
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [jobId, tick]);

  async function start() {
    if (!jobId) return;
    setErr("");
    setBusy("run");
    setStep("開始…");
    const r = await fetch("/api/seo/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId }) });
    const d = (await r.json().catch(() => ({}))) as { error?: string };
    if (!r.ok) {
      setErr(d.error ?? "開始不了，請稍後再試");
      setBusy("");
      return;
    }
    setTick((n) => n + 1);
  }

  return { report, busy, step, err, start };
}

const allIssues = (r: Report) => r.categories.flatMap((c) => c.issues.map((i) => ({ ...i, cat: c.name }))).sort((a, b) => ORDER.indexOf(a.priority) - ORDER.indexOf(b.priority));

// 還沒有報告：跑中、出錯、或舊的健檢（12-03 以前）還沒產生過
function Pending({ s }: { s: SeoReportState }) {
  if (s.busy === "load") return <p className="text-[15px] text-ink3">讀取中…</p>;
  if (s.busy === "run")
    return (
      <div className="rounded-xl border border-line bg-card p-5">
        <p className="text-[16px] font-semibold text-ink">正在產生 SEO 報告（約 3 分鐘）</p>
        <p className="mt-1 text-[15px] text-ink2">{s.step || "讀網站地圖、抽查頁面、量手機速度…"}</p>
      </div>
    );
  return (
    <div className="rounded-xl border border-line bg-card p-5">
      {s.err && <p className="mb-2 text-[15px] text-fail">{s.err}</p>}
      <p className="text-[15px] text-ink2">讀完整份網站地圖、抽查各類頁面、點開首頁選單每個連結、讀商品和文章內容、量手機速度，整理成各類分數、要先處理的問題和改善時程。約 3 分鐘。</p>
      <button type="button" onClick={() => void s.start()} className="btn-lime mt-4 px-5 py-2.5 text-[15px]">
        產生 SEO 報告（預估 US$0.1）
      </button>
    </div>
  );
}

export function SeoOverview({ s, admin, jobId }: { s: SeoReportState; admin: boolean; jobId: string }) {
  const r = s.report;
  if (!r) return <Pending s={s} />;
  const issues = allIssues(r);
  const top = issues.slice(0, 5);
  const quick = issues.filter((i) => i.quick).slice(0, 5);
  return (
    <div className="space-y-5">
      {s.err && <p className="text-[15px] text-fail">{s.err}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[14px] text-ink3">
          {new Date(r.checkedAt).toLocaleDateString("zh-TW")}・{r.siteKind}
        </span>
        <span className="flex-1" />
        <a href={`/api/seo/report?jobId=${encodeURIComponent(jobId)}&format=html`} className="btn-lime px-4 py-2 text-[15px]" style={{ color: "#1f2430" }}>
          下載報告
        </a>
        {admin && (
          <button type="button" onClick={() => void s.start()} className="rounded-full border border-line bg-card px-4 py-2 text-[15px] text-ink2 hover:border-ink">
            重新產生
          </button>
        )}
      </div>
      <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-card p-5">
          <span className="text-[56px] font-bold leading-none tabular-nums" style={{ color: color(r.overall) }}>
            {r.overall}
          </span>
          <span className="mt-1 text-[14px] text-ink3">/ 100　SEO 健康分數</span>
        </div>
        <div className="space-y-2.5 rounded-xl border border-line bg-card p-5">
          {r.categories.map((c) => (
            <div key={c.id} className="grid grid-cols-[120px_minmax(0,1fr)_44px] items-center gap-3 text-[15px]">
              <span className="text-ink2">{c.name}</span>
              <span className="h-3 overflow-hidden rounded-full bg-inset">
                <span className="block h-full rounded-full" style={{ width: `${c.score ?? 0}%`, background: c.score === null ? "#c8ccd4" : color(c.score) }} />
              </span>
              <b className="text-right tabular-nums" style={{ color: c.score === null ? "#8a93a3" : color(c.score) }}>
                {c.score ?? "—"}
              </b>
            </div>
          ))}
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-xl border-l-[6px] p-5" style={{ borderColor: "#c0392b", background: "#fdecea" }}>
          <p className="text-[16px] font-bold text-ink">最需要優先處理</p>
          {top.length ? (
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[15px] text-ink">
              {top.map((i) => (
                <li key={i.cat + i.title}>
                  {i.title}
                  <span className="ml-2 text-[13px] text-ink3">
                    {i.cat}・{i.priority}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-2 text-[15px] text-ink2">這次沒查到要改的地方。</p>
          )}
        </div>
        <div className="rounded-xl border-l-[6px] p-5" style={{ borderColor: "#27ae60", background: "#eaf7ee" }}>
          <p className="text-[16px] font-bold text-ink">馬上就能改</p>
          {quick.length ? (
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[15px] text-ink">
              {quick.map((i) => (
                <li key={i.cat + i.title}>{todo(i)}</li>
              ))}
            </ol>
          ) : (
            <p className="mt-2 text-[15px] text-ink2">沒有。</p>
          )}
        </div>
      </div>
    </div>
  );
}

export function SeoDetails({ s, onSchema }: { s: SeoReportState; onSchema?: () => void }) {
  const r = s.report;
  if (!r) return <Pending s={s} />;
  return (
    <div className="space-y-5">
      {r.categories.map((c) => {
        const issues = [...c.issues].sort((a, b) => ORDER.indexOf(a.priority) - ORDER.indexOf(b.priority));
        return (
          <section key={c.id} className="rounded-xl border border-line bg-card p-5">
            <div className="flex items-baseline gap-3 border-b border-line pb-2">
              <h3 className="text-[18px] font-bold text-ink">{c.name}</h3>
              <b className="tabular-nums" style={{ color: c.score === null ? "#8a93a3" : color(c.score) }}>
                {c.score === null ? "沒查到" : `${c.score} 分`}
              </b>
              <span className="flex-1" />
              {c.id === "schema" && onSchema && (
                <button type="button" onClick={onSchema} className="text-[14px] text-ink2 underline underline-offset-2 hover:text-ink">
                  看缺哪些欄位、直接生成 →
                </button>
              )}
            </div>
            {c.good.length > 0 && (
              <ul className="mt-3 space-y-1 text-[15px] text-ok">
                {c.good.map((g) => (
                  <li key={g}>✓ {g}</li>
                ))}
              </ul>
            )}
            {issues.map((i) => (
              <div key={i.title} className="mt-3 rounded-lg border-l-[5px] bg-inset px-4 py-3 text-[15px]" style={{ borderColor: TAG[i.priority] }}>
                <p className="flex flex-wrap items-center gap-2">
                  <b className="text-ink">{i.title}</b>
                  <span className="rounded px-2 text-[13px] text-white" style={{ background: TAG[i.priority] }}>
                    {i.priority}
                  </span>
                </p>
                <p className="mt-1 text-ink2">{i.detail}</p>
                <p className="mt-1 text-ink">
                  <b>建議做法：</b>
                  {i.fix}
                </p>
              </div>
            ))}
            {!issues.length && c.score !== null && <p className="mt-3 text-[15px] text-ink3">這次沒查到要改的地方。</p>}
          </section>
        );
      })}
      <p className="text-[14px] text-ink3">{r.method}</p>
    </div>
  );
}
