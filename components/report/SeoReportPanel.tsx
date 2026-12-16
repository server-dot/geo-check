"use client";

// SEO 健檢報告（12-03 小積木：照 m2 那份 PDF 的格式；之後跟 GEO 一起出）。
// 12-04 起按「產生 SEO 報告」才跑（不再健檢完自動跑）；SEO 總覽、深度健檢明細兩頁都用這份。
// 總覽：總分、7 類分數條、最需要先處理（紅框）、馬上就能改（綠框）、下載。明細：各類做得好／需要改善，每條附原文和建議做法。

import { useEffect, useState, type ReactNode } from "react";
import type { SeoIssue, SeoReport } from "@/lib/seo-report";
import { Card, GoLink } from "./OverviewBoard";
import { LockStrip } from "./LockStrip";

export type Report = SeoReport & { overall: number };
// 12-10 小積木：SEO 跟 GEO 是兩份報告、不合併，但風格要一致 → 卡片、燈號、標籤都用 GEO 總覽那套。
// 燈號一律「符號＋顏色」（金紅色盲下同色）
const tone = (n: number | null) =>
  n === null
    ? { mark: "?", text: "text-ink3", bar: "bg-line" }
    : n >= 80
      ? { mark: "✓", text: "text-ok", bar: "bg-ok" }
      : n >= 60
        ? { mark: "!", text: "text-warn", bar: "bg-warn" }
        : { mark: "✗", text: "text-fail", bar: "bg-fail" };
const ORDER = ["緊急", "高", "中", "低"];
const TAG: Record<SeoIssue["priority"], string> = {
  緊急: "border-fail bg-fail text-white",
  高: "border-fail/30 bg-fail/10 text-fail",
  中: "border-warn/30 bg-warn/10 text-warn",
  低: "border-line bg-inset text-ink2",
};
function PriorityTag({ p }: { p: SeoIssue["priority"] }) {
  return <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[13px] font-semibold ${TAG[p]}`}>{p}</span>;
}
const todo = (i: SeoIssue) => {
  if (!i.fix) return i.title; // 私人帳號：建議上鎖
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
// fixture：本機 ?fixture= 載入的報告，沒有 jobId 也看得到畫面
export function useSeoReport(jobId: string | null, fixture?: Report | null): SeoReportState {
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

  return { report: report ?? fixture ?? null, busy, step, err, start };
}

const allIssues = (r: Report) => r.categories.flatMap((c) => c.issues.map((i) => ({ ...i, cat: c.name }))).sort((a, b) => ORDER.indexOf(a.priority) - ORDER.indexOf(b.priority));

// 還沒有報告：跑中、出錯、或舊的健檢（12-03 以前）還沒產生過
function Pending({ s }: { s: SeoReportState }) {
  if (s.busy === "load") return <p className="text-[15px] text-ink3">讀取中…</p>;
  if (s.busy === "run")
    return (
      <div className="rounded-xl border border-line bg-card p-5 shadow-[0_1px_3px_rgba(48,60,84,.07)]">
        <p className="text-[16px] font-semibold text-ink">正在產生 SEO 報告（約 3 分鐘）</p>
        <p className="mt-1 text-[15px] text-ink2">{s.step || "讀網站地圖、抽查頁面、量手機速度…"}</p>
      </div>
    );
  return (
    <div className="rounded-xl border border-line bg-card p-5 shadow-[0_1px_3px_rgba(48,60,84,.07)]">
      {s.err && <p className="mb-2 text-[15px] text-fail">{s.err}</p>}
      <p className="text-[15px] text-ink2">讀完整份網站地圖、抽查各類頁面、點開首頁選單每個連結、讀商品和文章內容、量手機速度，整理成各類分數、要先處理的問題和改善時程。約 3 分鐘。</p>
      <button type="button" onClick={() => void s.start()} className="btn-lime mt-4 px-5 py-2.5 text-[15px]">
        產生 SEO 報告（預估 US$0.1）
      </button>
    </div>
  );
}

function IssueList({ rows, empty }: { rows: { key: string; text: string; side: ReactNode }[]; empty: string }) {
  if (!rows.length) return <p className="text-[15px] text-ink2">{empty}</p>;
  return (
    <ol>
      {rows.map((r, k) => (
        <li key={r.key} className="flex items-baseline gap-3 border-t border-line py-2.5 text-[15px] first:border-t-0 first:pt-0 last:pb-0">
          <span className="w-4 shrink-0 text-right font-bold text-ink3 tabular-nums">{k + 1}</span>
          <span className="min-w-0 flex-1 text-ink">{r.text}</span>
          {r.side}
        </li>
      ))}
    </ol>
  );
}

export function SeoOverview({ s, admin, jobId, onGo }: { s: SeoReportState; admin: boolean; jobId: string; onGo: (page: string) => void }) {
  const r = s.report;
  if (!r) return <Pending s={s} />;
  const issues = allIssues(r);
  const top = issues.slice(0, 5);
  const quick = issues.filter((i) => i.quick).slice(0, 5);
  const t = tone(r.overall);
  return (
    <div className="space-y-5">
      {s.err && <p className="text-[15px] text-fail">✗ {s.err}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[14px] text-ink3">
          {new Date(r.checkedAt).toLocaleDateString("zh-TW")}　·　{r.siteKind}
        </span>
        <span className="flex-1" />
        <a href={`/api/seo/report?jobId=${encodeURIComponent(jobId)}&format=html`} className="btn-lime">
          下載報告
        </a>
        {admin && (
          <button type="button" onClick={() => void s.start()} className="btn-line bg-card">
            重新產生
          </button>
        )}
      </div>
      <div className="grid grid-cols-12 gap-5">
        <div className="relative col-span-3 flex flex-col justify-center overflow-hidden rounded-xl border border-line bg-card px-6 py-5 shadow-[0_1px_3px_rgba(48,60,84,.07)]">
          <span className={`absolute inset-y-0 left-0 w-1 ${t.bar}`} />
          <p className="text-[14px] font-medium text-ink3">SEO 健康分數</p>
          <p className="mt-2 flex items-baseline gap-1.5">
            <span className="text-[56px] leading-none font-bold tracking-tight text-ink tabular-nums">{r.overall}</span>
            <span className="text-[15px] text-ink3">/ 100</span>
          </p>
          <p className="mt-3 text-[14px] text-ink2">{issues.length ? `${issues.length} 個地方可以改` : "沒查到要改的地方"}</p>
        </div>
        <Card title="各類分數" sub="每一類滿分 100" right={<GoLink onClick={() => onGo("audit")} />} className="col-span-9">
          <div className="space-y-3">
            {r.categories.map((c) => {
              const ct = tone(c.score);
              return (
                <div key={c.id} className="grid grid-cols-[130px_minmax(0,1fr)_64px] items-center gap-3 text-[15px]">
                  <span className="text-ink">{c.name}</span>
                  <span className="h-3 overflow-hidden rounded-full bg-inset">
                    <span className={`block h-full rounded-full ${ct.bar}`} style={{ width: `${c.score ?? 0}%` }} />
                  </span>
                  <span className="flex items-baseline justify-end gap-1.5">
                    <span className={`font-bold ${ct.text}`}>{ct.mark}</span>
                    <b className="w-8 text-right text-ink tabular-nums">{c.score ?? "—"}</b>
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
      <div className="grid grid-cols-2 gap-5">
        <Card title="最需要優先處理" sub="照優先度排，最多列 5 個" right={<GoLink onClick={() => onGo("audit")} />}>
          <IssueList empty="這次沒查到要改的地方。" rows={top.map((i) => ({ key: i.cat + i.title, text: i.title, side: <PriorityTag p={i.priority} /> }))} />
        </Card>
        <Card title="馬上就能改" sub="花的時間少、效果明顯">
          <IssueList empty="沒有。" rows={quick.map((i) => ({ key: i.cat + i.title, text: todo(i), side: null }))} />
        </Card>
      </div>
    </div>
  );
}

export function SeoDetails({ s, onSchema }: { s: SeoReportState; onSchema?: () => void }) {
  const r = s.report;
  if (!r) return <Pending s={s} />;
  const locked = allIssues(r).filter((i) => !i.fix).length;
  return (
    <div className="space-y-5">
      {locked > 0 && <LockStrip source="seofix" label="建議做法" text={`這 ${locked} 個問題該怎麼改`} />}
      {r.categories.map((c) => {
        const issues = [...c.issues].sort((a, b) => ORDER.indexOf(a.priority) - ORDER.indexOf(b.priority));
        const ct = tone(c.score);
        return (
          <section key={c.id} className="overflow-hidden rounded-xl border border-line bg-card shadow-[0_1px_3px_rgba(48,60,84,.07)]">
            <div className="flex items-baseline gap-3 px-5 py-4">
              <h3 className="text-[16px] font-bold text-ink">{c.name}</h3>
              <span className={`text-[15px] font-bold tabular-nums ${ct.text}`}>
                {ct.mark} {c.score === null ? "沒查到" : `${c.score} 分`}
              </span>
              <span className="flex-1" />
              {c.id === "schema" && onSchema && <GoLink label="看缺哪些欄位、直接生成" onClick={onSchema} />}
            </div>
            {issues.map((i) => (
              <div key={i.title} className="border-t border-line px-5 py-4 text-[15px] leading-relaxed">
                <p className="flex flex-wrap items-center gap-2.5">
                  <b className="text-[16px] text-ink">{i.title}</b>
                  <PriorityTag p={i.priority} />
                </p>
                <p className="mt-1 text-ink2">{i.detail}</p>
                {i.fix && (
                  <p className="mt-2 rounded-lg bg-paper px-4 py-2.5 text-ink">
                    <b className="mr-2 text-goldInk">建議做法</b>
                    {i.fix}
                  </p>
                )}
              </div>
            ))}
            {c.good.length > 0 && (
              <ul className="space-y-1 border-t border-line px-5 py-4 text-[15px] text-ink2">
                {c.good.map((g) => (
                  <li key={g} className="flex gap-2">
                    <span className="font-bold text-ok" aria-hidden="true">✓</span>
                    {g}
                  </li>
                ))}
              </ul>
            )}
            {!issues.length && !c.good.length && c.score !== null && <p className="border-t border-line px-5 py-4 text-[15px] text-ink3">這次沒查到要改的地方。</p>}
          </section>
        );
      })}
      <p className="text-[14px] text-ink3">{r.method}</p>
    </div>
  );
}
