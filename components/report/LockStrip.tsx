import type { ContactSource } from "@/lib/contact-sources";
import { ContactButton } from "./ContactButton";

// 私人帳號上鎖的一條：問題免費看，怎麼改來找我們（12-16）
export function LockStrip({ label, text, source }: { label: string; text: string; source: ContactSource }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-lime/60 bg-lime/[.08] px-4 py-3">
      <div className="flex items-center gap-3">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--goldInk)]">
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
        <div>
          <p className="text-[14px] font-semibold text-[var(--goldInk)]">{label}</p>
          <p className="text-[16px] font-bold text-ink">{text}</p>
        </div>
      </div>
      <ContactButton source={source} style={{ fontSize: 15, padding: "10px 18px" }} />
    </div>
  );
}
