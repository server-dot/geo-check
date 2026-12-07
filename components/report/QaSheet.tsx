"use client";

// ── QA 清單（只有公司帳號看得到，12-07）───────────────────
// 填客戶要的主題和題數 → ① 找題目（到論壇多找一些候選）→ 人勾要哪些 → ② 寫回答（每題回答＋推薦產品＋建議放哪頁），
// 可下載 Excel（欄位照 Relove 範本）。客戶直接給的題目不用找，貼了直接寫。邏輯在 lib/qa-sheet.ts。

import { useEffect, useRef, useState } from "react";
import { DEFAULT_QA_OPTIONS, MAX_QA, SELF_TOPIC, estimateFindUsd, type QaCandidate, type QaFound, QA_MEDICAL, QA_PAGES, QA_PLATFORMS, QA_SINCE, estimateQaUsd, parseQaInput, type QaMedical, type QaOptions, type QaPage, type QaPlatform, type QaSince, type QaSheet as Sheet } from "@/lib/qa-sheet-types";
import { cleanForumTitle } from "@/lib/line-plan-view";

type State = { running: boolean; kind: "" | "find" | "write"; step: string; error: string; sheet: Sheet | null; found: QaFound | null; forum: { title: string; link: string }[] };
type View = "input" | "pick" | "result";

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full border px-3 py-1 text-[14px] ${on ? "border-ink bg-ink text-paper" : "border-line bg-paper text-ink2 hover:border-ink"}`}>
      {on ? "✓ " : ""}
      {children}
    </button>
  );
}

export function QaSheet({ jobId }: { jobId: string }) {
  const [data, setData] = useState<State | null>(null);
  // 12-07 小積木：改成填表比較好懂——一列一個主題＋題數；客戶直接給的題目另外貼
  const [topics, setTopics] = useState<{ topic: string; count: number; brandCount: number }[]>([{ topic: "", count: 5, brandCount: 0 }]);
  // 12-07 小積木：客戶可能想設定的全部先做（平台、時間、產品、用字、就醫提醒、競品、放哪頁），之後再減
  const [opt, setOpt] = useState<QaOptions>(DEFAULT_QA_OPTIONS);
  // 12-07 小積木：問品牌本身的題目（是哪裡的品牌、評價、哪裡買…）要能選，不限主題
  const [selfCount, setSelfCount] = useState(0);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [view, setView] = useState<View | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [tick, setTick] = useState(0);
  const wasRunning = useRef(false);

  useEffect(() => {
    let alive = true;
    let t: ReturnType<typeof setTimeout>;
    const load = () =>
      fetch(`/api/geo/qa-sheet?jobId=${encodeURIComponent(jobId)}`)
        .then((r) => r.json())
        .then((d: State & { error?: string }) => {
          if (!alive) return;
          setData(d);
          if (d.error) setErr(d.error);
          if (d.running) {
            wasRunning.current = true;
            t = setTimeout(load, 3000);
            return;
          }
          // 剛跑完：找題目→去勾選；寫回答→看結果。第一次打開：有結果看結果、有候選題去勾選
          const fresh = wasRunning.current;
          wasRunning.current = false;
          if (fresh && !d.error) setView(d.kind === "find" ? "pick" : "result");
          else setView((v) => v ?? (d.sheet ? "result" : d.found ? "pick" : "input"));
          if (d.found && (fresh || !tick)) {
            setPicked(new Set(d.found.candidates.filter((c) => c.suggested).map((c) => c.link)));
            setOpt(d.found.options);
          }
        })
        .catch(() => alive && (t = setTimeout(load, 6000)));
    load();
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [jobId, tick]);

  const filled = [
    ...topics.filter((t) => t.topic.trim() && t.count > 0).map((t) => ({ topic: t.topic.trim(), count: t.count, brandCount: Math.min(t.brandCount, t.count), self: false })),
    ...(selfCount > 0 ? [{ topic: SELF_TOPIC, count: selfCount, brandCount: 0, self: true }] : []),
  ];
  const pasted = parseQaInput(text).length;
  const count = filled.reduce((n, t) => n + t.count, 0) + pasted;
  const setRow = (i: number, patch: Partial<{ topic: string; count: number; brandCount: number }>) => setTopics((ts) => ts.map((t, k) => (k === i ? { ...t, ...patch } : t)));
  async function post(body: object) {
    setErr("");
    try {
      const r = await fetch("/api/geo/qa-sheet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId, options: opt, ...body }) });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) return setErr(d.error ?? "沒跑起來");
      setData((s) => (s ? { ...s, running: true, step: "開始…" } : s));
      setTick((n) => n + 1);
    } catch {
      setErr("連線失敗，請再試一次");
    }
  }
  const find = () => post({ mode: "find", topics: filled });
  const pickedRows = (data?.found?.candidates ?? []).filter((c) => picked.has(c.link));
  const write = (rows: QaCandidate[]) => post({ mode: "write", picked: rows, questions: text });
  // 網址解碼再放（中文網址編碼後一長串 %E5…，框裡看不到題目）
  const readable = (u: string) => {
    try {
      return decodeURI(u);
    } catch {
      return u;
    }
  };
  const fillForum = () => setText((data?.forum ?? []).slice(0, MAX_QA).map((f) => `${cleanForumTitle(f.title)}\t${readable(f.link)}`).join("\n"));

  if (!data) return <p className="text-[15px] text-ink3">讀取中…</p>;
  const sheet = data.sheet;
  const found = data.found;
  const showInput = !data.running && view === "input";
  const writeCount = pickedRows.length + pasted;

  return (
    <div className="space-y-5">
      {err && <p className="rounded-lg border border-fail/30 bg-fail/5 px-4 py-3 text-[15px] text-fail">✗ {err}</p>}
      {data.running && <p className="rounded-lg border border-line bg-card px-4 py-3 text-[16px] text-ink">{data.step || "開始…"}（{data.kind === "find" ? "約 1 分鐘" : "60 題約 3 分鐘，可以先看別頁"}）</p>}

      {showInput && (
        <div className="space-y-3 rounded-xl border border-line bg-card p-5">
          <div>
            <p className="text-[16px] font-bold text-ink">客戶要哪些主題</p>
            <p className="mt-0.5 text-[14px] text-ink3">先從健檢找到的「網友相關問題」挑，某個主題不夠才另外到論壇補找（平台在「進階設定」選）</p>
          </div>
          <table className="text-[15px]">
            <thead className="text-left text-[14px] text-ink3">
              <tr>
                <th className="pb-1.5 pr-3 font-medium">主題</th>
                <th className="pb-1.5 pr-3 font-medium">題數</th>
                <th className="pb-1.5 pr-3 font-medium">其中問到品牌</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {topics.map((t, i) => (
                <tr key={i}>
                  <td className="py-1 pr-3">
                    <input
                      value={t.topic}
                      maxLength={20}
                      aria-label={`第 ${i + 1} 個主題`}
                      placeholder={i === 0 ? "例如：臉部保養" : "例如：私密處保養"}
                      onChange={(e) => setRow(i, { topic: e.target.value })}
                      className="w-[280px] rounded-lg border border-line bg-paper px-3 py-2 text-ink"
                    />
                  </td>
                  <td className="py-1 pr-3">
                    <input
                      type="number"
                      min={1}
                      max={MAX_QA}
                      value={t.count}
                      aria-label={`第 ${i + 1} 個主題的題數`}
                      onChange={(e) => setRow(i, { count: Math.max(0, Math.min(MAX_QA, Math.floor(Number(e.target.value) || 0))) })}
                      className="w-[80px] rounded-lg border border-line bg-paper px-3 py-2 text-ink"
                    />
                  </td>
                  <td className="py-1 pr-3">
                    <input
                      type="number"
                      min={0}
                      max={t.count}
                      value={t.brandCount}
                      aria-label={`第 ${i + 1} 個主題裡問到品牌的題數`}
                      onChange={(e) => setRow(i, { brandCount: Math.max(0, Math.min(t.count, Math.floor(Number(e.target.value) || 0))) })}
                      className="w-[80px] rounded-lg border border-line bg-paper px-3 py-2 text-ink"
                    />
                  </td>
                  <td className="py-1">
                    {topics.length > 1 && (
                      <button type="button" onClick={() => setTopics((ts) => ts.filter((_, k) => k !== i))} aria-label={`刪掉第 ${i + 1} 個主題`} className="px-2 text-[18px] text-ink3 hover:text-fail">
                        ×
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" onClick={() => setTopics((ts) => [...ts, { topic: "", count: 5, brandCount: 0 }])} className="report-table-link text-[15px]">
            ＋ 加一個主題
          </button>

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
            <label className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              <input type="checkbox" checked={selfCount > 0} onChange={(e) => setSelfCount(e.target.checked ? 5 : 0)} />
              也要問品牌本身的題目
            </label>
            {selfCount > 0 && (
              <input
                type="number"
                min={1}
                max={MAX_QA}
                value={selfCount}
                aria-label="品牌本身的題數"
                onChange={(e) => setSelfCount(Math.max(0, Math.min(MAX_QA, Math.floor(Number(e.target.value) || 0))))}
                className="w-[80px] rounded-lg border border-line bg-paper px-3 py-2 text-[15px] text-ink"
              />
            )}
            <span className="text-[14px] text-ink3">例如是哪裡的品牌、評價好不好、哪裡買、價格值不值得、適合誰</span>
          </div>

          <details className="border-t border-line pt-3">
            <summary className="cursor-pointer text-[15px] font-semibold text-ink2">進階設定</summary>
            <dl className="mt-3 grid grid-cols-[120px_1fr] items-start gap-x-4 gap-y-3.5 text-[15px]">
              <dt className="pt-1 text-ink3">從哪些平台找</dt>
              <dd className="flex flex-wrap gap-2">
                {(Object.keys(QA_PLATFORMS) as QaPlatform[]).map((p) => (
                  <Chip key={p} on={opt.platforms.includes(p)} onClick={() => setOpt((o) => ({ ...o, platforms: toggle(o.platforms, p).length ? toggle(o.platforms, p) : o.platforms }))}>{p}</Chip>
                ))}
              </dd>
              <dt className="pt-1 text-ink3">貼文時間</dt>
              <dd className="flex flex-wrap gap-2">
                {(Object.keys(QA_SINCE) as QaSince[]).map((k) => (
                  <Chip key={k} on={opt.since === k} onClick={() => setOpt((o) => ({ ...o, since: k }))}>{QA_SINCE[k]}</Chip>
                ))}
              </dd>
              <dt className="pt-2 text-ink3">主推產品</dt>
              <dd>
                <input value={opt.focusProducts} maxLength={300} aria-label="主推產品" placeholder="產品名的一部分，逗號隔開，例如：零痘濃萃, 黑泌肽" onChange={(e) => setOpt((o) => ({ ...o, focusProducts: e.target.value }))} className="w-full max-w-[520px] rounded-lg border border-line bg-paper px-3 py-2 text-ink" />
              </dd>
              <dt className="pt-2 text-ink3">不要帶的產品</dt>
              <dd>
                <input value={opt.skipProducts} maxLength={300} aria-label="不要帶的產品" placeholder="停賣、不想推的，例如：除毛膏" onChange={(e) => setOpt((o) => ({ ...o, skipProducts: e.target.value }))} className="w-full max-w-[520px] rounded-lg border border-line bg-paper px-3 py-2 text-ink" />
              </dd>
              <dt className="pt-1 text-ink3">用字</dt>
              <dd className="space-y-2">
                <label className="flex items-center gap-2"><input type="checkbox" checked={opt.legal} onChange={(e) => setOpt((o) => ({ ...o, legal: e.target.checked }))} />照食品、化妝品法規，不寫療效</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={opt.noRivals} onChange={(e) => setOpt((o) => ({ ...o, noRivals: e.target.checked }))} />不提其他品牌</label>
                <input value={opt.bannedWords} maxLength={300} aria-label="不能出現的字" placeholder="客戶另外不准出現的字，逗號隔開" onChange={(e) => setOpt((o) => ({ ...o, bannedWords: e.target.value }))} className="w-full max-w-[520px] rounded-lg border border-line bg-paper px-3 py-2 text-ink" />
              </dd>
              <dt className="pt-1 text-ink3">就醫提醒</dt>
              <dd className="flex flex-wrap gap-2">
                {(Object.keys(QA_MEDICAL) as QaMedical[]).map((k) => (
                  <Chip key={k} on={opt.medical === k} onClick={() => setOpt((o) => ({ ...o, medical: k }))}>{QA_MEDICAL[k]}</Chip>
                ))}
              </dd>
              <dt className="pt-1 text-ink3">網站有哪些頁</dt>
              <dd className="flex flex-wrap gap-2">
                {QA_PAGES.map((p: QaPage) => (
                  <Chip key={p} on={opt.pages.includes(p)} onClick={() => setOpt((o) => ({ ...o, pages: toggle(o.pages, p).length ? toggle(o.pages, p) : o.pages }))}>{p}</Chip>
                ))}
              </dd>
            </dl>
          </details>

          <details open={text.length > 0} className="border-t border-line pt-3">
            <summary className="cursor-pointer text-[15px] font-semibold text-ink2">客戶直接給了題目？貼在這裡{pasted > 0 && `（${pasted} 題）`}</summary>
            <div className="mt-2 space-y-2">
              {data.forum.length > 0 && (
                <button type="button" onClick={fillForum} className="report-table-link text-[14px]">
                  帶入網友相關問題（{Math.min(data.forum.length, MAX_QA)} 題）
                </button>
              )}
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={6}
                aria-label="題目"
                placeholder={"一行一題；同一行有網址就當出處，沒有就自動找原串"}
                className="w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-[15px] text-ink"
              />
            </div>
          </details>
          <div className="flex flex-wrap items-center gap-3">
            {filled.length > 0 ? (
              <button type="button" onClick={() => void find()} disabled={count > MAX_QA} className="btn-lime px-5 py-2.5 text-[15px] disabled:opacity-50">
                ① 找題目（最多 US${estimateFindUsd(filled.length, opt.platforms.length, filled.filter((t) => t.brandCount > 0 && !t.self).length).toFixed(2)}）
              </button>
            ) : (
              <button type="button" onClick={() => void write([])} disabled={pasted === 0 || pasted > MAX_QA} className="btn-lime px-5 py-2.5 text-[15px] disabled:opacity-50">
                產生 QA 清單（{pasted} 題，預估 US${estimateQaUsd(pasted).toFixed(2)}）
              </button>
            )}
            <span className={`text-[14px] ${count > MAX_QA ? "text-fail" : "text-ink3"}`}>
              {filled.length > 0 ? "先找候選題給你勾，勾完才寫回答・" : ""}最多 {MAX_QA} 題
            </span>
            {found && <button type="button" onClick={() => setView("pick")} className="report-table-link text-[15px]">回到勾選</button>}
            {sheet && <button type="button" onClick={() => setView("result")} className="report-table-link text-[15px]">看上次結果</button>}
          </div>
        </div>
      )}

      {found && !data.running && view === "pick" && (
        <div className="space-y-4 rounded-xl border border-line bg-card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[16px] font-bold text-ink">勾要寫的題目</p>
            <p className="text-[14px] text-ink3">
              {found.candidates.length} 則候選（健檢已找到 {found.candidates.filter((c) => c.fromReport).length}・補找 {found.candidates.filter((c) => c.fromReport === false).length}）・預設勾 AI 排前面的
            </p>
          </div>
          {found.targets.map((t) => {
            const list = found.candidates.filter((c) => c.topic === t.topic);
            const on = list.filter((c) => picked.has(c.link));
            const brandOn = on.filter((c) => c.aboutBrand).length;
            return (
              <section key={t.topic}>
                <p className="border-b border-line pb-1.5 text-[15px] font-bold text-ink">
                  {t.topic}
                  <span className={`ml-2 text-[14px] font-normal ${on.length === t.count ? "text-ok" : "text-ink3"}`}>
                    已勾 {on.length} / 要 {t.count} 題{t.brandCount ? `（問到品牌 ${brandOn} / ${t.brandCount}）` : ""}
                  </span>
                </p>
                {list.length === 0 && <p className="py-2 text-[14px] text-ink3">這個主題沒找到網友發問（不代表沒人問），可以換個說法再找。</p>}
                <ul className="divide-y divide-line">
                  {list.map((c) => (
                    <li key={c.link}>
                      <label className="flex cursor-pointer items-start gap-3 py-2">
                        <input type="checkbox" className="mt-1.5" checked={picked.has(c.link)} onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(c.link)) n.delete(c.link); else n.add(c.link); return n; })} />
                        <span className="min-w-0">
                          <span className="font-semibold text-ink">{c.question}</span>
                          {c.aboutBrand && <span className="ml-2 rounded-full bg-inset px-2 py-0.5 text-[12px] text-ink2">問到品牌</span>}
                          {c.fromReport === false && <span className="ml-2 rounded-full bg-inset px-2 py-0.5 text-[12px] text-ink2">補找的</span>}
                          <span className="mt-0.5 block text-[13px] text-ink3">
                            {c.site}：
                            <a href={c.link} target="_blank" rel="noopener noreferrer" className="report-table-link" onClick={(e) => e.stopPropagation()}>{c.title} ↗</a>
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {found.notes.length > 0 && <p className="text-[14px] text-ink3">⚠ {found.notes.join("；")}</p>}
          {pasted > 0 && <p className="text-[14px] text-ink2">另外會一起寫你貼的 {pasted} 題。</p>}
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <button type="button" onClick={() => void write(pickedRows)} disabled={writeCount === 0 || writeCount > MAX_QA} className="btn-lime px-5 py-2.5 text-[15px] disabled:opacity-50">
              ② 寫回答（{writeCount} 題，預估 US${estimateQaUsd(writeCount).toFixed(2)}）
            </button>
            <button type="button" onClick={() => setView("input")} className="report-table-link text-[15px]">回上一步改主題或設定</button>
            {sheet && <button type="button" onClick={() => setView("result")} className="report-table-link text-[15px]">看上次結果</button>}
          </div>
        </div>
      )}

      {sheet && !data.running && view === "result" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-ink3">
              {new Date(sheet.checkedAt).toLocaleDateString("zh-TW")} 產生・{sheet.rows.length} 題・讀了 {sheet.products} 個商品頁
              {sheet.options && `・從 ${sheet.options.platforms.join("、")} 找・${QA_SINCE[sheet.options.since]}`}
            </p>
            <div className="flex flex-wrap gap-2.5">
              <a href={`/api/geo/qa-sheet/export?jobId=${encodeURIComponent(jobId)}`} className="btn-lime px-5 py-2.5 text-[15px]">下載 Excel</a>
              {found && <button type="button" onClick={() => setView("pick")} className="rounded-lg border border-line bg-card px-5 py-2.5 text-[15px] font-semibold text-ink hover:border-ink">改勾選重寫</button>}
              <button type="button" onClick={() => setView("input")} className="rounded-lg border border-line bg-card px-5 py-2.5 text-[15px] font-semibold text-ink hover:border-ink">換主題重找</button>
            </div>
          </div>
          <div className="-mx-1 overflow-x-auto rounded-xl border border-line bg-card">
            <table className="w-full min-w-[980px] text-[15px]">
              <thead className="text-left text-[14px] text-ink3">
                <tr>
                  <th className="px-4 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">分類</th>
                  <th className="px-3 py-2 font-medium">問題</th>
                  <th className="px-3 py-2 font-medium">回答</th>
                  <th className="px-3 py-2 font-medium">推薦產品</th>
                  <th className="px-3 py-2 font-medium">放哪頁</th>
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((r, i) => (
                  <tr key={i} className="border-t border-line align-top">
                    <td className="px-4 py-3 text-ink3">{i + 1}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-ink2">
                      {r.category || "—"}
                      {r.type === "問到品牌" && <span className="mt-1 block text-[13px] text-ink3">問到{sheet.brand}</span>}
                    </td>
                    <td className="w-[24%] px-3 py-3">
                      <p className="font-semibold text-ink">{r.question}</p>
                      {r.source && (
                        <a href={r.source.link} target="_blank" rel="noopener noreferrer" className="report-table-link mt-1 inline-block text-[13px]">
                          {r.source.site} 原串 ↗
                        </a>
                      )}
                    </td>
                    <td className="w-[40%] px-3 py-3 text-ink2">
                      {r.answer || <span className="text-ink3">—</span>}
                      {r.note && <p className="mt-1 text-[13px] text-ink3">⚠ {r.note}</p>}
                    </td>
                    <td className="px-3 py-3">
                      {r.products.length ? (
                        <ul className="space-y-1">
                          {r.products.map((p) => (
                            <li key={p.url}>
                              <a href={p.url} target="_blank" rel="noopener noreferrer" className="report-table-link text-[14px]">{p.name}</a>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-ink3">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-ink2">{r.pages.join("、") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {sheet.notes.length > 0 && <p className="text-[14px] text-ink3">⚠ {sheet.notes.join("；")}</p>}
        </>
      )}
    </div>
  );
}
