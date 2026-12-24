import type { ReactNode } from "react";
import { brandMatcher, splitByBrand } from "@/lib/brand-forms";
import type { Trend, TrendPoint } from "@/lib/geo-trend";
import { computeClientReport, pct, plainText, share, shortEngineName, type ClientReportPlan, type Part } from "@/lib/geo-client-report";
import { pageName } from "./DiagnosisCards";
import { knowsBrand, type BrandCheckLike } from "@/lib/geo-known-brand";
import { selfShortName } from "@/lib/geo-self-name";
import type { SourceType } from "@/lib/geo-source-type";
import type { RecommendCandidates, RecommendVisibility } from "@/lib/geo-recommend-visibility";
import type { WcagReport } from "@/lib/wcag-types";
import { ARTICLES, AWARD, CASES, CLIENTS, MODULES } from "@/lib/stack-company";

// 客戶報告的投影片（1280×720 一張）。一張只講一件事，標題直接寫結論和數字。
// 百分比旁邊一定要有「幾則裡幾則」；整份給客戶看，用中性說法：不打 ✗、不寫「沒提到你」，數字照實放（12-23）。

export interface SlideInput {
  trend?: Trend | null;
  rv: RecommendVisibility;
  plan: ClientReportPlan;
  origin: string;
  brand: string;
  logos: Record<string, string>;
  candidates: Pick<RecommendCandidates, "forum"> | null;
  engine: {
    results: { label: string; status: string }[];
    llmsTxt?: { exists: boolean | null } | null;
    visibility?: { textLength: number } | null;
    brandVisibility: BrandCheckLike[];
  };
  wcag?: WcagReport | null;
}
export interface Slide { id: string; part: string; title: string; node: ReactNode }

const KIND: Record<SourceType, { label: string; note: string }> = {
  self: { label: "你的官網", note: "" },
  competitor: { label: "同業官網", note: "其他公司自己的網站" },
  shop: { label: "平台", note: "電商、接案、徵才網站" },
  media: { label: "媒體與部落格", note: "新聞、專欄、個人網站" },
  social: { label: "社群論壇", note: "臉書、Threads、影音" },
  other: { label: "其他", note: "無法分類" },
};

function Frame({ eyebrow, title, note, children }: { eyebrow: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="relative flex h-[720px] w-[1280px] flex-col bg-[#fbfaf6] px-[72px] pt-[52px] pb-[40px] text-ink">
      <span className="absolute top-[44px] right-[60px] flex items-center gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- 固定素材 */}
        <img src="/stack-mark.png" alt="" className="h-[26px] w-auto" />
        <span className="text-[19px] font-bold text-ink">積木行銷</span>
      </span>
      <p className="text-[18px] font-bold text-goldInk">{eyebrow}</p>
      <h3 className="mt-1.5 max-w-[960px] text-[35px] leading-[1.25] font-bold">{title}</h3>
      {note && <p className="mt-1.5 text-[17px] text-ink3">{note}</p>}
      <div className="mt-5 flex min-h-0 flex-1 flex-col justify-center">{children}</div>
    </div>
  );
}

const Bar = ({ children }: { children: ReactNode }) => <p className="mt-5 rounded-lg border-l-[6px] border-lime bg-[var(--limeTint)] px-6 py-4 text-[20px] font-bold">{children}</p>;

function Table({ head, rows, accent, size = 18, widths, pad = "py-3" }: { head: ReactNode[]; rows: ReactNode[][]; accent?: number; size?: number; widths?: string[]; pad?: string }) {
  return (
    <table className="w-full border-collapse overflow-hidden rounded-lg text-left" style={{ fontSize: size }}>
      {widths && <colgroup>{widths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>}
      <thead>
        <tr className="bg-ink text-white">
          {head.map((h, i) => <th key={i} className={`px-4 ${pad} font-bold ${i === accent ? "bg-lime text-ink" : ""}`}>{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-line bg-card">
            {r.map((c, j) => <td key={j} className={`px-4 ${pad} align-middle leading-snug ${j === 0 ? "font-bold" : ""} ${j === accent ? "bg-[var(--limeTint)] font-bold" : ""}`}>{c}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Card = ({ children, strong }: { children: ReactNode; strong?: boolean }) => <div className={`flex-1 rounded-2xl border-2 bg-card p-6 ${strong ? "border-lime" : "border-line"}`}>{children}</div>;

const Big = ({ label, value, note, strong }: { label: string; value: string; note: ReactNode; strong?: boolean }) => (
  <Card strong={strong}>
    <p className="text-[19px] font-bold text-ink2">{label}</p>
    <p className="mt-3 text-[50px] leading-none font-bold tabular-nums">{value}</p>
    <p className="mt-4 text-[17px] leading-relaxed text-ink3">{note}</p>
  </Card>
);

function Bars({ rows }: { rows: { label: string; note: string; value: number; text: string; low?: boolean }[] }) {
  const max = Math.max(0.0001, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-[14px]">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[250px_1fr_110px] items-center gap-5">
          <div>
            <p className="text-[19px] leading-tight font-bold">{r.label}</p>
            <p className="text-[15px] text-ink3">{r.note}</p>
          </div>
          <div className="h-[24px] rounded bg-inset"><div className={`h-full rounded ${r.low ? "bg-lime" : "bg-ink3"}`} style={{ width: `${(r.value / max) * 100}%` }} /></div>
          <p className="text-[21px] font-bold tabular-nums">{r.text}</p>
        </li>
      ))}
    </ul>
  );
}

const of = (p: Part) => `${p.of} 則裡 ${p.n} 則`;
const frac = (n: number, d: number) => <span className="whitespace-nowrap tabular-nums">{n}/{d}</span>;
const chunk = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
// 為什麼選這幾家。使用率：公平會「生成式 AI 工具消費行為」調查（2026 年 5 月調查、10 月公布，過去 6 個月用過，可複選）
// AI 摘要：TWNIC 2026 年台灣網路報告（AI 使用者讀過搜尋結果 AI 摘要 73.07%）。Perplexity 在台灣用的人少，理由是來源多，別寫成很多人用
// 引用特色：本機存檔 192 則回答（12-23 算，同一則裡重複的網站只算一次）：Perplexity 12.3 個（92 則）、Gemini 6.3（19）、AI 摘要 5.7（49）、
// ChatGPT 網頁版 5.1（19）、AI 模式 3.6（13，只有一個品牌）；有引用社群論壇的回答：AI 摘要 37%、Perplexity 18%、AI 模式 15%、另外兩家 0%。
// 樣本多了要重算；不要寫「附上來源」這種每家都有的
const WHY: Record<string, [string, string]> = {
  ChatGPT: ["最多人用", "87.9% 的 AI 使用者半年內用過"],
  Gemini: ["第二多人用", "67.8% 的 AI 使用者半年內用過"],
  "Google AI 摘要": ["搜尋 Google 就會看到", "73% 的 AI 使用者讀過搜尋結果的 AI 摘要"],
  "Google AI 模式": ["引用來源和 AI 摘要不同", "兩者引用的網頁只有 13.7% 相同"],
  Perplexity: ["引用來源最多", "每則回答平均引用 12 個網站，五家最多"],
};
// 標題講「較常提到什麼、較少提到什麼」，不寫「幾則沒提到你」：客戶會拿給主管看，太負面很尷尬（12-23）
const contrast = (xs: { name: string; mention: Part }[], fallback: string) => {
  const by = [...xs].sort((a, b) => share(b.mention) - share(a.mention) || b.mention.of - a.mention.of);
  const lows = by.filter((x) => share(x.mention) === share(by[by.length - 1].mention));
  return by.length > 1 && share(by[0].mention) > share(lows[0].mention) ? `較常提到「${by[0].name}」，較少提到「${lows[0].name}」` : fallback;
};
const range = (v: { low: number; high: number }) => `${v.low.toLocaleString()}～${v.high.toLocaleString()}`;
const NUM = ["零", "一", "兩", "三", "四", "五", "六", "七", "八"];

// 每月變化：最多放四個月（第一次＋最近三次），還沒到的月份留空
function monthCols(points: TrendPoint[]) {
  const shown = points.length > 4 ? [points[0], ...points.slice(-3)] : points;
  const months = shown.map((p) => p.month);
  while (months.length < 4) {
    const [y, m] = months[months.length - 1].split("-").map(Number);
    months.push(m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`);
  }
  return { shown, months };
}

// 同業每月提及率：跟客戶自己放同一張表
function RivalTrend({ points, me }: { points: TrendPoint[]; me: string }) {
  const { shown, months } = monthCols(points);
  const names = shown[shown.length - 1].rivals.map((r) => r.name);
  const at = (p: TrendPoint | undefined, n: string | null) => (n === null ? p?.mention : p?.rivals.find((r) => r.name === n)?.mention);
  return (
    <Table size={20} pad="h-[74px] py-0" accent={shown.length} widths={["28%", "13%", "13%", "13%", "13%", "20%"]} head={["品牌", ...months.map((m) => m.replace("-", "/")), "和上次比"]}
      rows={[null, ...names].map((n) => {
        const a = at(shown[shown.length - 2], n), b = at(shown[shown.length - 1], n);
        const d = a?.of && b?.of ? Math.round((share(b) - share(a)) * 1000) / 10 : null;
        return [
          <span key="n">{n ?? me}{n === null && <b className="ml-2 rounded-full bg-lime px-2.5 py-0.5 text-[15px]">你</b>}</span>,
          ...months.map((_, i) => { const x = at(shown[i], n); return x ? <span key={i} className="tabular-nums">{pct(x.n, x.of)}</span> : <span key={i} className="text-ink3">—</span>; }),
          <span key="d" className="whitespace-nowrap tabular-nums">{d === null ? "—" : d === 0 ? "持平" : `${d > 0 ? "▲" : "▼"} ${Math.abs(d)} 個百分點`}</span>,
        ];
      })} />
  );
}

function TrendTable({ points }: { points: TrendPoint[] }) {
  const { shown, months } = monthCols(points);
  const last = shown[shown.length - 1], prev = shown[shown.length - 2];
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const rate = (get: (p: TrendPoint) => Part | null) => ({
    val: (p: TrendPoint) => { const x = get(p); return x && x.of ? r1(share(x) * 100) : null; },
    show: (p: TrendPoint) => { const x = get(p); return x ? pct(x.n, x.of) : "—"; },
    diff: (d: number) => `${d > 0 ? "▲" : "▼"} ${Math.abs(d)} 個百分點`,
  });
  const rows = [
    { name: "提及率", ...rate((p) => p.mention) },
    { name: "聲量佔比", ...rate((p) => p.voice) },
    { name: "平均順位", val: (p: TrendPoint) => (p.pos === null ? null : -p.pos), show: (p: TrendPoint) => (p.pos === null ? "—" : `第 ${p.pos}`), diff: (d: number) => (d > 0 ? `▲ 前進 ${d}` : `▼ 後退 ${-d}`) },
    { name: "好評占比", ...rate((p) => p.praise) },
    { name: "官網引用率", ...rate((p) => p.cite) },
  ];
  const line = (val: (p: TrendPoint) => number | null) => {
    const xs = shown.map((p, i) => ({ i, v: val(p) })).filter((x): x is { i: number; v: number } => x.v !== null);
    if (xs.length < 2) return <span className="text-ink3">—</span>;
    const lo = Math.min(...xs.map((x) => x.v)), hi = Math.max(...xs.map((x) => x.v));
    const at = xs.map((x) => [10 + (x.i / 3) * 160, hi === lo ? 22 : 36 - ((x.v - lo) / (hi - lo)) * 28]);
    return (
      <svg viewBox="0 0 180 44" width="180" height="44" className="text-goldInk" aria-hidden="true">
        <polyline points={at.map((p) => p.join(",")).join(" ")} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        {at.map(([x, y]) => <circle key={x} cx={x} cy={y} r="5" fill="currentColor" />)}
      </svg>
    );
  };
  return (
    <Table size={19} pad="h-[66px] py-0" accent={shown.length} widths={["15%", "12%", "12%", "12%", "12%", "19%", "18%"]}
      head={["指標", ...months.map((m) => m.replace("-", "/")), "和上次比", "趨勢"]}
      rows={rows.map((r) => {
        const a = prev && r.val(prev), b = r.val(last);
        const d = a == null || b == null ? null : r1(b - a);
        return [r.name, ...months.map((_, i) => (shown[i] ? <span key={i} className="whitespace-nowrap tabular-nums">{r.show(shown[i])}</span> : <span key={i} className="text-ink3">—</span>)), <span key="d" className="whitespace-nowrap tabular-nums">{d === null ? "—" : d === 0 ? "持平" : r.diff(d)}</span>, <span key="l" className="block">{line(r.val)}</span>];
      })} />
  );
}

export function buildSlides(input: SlideInput): Slide[] {
  const { rv, plan, origin, brand, logos, candidates, engine, wcag, trend } = input;
  const d = computeClientReport(rv, plan, origin);
  const me = selfShortName(brand);
  const total = d.answers.length;
  const nEng = d.engines.length;
  const engNames = d.engines.map((e) => e.engine).join("、");
  const asked = rv.questions.map((q, i) => ({ question: q.question, i, about: !!q.aboutBrand })).filter((q) => !q.about);
  const nq = asked.length;
  const date = new Date(rv.askedAt).toLocaleDateString("zh-TW");
  const out: Slide[] = [];
  const add = (part: string, id: string, eyebrow: string, title: string, children: ReactNode, note?: ReactNode) =>
    out.push({ id, part, title, node: <Frame eyebrow={eyebrow} title={title} note={note}>{children}</Frame> });
  const isMe = (n: string) => n === brand || n.startsWith(me);

  // ── 封面 ──
  out.push({
    id: "cover", part: "封面", title: "封面",
    node: (
      <div className="relative flex h-[720px] w-[1280px] flex-col justify-between bg-ink px-[88px] py-[72px] text-white">
        <span className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- 固定素材 */}
          <img src="/stack-mark.png" alt="" className="h-[40px] w-auto" />
          <span className="text-[27px] font-bold">積木行銷</span>
        </span>
        <div>
          <p className="text-[26px] font-bold text-lime">GEO 健檢報告</p>
          <p className="mt-4 text-[66px] leading-tight font-bold">{brand}</p>
          <p className="mt-4 text-[27px] text-[#d5dae4]">AI 搜尋能見度檢測與改善建議</p>
        </div>
        <p className="text-[19px] text-[#a7b1c2]">{date} 檢測・{nq} 個問題・{total} 則 AI 回答</p>
      </div>
    ),
  });

  // ── 01 關於積木 ──
  const A = "01 關於積木";
  add(A, "who", "01｜關於積木", "積木行銷｜台北的 SEO 與 GEO 團隊", (
    <div className="flex h-[400px] gap-6 pt-4">
      {[
        ["照成效收費", ["前半年固定費用", "後半年看達標率收費", "達標率不到兩成，當月不收"]],
        ["自己開發檢測工具", [`向${NUM[nEng] ?? nEng}家 AI 提問`, "記錄推薦名單和引用來源", "保留每則回答原文"]],
        ["內容、技術、外部資源", ["寫 AI 好引用的內容", "Schema 等技術設定", "200 多個外部網站資源"]],
      ].map(([t, xs], i) => (
        <div key={i} className="flex-1 rounded-2xl border-2 border-lime bg-card px-7 py-8 text-center">
          <span className="mx-auto flex h-[60px] w-[60px] items-center justify-center rounded-full bg-lime text-[27px] font-bold">{i + 1}</span>
          <p className="mt-5 text-[25px] font-bold">{t}</p>
          <div className="mx-auto my-5 h-px w-16 bg-line" />
          {(xs as string[]).map((x) => <p key={x} className="mt-2 text-[19px] text-ink2">{x}</p>)}
        </div>
      ))}
    </div>
  ));
  const clients = CLIENTS.filter((c) => !isMe(c.name)).slice(0, 30);
  add(A, "clients", "01｜關於積木", "我們的客戶", (
    <div className="grid grid-cols-6 gap-3">
      {clients.map((c) => (
        <div key={c.name} className="flex h-[88px] items-center justify-center rounded-lg border border-line bg-white px-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- data: 網址 */}
          {logos[c.name] ? <img src={logos[c.name]} alt={c.name} className="max-h-[70px] max-w-[150px] object-contain" /> : <span className="text-center text-[16px] font-bold">{c.name}</span>}
        </div>
      ))}
    </div>
  ));
  add(A, "cases", "01｜關於積木", "客戶網站的 Google 搜尋成效", (
    <Table size={20} pad="py-3.5" head={["網站", "點擊", "曝光", "平均點擊率", "平均排名"]} accent={1} rows={CASES.filter((c) => !isMe(c.name)).map((c) => [c.name, `${c.clicks}次`, `${c.views}次`, c.ctr, c.pos])} />
  ), <>數字來自積木官網的<a href={encodeURI("https://stack.com.tw/成功案例/")} target="_blank" rel="noopener noreferrer">成功案例頁</a></>);
  add(A, "articles", "01｜關於積木", "AI 搜尋專欄文章", (
    <div className="grid grid-cols-3 gap-x-6 gap-y-4">
      {ARTICLES.map((a) => (
        <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }} className="overflow-hidden rounded-xl border border-line bg-card">
          {/* eslint-disable-next-line @next/next/no-img-element -- data: 網址 */}
          {logos[a.url] ? <img src={logos[a.url]} alt="" className="h-[158px] w-full object-cover" /> : <span className="block h-[158px] bg-inset" />}
          <span className="flex h-[70px] items-center justify-between gap-3 px-4 text-[17px] leading-snug font-bold"><span className="line-clamp-2">{a.title}</span><span aria-hidden="true" className="text-goldInk">↗</span></span>
        </a>
      ))}
    </div>
  ), "積木官網 AI SEO 專欄，點圖開啟文章");

  add(A, "award", "01｜關於積木", "2026 LINE Biz-Solutions Awards 入圍", (
    <a href={AWARD.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }} className="flex items-center gap-9 rounded-2xl border-2 border-line bg-card p-7">
      {/* eslint-disable-next-line @next/next/no-img-element -- data: 網址 */}
      {logos[AWARD.url] ? <img src={logos[AWARD.url]} alt="" className="w-[640px] rounded-lg" /> : <span className="h-[306px] w-[640px] rounded-lg bg-inset" />}
      <span>
        <b className="block text-[19px] text-goldInk">最佳 ESG 貢獻獎</b>
        <b className="mt-2 block text-[30px] leading-snug">{AWARD.name}</b>
        <span className="mt-5 block text-[19px] leading-relaxed text-ink2">{AWARD.what}</span>
        <span className="mt-6 block text-[17px] font-bold text-goldInk">查看介紹 ↗</span>
      </span>
    </a>
  ));

  // ── 02 AI 搜尋 ──
  const B = "02 AI 搜尋";
  add(B, "shift", "02｜AI 搜尋", "Google 搜尋與 AI 搜尋的差別", (
    <Table size={20} pad="py-[17px]" widths={["18%", "38%", "44%"]} accent={2} head={["", "Google 搜尋（SEO）", "問 AI（GEO）"]} rows={[
      ["使用方式", "從搜尋結果點進網站比較", "提問後直接看到推薦名單"],
      ["品牌的目標", "提高排名", "列入推薦名單"],
      ["衡量指標", "排名、點擊", "提及率、官網引用率"],
      ["決策過程", "搜尋、點擊、比較、購買", "提問、看推薦、查證、購買"],
      ["內容寫法", "整頁對應關鍵字", "一段回答一個問題"],
    ]} />
  ));
  // 只寫 OpenAI 自己公布的；「抓 Google 結果」是媒體報導、OpenAI 沒證實，不寫
  add(B, "chatgpt", "02｜AI 搜尋", "ChatGPT 搜尋的資料來源", (
    <Table size={20} pad="py-[24px]" widths={["22%", "40%", "38%"]} accent={2} head={["來源", "OpenAI 的說明", "網站可以做的事"]} rows={[
      ["搜尋服務商", "ChatGPT 會使用其他公司的搜尋服務", "維持搜尋引擎的收錄和排名"],
      ["OpenAI 的爬蟲", "OAI-SearchBot 讀取網站，用在 ChatGPT 的搜尋結果", "robots.txt 允許 OAI-SearchBot"],
      ["合作媒體", "美聯社、路透社、Axel Springer 等直接提供內容", "增加媒體報導"],
    ]} />
  ), "資料來源：OpenAI「Introducing ChatGPT search」、爬蟲說明文件");
  add(B, "where", "02｜AI 搜尋", `選擇這${NUM[nEng] ?? nEng}家 AI 的原因`, (
    <Table size={nEng > 4 ? 19 : 20} pad={nEng > 4 ? "py-[17px]" : "py-[24px]"} widths={["22%", "34%", "44%"]} accent={1} head={["AI", "選擇原因", "數據"]} rows={Object.entries(WHY).filter(([k]) => d.engines.some((e) => e.engine === k)).map(([k, [why, data]]) => [k, why, data])} />
  ), "使用率：公平會 2026、TWNIC 2026；AI 模式：Ahrefs 2025 美國資料；引用網站數：積木檢測 192 則回答");
  add(B, "why-tool", "02｜AI 搜尋", "自行開發檢測工具的原因", (
    <Table size={20} pad="py-[21px]" widths={["28%", "34%", "38%"]} accent={2} head={["搜尋習慣的改變", "品牌遇到的問題", "積木 GEO 健檢的做法"]} rows={[
      ["直接向 AI 提問", "後台看不到 AI 的回答", `向 ${engNames} 提問並記錄`],
      ["AI 回答附上來源", "不知道 AI 引用了哪些網站", "列出每則回答的引用來源"],
      ["AI 一次推薦多個品牌", "不知道和同業的差距", "同一組題目比較各家提及率"],
      ["同一個需求有多種問法", "只查一個關鍵字，看不到其他問法的結果", "依不同族群設計題目"],
    ]} />
  ));
  add(B, "tools", "02｜AI 搜尋", "現有工具與積木 GEO 健檢的差別", (
    <div className="grid h-[430px] grid-cols-2 gap-5">
      {[
        ["GA4", "網站流量和來源", "沒有 AI 回答的內容"],
        ["Google Search Console", "Google 搜尋和 AI 摘要的曝光、點擊", "沒有 ChatGPT、Perplexity 的資料"],
        ["SEO 工具", "關鍵字排名、外部連結", "沒有 AI 推薦品牌的理由"],
        ["積木 GEO 健檢", "AI 的推薦名單、品牌描述、引用頁面", "列出建議修改的頁面"],
      ].map(([t, x, y], i) => (
        <div key={t} className={`rounded-2xl border-2 p-7 ${i === 3 ? "border-lime bg-[var(--limeTint)]" : "border-line bg-card"}`}>
          <p className="text-[27px] font-bold">{t}</p>
          <p className="mt-3 text-[20px] text-ink2">{x}</p>
          <p className="mt-4 text-[19px] font-bold">{y}</p>
        </div>
      ))}
    </div>
  ));

  // ── 03 檢測方式 ──
  const C = "03 檢測方式";
  const sent = rv.sentiment?.themes ?? [];
  const pos = sent.filter((t) => t.polarity === "positive").length;
  // 01～03、06 是公版，每個客戶都一樣；檢測結果一律放 04、05（12-23 小積木）
  add(C, "five", "03｜檢測方式", "五項檢測指標", (
    <Table size={20} pad="py-[19px]" widths={["18%", "40%", "42%"]} head={["指標", "說明", "計算方式"]} rows={[
      ["提及率", "提到品牌的回答比例", "提到品牌的回答數 ÷ 全部回答數"],
      ["聲量佔比", "佔所有品牌提及次數的比例", "品牌被提到的次數 ÷ 所有品牌被提到的次數"],
      ["平均順位", "品牌在回答裡出現的順序", "有提到品牌的回答，順位取平均"],
      ["評價", "AI 對品牌的評語", "分別統計好評和可以補充說明的點數"],
      ["官網引用率", "附上官網連結的回答比例", "引用官網的回答數 ÷ 全部回答數"],
    ]} />
  ));
  add(C, "score-text", "03｜檢測方式", "三種檢測方式的比較", (
    <Table size={20} pad="py-[21px]" widths={["16%", "26%", "26%", "32%"]} accent={3} head={["", "自行向 AI 提問", "只有分數的工具", "積木 GEO 健檢"]} rows={[
      ["檢測範圍", "一次一題、一家 AI", "多題合併成一個分數", `${nEng} 家 AI、整組題目`],
      ["保留的資料", "單次對話", "分數", "完整回答、時間、來源"],
      ["分析內容", "逐則閱讀", "需要另外找原文", "推薦名單、推薦理由、引用頁面"],
      ["後續動作", "自行判斷", "知道哪項分數低", "列出建議修改的頁面"],
    ]} />
  ));
  add(C, "usage", "03｜檢測方式", "報告使用方式", (
    <div className="flex h-[380px] gap-6">
      {[
        ["線上報告", "點開題目，閱讀 AI 的完整回答", "查看單一題目的細節"],
        ["下載檔案", "投影片可存成 PDF，進度表可下載 Excel", "會議、月報"],
        ["交給 AI 整理", "複製文字版報告，貼到 ChatGPT 或 Claude 提問", "快速整理重點"],
      ].map(([t, how, fit], i) => (
        <div key={t} className="flex-1 overflow-hidden rounded-2xl border-2 border-line bg-card">
          <p className="bg-lime px-5 py-4 text-center text-[21px] font-bold">{i + 1}　{t}</p>
          <div className="px-7 py-8 text-center">
            <p className="text-[17px] font-bold text-goldInk">使用方式</p><p className="mt-1.5 text-[20px] leading-relaxed">{how}</p>
            <p className="mt-7 text-[17px] font-bold text-goldInk">適合情境</p><p className="mt-1.5 text-[20px]">{fit}</p>
          </div>
        </div>
      ))}
    </div>
  ));
  add(C, "ask-ai", "03｜檢測方式", "用 AI 整理報告的提問範例", (
    <Table size={20} pad="py-[22px]" widths={["18%", "50%", "32%"]} head={["項目", "提問範例", "整理結果"]} rows={[
      ["提及狀況", "「哪些回答有提到我們？同時還提到誰？」", "題目和同業清單"],
      ["品牌評價", "「AI 講我們的時候，有哪些評價？」", "好評和可以補充說明的內容"],
      ["引用來源", "「回答這些問題時，最常引用哪些網站？」", "可以爭取曝光的外部網站"],
      ["優先順序", "「哪些題目最適合先加強？」", "優先處理的題目"],
    ]} />
  ));

  add(C, "ai-link", "03｜檢測方式", "AI 助理連接", (
    <div className="flex h-[400px] items-stretch gap-6">
      <div className="flex w-[400px] flex-col justify-center gap-4">
        {[["1", "取得專屬網址", "由積木行銷提供"], ["2", "加進 Claude 或 ChatGPT", "在連接器設定貼上網址"], ["3", "直接提問", "AI 讀取檢測結果後回答"]].map(([n, t, s]) => (
          <div key={n} className="flex items-center gap-4 rounded-2xl border-2 border-line bg-card px-6 py-5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lime text-[20px] font-bold">{n}</span>
            <div><p className="text-[21px] font-bold">{t}</p><p className="mt-0.5 text-[17px] text-ink2">{s}</p></div>
          </div>
        ))}
      </div>
      <div className="flex flex-1 flex-col rounded-2xl border-2 border-line bg-card p-7">
        <p className="text-[17px] font-bold text-goldInk">可以查詢的內容</p>
        <div className="mt-3 flex flex-1 flex-col justify-between">
          {[["檢測總覽", "「這次檢測，各家 AI 的提及率是多少？」"], ["題目", "「哪些題目沒有提到我們？」"], ["回答原文", "「第 3 題 ChatGPT 是怎麼回答的？」"], ["引用來源", "「AI 最常引用哪些網站？」"], ["前後比較", "「這個月和上個月差在哪？」"]].map(([t, q]) => (
            <div key={t} className="flex items-center gap-4"><span className="w-[110px] shrink-0 text-[19px] font-bold">{t}</span><span className="flex-1 rounded-xl bg-inset px-5 py-3 text-[19px]">{q}</span></div>
          ))}
        </div>
      </div>
    </div>
  ), "連接後只能讀取檢測結果；前後比較需要兩次以上的檢測");

  // ── 04 客戶本體 ──
  const D = `04 ${me}`;
  const eb = (t: string) => `04｜${me}・${t}`;
  const r0 = d.rivals[0];
  if (plan.selfSays.length) {
    const say = plan.selfSays[0];
    const said = d.answers.find((a) => a.i === say.a);
    const Col = ({ t, xs, self }: { t: string; xs: { label: string }[]; self?: boolean }) => (
      <div className={`flex-1 rounded-2xl border-2 bg-card p-6 ${self ? "border-lime" : "border-line"}`}>
        <p className="text-[21px] font-bold">{t}</p>
        {xs.map((s) => <p key={s.label} className={`mt-3 rounded-md px-4 py-2.5 text-[19px] font-medium ${self ? "bg-[var(--limeTint)]" : "bg-inset"}`}>{s.label}</p>)}
      </div>
    );
    add(D, "image", eb("品牌形象"), plan.summary || `AI 對${me}的描述`, (
      <>
        <div className="flex gap-6">
          <Col self t={`AI 對${me}的描述`} xs={plan.selfSays} />
          {r0 && plan.rivalSays.length > 0 && <Col t={`AI 對${r0.name}的描述`} xs={plan.rivalSays} />}
        </div>
        <div className="mt-5 rounded-xl bg-ink px-6 py-4 text-white">
          <p className="text-[19px] font-bold">「{say.quote}」</p>
          <p className="mt-1 text-[16px] text-[#a7b1c2]">{said?.engine}｜{said && rv.questions[said.q].question}</p>
        </div>
      </>
    ), `請${me}確認內容是否符合現況`);
  }
  const ex = plan.rows[0];
  add(D, "how", eb("檢測方法"), "題目設計方式", (
    <>
      <div className="flex items-stretch gap-3">
        {[
          ["擬定題目", `依${me}官網的服務內容，例如「${asked[0].question}」`],
          ["整理關鍵字和族群", `例如「${ex.keyword}」、${plan.personas[ex.persona].name}`],
          ["向 AI 提問", engNames],
        ].map(([t, x], i) => (
          <div key={t} className="contents">
            {i > 0 && <span className="self-center text-[30px] font-bold text-goldInk">→</span>}
            <div className="flex-1 rounded-2xl border-2 border-line bg-card p-6">
              <span className="flex h-[42px] w-[42px] items-center justify-center rounded-full bg-lime text-[20px] font-bold">{i + 1}</span>
              <p className="mt-4 text-[21px] font-bold">{t}</p>
              <p className="mt-2 text-[17px] leading-relaxed text-ink2">{x}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-5 flex gap-5">
        {[[`${nq} 個問題`, `涵蓋 ${d.topics.length} 個主題`], [`${d.keywords.length} 個關鍵字`, `來自 ${d.personas.length} 種提問族群`], [`${total} 則回答`, `${nEng} 家 AI`]].map(([v, x]) => (
          <div key={v} className="flex-1 rounded-2xl bg-[var(--limeTint)] p-6"><p className="text-[37px] font-bold">{v}</p><p className="mt-1 text-[17px] text-ink2">{x}</p></div>
        ))}
      </div>
    </>
  ));
  add(D, "personas", eb("目標族群"), `${NUM[d.personas.length] ?? d.personas.length}種提問族群`, (
    <>
      <Table size={19} pad="py-[13px]" widths={["26%", "50%", "24%"]} accent={2} head={["族群", "關注重點", `提到${me}`]} rows={d.personas.map((p) => [
        <span key="n" className="flex items-center gap-3">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.8" className="shrink-0 text-goldInk" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.500 3.500-7 8-7s8 2.500 8 7" strokeLinecap="round" /></svg>
          {p.name}
        </span>, p.cares, frac(p.mention.n, p.mention.of)])} />
      <Bar>{(() => {
        const by = [...d.personas].sort((a, b) => share(b.mention) - share(a.mention) || b.mention.of - a.mention.of);
        const hi = by[0], lo = by[by.length - 1];
        return share(hi.mention) === share(lo.mention) ? "各族群的提及率接近" : `「${hi.name}」的題目較常提到${me}，「${lo.name}」的題目較少`;
      })()}</Bar>
    </>
  ), "依這次的題目推估，非問卷調查");
  const kwRows = [...d.keywords].sort((a, b) => a.persona - b.persona).slice(0, 24);
  add(D, "keywords", eb("關鍵字能見度"), `${d.keywords.length} 個關鍵字的提及狀況`, (
    <div className="grid grid-cols-2 items-start gap-6">
      {chunk(kwRows, Math.max(8, Math.ceil(kwRows.length / 2))).map((rows, i) => (
        <Table key={i} size={17} pad="py-[10px]" accent={2} head={["族群", "關鍵字", "提及"]} rows={rows.map((k, j) => [
          j && rows[j - 1].persona === k.persona ? "" : plan.personas[k.persona].name, k.keyword, frac(k.mention.n, k.mention.of),
        ])} />
      ))}
    </div>
  ), "2/8 表示 8 則回答中有 2 則提到");
  const vols = d.keywords.flatMap((k) => (k.volume ? [{ ...k, volume: k.volume }] : [])).sort((a, b) => b.volume.low - a.volume.low || share(a.mention) - share(b.mention));
  if (plan.volumes && vols.length) {
    add(D, "volume", eb("Google 搜尋量"), `${vols.length} 個關鍵字的每月搜尋量`, (
      <Table size={17} pad="py-[7px]" widths={["28%", "28%", "24%", "20%"]} accent={2} head={["關鍵字", "查詢用詞", "每月搜尋量", `AI 提到${me}`]} rows={vols.slice(0, 12).map((k) => [k.keyword, k.volume.term === k.keyword ? "同左" : k.volume.term, range(k.volume), frac(k.mention.n, k.mention.of)])} />
    ), `Google 關鍵字規劃工具，台灣，${plan.volumes.period}每月平均；關鍵字查無資料時，改查較短或同義的詞`);
  }
  if (plan.ranks.length) {
    const rows = [...plan.ranks].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || (a.pages ?? 1) - (b.pages ?? 1));
    const first = rows.filter((r) => r.rank !== null && (r.pages ?? 1) === 1).length;
    const later = rows.filter((r) => r.rank !== null && (r.pages ?? 1) > 1).length;
    const deepest = Math.max(...rows.map((r) => r.pages ?? 1));
    const where = (r: (typeof rows)[number]) => (r.rank === null ? <span className="font-normal text-ink3">第 {r.pages ?? 1} 頁之後</span> : <span className="tabular-nums">第 {r.rank} 名{(r.pages ?? 1) > 1 && `（第 ${r.pages} 頁）`}</span>);
    add(D, "google", eb("Google 關鍵字排名"), `${rows.length} 個關鍵字中，${first} 個在 Google 第一頁${deepest > 1 ? `，${later} 個在第 2～${deepest} 頁` : ""}`, (
      <Table size={17} pad="py-[7px]" widths={["30%", "26%", "44%"]} accent={1} head={["關鍵字", `${me}的排名`, "目前排在前面的網站"]} rows={rows.slice(0, 12).map((r) => [r.keyword, <span key="w">{where(r)}</span>, <span key="t" className="text-ink3">{r.top.join("、")}</span>])} />
    ), `${new Date(plan.createdAt).toLocaleDateString("zh-TW")} 查台灣 Google，自然搜尋結果，不含廣告和地圖；排名會隨時間變動`);
  }
  const multi = [...d.keywords].sort((a, b) => b.qs.length - a.qs.length).slice(0, 5);
  add(D, "asks", eb("題目範例"), "各關鍵字對應的題目", (
    <>
      <Table size={19} pad="py-[13px]" widths={["26%", "74%"]} head={["關鍵字", "實際提問內容"]} rows={multi.map((k) => [k.keyword, <span key="q">{k.qs.slice(0, 2).map((q) => <span key={q} className="block font-normal">・{rv.questions[q].question}</span>)}</span>])} />
      <p className="mt-5 text-[18px] text-ink3">{d.keywords.length} 個關鍵字共 {nq} 題，向 {engNames} 提問</p>
    </>
  ));
  const weakT = [...d.topics].sort((a, b) => share(a.mention) - share(b.mention))[0];
  add(D, "position", eb("整體表現"), `提及率 ${pct(d.mention.n, d.mention.of)}，官網引用率 ${pct(d.cite.n, d.cite.of)}`, (
    <>
      <div className="flex h-[270px] gap-4">
        <Big strong label="提及率" value={pct(d.mention.n, d.mention.of)} note={`${of(d.mention)}提到${me}`} />
        <Big label="聲量佔比" value={pct(d.voice.n, d.voice.of)} note={`所有品牌被提到 ${d.voice.of} 次，${me} ${d.voice.n} 次`} />
        <Big label="平均順位" value={d.selfPos ? `第 ${d.selfPos.avg}` : "—"} note={d.selfPos ? `有提到的 ${d.selfPos.n} 則平均` : "沒有被提到"} />
        <Big label="評價" value={sent.length ? `好評 ${pos}` : "—"} note={sent.length ? `另有 ${sent.length - pos} 點可以補充說明` : "這次沒有資料"} />
        <Big strong label="官網引用率" value={pct(d.cite.n, d.cite.of)} note={`${of(d.cite)}附上官網`} />
      </div>
      <Bar>以這次的數字為基準，之後每月的追蹤報告會和這次比較</Bar>
    </>
  ), `${date} 檢測；AI 每次的回答會有差異`);
  if (trend?.points.length) {
    const ps = trend.points;
    add(D, "trend", eb("每月變化"), "每月變化趨勢比較", <TrendTable points={ps} />,
      ps.length > 1 ? `${trend.questions} 題；AI 每次的回答會有差異` : `${ps[0].month.replace("-", "/")} 為第一次檢測`);
  }
  add(D, "engines", eb("各家 AI 的表現"), "各家 AI 的提及率", (
    <>
      <div className="flex gap-5">
        {d.engines.map((e) => (
          <Card key={e.engine}>
            <p className="text-[21px] font-bold">{e.engine}</p>
            <p className="mt-5 text-[46px] leading-none font-bold tabular-nums">{pct(e.mention.n, e.mention.of)}</p>
            <p className="mt-3 text-[17px] text-ink3">{of(e.mention)}提到</p>
            <p className="mt-5 border-t border-line pt-4 text-[18px]">引用官網 <b>{e.cite.n}</b> 則</p>
          </Card>
        ))}
      </div>
      <Bar>{(() => {
        const s = [...d.engines].sort((a, b) => share(b.mention) - share(a.mention));
        return share(s[0].mention) === share(s[s.length - 1].mention) ? "各家 AI 的提及率接近" : `${s[0].engine} 較常提到${me}`;
      })()}</Bar>
    </>
  ));
  const tSorted = [...d.topics].sort((a, b) => share(b.mention) - share(a.mention));
  add(D, "topics", eb("各主題的提及率"), ((t) => (t ? `AI ${t}` : "各主題的提及率接近"))(contrast(d.topics, "")), (
    <>
      <Bars rows={tSorted.slice(0, 7).map((t, i) => ({ label: t.name, note: `${of(t.mention)}提到`, value: Math.max(share(t.mention), 0), text: pct(t.mention.n, t.mention.of), low: i === 0 }))} />
      {weakT.top.length > 0 && <Bar>「{weakT.name}」最常被提到的是 {weakT.top.map((x) => `${x.name}（${x.n} 則）`).join("、")}</Bar>}
    </>
  ));
  // 同一個主題不拆到兩頁，一頁最多 12 列
  const levelGroups = d.topics.flatMap((t) => chunk([
    { ...t, k: `t${t.name}`, lv: 0 },
    ...d.keywords.filter((k) => plan.topics[k.topic] === t.name).map((k) => ({ ...k, name: k.keyword, k: `k${k.keyword}`, lv: 1 })),
  ], 12));
  const levelPages: typeof levelGroups = [];
  for (const g of levelGroups) {
    const last = levelPages[levelPages.length - 1];
    if (last && last.length + g.length <= 12) last.push(...g);
    else levelPages.push([...g]);
  }
  levelPages.forEach((rows, i) => add(D, i ? `levels${i}` : "levels", eb(`主題與關鍵字${levelPages.length > 1 ? `（${i + 1}/${levelPages.length}）` : ""}`), "各主題與關鍵字的能見度", (
    <Table size={18} pad="py-[8px]" widths={["28%", "13%", "15%", "14%", "15%", "15%"]} accent={1} head={["主題／關鍵字", "提及", "引用官網", "聲量佔比", "平均順位", "好評"]} rows={rows.map((r) => [
      <span key="n" className={r.lv ? "pl-5 font-normal" : ""}>{r.name}</span>, frac(r.mention.n, r.mention.of), frac(r.cite.n, r.cite.of),
      <span key="v" className="tabular-nums">{pct(r.voice.n, r.voice.of)}</span>, r.pos ? `第 ${r.pos.avg}` : "—", r.praise?.of ? frac(r.praise.n, r.praise.of) : "—",
    ])} />
  ), "2/8 表示 8 則回答中有 2 則；好評為提到品牌的回答中有稱讚的則數；粗體為主題，縮排為關鍵字"));
  if (d.rivals.length) {
    add(D, "rivals", eb("同業比較"), `${me}與同業的提及率`, (
      <Table size={20} pad="py-5" widths={["30%", "24%", "22%", "24%"]} head={["品牌", "提及率", "平均順位", "官網引用率"]} rows={[
        { name: me, mention: d.mention, pos: d.selfPos, cite: d.cite, self: true },
        ...d.rivals.map((r) => ({ ...r, self: false })),
      ].map((r) => [
        <span key="n">{r.name}{r.self && <b className="ml-2 rounded-full bg-lime px-2.5 py-0.5 text-[15px]">你</b>}</span>,
        <span key="m" className="tabular-nums">{pct(r.mention.n, r.mention.of)}<small className="ml-2 text-ink3">{r.mention.n}/{r.mention.of}</small></span>,
        r.pos ? `第 ${r.pos.avg}` : "—",
        <span key="c" className="tabular-nums">{pct(r.cite.n, r.cite.of)}<small className="ml-2 text-ink3">{r.cite.n}/{r.cite.of}</small></span>,
      ])} />
    ), "提及率為提到該品牌的回答比例；平均順位為品牌在回答裡出現的順序");
  }
  if (d.rivals.length && trend?.points.length && trend.points[trend.points.length - 1].rivals?.length) {
    const ps = trend.points;
    add(D, "rival-trend", eb("同業每月變化"), "同業提及率的每月變化", <RivalTrend points={ps} me={me} />, ps.length > 1 ? `${trend.questions} 題；AI 每次的回答會有差異` : `${ps[0].month.replace("-", "/")} 為第一次檢測`);
  }
  if (d.rivals.length) {
    const behind = d.versus.filter((v) => v.rivals.some((r) => r.m > v.self.m)).sort((a, b) => a.self.m - b.self.m || Math.max(...b.rivals.map((r) => r.m)) - Math.max(...a.rivals.map((r) => r.m)));
    const pages = chunk(behind, 8);
    pages.forEach((vs, i) => add(D, `versus${i}`, eb(`同業差異${pages.length > 1 ? `（${i + 1}/${pages.length}）` : ""}`), `同業較常被提到的 ${vs.length} 題`, (
      <Table size={17} pad="py-[12px]" widths={["19%", "38%", ...Array(d.rivals.length + 1).fill(`${43 / (d.rivals.length + 1)}%`)]} accent={2} head={["關鍵字", "問題", me, ...d.rivals.map((r) => r.name)]} rows={vs.map((v) => [
        v.keyword, <span key="q" className="font-normal">{v.question}</span>, `${v.self.m}／${v.self.c}`, ...v.rivals.map((r) => <span key={r.name} className={r.m > v.self.m ? "font-bold" : "text-ink3"}>{r.m}／{r.c}</span>),
      ])} />
    ), `數字為 ${nEng} 家 AI 中提到的家數／引用官網的家數；粗體為高於${me}`));
  }
  {
    const shown = new Set(d.versus.filter((v) => v.rivals.some((r) => r.m > v.self.m)).map((v) => v.question));
    const rest = d.versus.filter((v) => !shown.has(v.question) && v.top[0]?.m > v.self.m).sort((a, b) => a.self.m - b.self.m || b.top[0].m - a.top[0].m).slice(0, 8);
    if (rest.length) add(D, "versus-rest", eb("其他常見品牌"), `${rest.length} 題的常見品牌`, (
      <Table size={17} pad="py-[12px]" widths={["18%", "36%", "12%", "34%"]} accent={2} head={["關鍵字", "問題", me, "最常被提到"]} rows={rest.map((v) => [
        v.keyword, <span key="q" className="font-normal">{v.question}</span>, `${v.self.m}`, v.top.map((x) => `${x.name} ${x.m}`).join("、"),
      ])} />
    ), `數字為 ${nEng} 家 AI 中提到的家數；名單包含平台，不一定是同業`);
  }
  if (d.sources.total) {
    add(D, "sources", eb("引用來源"), "AI 引用的來源類型", (
      <>
        <Bars rows={d.sources.kinds.map(([k, n]) => ({ label: KIND[k].label, note: k === "self" ? `${n} 次` : `${n} 次・${KIND[k].note}`, value: n, text: pct(n, d.sources.total), low: k === "self" }))} />
        <Bar>最常被引用：{d.sources.top.map(([h, n]) => `${h} ${n} 次`).join("、")}</Bar>
      </>
    ), d.sources.hops ? `另有 ${d.sources.hops} 個來源只有 Google 轉址，無法辨識網站，未計入` : undefined);
  }
  add(D, "ai-sources", eb("各家 AI 的引用來源"), "各家 AI 引用的網站", (
    <>
      <Table size={19} pad="py-4" widths={["22%", "20%", "58%"]} head={["AI", "平均來源數", "最常引用的網站"]} rows={d.engines.map((e) => [e.engine, `${Math.round((e.links / e.mention.of) * 10) / 10} 個`, e.top.length ? e.top.map(([h, n]) => `${h}（${n} 則）`).join("、") : "只提供 Google 轉址"])} />
      {nEng > 1 && d.hostSpread.all > 0 && <Bar>{total} 則回答一共引用 {d.hostSpread.all} 個網站，其中 {d.hostSpread.one} 個只有一家 AI 引用過</Bar>}
    </>
  ), `${total} 則回答附上的來源`);
  const sample = d.answers.find((a) => a.i === plan.selfSays[0]?.a && a.hosts.length > 0) ?? d.answers.find((a) => a.self && d.rivals.some((r) => r.idx.has(a.i)) && a.hosts.length > 0) ?? d.answers.find((a) => a.self) ?? d.answers[0];
  const namesIn = (i: number) => rv.names.filter((n) => n.kind !== "channel" && n.answers?.includes(i)).map((n) => (n.isSelf ? me : n.name));
  add(D, "records", eb("回答紀錄"), "各題回答紀錄", (
    <Table size={16} pad="py-[9px]" widths={["42%", ...d.engines.map(() => `${58 / nEng}%`)]} head={["問題", ...d.engines.map((e) => e.engine)]} rows={asked.slice(0, 9).map((q) => [
      <span key="q" className="font-medium">{q.question}</span>,
      ...d.engines.map((e) => {
        const a = d.answers.find((x) => x.q === q.i && x.engine === e.engine);
        return a ? (a.self ? <b key={e.engine} className="text-ok">✓ 有提到</b> : <span key={e.engine} className="text-ink3">—</span>) : <span key={e.engine} className="text-ink3">無回答</span>;
      }),
    ])} />
  ), `— 為未提到${nq > 9 ? `；節錄 9 題，線上報告有全部 ${nq} 題的完整回答` : ""}`);
  const matcher = brandMatcher([me, ...(rv.aliases ?? [])], []);
  // 示範那則：抽有品牌名的句子，最多三句
  const sampleLines = sample.answer.split("\n").map(plainText).filter((l) => l.length > 14 && (splitByBrand(l, matcher).some((s) => s.who) || d.rivals.some((r) => l.includes(r.name)))).slice(0, 3);
  const order = namesIn(sample.i);
  add(D, "one-answer", eb("回答分析範例"), "單則回答的分析項目", (
    <div className="grid h-[450px] grid-cols-[1.15fr_1fr] gap-6">
      <div className="overflow-hidden rounded-2xl border-2 border-line bg-card">
        <p className="bg-ink px-6 py-3 text-[19px] font-bold text-white">{sample.engine} 的回答（節錄）</p>
        <div className="p-6">
          <p className="text-[19px] font-bold">問：{rv.questions[sample.q].question}</p>
          {sampleLines.map((l, i) => (
            <p key={i} className="mt-4 text-[17px] leading-relaxed text-ink2">{splitByBrand(l.length > 125 ? `${l.slice(0, 125)}…` : l, matcher).map((s, j) => (s.who ? <mark key={j} className="bg-lime/50 px-0.5 font-bold text-ink">{s.text}</mark> : s.text))}</p>
          ))}
        </div>
      </div>
      <ol className="flex flex-col gap-3">
        {[
          ["提及品牌", order.length ? `${order.slice(0, 4).join("、")}${order.length > 4 ? ` 等 ${order.length} 家` : ""}` : "這則沒有提到品牌"],
          ["出現順序", d.selfAt(sample) ? `${me}排在第 ${d.selfAt(sample)}` : `沒有提到${me}`],
          ["品牌描述", plan.selfSays.find((s) => s.a === sample.i)?.label ?? "這則沒有描述"],
          ["引用來源", `${sample.hosts.length} 個，${sample.cited ? "包含" : "不含"}${me}官網`],
          ["提問族群", d.personas.find((p) => p.qs.includes(sample.q))?.name ?? "未分類"],
        ].map(([t, x], i) => (
          <li key={t} className="flex flex-1 items-center gap-4 rounded-xl bg-card pr-5">
            <span className="flex h-full w-[58px] items-center justify-center rounded-l-xl bg-lime text-[23px] font-bold">{i + 1}</span>
            <span className="text-[18px] leading-snug"><b>{t}：</b>{x}</span>
          </li>
        ))}
      </ol>
    </div>
  ));

  // ── 05 深入檢查 ──
  const E_ = "05 深入檢查";
  const ed = (t: string) => `05｜${me}・${t}`;
  const prof = rv.profile;
  if (prof?.rows.length) {
    add(E_, "profile", ed("品牌辨識"), (() => {
      const known = engine.brandVisibility.filter((b) => knowsBrand(b, prof)).length;
      const all = engine.brandVisibility.length;
      return all ? `以品牌名提問，${all} 家 AI 中 ${known} 家認得${me}` : `各家 AI 對${me}的介紹`;
    })(), (
      <Table size={16} pad="py-[13px]" widths={["14%", ...prof.engines.map(() => `${86 / prof.engines.length}%`)]} head={["", ...prof.engines.map(shortEngineName)]} rows={prof.rows.map((r) => [r.label, ...prof.engines.map((e) => {
        const v = r.cells.find((c) => c.engine === e)?.value;
        return v ? <span key={e} className="font-normal">{v}</span> : <span key={e} className="text-ink3">沒有提到</span>;
      })])} />
    ), "以下為 AI 的說法，內容有誤請告知");
  }
  if (sent.length) {
    const col = (p: "positive" | "negative") => sent.filter((t) => t.polarity === p).slice(0, 6);
    add(E_, "sentiment", ed("品牌評價"), "AI 對品牌的評語", (
      <div className="flex gap-6">
        {([["✓ 好評", col("positive")], ["可以補充說明的內容", col("negative")]] as const).map(([t, xs]) => (
          <div key={t} className="flex-1 rounded-2xl border-2 border-line bg-card p-6">
            <p className="text-[21px] font-bold">{t}</p>
            {xs.map((x) => <div key={x.theme} className="mt-3 border-t border-line pt-3"><p className="text-[18px] leading-snug font-medium">{plan.remarks?.[x.theme] ?? x.theme}</p><p className="mt-1 text-[15px] text-ink3">{x.engines.map(shortEngineName).join("、")}</p></div>)}
          </div>
        ))}
      </div>
    ));
  }
  const forum = candidates?.forum ?? [];
  if (forum.length) {
    add(E_, "forum", ed("網友討論"), "論壇相關討論", (
      <ul className="grid grid-cols-2 gap-3">
        {forum.slice(0, 10).map((f, i) => (
          <li key={i} className="flex h-[78px] items-center gap-4 rounded-xl border border-line bg-card px-5">
            <span className="shrink-0 rounded-md bg-ink px-2.5 py-1 text-[15px] font-bold text-white">{f.source.site}</span>
            <span className="line-clamp-2 text-[17px] leading-snug">{f.source.title.replace(/^#/, "")}</span>
          </li>
        ))}
      </ul>
    ), "節錄這次搜尋到的發文");
  }
  {
    const blocked = engine.results.filter((r) => r.status === "blocked").length;
    const allowed = engine.results.filter((r) => r.status === "allowed").length;
    const bad = wcag?.items.filter((i) => i.bad > 0) ?? null;
    add(E_, "site", ed("網站檢查"), blocked ? `${allowed} 個 AI 爬蟲可以讀取網站` : "AI 爬蟲可以讀取網站", (
      <div className="flex h-[300px] gap-5">
        <Big strong={blocked > 0} label="可讀取的 AI 爬蟲" value={`${allowed}/${engine.results.length}`} note={blocked ? `${blocked} 個需要調整設定` : allowed === engine.results.length ? "✓ 全部可以讀取" : "其餘無法判定"} />
        {engine.visibility && <Big label="首頁文字數" value={engine.visibility.textLength.toLocaleString()} note="不含圖片裡的文字，AI 不一定能讀取圖片文字" />}
        <Big label="llms.txt" value={engine.llmsTxt?.exists == null ? "沒查到" : engine.llmsTxt.exists ? "已設定" : "未設定"} note="提供給 AI 的網站說明檔，非必要項目" />
        {bad && <Big label="無障礙檢查" value={`${bad.length} 項`} note={bad.length ? `可以改善：${bad.slice(0, 2).map((i) => i.name).join("、")}` : "✓ 程式可檢查的項目都通過"} />}
      </div>
    ), "網站現況");
  }
  const fixes = plan.pageFixes.flatMap((f) => {
    const m = rv.contentMatch?.find((x) => x.question === plan.questions[f.q]);
    return m?.pageUrl ? [{ q: plan.questions[f.q], url: m.pageUrl, page: pageName(m.pageUrl, m.pageTitle, brand), labels: f.labels }] : [];
  });
  if (fixes.length) {
    add(E_, "fixes", ed("頁面建議"), "頁面內容補充建議", (
      <Table size={17} pad="py-[13px]" widths={["36%", "20%", "44%"]} accent={2} head={["題目", "對應頁面", "建議補充"]} rows={fixes.slice(0, 8).map((f) => [<span key="q" className="font-medium">{f.q}</span>, <a key="p" href={f.url} target="_blank" rel="noopener noreferrer">{f.page}</a>, f.labels.join("、")])} />
    ), "整理自 AI 推薦其他品牌時提到的內容，有提供的項目再補");
  }
  if (plan.actions.length) {
    const t = (i?: number) => (i === undefined ? undefined : d.topics.find((x) => x.name === plan.topics[i]));
    add(E_, "actions", ed("改善建議"), `${NUM[plan.actions.length]}項改善建議`, (
      <div className="flex h-[430px] gap-6">
        {plan.actions.map((a, i) => {
          const tp = t(a.topic);
          const fact = a.basis === "cite" ? `${of(d.cite)}引用官網` : a.basis === "topic" && tp ? `「${tp.name}」${of(tp.mention)}提到` : `媒體與部落格被引用 ${d.sources.media} 次，官網 ${d.sources.kinds.find(([k]) => k === "self")?.[1] ?? 0} 次`;
          return (
            <div key={a.title} className="flex flex-1 flex-col rounded-2xl border-2 border-line bg-card p-7">
              <p className="text-[17px] font-bold text-goldInk">建議{NUM[i + 1] === "兩" ? "二" : NUM[i + 1]}</p>
              <p className="mt-1 text-[24px] leading-snug font-bold">{a.title}</p>
              {[["現況", fact], ["建議", a.todo]].map(([k, x]) => <p key={k} className="mt-5 text-[19px] leading-relaxed"><b className="mr-2 rounded bg-inset px-2 py-0.5 text-[16px]">{k}</b>{x}</p>)}
              <div className="mt-auto border-t border-line pt-4">
                <p className="mb-2 text-[16px] text-ink3">用到的服務</p>
                {a.modules.map((m) => <p key={m} className="mt-2 rounded-md bg-lime py-1.5 text-center text-[17px] font-bold">{m}</p>)}
              </div>
            </div>
          );
        })}
      </div>
    ));
  }

  // ── 06 做法 ──
  const F = "06 做法";
  add(F, "modules", "06｜做法", "GEO 服務項目", (
    <div className="flex min-h-[440px] gap-5">
      {MODULES.map((g) => (
        <div key={g.group} className="flex-1 rounded-2xl border-2 border-lime bg-[var(--limeTint)] p-5">
          <p className="text-center text-[21px] font-bold">{g.group}</p>
          {g.items.map((m) => <div key={m.name} className="mt-3 rounded-xl bg-card px-4 py-3.5"><p className="text-[18px] leading-snug font-bold">{m.name}</p><p className="mt-2 text-[16px] leading-relaxed text-ink2">{m.desc}</p></div>)}
        </div>
      ))}
    </div>
  ));
  add(F, "flow", "06｜做法", "合作流程與收費方式", (
    <>
      <ol className="flex h-[250px] gap-4">
        {[["初步評估", "確認 AI 目前的推薦名單和主要同業"], ["選定 60 題", "共同選題，書面確認"], ["專案開始", "每月提供追蹤報告"], ["執行優化", "內容、技術、品牌資訊"], ["驗收", "依 Google Search Console 的生成式 AI 數據"]].map(([t, x], i) => (
          <li key={t} className="flex-1 rounded-2xl border-2 border-line bg-card p-5"><span className="flex h-[40px] w-[40px] items-center justify-center rounded-full bg-lime text-[19px] font-bold">{i + 1}</span><p className="mt-4 text-[21px] font-bold">{t}</p><p className="mt-2 text-[17px] leading-relaxed text-ink2">{x}</p></li>
        ))}
      </ol>
      <Bar>第 7 到 12 個月：60 題達標率不到五成，月費按比例折扣；不到兩成，當月不收費</Bar>
    </>
  ));
  // ── 給主管看的一頁：三件事，資料都從後面幾頁來 ──
  const mineAt = new Set(d.answers.filter((a) => a.self).map((a) => a.i));
  const together = d.rivals.map((r) => ({ name: r.name, n: [...r.idx].filter((i) => mineAt.has(i)).length })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n);
  // 建議先補最多題用得到的那一頁
  const byPage = [...new Set(fixes.map((f) => f.url))].map((u) => fixes.filter((f) => f.url === u)).sort((a, b) => b.length - a.length)[0];
  const onFirst = plan.ranks.filter((r) => r.rank !== null && (r.pages ?? 1) === 1).length;
  const lines: { t: string; lead: string; xs: string[] }[] = [
    { t: "AI 的介紹", lead: `${of(d.mention)}提到${me}`, xs: plan.selfSays.slice(0, 3).map((x) => x.label) },
    { t: "較常一起出現的同業", lead: `提到${me}的 ${mineAt.size} 則回答中`, xs: together.slice(0, 3).map((r) => `${r.name}　${r.n} 則`) },
    byPage
      ? { t: "下個月優先補充", lead: `${byPage[0].page}頁，有提供的再補`, xs: [...new Set([...byPage.map((f) => f.labels[0]), ...byPage.flatMap((f) => f.labels)])].slice(0, 4) }
      : { t: "下個月優先補充", lead: plan.actions[0]?.title ?? "", xs: plan.actions.slice(0, 1).map((a) => a.todo) },
  ].filter((c) => c.xs.length);
  add("重點摘要", "summary", `${me}・${date} 檢測`, "重點摘要", (
    <>
      <div className="flex gap-5">
        {[["提及率", pct(d.mention.n, d.mention.of)], ["官網引用率", pct(d.cite.n, d.cite.of)], ...(plan.ranks.length ? [["Google 第一頁的關鍵字", `${onFirst}/${plan.ranks.length}`]] : [])].map(([k, v]) => (
          <div key={k} className="flex flex-1 items-center justify-between rounded-2xl border-2 border-lime bg-[var(--limeTint)] px-6 py-4">
            <span className="text-[19px] font-bold">{k}</span><span className="text-[36px] leading-none font-bold tabular-nums">{v}</span>
          </div>
        ))}
      </div>
      <div className="mt-5 flex min-h-[340px] gap-5">
        {lines.map((c, i) => (
          <div key={c.t} className="flex-1 rounded-2xl border-2 border-line bg-card p-6">
            <p className="flex items-center gap-3 text-[22px] font-bold"><span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-lime text-[18px]">{i + 1}</span>{c.t}</p>
            <p className="mt-3 text-[17px] text-ink3">{c.lead}</p>
            {c.xs.map((x) => <p key={x} className="mt-3 border-t border-line pt-3 text-[19px] leading-snug font-medium">{x}</p>)}
          </div>
        ))}
      </div>
    </>
  ));
  out.splice(1, 0, out.pop()!);
  return out;
}
