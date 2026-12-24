import type { Metadata } from "next";
import Masthead from "@/components/marketing/Masthead";
import Section from "@/components/marketing/Section";
import SubpageHero from "@/components/marketing/SubpageHero";
import Footer from "@/components/marketing/Footer";
import FaqAccordion from "@/components/marketing/FaqAccordion";
import FaqJsonLd from "@/components/seo/FaqJsonLd";

export const metadata: Metadata = {
  title: "費用",
  description: "健檢免費，諮詢也不收費。",
  alternates: { canonical: "/pricing" },
};

const PLANS = [
  {
    label: "01 CHECK",
    price: "免費",
    unit: "健檢工具",
    features: ["GEO 健檢：問四家 AI 推薦了誰、怎麼說你", "SEO 健檢：關鍵字排名與多頁深度健檢", "Google 帳號登入，GEO、SEO 每天各免費一次"],
  },
  {
    label: "02 CONSULT",
    price: "免費",
    unit: "預約諮詢",
    features: ["一起看報告裡的需處理項目", "討論該從哪一項開始改", "由積木媒體行銷的團隊接手"],
  },
];

const STEPS = [
  { title: "你先跑一次健檢", body: "看 AI 推薦了誰、為什麼不是你，或看 Google 排名和網站健檢結果。", meta: "GEO 約 4 分鐘，SEO 約 1 分鐘" },
  {
    title: "一起讀報告",
    body: "把報告裡的問題攤開來看，哪些改設定就能解決、哪些要補內容。",
    meta: "線上或台北辦公室",
  },
  {
    title: "排出先改哪一項",
    body: "依影響程度與施工成本排順序。你可以自己做、交給自己的工程師，或請我們報價執行。",
    meta: "不收費",
  },
];

const FAQS = [
  { q: "健檢真的不用錢嗎？", a: "不用。用 Google 帳號登入後，GEO、SEO 健檢每天各可以免費跑一次，報告大部分直接看得到，只有競爭對手分析和改善建議要聯絡我們。" },
  { q: "諮詢會不會被推銷？", a: "諮詢的目的是把報告讀完、排出先改哪一項。要不要交給我們執行，看完再決定。" },
  { q: "那你們怎麼收費？", a: "如果後續要我們代為執行 SEO / GEO 的優化工作，才會依專案報價。健檢與諮詢本身不收費。" },
  { q: "我自己有工程師，可以只拿報告嗎？", a: "可以。報告每一列都寫著量到的值與建議做法，直接貼給工程師就能動工。" },
];

export default function PricingPage() {
  return (
    <div className="marketing">
      <Masthead active="pricing" />

      <SubpageHero
        k="FEE"
        crumb="費用"
        eyebrow="費用 · PRICING"
        heading={
          <>
            健檢免費，<mark className="lime-highlight">諮詢也不收費。</mark>
          </>
        }
        lede="用 Google 帳號登入，GEO、SEO 健檢每天各免費一次。報告裡標成需處理的項目，如果你想找人一起看、一起排順序，可以預約一次諮詢；要不要繼續往下做，看完再決定。"
      />

      <Section k="01" eyebrow="TWO THINGS" title="你只需要這兩件事：健檢與預約諮詢">
        <div className="mt-[30px] grid grid-cols-1 gap-px border-y border-line bg-line sm:grid-cols-2">
          {PLANS.map((plan) => (
            <div key={plan.label} className="bg-paper px-[22px] pb-[26px] pt-6">
              <div className="k">{plan.label}</div>
              <p className="my-3.5 mb-1 text-[32px] font-bold leading-none tracking-[-0.04em]">{plan.price}</p>
              <p className="mono text-[11.5px] text-ink3">{plan.unit}</p>
              <div className="mt-[18px] border-t border-line2">
                {plan.features.map((f) => (
                  <p key={f} className="border-b border-line2 py-[9px] text-sm text-ink2">
                    {f}
                  </p>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-[26px] flex flex-wrap gap-3">
          <a
            className="btn-lime no-underline"
            href="https://stack.com.tw/%e8%81%af%e7%b5%a1%e6%88%91%e5%80%91/#form"
          >
            預約諮詢
          </a>
          <a className="btn-line no-underline" href="https://lin.ee/UhKq8H1">
            透過 Line 詢問
          </a>
        </div>
      </Section>

      <Section k="02" eyebrow="HOW IT GOES" title="諮詢流程">
        <ul className="mt-[30px] list">
          {STEPS.map((s) => (
            <li key={s.title} className="todo-row">
              <div>
                <h4>{s.title}</h4>
                <p>{s.body}</p>
              </div>
              <div className="st">{s.meta}</div>
            </li>
          ))}
        </ul>
        <p className="note">要動到程式的部分，報告可以直接貼給你自己的工程師處理，不一定要找我們。</p>
      </Section>

      <Section k="FAQ" eyebrow="FAQ" title="關於費用的常見問題" noBorder>
        <FaqJsonLd items={FAQS} />
        <FaqAccordion items={FAQS} />
      </Section>

      <Footer />
    </div>
  );
}
