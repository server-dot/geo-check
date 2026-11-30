"use client";

// ── 產品線作戰清單（只有公司帳號看得到）─────────────────────
// 選產品線和關鍵字 → 看費用 → 跑 → 待辦清單＋開成 Google 試算表。邏輯在 lib/line-plan.ts。

import { useEffect, useState } from "react";
import { MAX_LINE_KEYWORDS, MAX_NAMED_RIVALS, estimateUsd, type LineCandidate, type LinePlan as Plan, pageName } from "@/lib/line-plan-types";

const TONE: Record<string, string> = { 高: "bg-fail/10 text-fail", 中: "bg-warn/15 text-warn", 低: "bg-inset text-ink2" };
const AI_TEXT = { named: "✓ 有推", not: "✗ 沒推", failed: "查詢失敗", absent: "沒出摘要" } as const;
// 對手官網比較：11-30 小積木看表格、看兩句摘要都說看不懂 → 每條寫成「誰的網站有什麼、你沒有」，對手名字連到他那頁當例子，
// 不放比例數字。比例差不到兩成、對手讀到不滿 3 頁的不算；讀不到的網站不提；問答標記是技術項不放。
const NONE = new Set(["讀不到", "選單沒看到"]);
// 每一項：對手有時怎麼說、你有時怎麼說
const SAY: Record<string, [string, string]> = {
  依客人狀況逛的選單: ["的網站可以照膚況挑產品（{x}），你的網站只能照產品類別挑", "你的網站可以照膚況挑產品，對手沒有"],
  "教學／指南入口": ["的選單有「{x}」，客人點得到教學文章；你的選單沒有", "你的選單有教學文章入口，對手沒有"],
  段落小標: ["的商品頁會分小標題（像「適合誰」「怎麼用」），你的商品頁大多沒有", "你的商品頁有分小標題，對手大多沒有"],
  常見問題: ["的商品頁有常見問題，你的大多沒有", "你的商品頁有常見問題，對手大多沒有"],
  "怎麼選／比較": ["有教客人怎麼挑、怎麼比較款式，你沒有", "你有教客人怎麼挑，對手大多沒有"],
  "成分／規格說明": ["的商品頁有寫成分和規格，你的大多沒有", "你的商品頁有寫成分和規格，對手大多沒有"],
  實測或第三方檢驗: ["有放實測或檢驗報告，你的大多沒有", "你有放實測或檢驗報告，對手大多沒有"],
  評價資料: ["的商品頁有客人評價，你的大多沒有", "你的商品頁有客人評價，對手大多沒有"],
};
const ratio = (t: string) => {
  const m = t.match(/^(\d+)\/(\d+) 頁有$/);
  return m ? { a: +m[1], b: +m[2], r: +m[1] / +m[2] } : null;
};
type Who = { name: string; url: string; text: string };
function RivalSummary({ plan }: { plan: Plan }) {
  const gaps: { who: Who[]; say: string }[] = [];
  const strong: string[] = [];
  for (const row of plan.rivals) {
    const say = SAY[row.item];
    if (!say) continue;
    const cells: Who[] = row.cells.map((c, i) => ({ name: plan.rivalSites[i]?.name ?? "", url: c.url, text: c.text })).filter((c) => c.text !== "讀不到");
    if (!cells.length || row.self === "讀不到") continue;
    const mine = ratio(row.self);
    if (!mine) {
      const has = cells.filter((c) => !NONE.has(c.text));
      if (NONE.has(row.self) && has.length) gaps.push({ who: has, say: say[0].replace("{x}", has[0].text.split(/[／、]/).slice(0, 3).join("、")) });
      else if (!NONE.has(row.self) && !has.length) strong.push(say[1]);
      continue;
    }
    const nums = cells.map((c) => ({ ...c, v: ratio(c.text) })).filter((c) => c.v && c.v.b >= 3);
    const higher = nums.filter((c) => c.v!.r - mine.r >= 0.2);
    if (higher.length && higher.length * 2 >= nums.length) gaps.push({ who: higher, say: say[0] });
    else if (mine.a > 0 && nums.length && nums.every((c) => mine.r - c.v!.r >= 0.2)) strong.push(say[1]);
  }
  if (!gaps.length && !strong.length) return null;
  return (
    <Section title="跟對手網站比" note="對手名字點了開他那頁">
      <ul className="list-disc space-y-1 pl-5 text-ink2">
        {gaps.map((g) => (
          <li key={g.say}>
            {g.who.map((w, i) => (
              <span key={w.url + i}>
                {i > 0 && "、"}
                <a href={w.url} target="_blank" rel="noopener noreferrer" className="report-table-link">{w.name}</a>
              </span>
            ))}
            {g.say}
          </li>
        ))}
        {strong.map((t) => <li key={t} className="text-ok">{t}</li>)}
      </ul>
    </Section>
  );
}

// 作戰清單版面（11-30）：大方向 → 這個月要改的（照頁面分）→ 現在的位置 → 跟對手網站比；每塊同一種卡片和標題
function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-card px-5 py-4">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 border-b border-line pb-2.5">
        <h3 className="text-[18px] font-bold text-ink">{title}</h3>
        {note && <span className="text-[14px] text-ink3">{note}</span>}
      </div>
      {children}
    </section>
  );
}

const pagePath = (u: string) => {
  try {
    const p = decodeURIComponent(new URL(u).pathname).replace(/\/+$/, "");
    return p ? p.split("/").pop()! : "首頁";
  } catch {
    return u;
  }
};
function TodoGroups({ plan }: { plan: Plan }) {
  const names = new Map(plan.pageWords.map((w) => [w.url, pageName({ title: w.currentTitle, url: w.url })]));
  const groups = new Map<string, Plan["todos"]>();
  for (const t of plan.todos) groups.set(t.url, [...(groups.get(t.url) ?? []), t]);
  return (
    <div className="space-y-5">
      {[...groups.entries()].map(([url, ts]) => (
        <div key={url}>
          <a href={url} target="_blank" rel="noopener noreferrer" className="report-table-link text-[16px] font-bold">
            {names.get(url) ?? pagePath(url)} ↗
          </a>
          <ul className="mt-1.5 divide-y divide-line">
            {ts.map((t, i) => (
              <li key={i} className="grid grid-cols-[52px_1fr_auto] items-baseline gap-x-3 py-2">
                <span className={`justify-self-start rounded-full px-2.5 py-0.5 text-[13px] font-bold ${TONE[t.priority]}`}>{t.priority}</span>
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{t.todo}</p>
                  {t.suggest && <p className="mt-0.5 text-[14px] text-ink3">草稿：{t.suggest}</p>}
                </div>
                <span className="text-[14px] text-ink3">{t.role}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

const rankText = (r: number | null | "failed") => (r === "failed" ? "查詢失敗" : r === null ? "第一頁沒有" : `第 ${r} 名`);

export function LinePlan({ jobId }: { jobId: string }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [lines, setLines] = useState<LineCandidate[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [rivals, setRivals] = useState(() => Array.from({ length: MAX_NAMED_RIVALS }, () => ({ name: "", url: "" })));
  const [focus, setFocus] = useState("");
  const [busy, setBusy] = useState<"" | "load" | "lines" | "run">("load");
  const [step, setStep] = useState("");
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);

  // 輪詢：跑的時候每 3 秒看一次；開始跑之後 setTick 再觸發
  useEffect(() => {
    let alive = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const again = (ms: number) => {
      t = setTimeout(() => setTick((n) => n + 1), ms);
    };
    fetch(`/api/geo/line-plan?jobId=${encodeURIComponent(jobId)}`)
      .then((r) => r.json())
      .then((d: { running?: boolean; step?: string; error?: string; plan?: Plan | null }) => {
        if (!alive) return;
        if (d.running) {
          setBusy("run");
          setStep(d.step ?? "");
          again(3000);
          return;
        }
        setBusy("");
        if (d.error) setErr(d.error);
        else if (d.plan) {
          setPlan(d.plan);
          if (tick > 0) setLines(null);
        }
      })
      .catch(() => alive && again(6000));
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [jobId, tick]);

  const id = (l: string, k: string) => `${l}|${k}`;
  async function loadLines() {
    setBusy("lines");
    setErr("");
    try {
      const r = await fetch(`/api/geo/line-plan?mode=lines&jobId=${encodeURIComponent(jobId)}&focus=${encodeURIComponent(focus.trim())}`);
      const d = (await r.json()) as { lines?: LineCandidate[]; error?: string };
      if (!d.lines) setErr(d.error ?? "讀不到產品線");
      else {
        setLines(d.lines);
        setPicked(new Set([0, 1].flatMap((n) => d.lines!.flatMap((l) => l.keywords.slice(n, n + 1).map((k) => id(l.name, k.keyword)))).slice(0, MAX_LINE_KEYWORDS)));
      }
    } catch {
      setErr("連線失敗，請再試一次");
    }
    setBusy("");
  }
  async function run() {
    if (!lines) return;
    setErr("");
    setBusy("run");
    const picks = lines.flatMap((l) => l.keywords.filter((k) => picked.has(id(l.name, k.keyword))).map((k) => ({ line: l.name, pages: l.pages, keyword: k.keyword, words: k.words })));
    try {
      const r = await fetch("/api/geo/line-plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId, picks, rivals }) });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) {
        setErr(d.error ?? "沒跑起來");
        setBusy("");
        return;
      }
      setTick((n) => n + 1);
    } catch {
      setErr("連線失敗，請再試一次");
      setBusy("");
    }
  }

  const full = picked.size >= MAX_LINE_KEYWORDS;
  return (
    <div className="space-y-5">
      {err && <p className="rounded-lg border border-fail/30 bg-fail/5 px-4 py-3 text-[15px] text-fail">✗ {err}</p>}
      {busy === "run" && <p className="rounded-lg border border-line bg-card px-4 py-3 text-[16px] text-ink">{step || "開始…"}（約 5～10 分鐘，可以先看別頁）</p>}

      {busy !== "run" && busy !== "load" && !lines && !plan && (
        <div className="flex flex-wrap items-center gap-3">
          <input
            value={focus}
            maxLength={16}
            aria-label="只看哪一塊"
            placeholder="只看哪一塊，例如：臉部保養（可不填）"
            onChange={(e) => setFocus(e.target.value)}
            className="w-[340px] rounded-lg border border-line bg-paper px-3 py-2.5 text-[15px] text-ink"
          />
          <button type="button" onClick={() => void loadLines()} disabled={busy === "lines"} className="btn-lime px-5 py-2.5 text-[15px]">
            {busy === "lines" ? "讀選單中…" : plan ? "重新選產品線" : "選產品線"}
          </button>
        </div>
      )}

      {lines && busy !== "run" && (
        <div className="space-y-4 rounded-xl border border-line bg-card p-5">
          {lines.map((l) => (
            <div key={l.name}>
              <p className="text-[16px] font-bold text-ink">{l.name}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {l.keywords.map((k) => {
                  const key = id(l.name, k.keyword);
                  const on = picked.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={on}
                      disabled={!on && full}
                      onClick={() => setPicked((s) => { const n = new Set(s); if (on) n.delete(key); else n.add(key); return n; })}
                      className={`rounded-full border px-3 py-1.5 text-[15px] ${on ? "border-ink bg-ink text-paper" : "border-line bg-paper text-ink2 disabled:opacity-40"}`}
                    >
                      {on ? "✓ " : ""}
                      {k.keyword}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="space-y-2 border-t border-line pt-4">
            <p className="text-[16px] font-bold text-ink">一定要比的對手</p>
            <p className="text-[14px] text-ink3">可不填。其他同業會從 AI 推薦名單自動找，一起比。</p>
            {rivals.map((r, i) => (
              <div key={i} className="grid grid-cols-2 gap-3">
                {(["name", "url"] as const).map((f) => (
                  <input
                    key={f}
                    value={r[f]}
                    aria-label={`對手 ${i + 1} ${f === "name" ? "名稱" : "網址"}`}
                    placeholder={f === "name" ? "品牌名" : "官網網址"}
                    onChange={(e) => setRivals((rs) => rs.map((x, j) => (j === i ? { ...x, [f]: e.target.value } : x)))}
                    className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-[15px] text-ink"
                  />
                ))}
              </div>
            ))}
          </div>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => setLines(null)} className="report-table-link text-[15px]">重選</button>
            <button type="button" onClick={() => void run()} disabled={picked.size === 0} className="btn-lime px-5 py-2.5 text-[15px] disabled:opacity-50">
              開始跑 {picked.size} 個字
            </button>
            <span className="text-[14px] text-ink3">
              最多 {MAX_LINE_KEYWORDS} 個，預估 US${estimateUsd(picked.size).toFixed(2)}
            </span>
          </div>
        </div>
      )}

      {plan && busy !== "run" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-ink3">
              {new Date(plan.checkedAt).toLocaleDateString("zh-TW")} 查・{plan.keywords.map((k) => k.keyword).join("、")}
            </p>
            <a href={`/api/geo/line-plan/sheet?jobId=${encodeURIComponent(jobId)}`} className="btn-lime px-5 py-2.5 text-[15px]">
              開成 Google 試算表
            </a>
          </div>

          {!!plan.directions?.length && (
            <Section title="大方向" note="3～6 個月，每條附這次查到的依據">
              <ol className="divide-y divide-line">
                {plan.directions.map((d, i) => (
                  <li key={d.title} className="grid grid-cols-[28px_1fr] gap-x-2 py-4 first:pt-0 last:pb-0">
                    <span className="text-[16px] font-bold text-ink3">{i + 1}</span>
                    <div className="min-w-0">
                      <p className="text-[16px] font-bold text-ink">{d.title}</p>
                      <p className="mt-1 max-w-[72ch] text-ink2">{d.why}</p>
                      {d.evidence.length > 0 && (
                        <ul className="mt-1.5 list-disc pl-5 text-[14px] text-ink3">
                          {d.evidence.map((e) => <li key={e}>{e}</li>)}
                        </ul>
                      )}
                      <p className="mt-1.5 text-[14px] text-ink3">三個月後看：{d.check}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </Section>
          )}

          <Section title="這個月要改的" note="照頁面分，點頁名開那一頁">
            <TodoGroups plan={plan} />
          </Section>

          <Section title="現在的位置" note="Google 第一頁和三家 AI 有沒有推你">
            <div className="-mx-5 overflow-x-auto">
              <table className="w-full min-w-[720px] text-[15px]">
                <thead className="text-left text-[14px] text-ink3">
                  <tr>
                    <th className="px-5 py-2 font-medium">關鍵字</th>
                    <th className="px-3 py-2 font-medium">Google</th>
                    <th className="px-3 py-2 font-medium">Google 前面是誰</th>
                    {["Perplexity", "ChatGPT", "Google AI"].map((e) => (
                      <th key={e} className="px-3 py-2 font-medium">{e}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {plan.keywords.map((k) => (
                    <tr key={k.line + k.keyword} className="border-t border-line">
                      <td className="px-5 py-2.5 font-semibold text-ink">{k.keyword}</td>
                      <td className="px-3 py-2.5">{rankText(k.rank)}</td>
                      <td className="px-3 py-2.5 text-ink2">{k.top.filter((t) => !t.isSelf && !t.isPlatform && (typeof k.rank !== "number" || t.rank < k.rank)).slice(0, 3).map((t) => t.domain).join("、") || "—"}</td>
                      {k.ai.map((a) => (
                        <td key={a.engine} className={`px-3 py-2.5 ${a.state === "named" ? "text-ok" : a.state === "not" ? "text-fail" : "text-ink3"}`}>
                          {AI_TEXT[a.state]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          {plan.rivals.length > 0 && <RivalSummary plan={plan} />}

          {plan.notes.length > 0 && <p className="text-[14px] text-ink3">⚠ {plan.notes.join("；")}</p>}

          {!lines && (
            <details className="rounded-xl border border-line bg-card px-5 py-3">
              <summary className="cursor-pointer text-[15px] text-ink2">換產品線重跑</summary>
              <div className="mt-3">
        <div className="flex flex-wrap items-center gap-3">
              <input
                value={focus}
                maxLength={16}
                aria-label="只看哪一塊"
                placeholder="只看哪一塊，例如：臉部保養（可不填）"
                onChange={(e) => setFocus(e.target.value)}
                className="w-[340px] rounded-lg border border-line bg-paper px-3 py-2.5 text-[15px] text-ink"
              />
              <button type="button" onClick={() => void loadLines()} disabled={busy === "lines"} className="btn-lime px-5 py-2.5 text-[15px]">
                {busy === "lines" ? "讀選單中…" : plan ? "重新選產品線" : "選產品線"}
              </button>
            </div>
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}
