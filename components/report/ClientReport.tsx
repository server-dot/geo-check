"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { planFits, type ClientReportPlan } from "@/lib/geo-client-report";
import { AiLink } from "./AiLink";
import type { Trend } from "@/lib/geo-trend";
import { askRecommend } from "./QuestionPicker";
import { buildSlides, type SlideInput } from "./ClientReportSlides";

// 客戶報告（公司帳號）：一份可以直接拿去講的投影片。內容按一次「產生」存進報告，之後打開不用再花錢
type Props = Omit<SlideInput, "rv" | "plan" | "logos" | "trend"> & { jobId: string; rv: SlideInput["rv"] | null; onAsked: (rv: SlideInput["rv"]) => void; autoPdf?: boolean; onAutoPdf?: () => void };

const W = 1280;
const H = 720;

export function ClientReport({ jobId, rv, onAsked, autoPdf, onAutoPdf, ...rest }: Props) {
  const [trend, setTrend] = useState<Trend | null>(null);
  const [auto, setAuto] = useState<{ next: string; error?: string } | null>(null);
  const [again, setAgain] = useState(false);
  const [plan, setPlan] = useState<ClientReportPlan | null>(null);
  const [logos, setLogos] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<"" | "make" | "pdf" | "ask">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(0);
  const [ai, setAi] = useState(false);
  const [show, setShow] = useState<number | null>(null); // 全螢幕播放中的第幾張
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.8);
  const [full, setFull] = useState(1);

  useEffect(() => {
    let stop = false;
    fetch(`/api/geo/client-report?jobId=${encodeURIComponent(jobId)}`)
      .then((r) => r.json())
      .then((j) => {
        if (stop) return;
        setPlan(j.plan ?? null);
        setLogos(j.logos ?? {});
        setTrend(j.trend ?? null);
        setAuto(j.auto ?? null);
        setError(j.error ?? "");
      })
      .catch(() => !stop && setError("讀取失敗，請重新整理"))
      .finally(() => !stop && setLoaded(true));
    return () => {
      stop = true;
    };
  }, [jobId, rv?.askedAt]);

  const fits = !!(plan && rv && planFits(plan, rv));
  const { brand, origin, candidates, engine, wcag } = rest;
  const slides = useMemo(() => (fits ? buildSlides({ rv: rv!, plan: plan!, logos, trend, brand, origin, candidates, engine, wcag }) : []), [fits, rv, plan, logos, trend, brand, origin, candidates, engine, wcag]);
  const count = slides.length;

  useLayoutEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => e.contentRect.width > 0 && setScale(e.contentRect.width / W));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [count]);

  const go = useCallback((n: number) => setShow((s) => (s === null ? s : Math.max(0, Math.min(count - 1, s + n)))), [count]);
  useEffect(() => {
    if (show === null) return;
    const fit = () => setFull(Math.min(window.innerWidth / W, window.innerHeight / H));
    const key = (e: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) {
        e.preventDefault();
        go(1);
      } else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) {
        e.preventDefault();
        go(-1);
      } else if (e.key === "Escape") setShow(null);
    };
    const left = () => !document.fullscreenElement && setShow(null);
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("keydown", key);
    document.addEventListener("fullscreenchange", left);
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("keydown", key);
      document.removeEventListener("fullscreenchange", left);
    };
  }, [show, go]);

  async function make() {
    setBusy("make");
    setError("");
    try {
      const j = await fetch("/api/geo/client-report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId }) }).then((r) => r.json());
      if (j.plan) setPlan(j.plan);
      else setError(j.error ?? "產生失敗，請再按一次");
    } catch {
      setError("產生失敗，請再按一次");
    }
    setBusy("");
  }

  async function toggleAuto() {
    setError("");
    try {
      const j = await fetch("/api/geo/client-report", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId, auto: !auto }) }).then((r) => r.json());
      if (j.error) setError(j.error);
      else setAuto(j.auto);
    } catch {
      setError("沒有存成功，請再按一次");
    }
  }

  // 每月用同一組題目再問一次；上一次的結果由後端另存
  async function ask() {
    setBusy("ask");
    setAgain(false);
    setError("");
    try {
      onAsked(await askRecommend<SlideInput["rv"]>(jobId, { questions: rv!.questions.filter((q) => !q.aboutBrand).map((q) => q.question) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "問 AI 失敗，請再試一次");
    }
    setBusy("");
  }

  async function pdf() {
    setBusy("pdf");
    setDone(0);
    setError("");
    try {
      const [{ domToJpeg }, { jsPDF }] = await Promise.all([import("modern-screenshot"), import("jspdf")]);
      const doc = new jsPDF({ orientation: "landscape", unit: "px", format: [W, H], compress: true, hotfixes: ["px_scaling"] });
      const els = [...(box.current?.querySelectorAll<HTMLElement>("[data-slide] > div") ?? [])];
      for (const [i, el] of els.entries()) {
        const img = await domToJpeg(el, { width: W, height: H, scale: 1.75, quality: 0.92, style: { transform: "none" } });
        if (i) doc.addPage([W, H], "landscape");
        doc.addImage(img, "JPEG", 0, 0, W, H);
        // 圖上的連結在 PDF 裡也要點得到
        const at = el.getBoundingClientRect();
        const k = W / at.width;
        for (const a of el.querySelectorAll<HTMLAnchorElement>("a[href]")) {
          const r = a.getBoundingClientRect();
          doc.link((r.left - at.left) * k, (r.top - at.top) * k, r.width * k, r.height * k, { url: a.href });
        }
        setDone(i + 1);
      }
      doc.save(`${brand}_GEO健檢報告.pdf`);
    } catch (e) {
      console.error(e);
      setError("PDF 沒有存成功，請再按一次");
    }
    setBusy("");
  }

  // 從內部工具按「下載 PDF」進來：投影片畫好就存檔，只做一次
  const savePdf = useRef(pdf);
  useEffect(() => {
    savePdf.current = pdf;
  });
  useEffect(() => {
    if (!autoPdf || !count) return;
    const t = setTimeout(() => {
      onAutoPdf?.();
      void savePdf.current();
    }, 600);
    return () => clearTimeout(t);
  }, [autoPdf, count, onAutoPdf]);

  if (!loaded) return <p className="text-[15px] text-ink3">讀取中…</p>;
  if (!rv) return <p className="text-[15px] text-ink3">先在「推薦題表現」問 AI，才有資料可以做報告。</p>;
  const err = error && <p className="mt-3 text-[15px] font-bold text-fail">✗ {error}</p>;
  if (!fits)
    return (
      <div className="rounded-[10px] border border-line bg-card p-6">
        <p className="text-[17px] text-ink">{plan ? "題目換過或重新問過，報告要重新產生。" : "把這份健檢做成可以直接拿去講的投影片，約 35 頁。"}</p>
        <button type="button" onClick={make} disabled={!!busy} className="btn-lime mt-4 px-6 py-3 text-[16px]">{busy === "make" ? "產生中，約 1 分鐘…" : "產生客戶報告（約 US$0.05）"}</button>
        {err}
      </div>
    );

  const parts = [...new Set(slides.map((s) => s.part))];
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => { setShow(0); stage.current?.requestFullscreen?.().catch(() => {}); }} className="btn-lime px-5 py-2 text-[15px]">全螢幕播放</button>
        <button type="button" onClick={pdf} disabled={!!busy} className="rounded-lg bg-ink px-5 py-2 text-[15px] font-semibold text-paper">{busy === "pdf" ? `存檔中 ${done}/${count}` : "下載 PDF"}</button>
        <button type="button" aria-expanded={ai} onClick={() => setAi(!ai)} className="rounded-lg border border-ink bg-card px-5 py-2 text-[15px] font-semibold text-ink">AI 助理連接</button>
        <button type="button" disabled={!!busy} aria-expanded={again} onClick={() => setAgain(!again)} className="rounded-lg border border-ink bg-card px-5 py-2 text-[15px] font-semibold text-ink">{busy === "ask" ? "問 AI 中，最久約 1 小時…" : "記錄本月結果"}</button>
        <span className="mx-1 text-[15px] text-ink3">{count} 頁</span>
        {parts.map((p) => (
          <button key={p} type="button" onClick={() => document.getElementById(`cr-${slides.find((s) => s.part === p)!.id}`)?.scrollIntoView({ behavior: "smooth" })} className="rounded-full border border-line bg-card px-3 py-1 text-[14px] text-ink2 hover:border-ink">{p}</button>
        ))}
      </div>
      {err}
      {ai && <AiLink jobId={jobId} />}
      {again && (
        <div className="mb-5 flex max-w-[1100px] flex-wrap items-center gap-3 rounded-[10px] border border-line bg-card p-5 text-[16px] text-ink2">
          <span className="mr-auto">用同樣的 {rv.questions.filter((q) => !q.aboutBrand).length} 題再問一次 AI，會花 AI 費用。之前的結果會保留，用來比較每月變化。</span>
          <button type="button" onClick={ask} className="btn-lime px-5 py-2 text-[15px]">開始問</button>
          <button type="button" onClick={() => setAgain(false)} className="rounded-lg border border-line bg-card px-4 py-2 text-[15px]">取消</button>
          <label className="flex w-full cursor-pointer items-center gap-3 border-t border-line pt-3">
            <input type="checkbox" checked={!!auto} onChange={toggleAuto} className="h-5 w-5" />
            <span>每月自動更新{auto ? `：下次 ${new Date(auto.next).toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" })}` : "，每次都會花 AI 費用"}</span>
            {auto?.error && <b className="text-fail">✗ {auto.error}</b>}
          </label>
        </div>
      )}
      <div ref={box} className="max-w-[1100px] space-y-5">
        {slides.map((s, i) => (
          <div key={s.id} id={`cr-${s.id}`} className="scroll-mt-28">
            <div data-slide={s.id} className="relative overflow-hidden rounded-lg border border-line shadow-sm" style={{ height: H * scale }}>
              <div style={{ width: W, height: H, transform: `scale(${scale})`, transformOrigin: "0 0" }}>{s.node}</div>
            </div>
            <p className="mt-1 text-right text-[13px] text-ink3">{i + 1}</p>
          </div>
        ))}
      </div>
      <div ref={stage} className={show === null ? "hidden" : "fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-black"} onClick={(e) => !(e.target as HTMLElement).closest("a") && go(1)}>
        {show !== null && (
          <>
            <div style={{ width: W * full, height: H * full }} className="overflow-hidden"><div style={{ width: W, height: H, transform: `scale(${full})`, transformOrigin: "0 0" }}>{slides[show].node}</div></div>
            <span className="absolute right-4 bottom-3 rounded bg-black/60 px-2 py-1 text-[14px] text-white">{show + 1}/{count}</span>
          </>
        )}
      </div>
    </div>
  );
}
