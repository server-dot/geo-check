"use client";

import { useEffect, useState } from "react";

// AI 助理連接（公司帳號）：給客戶一條專屬網址，加進 Claude 或 ChatGPT 就能直接問這份報告
export function AiLink({ jobId }: { jobId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"load" | "" | "busy">("load");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [closing, setClosing] = useState(false);
  const api = `/api/geo/ai-link?jobId=${encodeURIComponent(jobId)}`;

  useEffect(() => {
    let stop = false;
    fetch(api).then((r) => r.json()).then((j) => {
      if (stop) return;
      setUrl(j.url ?? null);
      setError(j.error ?? "");
    }).catch(() => !stop && setError("讀取失敗，請重新整理")).finally(() => !stop && setState(""));
    return () => {
      stop = true;
    };
  }, [api]);

  async function change(method: "POST" | "DELETE") {
    setState("busy");
    setError("");
    try {
      const j = await fetch(api, { method }).then((r) => r.json());
      if (j.error) setError(j.error);
      else setUrl(j.url);
    } catch {
      setError("沒有成功，請再按一次");
    }
    setClosing(false);
    setState("");
  }

  const small = "rounded-lg border border-line bg-card px-4 py-2 text-[15px] text-ink2 hover:border-ink";
  return (
    <div className="mb-5 max-w-[1100px] rounded-[10px] border border-line bg-card p-6">
      <p className="text-[20px] font-bold text-ink">AI 助理連接</p>
      <p className="mt-1 text-[16px] text-ink2">客戶把網址加進 Claude 或 ChatGPT，就能直接問報告內容。只能讀，不會花 AI 費用。</p>
      {state === "load" ? <p className="mt-4 text-[15px] text-ink3">讀取中…</p> : url ? (
        <>
          <div className="mt-4 flex gap-2">
            <input readOnly value={url} aria-label="專屬網址" onFocus={(e) => e.target.select()} className="min-w-0 flex-1 rounded-lg border border-line bg-inset px-3 py-2 text-[15px] text-ink" />
            <button type="button" onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => setError("複製失敗，請自己選取網址"))} className="btn-lime px-5 py-2 text-[15px]">{copied ? "✓ 已複製" : "複製網址"}</button>
          </div>
          <div className="mt-4 grid gap-4 text-[15px] leading-relaxed text-ink2 md:grid-cols-2">
            <p><b className="text-ink">Claude</b><br />設定 → 連接器 → 新增自訂連接器 → 貼上網址</p>
            <p><b className="text-ink">ChatGPT</b><br />外掛程式 → 新增 → 建立 MCP → 貼上網址，驗證選「無」。能不能加要看客戶的方案</p>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4 text-[15px] text-ink2">
            <span className="mr-auto">拿到網址的人都看得到這組題目的檢測結果，只給客戶本人。</span>
            {closing ? (
              <>
                <span className="font-bold text-ink">關閉後舊網址不能再用</span>
                <button type="button" disabled={!!state} onClick={() => change("DELETE")} className="rounded-lg bg-ink px-4 py-2 font-semibold text-paper">確定關閉</button>
                <button type="button" onClick={() => setClosing(false)} className={small}>取消</button>
              </>
            ) : <button type="button" onClick={() => setClosing(true)} className={small}>關閉連結</button>}
          </div>
        </>
      ) : <button type="button" disabled={!!state} onClick={() => { setCopied(false); change("POST"); }} className="btn-lime mt-4 px-5 py-2.5 text-[15px]">{state ? "建立中…" : "建立專屬網址"}</button>}
      {error && <p className="mt-3 text-[15px] font-bold text-fail">✗ {error}</p>}
    </div>
  );
}
