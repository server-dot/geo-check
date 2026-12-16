// 私人帳號看到的競爭對手分析：只講裡面有什麼，導去官網聯絡表單（資料後端就沒送，見 lib/report-lock.ts）
export const STACK_FORM_URL = "https://stack.com.tw/%e8%81%af%e7%b5%a1%e6%88%91%e5%80%91/#form";
const ITEMS = ["市場定位圖", "價位與主打比較", "四家 AI 怎麼比較你們"];
// 背景示意點：不是真的資料，所以不放任何名字
const DOTS = [[16, 30], [27, 66], [38, 22], [64, 70], [74, 34], [86, 58]];

export function LockedRivals() {
  return (
    <div className="relative overflow-hidden rounded-[10px] border border-line bg-card">
      {DOTS.map(([x, y]) => (
        <span key={x} aria-hidden="true" className="absolute h-[18px] w-[18px] rounded-full bg-ink opacity-15 blur-[3px]" style={{ left: `${x}%`, top: `${y}%` }} />
      ))}
      <div className="relative mx-auto flex max-w-[520px] flex-col items-center px-6 py-16 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-ink text-paper">
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        </span>
        <p className="mt-5 text-[22px] font-bold text-ink">誰在跟你搶同一群客人？</p>
        <p className="mt-2 text-[16px] text-ink2">這一區由積木團隊幫你分析，聯絡我們就能看。</p>
        <ul className="mt-5 flex flex-wrap justify-center gap-2">
          {ITEMS.map((t) => (
            <li key={t} className="rounded-full border border-line bg-card px-3 py-1 text-[14px] font-semibold text-ink2">{t}</li>
          ))}
        </ul>
        <a href={STACK_FORM_URL} target="_blank" rel="noopener" className="btn-lime mt-7" style={{ fontSize: 17, padding: "14px 28px" }}>
          聯絡積木行銷 ↗
        </a>
      </div>
    </div>
  );
}
