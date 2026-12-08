import Link from "next/link";
import { SITE_TAGLINE } from "@/lib/site";
import AccountMenu from "./AccountMenu";

// 五個行銷頁共用的 sticky 導覽列。首頁（active 不給）不顯示「開始檢測」按鈕、
// 也不 bold 任何導覽項——因為首頁本身就是那個動作的入口，不需要再引導一次。
// 子頁才需要 active 標記目前在哪一頁、以及一顆連回首頁的 CTA。
const NAV_ITEMS = [
  { key: "geo", href: "/geo", label: "GEO 知識" },
  { key: "scoring", href: "/scoring", label: "判斷標準" },
  { key: "pricing", href: "/pricing", label: "費用" },
  { key: "about", href: "/about", label: "關於我們" },
  { key: "contact", href: "/contact", label: "聯絡我們" },
] as const;

export default function Masthead({ active }: { active?: "geo" | "scoring" | "pricing" | "about" | "contact" }) {
  return (
    <div className="sticky top-0 z-20 border-b border-line bg-[rgba(246,245,239,.95)]">
      {/* 手機：logo 一列、導覽自己一列可以橫向捲；桌機：同一列 68px 高。 */}
      <div className="mx-auto flex max-w-[1120px] flex-wrap items-center gap-x-6 px-5 md:h-[68px] md:flex-nowrap md:px-10">
        <Link href="/" className="mark order-1 py-3 md:py-0">
          {/* 12-08 小積木：換積木行銷橫式 logo（官網 積木LOGO.png） */}
          {/* eslint-disable-next-line @next/next/no-img-element -- 固定素材、非使用者上傳圖片，不需要 next/image 的最佳化/尺寸協商 */}
          <img src="/stack-logo-horizontal.png" alt="積木行銷" className="h-[30px] w-[120px] shrink-0 object-contain" />
          <b>GEO 健檢</b>
          <em className="hidden sm:inline">{SITE_TAGLINE}</em>
        </Link>
        <div className="nav-scroll order-3 -mx-5 flex w-[calc(100%+2.5rem)] items-center gap-5 overflow-x-auto whitespace-nowrap border-t border-line px-5 py-2.5 text-sm md:mx-0 md:ml-auto md:w-auto md:gap-6 md:overflow-visible md:order-2 md:border-0 md:p-0">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className={active === item.key ? "nav-link is-active" : "nav-link"}
            >
              {item.label}
            </Link>
          ))}
          {active && (
            <Link href="/" className="btn-lime">
              開始檢測
            </Link>
          )}
        </div>
        {/* 手機：跟 logo 同一列靠右；桌機：導覽最右邊 */}
        <div className="order-2 ml-auto md:order-3 md:ml-0">
          <AccountMenu />
        </div>
      </div>
    </div>
  );
}
