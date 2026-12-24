"use client";

import { useEffect, useState } from "react";

// 12-24：ChatGPT、Gemini 全改問網頁版後要等幾分鐘，等待畫面放一條照預估時間往前跑的進度條。
// 預估秒數是 12-24 拿 aiqkangber.com 實跑量的（健檢約 3 分 40 秒、比較 2 分半）；超過預估就慢慢逼近 99%，不會停住也不會先滿。
export const AUDIT_WAIT_SEC = 240;
export const COMPARE_WAIT_SEC = 180;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function WaitBar({ expectSec, className = "" }: { expectSec: number; className?: string }) {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const sec = Math.max(0, Math.floor((now - start) / 1000));
  const pct = sec < expectSec ? (95 * sec) / expectSec : 95 + 4 * (1 - Math.exp(-(sec - expectSec) / expectSec));
  return (
    <div className={className}>
      <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 flex justify-between text-[14px] text-ink3">
        <span>{sec < expectSec ? `預估約 ${Math.ceil(expectSec / 60)} 分鐘` : "比平常久一點，快好了"}</span>
        <span className="mono">已等 {clock(sec)}</span>
      </p>
    </div>
  );
}
