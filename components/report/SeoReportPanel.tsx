"use client";

// SEO 健檢報告（12-03 小積木：照 m2 那份 PDF 的格式產出，之後跟 GEO 一起出）。公司帳號才看得到。
// 畫面只放總分、各類分數、最需要先處理的 5 件事；完整報告下載 HTML（瀏覽器列印就是 PDF）。

import { useEffect, useState } from "react";
import type { SeoReport } from "@/lib/seo-report";

type Report = SeoReport & { overall: number };
const color = (n: number) => (n >= 80 ? "#1f8a4c" : n >= 60 ? "#c26a12" : "#c0392b");
const ORDER = ["緊急", "高", "中", "低"];

export function SeoReportPanel({ jobId }: { jobId: string }) {
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState<"" | "load" | "run">("load");
  const [step, setStep] = useState("");
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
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
        if (d.error) setErr(d.error);
        setReport(d.report ?? null);
      })
      .catch(() => alive && (t = setTimeout(() => setTick((n) => n + 1), 6000)));
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [jobId, tick]);

  async function start() {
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

  if (busy === "load") return <p className="text-[15px] text-ink3">讀取中…</p>;
  if (busy === "run")
    return (
      <div className="rounded-xl border border-line bg-card p-5">
        <p className="text-[16px] font-semibold text-ink">正在產生 SEO 報告（約 3 分鐘）</p>
        <p className="mt-1 text-[15px] text-ink2">{step}</p>
      </div>
    );

  const issues = report ? report.categories.flatMap((c) => c.issues.map((i) => ({ ...i, cat: c.name }))).sort((a, b) => ORDER.indexOf(a.priority) - ORDER.indexOf(b.priority)) : [];
  return (
    <div className="space-y-5">
      {err && <p className="text-[15px] text-fail">{err}</p>}
      {!report ? (
        <div className="rounded-xl border border-line bg-card p-5">
          <p className="text-[15px] text-ink2">讀完整份網站地圖、抽查各類頁面、點開首頁選單每個連結、AI 讀商品和文章找內容問題、量手機速度，產出跟顧問報告同格式的 SEO 健檢報告。每份約 US$0.1，約 3 分鐘。</p>
          <button type="button" onClick={() => void start()} className="btn-lime mt-4 px-5 py-2.5 text-[15px]">
            產生 SEO 報告
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[14px] text-ink3">{new Date(report.checkedAt).toLocaleDateString("zh-TW")} 產生・{report.siteKind}</span>
            <span className="flex-1" />
            <a href={`/api/seo/report?jobId=${encodeURIComponent(jobId)}&format=html`} className="btn-lime px-4 py-2 text-[15px]" style={{ color: "#1f2430" }}>
              下載報告（HTML）
            </a>
            <button type="button" onClick={() => void start()} className="rounded-full border border-line bg-card px-4 py-2 text-[15px] text-ink2 hover:border-ink">
              重新產生
            </button>
          </div>
          <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
            <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-card p-5">
              <span className="text-[56px] font-bold leading-none tabular-nums" style={{ color: color(report.overall) }}>
                {report.overall}
              </span>
              <span className="mt-1 text-[14px] text-ink3">/ 100　SEO 健康分數</span>
            </div>
            <div className="space-y-2.5 rounded-xl border border-line bg-card p-5">
              {report.categories.map((c) => (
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
          {issues.length > 0 && (
            <div className="rounded-xl border border-line bg-card p-5">
              <p className="text-[16px] font-bold text-ink">最需要優先處理的問題</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[15px] text-ink">
                {issues.slice(0, 5).map((i) => (
                  <li key={i.cat + i.title}>
                    {i.title}
                    <span className="ml-2 text-[13px] text-ink3">
                      {i.cat}・{i.priority}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-[13px] text-ink3">完整的問題說明、原文、建議做法、改善時程在下載的報告裡。</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
