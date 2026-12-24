"use client";

// ── 產品線作戰清單（只有公司帳號看得到）─────────────────────
// 要按「產生作戰清單」才跑（12-04 起不自動跑）；也能自己選產品線 → 待辦清單＋下載報告（HTML）或 Excel。邏輯在 lib/line-plan.ts。

import { useEffect, useState } from "react";
import { MAX_LINE_KEYWORDS, MAX_NAMED_RIVALS, estimateUsd, type LineCandidate, type LinePlan as BasePlan } from "@/lib/line-plan-types";
import { AI_TEXT, aiStateOf, planEngines, cleanForumTitle, forumAdvice, planSelfForms, pagePath, rankText, fallbackPageName, pageKind, samePage, cleanPageName, uniqueLabels, RIVAL_LEGEND, RIVAL_MARK_TEXT, rivalMatrix, topHref, type RivalMark, topSplit, topTitle, type PlanForumPost, type TopHit } from "@/lib/line-plan-view";
import { ForumBoard } from "./ForumTags";

type Plan = BasePlan & { forumPosts?: PlanForumPost[] };

const TONE: Record<string, string> = { 高: "bg-fail/10 text-fail", 中: "bg-warn/15 text-warn", 低: "bg-inset text-ink2" };
// 網友這塊的建議（12-02）：規則在 lib/line-plan-view.ts forumAdvice，下載的 HTML 也用
function HitList({ hits, start = 1 }: { hits: TopHit[]; start?: number }) {
  return (
    <ol start={start} className="list-decimal space-y-1 pl-5">
      {hits.map((t) => (
        <li key={t.rank + t.url}>
          <a href={topHref(t)} target="_blank" rel="noopener noreferrer" className="plain-link" style={{ color: "var(--ink)" }}>
            {topTitle(t)}
          </a>{" "}
          <span className="text-[13px] text-ink3">
            {t.domain}
            {t.isSelf ? "（你）" : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}

function TopHits({ top }: { top: TopHit[] }) {
  if (!top.length) return <>—</>;
  const { first, rest } = topSplit(top);
  return (
    <div className="min-w-[260px]">
      <HitList hits={first} />
      {rest.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[14px] text-ink3">看第 4～{3 + rest.length} 名</summary>
          <HitList hits={rest} start={4} />
        </details>
      )}
    </div>
  );
}

function ForumAdviceList({ plan }: { plan: Plan }) {
  const advice = forumAdvice(plan.forumPosts ?? [], plan.brand, [...new Set(plan.keywords.map((k) => k.line))], planSelfForms(plan));
  if (!advice.length) return null;
  return (
    <div className="mb-5 rounded-xl bg-paper px-5 py-4">
      <p className="text-[16px] font-bold text-ink">建議</p>
      <ol className="mt-2 list-decimal space-y-3 pl-5">
        {advice.map((a) => (
          <li key={a.title}>
            <p className="font-semibold text-ink">{a.title}</p>
            <p className="mt-0.5 text-[15px] text-ink2">{a.why}</p>
            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[14px]">
              {a.examples.map((f) => (
                <a key={f.link + f.title} href={f.link} target="_blank" rel="noopener noreferrer" className="report-table-link">
                  {f.site}：{cleanForumTitle(f.title)} ↗
                </a>
              ))}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}

const REPICK_ARCHIVED = true;

// 跟對手網站比（12-09 改表格）：判斷在 lib/line-plan-view.ts rivalMatrix，下載的 HTML 也用
const MARK_CLS: Record<RivalMark, string> = { yes: "text-ok", some: "text-warn", no: "text-fail", na: "text-ink3 font-normal" };
const hostOf = (u: string) => {
  try {
    return new URL(u).hostname;
  } catch {
    return "";
  }
};
function BrandHead({ name, url, self }: { name: string; url: string; self?: boolean }) {
  const host = hostOf(url);
  return (
    <th className={`px-3 pb-2 align-bottom text-[13px] font-semibold text-ink ${self ? "bg-[#fcb41814]" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 各網站小 Logo */}
      {host && <img src={`https://www.google.com/s2/favicons?domain=${host}&sz=64`} alt="" width={22} height={22} className="mx-auto mb-1 rounded border border-line bg-white" />}
      {self ? `${name}（你）` : <a href={url} target="_blank" rel="noopener noreferrer" className="report-table-link">{name}</a>}
    </th>
  );
}
function RivalSummary({ plan }: { plan: Plan }) {
  const mx = rivalMatrix(plan);
  if (!mx.rows.length || !mx.cols.length) return null;
  return (
    <Section title="跟對手網站比" note={`打開你和 AI 推薦的 ${mx.cols.length} 家同業的商品頁，看客人買之前想知道的東西有沒有寫`}>
      <div className="overflow-x-auto">
        <table className="w-full text-center">
          <thead>
            <tr className="border-b border-line">
              <th />
              <BrandHead name={plan.brand} url={mx.selfUrl} self />
              {mx.cols.map((c) => <BrandHead key={c.name} name={c.name} url={c.url} />)}
            </tr>
          </thead>
          <tbody>
            {mx.rows.map((r) => (
              <tr key={r.label} className="border-b border-line last:border-0">
                <td className="px-3 py-2.5 text-left font-semibold text-ink">{r.label}</td>
                <td className={`bg-[#fcb41814] px-3 py-2.5 text-[18px] font-bold ${MARK_CLS[r.self.mark]}`} title={r.self.text}>{RIVAL_MARK_TEXT[r.self.mark]}</td>
                {r.cells.map((c, i) => (
                  <td key={i} className={`px-3 py-2.5 text-[18px] font-bold ${MARK_CLS[c.mark]}`} title={c.text}>{RIVAL_MARK_TEXT[c.mark]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[14px] text-ink3">
        {RIVAL_LEGEND}
        {mx.unread.length > 0 && `　｜　${mx.unread.join("、")} 的網站打不開，沒有列`}
      </p>
    </Section>
  );
}

// 作戰清單版面（11-30）：大方向 → 改善細項（照頁面分）→ 現在的位置 → 跟對手網站比；每塊同一種卡片和標題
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

function TodoGroups({ plan }: { plan: Plan }) {
  const names = new Map(plan.pageWords.filter((w) => w.currentTitle).map((w) => [samePage(w.url), cleanPageName(w.currentTitle, w.url, plan.brand)]));
  // 讀不到標題的頁（91APP 的頁面靠網頁程式畫）：用產品線名稱叫它，不要只秀一串數字
  const pageLabel = (url: string, ts: Plan["todos"]) => names.get(url) ?? (pagePath(url) === "首頁" ? "首頁" : fallbackPageName(url, ts[0]));
  const groups = new Map<string, Plan["todos"]>();
  // 「https://x.com」跟「https://x.com/」是同一頁
  for (const t of plan.todos) {
    const k = samePage(t.url);
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const labels = uniqueLabels([...groups.entries()], pageLabel);
  return (
    <div className="space-y-5">
      {[...groups.entries()].map(([url, ts]) => (
        <div key={url}>
          <a href={url} target="_blank" rel="noopener noreferrer" className="report-table-link text-[16px] font-bold">
            {labels.get(url) ?? pageLabel(url, ts)} ↗
          </a>
          {pagePath(url) !== "首頁" && <span className="ml-2 rounded bg-[#eef0f4] px-2 py-0.5 text-[13px] text-ink2">{pageKind(url)}</span>}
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
        setPicked(new Set([0, 1].flatMap((n) => d.lines!.flatMap((l) => l.keywords.filter((k) => !k.off).slice(n, n + 1).map((k) => id(l.name, k.keyword)))).slice(0, MAX_LINE_KEYWORDS)));
      }
    } catch {
      setErr("連線失敗，請再試一次");
    }
    setBusy("");
  }
  async function run(auto = false) {
    if (!auto && !lines) return;
    setErr("");
    setBusy("run");
    const picks = (lines ?? []).flatMap((l) => l.keywords.filter((k) => picked.has(id(l.name, k.keyword))).map((k) => ({ line: l.name, pages: l.pages, keyword: k.keyword, words: k.words })));
    try {
      const r = await fetch("/api/geo/line-plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(auto ? { jobId, auto: true } : { jobId, picks, rivals }) });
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
      {busy === "run" && <p className="rounded-lg border border-line bg-card px-4 py-3 text-[16px] text-ink">{step || "開始…"}（約 10～30 分鐘，可以先看別頁）</p>}

      {busy !== "run" && busy !== "load" && !lines && !plan && (
        <div className="space-y-3">
          {/* 12-04 小積木：不再健檢完自動跑，要按才跑，按鈕寫預估花費 */}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void run(true)} className="btn-lime px-5 py-2.5 text-[15px]">
              產生作戰清單（預估 US${estimateUsd(MAX_LINE_KEYWORDS).toFixed(2)}）
            </button>
            <span className="text-[14px] text-ink3">自動挑 {MAX_LINE_KEYWORDS} 個字；要自己挑產品線用下面</span>
          </div>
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
                      {k.off && <span className="ml-1.5 text-[13px] opacity-80">・{k.off}</span>}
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
              開始跑 {picked.size} 個字（預估 US${estimateUsd(picked.size).toFixed(2)}）
            </button>
            <span className="text-[14px] text-ink3">最多 {MAX_LINE_KEYWORDS} 個</span>
          </div>
        </div>
      )}

      {plan && busy !== "run" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-ink3">
              {new Date(plan.checkedAt).toLocaleDateString("zh-TW")} 查・{plan.keywords.map((k) => k.keyword).join("、")}
            </p>
            {/* 12-02 小積木：用戶選要報告版（HTML）還是 Excel，不再開 Google 試算表 */}
            <div className="flex flex-wrap gap-2.5">
              <a href={`/api/geo/line-plan/export?format=html&jobId=${encodeURIComponent(jobId)}`} className="btn-lime px-5 py-2.5 text-[15px]">
                下載報告（HTML）
              </a>
              <a href={`/api/geo/line-plan/export?format=xlsx&jobId=${encodeURIComponent(jobId)}`} className="rounded-lg border border-line bg-card px-5 py-2.5 text-[15px] font-semibold text-ink hover:border-ink">
                下載 Excel
              </a>
            </div>
          </div>

          <Section title="逐頁修改清單" note="照網頁分，點頁名打開那一頁">
            <TodoGroups plan={plan} />
          </Section>

          <Section title="AI 搜尋能見度" note="我們依你的網站挑了幾個客人會搜的關鍵字，替你拿去問 AI、查 Google，看有沒有出現你">
            <div className="-mx-5 overflow-x-auto">
              <table className="w-full min-w-[720px] text-[15px]">
                <thead className="text-left text-[14px] text-ink3">
                  <tr>
                    <th className="px-5 py-2 font-medium">關鍵字</th>
                    <th className="px-3 py-2 font-medium">Google</th>
                    <th className="px-3 py-2 font-medium">Google 排在前面的網頁</th>
                    {planEngines([...plan.keywords, ...(plan.asked ?? [])]).map((e) => (
                      <th key={e} className="px-3 py-2 font-medium">{e === "Google" ? "Google AI" : e}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {plan.keywords.map((k) => (
                    <tr key={k.line + k.keyword} className="border-t border-line">
                      <td className="px-5 py-2.5 font-semibold text-ink">{k.keyword}</td>
                      <td className="px-3 py-2.5">{rankText(k.rank)}</td>
                      <td className="px-3 py-2.5 align-top text-ink2"><TopHits top={k.top} /></td>
                      {planEngines([...plan.keywords, ...(plan.asked ?? [])]).map((e) => ({ engine: e, state: aiStateOf(k, e) })).map((a) => (
                        <td key={a.engine} className={`px-3 py-2.5 ${a.state === "named" ? "text-ok" : a.state === "not" ? "text-fail" : "text-ink3"}`}>
                          {AI_TEXT[a.state]}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {(plan.asked ?? []).length > 0 && (
                    <tr className="border-t border-line bg-inset">
                      <td colSpan={3 + planEngines([...plan.keywords, ...(plan.asked ?? [])]).length} className="px-5 py-2 text-[14px] font-semibold text-ink2">健檢時問過的題目（沒重問，所以沒有 Google 名次）</td>
                    </tr>
                  )}
                  {(plan.asked ?? []).map((q) => (
                    <tr key={q.question} className="border-t border-line">
                      <td className="px-5 py-2.5 font-semibold text-ink">{q.question}</td>
                      <td className="px-3 py-2.5 text-ink3">—</td>
                      <td className="px-3 py-2.5 text-ink3">—</td>
                      {planEngines([...plan.keywords, ...(plan.asked ?? [])]).map((e) => ({ engine: e, state: aiStateOf(q, e) })).map((a) => (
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

          <div id="lp-forum" className="scroll-mt-6">
            <Section title="網友在問什麼" note="網友在 PTT、Dcard 等論壇問過、跟你產品有關的問題；點標題看原文">
              <ForumAdviceList plan={plan} />
              <ForumBoard
                forum={(plan.forumPosts ?? []).map((f) => ({ question: f.title, source: f }))}
                label={(f) => (f.source as PlanForumPost).line}
                empty="這次沒搜到跟這幾條產品線有關的網友發問（不代表沒人問）。"
              />
            </Section>
          </div>

          {plan.rivals.length > 0 && <RivalSummary plan={plan} />}

          {/* 12-10 Belle：方略放最下面，積木能服務的（逐頁修改）往上 */}
          {!!plan.directions?.length && (
            <Section title="品牌作戰方略" note="接下來 3～6 個月先做這幾件事">
              <ol className="divide-y divide-line">
                {plan.directions.map((d, i) => (
                  <li key={d.title} className="grid grid-cols-[28px_1fr] gap-x-2 py-4 first:pt-0 last:pb-0">
                    <span className="text-[16px] font-bold text-ink3">{i + 1}</span>
                    <div className="min-w-0">
                      <p className="text-[16px] font-bold text-ink">{d.title}</p>
                      <p className="mt-1 max-w-[72ch] text-ink2">
                        {d.why}
                        {/心得|口碑|社群/.test(d.title) && !!plan.forumPosts?.length && (
                          <a href="#lp-forum" className="report-table-link ml-1.5 text-[14px]">看網友在問什麼 ↑</a>
                        )}
                      </p>
                      <p className="mt-1.5 text-[14px] text-ink3">三個月後看：{d.check}</p>
                      {d.evidence.length > 0 && (
                        <details className="mt-1 text-[14px] text-ink3">
                          <summary className="cursor-pointer">看依據</summary>
                          <ul className="mt-1 list-disc pl-5">
                            {d.evidence.map((e) => <li key={e}>{e}</li>)}
                          </ul>
                        </details>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </Section>
          )}

          {/* 12-09 小積木：「這次沒查到的部分」不用標示；「換產品線重跑」看不懂，先封存（REPICK_ARCHIVED 改 false 就回來） */}
          {!REPICK_ARCHIVED && !lines && (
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
