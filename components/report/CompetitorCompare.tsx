"use client";

// ── 競爭對手分析：市場定位圖 ───────────────────────────────
// 11-18 小積木：SWOT「感覺不太好」、矩陣「不太適合」、縱軸用被推次數的象限圖「好醜而且完全用不到」。
// 兩個軸都看 AI 怎麼描述每一家（lib/geo-rival-map.ts 依產業挑軸，每個位置都附 AI 原話），不用任何次數。
// 第一眼看：誰跟你站在同一區（真正的對手）、哪一區沒人（可以主打的位置）。點一家看 AI 原話。

import { useId, useState } from "react";

interface ResultLike {
  answer?: string;
}
interface NameLike {
  name: string;
  isSelf: boolean;
  answers?: number[];
}
interface AxisLike {
  low: string;
  high: string;
  kind?: "price" | "channel" | "stance";
}
export interface RivalMapLike {
  v?: number;
  missing?: string[];
  product?: string;
  x: AxisLike;
  y: AxisLike;
  self: { x: number; y: number; why: string; url?: string; type?: string; dims?: (DimLike | null)[]; off?: boolean };
  points: { name: string; x: number; y: number; type: string; quote: string; url?: string; dims?: (DimLike | null)[] }[];
  axes?: AxisLike[];
  unsure?: { name: string; status: "mixed" | "one" | "none"; quotes: StanceQuote[] }[];
  selfUnsure?: "mixed" | "one" | "none";
  selfQuotes?: StanceQuote[];
  stanceAxis?: { low: string; high: string; features?: { tag: string; words: string[] }[] };
  allPoints?: RivalMapLike["points"];
}
interface StanceQuote {
  engine: string;
  quote: string;
  score?: number;
}
interface DimLike {
  v: number;
  why: string;
  label?: string;
  url?: string;
}

const Dot = ({ me }: { me?: boolean }) => <span aria-hidden="true" className={`inline-block h-[12px] w-[12px] shrink-0 rounded-full ${me ? "border-[1.5px] border-[var(--goldInk)] bg-lime" : "bg-ink"}`} />;
const num = (d?: DimLike | null) => Number(d?.label?.match(/[\d,]+(?= (元|個|分))/)?.[0].replace(/,/g, "") ?? 0);

const shortName = (n: string) => {
  const s = n.split(/[（(／/]/)[0].trim();
  const head = s.split(" ")[0];
  // 英文品牌頭也要截（12-09「Femfresh 芳芯私密潔膚露－純淨舒爽」整串上圖），但太短的英文字（La、Dr）不截
  return s.length > 8 && head.length >= 2 && (/[\u4e00-\u9fff]/.test(head) || head.length >= 4) ? head : s;
};

// 12-09 小積木：「都是日常清潔啊要這維度幹嘛」→ 定位分數分不出誰是誰（七成以上的家同一個分數）時，
// 縱軸改畫購物搜尋看得到的通路數（建圖時已經算好放在 dims[1]），每一家都要有通路數才換
function flatStanceToChannel(m: RivalMapLike): RivalMapLike {
  if (m.y.kind !== "stance") return m;
  const all = [m.self, ...m.points];
  const count = new Map<number, number>();
  for (const p of all) count.set(p.y, (count.get(p.y) ?? 0) + 1);
  if (Math.max(...count.values()) < all.length * 0.7) return m;
  if (!all.every((p) => p.dims?.[1])) return m;
  const y = (p: (typeof all)[number]) => p.dims![1]!.v;
  return { ...m, y: { low: "通路少", high: "通路多", kind: "channel" }, self: { ...m.self, y: y(m.self) }, points: m.points.map((p) => ({ ...p, y: y(p) })) };
}

// 12-09 Relove 私密清潔：縱軸大家都在 -1.8～-1.4（都是日常清潔），全擠在最底下一排、上面四分之三空白、名字疊成一團。
// 某一軸的點分得很窄時，以點的中間為中心放大到圖中間（比例、順序不變；至少保留 ±0.8 的範圍，不把小差距放大成兩個極端），
// 這時中線已經不是「0」，不畫那條中線。
export type FittedMap = RivalMapLike & { fitX?: boolean; fitY?: boolean };
function fitAxes(m: RivalMapLike): FittedMap {
  const fit = (vs: number[]) => {
    const lo = Math.min(...vs), hi = Math.max(...vs);
    if (hi - lo >= 2.4) return null;
    const c = (lo + hi) / 2, half = Math.max((hi - lo) / 2, 0.8);
    return (v: number) => ((v - c) / half) * 1.6;
  };
  // 橫軸（價位）12-09 小積木：「都擠在一起」→ 平價的五家價差只有幾十元、擠成一團。改成照價位高低等距排開，
  // 順序不變（誰比較貴還是看得出來），實際價錢看右邊對比的「每 100ml 約 N 元」
  const xs = [...new Set([m.self.x, ...m.points.map((p) => p.x)])].sort((a, b) => a - b);
  const fx = xs.length >= 3 ? (v: number) => -1.6 + (3.2 * xs.indexOf(v)) / (xs.length - 1) : fit(xs);
  const fy = fit([m.self.y, ...m.points.map((p) => p.y)]);
  if (!fx && !fy) return m;
  const ax = fx ?? ((v: number) => v), ay = fy ?? ((v: number) => v);
  return { ...m, fitX: !!fx, fitY: !!fy, self: { ...m.self, x: ax(m.self.x), y: ay(m.self.y) }, points: m.points.map((p) => ({ ...p, x: ax(p.x), y: ay(p.y) })) };
}

// AI 給分很極端（大多 ±2、±1.5），照原分數畫會全擠在四個角（11-18 小積木：「為何還是很偏激」）。
// 改成照順序平均攤開：每個軸上把出現過的分數由小到大排，等距放；順序不變、同分的還是同一個位置。
// 圖上看的是「各家互相比誰比較偏哪邊」，不是絕對分數。
function spreadOut(m: RivalMapLike): RivalMapLike {
  if ((m.v ?? 0) >= 3) return fitAxes(flatStanceToChannel(m)); // 新做法是實際數字換算的位置，比例不變，只把擠在一角的放大到圖中間
  const rank = (vs: number[]) => {
    const u = [...new Set(vs)].sort((a, b) => a - b);
    return (v: number) => (u.length < 2 ? 0 : -1.6 + (3.2 * u.indexOf(v)) / (u.length - 1));
  };
  const rx = rank([m.self.x, ...m.points.map((p) => p.x)]);
  const ry = rank([m.self.y, ...m.points.map((p) => p.y)]);
  return { ...m, self: { ...m.self, x: rx(m.self.x), y: ry(m.self.y) }, points: m.points.map((p) => ({ ...p, x: rx(p.x), y: ry(p.y) })) };
}

const NEAR = 1.2; // 「離你最近」的半徑（攤開後的座標）
const SIZE = 460; // 圖的高（viewBox）；寬多留右邊給最右排的名字
const W = SIZE + 120;
const PAD = 48;

function Plot({ map, selfName, pick, onPick }: { map: FittedMap; selfName: string; pick: string; onPick: (n: string) => void }) {
  const clip = useId(); // 總覽縮圖和這頁各有一張，id 不能一樣
  const inner = SIZE - PAD * 2;
  // 分數 ±2 的點不要壓在框線上（會跟軸的文字疊在一起），內縮 22
  const IN = 22;
  const px = (v: number) => PAD + IN + ((v + 2) / 4) * (inner - IN * 2);
  const py = (v: number) => PAD + IN + ((2 - v) / 4) * (inner - IN * 2);
  // 圓點一律畫在真正的位置；只有名字避讓：跟已經放好的名字重疊就上下挪，挪過的拉一條細線回圓點
  const GAP = 17;
  const textW = (t: string) => [...t].reduce((w, ch) => w + (/[\u0000-\u00ff]/.test(ch) ? 7 : 12.5), 0);
  const all = [{ name: "__self", x: map.self.x, y: map.self.y }, ...map.points]
    .map((p) => ({ ...p, cx: px(p.x), cy: py(p.y), ly: py(p.y), w: textW(p.name === "__self" ? selfName : shortName(p.name)) + 16 }))
    .sort((a, b) => a.cy - b.cy || (a.name === "__self" ? -1 : 1) || a.cx - b.cx);
  const placed: { x1: number; x2: number; y: number }[] = [];
  // 名字也不能壓到別家的圓點（12-09：五家價位差不多擠成一排，名字蓋在旁邊的點上）
  const hits = (cx: number, cy: number, w: number, self: string) =>
    placed.some((p) => cx - 6 < p.x2 && cx + w > p.x1 && Math.abs(cy - p.y) < GAP - 1) ||
    all.some((o) => o.name !== self && o.cx > cx + 2 && o.cx - 6 < cx + w && Math.abs(o.cy - cy) < GAP / 2 + 3);
  for (const d of all) {
    const base = d.cy;
    let cy = base;
    for (let k = 1; hits(d.cx, cy, d.w, d.name) && k < 40; k++) cy = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * GAP;
    d.ly = Math.min(Math.max(cy, PAD - 8), SIZE - PAD + 8);
    placed.push({ x1: d.cx - 6, x2: d.cx + d.w, y: d.ly });
  }
  const dots = all;
  const mid = SIZE / 2;
  const axisText = "fill-[var(--ink3)] text-[12px]";
  return (
    <svg viewBox={`0 0 ${W} ${SIZE}`} className="mx-auto w-full max-w-[620px]" role="img" aria-label="市場定位圖">
      {/* 離你 NEAR 以內淡淡上色 */}
      <ellipse
        cx={px(map.self.x)}
        cy={py(map.self.y)}
        rx={(NEAR / 4) * (inner - IN * 2)}
        ry={(NEAR / 4) * (inner - IN * 2)}
        fill="var(--limeTint)"
        clipPath={`url(#${clip})`}
      />
      <clipPath id={clip}>
        <rect x={PAD} y={PAD} width={inner} height={inner} />
      </clipPath>
      {!map.fitY && <line x1={PAD} y1={mid} x2={SIZE - PAD} y2={mid} stroke="var(--line)" />}
      {!map.fitX && <line x1={mid} y1={PAD} x2={mid} y2={SIZE - PAD} stroke="var(--line)" />}
      <rect x={PAD} y={PAD} width={inner} height={inner} fill="none" stroke="var(--line)" />
      <text x={PAD} y={SIZE - PAD + 22} className={axisText}>← {map.x.low}</text>
      <text x={SIZE - PAD} y={SIZE - PAD + 22} textAnchor="end" className={axisText}>{map.x.high} →</text>
      <text x={PAD - 12} y={PAD} transform={`rotate(-90 ${PAD - 12} ${PAD})`} textAnchor="end" className={axisText}>{map.y.high} →</text>
      <text x={PAD - 12} y={SIZE - PAD} transform={`rotate(-90 ${PAD - 12} ${SIZE - PAD})`} className={axisText}>← {map.y.low}</text>
      {dots.map((d) => {
        const self = d.name === "__self";
        const on = d.name === pick;
        const label = self ? selfName : shortName(d.name);
        return (
          <g key={d.name} onClick={self ? undefined : () => onPick(d.name)} className={self ? "" : "cursor-pointer"}>
            <circle cx={d.cx} cy={d.cy} r={12} fill="transparent" />
            <circle
              cx={d.cx}
              cy={d.cy}
              r={self ? 7 : on ? 6 : 5}
              fill={self ? "var(--lime)" : on ? "var(--ink)" : "var(--gray)"}
              stroke={self ? "var(--goldInk)" : "none"}
              strokeWidth={1.5}
            />
            {d.ly !== d.cy && <line x1={d.cx + 4} y1={d.cy} x2={d.cx + 9} y2={d.ly} stroke="var(--line)" />}
            <text
              x={d.cx + 10}
              y={d.ly + 4}
              className={`text-[12.5px] ${self ? "fill-[var(--goldInk)] font-bold" : on ? "fill-[var(--ink)] font-bold" : "fill-[var(--ink2)]"}`}
            >
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// 總覽用的縮圖：同一張定位圖，不帶右邊的逐軸對比；點哪一家都是去完整頁
export function RivalMapMini({ names, rivalMap, onOpen }: { names: NameLike[]; rivalMap: RivalMapLike; onOpen: () => void }) {
  const selfName = shortName(names.find((n) => n.isSelf)?.name ?? "你");
  return <Plot map={spreadOut(rivalMap)} selfName={selfName} pick="" onPick={onOpen} />;
}

function Renew({ text, jobId, onDone, done }: { done?: boolean; text: string; jobId: string | null; onDone: (m: RivalMapLike) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go() {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/geo/rival-map", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId }) });
      const d = (await res.json()) as { rivalMap?: RivalMapLike; error?: string };
      if (!res.ok || !d.rivalMap) throw new Error(d.error || "分析失敗，請稍後再試。");
      onDone(d.rivalMap);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "分析失敗，請稍後再試。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-[10px] border border-line bg-card p-5 text-[15px] text-ink2">
      <p>{text}</p>
      {jobId && !done && (
        <button type="button" onClick={go} disabled={busy} className="mt-3 rounded-lg bg-ink px-4 py-2 font-semibold text-paper disabled:opacity-50">
          {busy ? "重新分析中，約 30 秒…" : "用新做法重新分析"}
        </button>
      )}
      {err && <p className="mt-2 text-fail">✗ {err}</p>}
    </div>
  );
}

// 價位一句話：照點在軸上的位置（跟圖一致）：右邊三分之一高價、左邊三分之一平價
function priceText(map: RivalMapLike, d?: DimLike | null): DimLike | null {
  if (!d) return null;
  const word = d.v >= 0.6 ? "高價" : d.v <= -0.6 ? "平價" : "中價";
  return { v: d.v, why: `${word}（每 100ml 約 ${num(d)} 元）` };
}
// 定位一句話：偏哪一邊，附 AI 講到的前三項
function stanceText(map: RivalMapLike, d?: DimLike | null): DimLike | null {
  if (!d) return null;
  const n = num(d);
  const word = n >= 60 ? `偏${map.y.high}` : n <= 40 ? `偏${map.y.low}` : "兩邊之間";
  const tags = d.why.split("\n").slice(1).map((l) => l.split("｜")[0]);
  return { v: d.v, why: tags.length ? `${word}：有${tags.slice(0, 3).join("、")}${tags.length > 3 ? "等" : ""}` : word };
}

// 一條軸上你（金）跟它（深）的位置，-2～2，下面各一句話
function Track({ a, me, it }: { a: AxisLike; me: DimLike | null; it: DimLike | null }) {
  const pos = (v: number) => `${((Math.max(-2, Math.min(2, v)) + 2) / 4) * 100}%`;
  return (
    <div>
      <div className="flex justify-between text-[13px] text-ink3">
        <span>{a.low}</span>
        <span>{a.high}</span>
      </div>
      <div className="relative mt-1.5 h-[12px]">
        <div className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 rounded bg-line" />
        {it && <span className="absolute top-1/2 h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink" style={{ left: me && Math.abs(me.v - it.v) < 0.1 ? `calc(${pos(it.v)} + 9px)` : pos(it.v) }} />}
        {me && <span className="absolute top-1/2 h-[13px] w-[13px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-[var(--goldInk)] bg-lime" style={{ left: it && Math.abs(me.v - it.v) < 0.1 ? `calc(${pos(me.v)} - 9px)` : pos(me.v) }} />}
      </div>
      <dl className="mt-2 grid grid-cols-[2.2em_minmax(0,1fr)] gap-x-1.5 gap-y-1 text-[14.5px] leading-snug">
        <dt className="font-bold text-[var(--goldInk)]">你</dt>
        <dd className="text-ink2">{me?.why || "—"}</dd>
        <dt className="font-bold text-ink">它</dt>
        <dd className="text-ink2">{it?.why || "—"}</dd>
      </dl>
    </div>
  );
}

export function CompetitorCompare({
  names,
  rivalMap,
  jobId,
  onRenew,
}: {
  names: NameLike[];
  questions?: { question: string; results: ResultLike[] }[];
  rivalMap?: RivalMapLike | null;
  jobId: string | null;
  onRenew: (m: RivalMapLike) => void;
}) {
  const selfName = shortName(names.find((n) => n.isSelf)?.name ?? "你");
  const fresh = rivalMap?.v === 4;
  const map = rivalMap && fresh ? spreadOut(rivalMap) : null;
  // 跟你同一區的（兩個軸都同一邊）就是正面對手，先給人看最近的那家
  // 離你最近的＝距離 NEAR 以內、最多 3 家（你剛好在中線上時，用象限判斷會變成「沒有」）
  const near = (p: { x: number; y: number }) => Math.hypot(p.x - map!.self.x, p.y - map!.self.y);
  // 最近的那一家一定列；其他在 NEAR 以內的才列
  const same = map ? [...map.points].sort((a, b) => near(a) - near(b)).filter((p, i) => i === 0 || near(p) <= NEAR).slice(0, 3) : [];
  const dist = (p: { x: number; y: number }) => (map ? Math.hypot(p.x - map.self.x, p.y - map.self.y) : 0);
  const first = [...(same.length ? same : map?.points ?? [])].sort((a, b) => dist(a) - dist(b))[0];
  const [pick, setPick] = useState(first?.name ?? "");

  if (rivalMap && !fresh)
    return <Renew jobId={jobId} onDone={onRenew} text={rivalMap.v === 3 ? "這份定位只比了單一商品，不是品牌整體，已停用。" : "這份定位是舊做法（AI 打分數），位置可能不對，已停用。"} />;
  if (map && map.points.length < 3)
    return <Renew jobId={jobId} onDone={onRenew} text="不畫定位圖：這個行業沒有容量可以換算單價，或查得到售價的同業不到 3 家。下面是 AI 的文字比較。" done />;
  if (!map || !first)
    return (
      <p className="text-[15px] text-ink3">
        {rivalMap === undefined
          ? "這份報告是舊版，沒有市場定位圖；重新問一次 AI 就會有。"
          : "AI 這次推薦的業者大多只列了名字，沒有足夠的描述能判斷各家的定位，所以不畫圖。"}
      </p>
    );

  const cur = map.points.find((p) => p.name === pick) ?? first;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] xl:items-start">
        <div className="rounded-[10px] border border-line bg-card p-3">
          <Plot map={map} selfName={selfName} pick={cur.name} onPick={setPick} />
        </div>

        {/* 11-27 小積木：右邊要舊版那種「你 vs 它」兩兩對比，每一軸一句話（平價／高價、偏哪邊），不要長條和一堆數字 */}
        <div className="rounded-[10px] border border-line bg-card p-4">
          <p className="flex flex-wrap items-center gap-x-2 text-[16px] font-bold">
            <Dot me />
            <span className="text-[var(--goldInk)]">{selfName}</span>
            <span className="font-normal text-ink3">vs</span>
            <Dot />
            <span className="text-ink">{cur.name}</span>
          </p>
          <div className="mt-3 space-y-5">
            <Track a={{ low: "平價", high: "高價" }} me={priceText(map, map.self.dims?.[0])} it={priceText(map, cur.dims?.[0])} />
            {map.y.kind === "stance" ? (
              <Track a={map.y} me={stanceText(map, map.self.dims?.[2])} it={stanceText(map, cur.dims?.[2])} />
            ) : (
              <Track a={{ low: "通路少", high: "通路多" }} me={map.self.dims?.[1] ? { v: map.self.dims[1]!.v, why: map.self.dims[1]!.label ?? "" } : null} it={cur.dims?.[1] ? { v: cur.dims[1]!.v, why: cur.dims[1]!.label ?? "" } : null} />
            )}
          </div>
          <p className="mt-4 text-[13px] text-ink3">點圖上其他家換著比</p>
        </div>
      </div>
      <p className="text-[13px] leading-relaxed text-ink3">
        只比 AI 這次推過的同類業者。
        {map.product && `價位是這個品牌「${map.product}」全系列商品換算每 100ml（或 100g）的中間價，不含組合；促銷會變動。通路是購物搜尋看得到的，不代表全部。`}
        {map.y.kind === "stance" && `定位看三家 AI 的回答原文裡，每家被講到幾項偏「${map.y.high}」的成分或訴求。`}
        {map.missing && map.missing.length > 0 && `查不到足夠資料、沒畫的：${map.missing.map(shortName).join("、")}。`}
      </p>
    </div>
  );
}
