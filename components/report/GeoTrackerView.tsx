"use client";

import { useEffect, useState } from "react";
import type { GeoTracker } from "@/lib/geo-tracker";

// GEO 進度表（內部）：照 Relove GEO 進度表範本，每家 AI 一段。題目在「推薦題表現」勾／貼，按「問 AI」才跑
export function GeoTrackerView({ jobId, refreshKey }: { jobId: string; refreshKey?: unknown }) {
  const [t, setT] = useState<GeoTracker | null>(null);
  const [step, setStep] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      const g = await fetch(`/api/geo/tracker?jobId=${encodeURIComponent(jobId)}`).then((r) => r.json()).catch(() => null);
      if (stop || !g) return;
      setT(g.tracker ?? null);
      setStep(g.running ? g.step : "");
      setLoaded(true);
      if (g.running) setTimeout(load, 4000);
    };
    void load();
    return () => {
      stop = true;
    };
  }, [jobId, refreshKey]);

  if (!loaded) return <p className="text-[15px] text-ink3">讀取中…</p>;
  if (step) return <p className="text-[15px] text-ink3">產生中：{step}</p>;
  if (!t) return <p className="text-[15px] text-ink3">還沒有。到「推薦題表現」勾題目或一次貼多題（公司帳號最多 60 題），按「問 AI」跑完就會產生。</p>;

  return (
    <div className="rounded-[10px] border border-line bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-ink3">
          一般題 {t.general} 題、問到品牌 {t.aboutBrand} 題・{new Date(t.checkedAt).toLocaleString("zh-TW")}
        </p>
        {/* <a> 的文字色會被 globals.css 沒包 layer 的規則蓋掉（深底看不到字），用 button */}
        <button type="button" onClick={() => (window.location.href = `/api/geo/tracker/export?jobId=${encodeURIComponent(jobId)}`)} className="rounded-lg bg-ink px-4 py-2 text-[15px] font-semibold text-paper">
          下載 Excel
        </button>
      </div>
      {t.notes.map((n) => (
        <p key={n} className="mt-2 text-[14px] text-ink3">
          ※ {n}
        </p>
      ))}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-[14px]">
          <thead>
            <tr className="bg-[#f6b26b]/60 text-ink">
              <th className="w-[120px] px-3 py-2 text-left">檢查項目</th>
              <th className="px-3 py-2 text-left">具體檢查內容</th>
              <th className="w-[80px] px-3 py-2">有數據</th>
              <th className="w-[34%] px-3 py-2 text-left">GEO 建議事項</th>
            </tr>
          </thead>
          <tbody>
            {t.engines.flatMap((e) => [
              <tr key={e.engine} className="bg-[#fce5cd]/70">
                <td className="px-3 py-2 text-ink3">日期：{e.date}</td>
                <td colSpan={3} className="px-3 py-2 font-semibold text-ink">
                  {e.engine}
                </td>
              </tr>,
              ...e.rows.map((r) => (
                <tr key={e.engine + r.item} className="border-b border-line align-top">
                  <td className="px-3 py-2 text-ink">{r.item}</td>
                  <td className="whitespace-pre-line px-3 py-2 text-ink">{r.detail}</td>
                  <td className={`px-3 py-2 text-center ${r.hasData ? "text-ok" : "text-ink3"}`}>{r.hasData ? "✓" : "–"}</td>
                  <td className="px-3 py-2 text-ink2">{r.advice}</td>
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </div>
    </div>
  );
}
