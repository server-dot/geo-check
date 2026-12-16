"use client";

import type { CSSProperties } from "react";
import type { ContactSource } from "@/lib/contact-sources";

const STACK_FORM_URL = "https://stack.com.tw/%e8%81%af%e7%b5%a1%e6%88%91%e5%80%91/#form";

// 上鎖區塊共用的「聯絡積木行銷」：開官網表單，順便記下是從哪一塊按的（公司帳號在 /leads 看）
export function ContactButton({ source, className = "", style }: { source: ContactSource; className?: string; style?: CSSProperties }) {
  function record() {
    const reportId = new URLSearchParams(window.location.search).get("report");
    if (!reportId) return;
    // 記錄失敗不能擋到他去聯絡
    fetch("/api/contact-click", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source, reportId }),
      keepalive: true,
    }).catch(() => {});
  }
  return (
    <a
      href={STACK_FORM_URL}
      target="_blank"
      rel="noopener"
      onClick={record}
      onAuxClick={(e) => e.button === 1 && record()}
      className={`btn-lime ${className}`}
      style={style}
    >
      聯絡積木行銷 ↗
    </a>
  );
}
