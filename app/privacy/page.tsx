import type { Metadata } from "next";
import Masthead from "@/components/marketing/Masthead";
import Section from "@/components/marketing/Section";
import SubpageHero from "@/components/marketing/SubpageHero";
import Footer from "@/components/marketing/Footer";
import { ORG } from "@/lib/site";

export const metadata: Metadata = {
  title: "隱私權說明",
  description: "積木 GEO 健檢會留下哪些資料、拿來做什麼、保存多久，以及怎麼查詢或要求刪除。",
  alternates: { canonical: "/privacy" },
};

// 只寫程式實際在做的事。改了登入、儲存、外部服務或裝了追蹤碼，這頁要一起改。
const DATA = [
  { name: "Google 名稱、信箱", use: "確認是你本人、記錄每天的免費次數、讓你找回自己的報告", from: "用 Google 登入時" },
  { name: "檢測的網址和報告", use: "產生報告，之後可以再打開", from: "開始檢測時" },
  { name: "按「聯絡積木行銷」的紀錄", use: "知道是誰、測哪個網站、從報告哪一區按的，用來了解需求", from: "按下按鈕時" },
  { name: "IP 位址", use: "限制次數，避免被程式大量使用。只暫存，不寫進資料庫", from: "使用檢測功能時" },
];

const RULES = [
  { name: "誰看得到", desc: "你自己，以及積木媒體行銷負責這個工具的人員。我們不會賣你的資料。" },
  { name: "會交給誰處理", desc: "檢測時，網址、品牌名、題目和網頁公開內容會送到 AI 與搜尋服務（例如 OpenRouter、Google、Bright Data）。你的姓名和信箱不會送過去。" },
  { name: "存在哪裡", desc: "存在我們租用的雲端主機 Railway，主機和上面的服務可能在台灣以外。" },
  { name: "保存多久", desc: "帳號、報告和按鈕紀錄會保存到工具停止服務，或你要求刪除為止。" },
  { name: "Cookie", desc: "只用在登入：登入過程用一個暫時的，登入後用一個記住你是誰，30 天到期。沒有廣告或流量追蹤。聯絡頁嵌入的 Google 地圖由 Google 提供，依 Google 的規則處理。" },
  { name: "不提供可以嗎", desc: "可以，但沒有登入就不能跑健檢，其他頁面照常看得到。" },
];

export default function PrivacyPage() {
  return (
    <div className="marketing">
      <Masthead />
      <SubpageHero
        k="PRIVACY"
        crumb="隱私權說明"
        eyebrow="隱私權說明 · PRIVACY"
        heading={<>你的資料，我們<mark className="lime-highlight">只用在這個工具</mark>。</>}
        lede={`這個工具由${ORG.name}經營。下面是我們會留下的資料、用途，以及怎麼要求刪除。`}
      />

      <Section k="01" eyebrow="DATA" title="我們會留下什麼">
        <dl className="mt-7">
          {DATA.map((d) => (
            <div key={d.name} className="grid gap-x-8 gap-y-1 border-t border-line py-5 md:grid-cols-[240px_1fr_150px]">
              <dt className="text-[16px] font-bold text-ink">{d.name}</dt>
              <dd className="text-[15.5px] text-ink2">{d.use}</dd>
              <dd className="text-[15px] text-ink2 md:text-right">{d.from}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section k="02" eyebrow="HOW" title="怎麼保存和使用">
        <dl className="mt-7">
          {RULES.map((r) => (
            <div key={r.name} className="grid gap-x-8 gap-y-1 border-t border-line py-5 md:grid-cols-[180px_1fr]">
              <dt className="text-[16px] font-bold text-ink">{r.name}</dt>
              <dd className="text-[15.5px] text-ink2">{r.desc}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section k="03" eyebrow="YOUR RIGHTS" title="想查詢、更正或刪除">
        <p className="mt-5 text-[16px] text-ink2">
          用你登入的信箱寄到 <a href={`mailto:${ORG.email}`}>{ORG.email}</a>，可以要求查詢、拿一份副本、更正、停止使用或刪除你的資料。
        </p>
        <p className="mt-4 text-[14px] text-ink2">更新日期：2026/12/16</p>
      </Section>
      <Footer />
    </div>
  );
}
