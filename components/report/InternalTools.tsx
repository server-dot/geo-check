"use client";

import { useEffect, useState, type ReactNode } from "react";
import { MAX_LINE_KEYWORDS, estimateUsd } from "@/lib/line-plan-types";
import { estimateFindUsd, estimateQaUsd } from "@/lib/qa-sheet-types";

// 內部工具（公司帳號）：作戰清單、QA 清單、GEO 進度表、客戶報告收成目錄上一格，進來再選（12-23 小積木）
// 第二版：滿版、說明寫清楚、每張放示意圖。示意圖照各工具真的畫面縮小畫，內容是範例不是客戶資料

const bar = (w: string, tone = "bg-line") => <span className={`block h-[7px] rounded-full ${tone}`} style={{ width: w }} />;

function Frame({ children }: { children: ReactNode }) {
  return <span className="block w-full overflow-hidden rounded-lg border border-line bg-card text-[13px] leading-tight text-ink shadow-[0_6px_18px_rgba(48,60,84,.10)]">{children}</span>;
}

const SlidesArt = (
  <span className="relative block w-full pb-5 pr-5">
    <span className="absolute inset-0 left-5 top-5 rounded-lg border border-line bg-card" />
    <span className="absolute inset-0 bottom-2.5 left-2.5 right-2.5 top-2.5 rounded-lg border border-line bg-card" />
    <span className="relative block">
      <Frame>
        <span className="block bg-ink px-4 py-3 text-[15px] font-bold text-white">AI 有提到你嗎</span>
        <span className="grid grid-cols-2 gap-2.5 p-4">
          {[["提及率", "35%"], ["官網引用率", "21%"]].map(([k, v]) => (
            <span key={k} className="block rounded-md border border-lime p-2.5"><span className="block text-ink3">{k}</span><span className="mt-1 block text-[22px] font-bold">{v}</span></span>
          ))}
        </span>
        <span className="block space-y-2.5 px-4 pb-4">{bar("88%", "bg-ink2")}{bar("56%", "bg-ink2")}{bar("24%", "bg-lime")}</span>
      </Frame>
    </span>
  </span>
);

const PlanArt = (
  <Frame>
    <span className="block border-b border-line bg-inset px-4 py-2.5 font-bold">逐頁修改清單</span>
    {[["商品頁", "補上成分和用法"], ["分類頁", "加常見問題"], ["首頁", "寫清楚適合誰"]].map(([p, t]) => (
      <span key={p} className="flex items-center gap-2.5 border-b border-line px-4 py-3">
        <span className="h-4 w-4 shrink-0 rounded border-2 border-ink3" />
        <span className="shrink-0 rounded bg-lime px-1.5 py-1 font-bold">{p}</span>
        <span>{t}</span>
      </span>
    ))}
    <span className="flex justify-between px-4 py-3"><span className="text-ink3">AI 搜尋能見度</span><span><b className="text-ok">✓ 有你</b>　<b className="text-fail">✗ 沒有你</b></span></span>
  </Frame>
);

const QaArt = (
  <Frame>
    <span className="flex items-center gap-2 border-b border-line px-4 py-3"><span className="rounded bg-ink px-1.5 py-1 text-white">Dcard</span><span className="font-bold">第一次買要怎麼挑？</span></span>
    <span className="block space-y-2.5 border-b border-line bg-[var(--limeTint)] px-4 py-3.5"><b className="block text-goldInk">回答</b>{bar("96%", "bg-ink3/40")}{bar("88%", "bg-ink3/40")}{bar("52%", "bg-ink3/40")}</span>
    <span className="grid grid-cols-2">
      <span className="block border-r border-line px-4 py-3"><span className="block text-ink3">推薦產品</span><b className="mt-1.5 block">入門款</b></span>
      <span className="block px-4 py-3"><span className="block text-ink3">放哪頁</span><b className="mt-1.5 block">商品頁常見問題</b></span>
    </span>
  </Frame>
);

const TrackerArt = (
  <Frame>
    <span className="grid grid-cols-[1.5fr_1fr_1fr] bg-ink px-4 py-2.5 font-bold text-white"><span>檢查項目</span><span>ChatGPT</span><span>Gemini</span></span>
    {[["品牌提及率", "27%", "47%"], ["品牌推薦率", "20%", "40%"], ["網站引用率", "13%", "27%"], ["競爭品牌出現率", "60%", "53%"]].map((r, i) => (
      <span key={r[0]} className={`grid grid-cols-[1.5fr_1fr_1fr] border-b border-line px-4 py-2.5 ${i % 2 ? "bg-inset" : ""}`}><span>{r[0]}</span><b>{r[1]}</b><b>{r[2]}</b></span>
    ))}
    <span className="flex justify-end px-4 py-2.5"><span className="rounded bg-lime px-2 py-1 font-bold">下載 Excel</span></span>
  </Frame>
);

export const INTERNAL_TOOLS: { id: string; title: string; desc: string; gets: string[]; when: string; time: string; art: ReactNode }[] = [
  {
    id: "client-report", title: "客戶報告", art: SlidesArt,
    desc: "把這份健檢做成約 35 頁的投影片，直接拿去跟客戶講。",
    gets: ["AI 有沒有提到客戶、跟同業差多少", "建議改哪幾頁、積木怎麼做", "全螢幕播放，或下載 PDF"],
    when: "提案、第一次見客戶", time: "約 1 分鐘",
  },
  {
    id: "line-plan", title: "作戰清單", art: PlanArt,
    desc: "挑客戶的產品線，查 Google 和四家 AI，列出每一頁要改什麼。",
    gets: ["逐頁修改清單", "跟同業的商品頁比，少寫了什麼", "接下來 3～6 個月先做哪幾件事"],
    when: "簽約後排工作", time: "10～30 分鐘",
  },
  {
    id: "qa-sheet", title: "QA 清單", art: QaArt,
    desc: "填客戶要的主題，找網友問過的題目給你勾，再幫每題寫好回答。",
    gets: ["題目附網友原文連結", "每題的回答、推薦產品、放哪一頁", "下載 Excel 給客戶確認"],
    when: "幫客戶網站加常見問題", time: "找題約 1 分鐘，寫 60 題約 3 分鐘",
  },
  {
    id: "geo-tracker", title: "GEO 進度表", art: TrackerArt,
    desc: "把四家 AI 的結果整理成一張表，填客戶進度用。",
    gets: ["提及率、推薦率、官網引用率", "競爭品牌出現率、引用來源、資訊正確率", "下載 Excel"],
    when: "定期回報進度", time: "在「推薦題表現」問完 AI 就有",
  },
];
export const isInternalTool = (id: string) => INTERNAL_TOOLS.some((t) => t.id === id);

// 12-24 小積木：不要整張卡片一點就進去，要有明確的按鈕。沒做過＝「製作」（寫上估價，進去再按一次才開始），做過＝「查看」「下載」
type State = { asked: boolean; made: Record<string, boolean> };
const DOWNLOAD: Record<string, { label: string; url?: (id: string) => string }> = {
  "client-report": { label: "下載 PDF" }, // 投影片要在畫面上畫出來才能存，進去後自動下載
  "line-plan": { label: "下載報告", url: (id) => `/api/geo/line-plan/export?format=html&jobId=${id}` },
  "qa-sheet": { label: "下載 Excel", url: (id) => `/api/geo/qa-sheet/export?jobId=${id}` },
  "geo-tracker": { label: "下載 Excel", url: (id) => `/api/geo/tracker/export?jobId=${id}` },
};
// 按鈕上直接寫估價（12-24 小積木：「不能直接估嗎」）。QA 清單的費用看題數，用 20 題、4 個主題當例子
const COST: Record<string, string> = {
  "client-report": "約 US$0.05",
  "line-plan": `${MAX_LINE_KEYWORDS} 個字約 US$${estimateUsd(MAX_LINE_KEYWORDS).toFixed(2)}`,
  "qa-sheet": `20 題約 US$${(estimateFindUsd(4) + estimateQaUsd(20)).toFixed(2)}`,
};
const MAIN = "btn-lime px-5 py-2.5 text-[16px]";
const SUB = "rounded-lg border border-ink bg-card px-5 py-2.5 text-[14.5px] font-semibold text-ink hover:bg-inset";

export function InternalTools({ jobId, active, onOpen, onPdf, onAsk }: { jobId: string; active: boolean; onOpen: (id: string) => void; onPdf: () => void; onAsk: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  // 每次回到這頁都重讀：剛做好的要換成「查看／下載」
  useEffect(() => {
    if (!active) return;
    let stop = false;
    fetch(`/api/geo/tools?jobId=${encodeURIComponent(jobId)}`)
      .then((r) => r.json())
      .then((j) => {
        if (stop) return;
        if (j.made) setState(j);
        setError(j.error ?? "");
      })
      .catch(() => !stop && setError("讀取失敗，請重新整理"));
    return () => {
      stop = true;
    };
  }, [jobId, active]);

  function buttons(id: string, title: string) {
    if (!state) return <span className="py-2.5 text-[15px] text-ink3">{error ? "" : "讀取中…"}</span>;
    const dl = DOWNLOAD[id];
    if (state.made[id])
      return (
        <>
          <button type="button" aria-label={`${title}：${dl.label}`} onClick={() => (dl.url ? (window.location.href = dl.url(encodeURIComponent(jobId))) : onPdf())} className={MAIN}>{dl.label}</button>
          <button type="button" aria-label={`查看${title}`} onClick={() => onOpen(id)} className={SUB}>查看</button>
        </>
      );
    // 這兩個靠「推薦題表現」的回答來做，還沒問就先帶過去；進度表問完會自動有
    if (id === "geo-tracker" || (id === "client-report" && !state.asked)) return <button type="button" onClick={onAsk} className={SUB}>{state.asked ? "重問 AI 才會有" : "先去問 AI"}</button>;
    return <button type="button" aria-label={`製作${title}，${COST[id]}`} onClick={() => onOpen(id)} className={MAIN}>製作（{COST[id]}）</button>;
  }

  return (
    <>
      {error && <p className="mb-3 text-[15px] font-bold text-fail">✗ {error}</p>}
      <div className="grid grid-cols-2 gap-5">
        {INTERNAL_TOOLS.map((t) => (
          <div key={t.id} className="grid min-h-[350px] grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] overflow-hidden rounded-[10px] border border-line bg-card text-left">
            <span className="flex items-center bg-[var(--limeTint)] p-6" aria-hidden="true">{t.art}</span>
            <div className="flex flex-col p-6">
              <h3 className="text-[22px] font-bold text-ink">{t.title}</h3>
              <p className="mt-2 text-[16px] leading-relaxed text-ink2">{t.desc}</p>
              <ul className="mt-4 space-y-1.5">
                {t.gets.map((g) => <li key={g} className="flex gap-2 text-[15px] leading-snug text-ink"><span aria-hidden="true" className="text-goldInk">✓</span>{g}</li>)}
              </ul>
              <div className="mt-auto pt-4">
                <p className="border-t border-line pt-3 text-[14px] leading-relaxed text-ink3">什麼時候用：{t.when}<br />要多久：{t.time}</p>
                <div className="mt-3 flex min-h-[46px] flex-wrap items-center gap-3">{buttons(t.id, t.title)}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

export function BackToTools({ onBack }: { onBack: () => void }) {
  return <button type="button" onClick={onBack} className="rounded-lg border border-line bg-card px-3 py-1.5 text-[15px] text-ink2 hover:border-ink">← 內部工具</button>;
}
