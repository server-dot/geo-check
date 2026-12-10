"use client";

// ── SEO 健檢：關鍵字排名＋為什麼排不上去 ─────────────────────
// 11-18 小積木：「目前 SEO 還是很陽春」。照 GEO 的流程：自己填 ≤3 個關鍵字 → Google 第一頁 →
// 你排第幾、前 10 名是誰 → 你最接近的頁跟前 3 名同業比，這頁具體要補什麼（lib/seo-keyword-rank.ts）。
// 第一眼：關鍵字＋名次；前 10 名一行一家；建議用條列，依據小字放後面（11-21 報告太多字）。

import { useEffect, useState } from "react";
import type { KeywordCandidate, KeywordRank } from "@/lib/seo-keyword-rank";

const MAX = 3;

// 11-18 小積木看第一版：「我要怎讀？」——兩欄等重、十名清單和五點建議全攤開，不知道先看哪。
// 改成固定的閱讀順序：最上面一張總表（每個關鍵字一行：排名＋一句話）→ 每個關鍵字一張卡，
// 第一眼只有「為什麼」一句＋「先補這段」一點＋建議標題；其他建議、第一頁 10 個結果收進展開（11-21 報告太多字）。

// 12-03 小積木：「好醜不直觀」。拿掉跟卡片重複的總表，最上面一句結論；
// 每個關鍵字一張卡：左邊大字名次，右邊為什麼＋先補這段＋建議標題；下面一排 10 格就是 Google 第一頁（你在哪格一眼看到）
function Headline({ rows }: { rows: KeywordRank[] }) {
  const hit = rows.filter((r) => r.selfRank);
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-xl border border-line bg-card shadow-[0_1px_3px_rgba(48,60,84,.07)] px-5 py-4">
      <p className="text-[17px] font-bold text-ink">
        查了 {rows.length} 個字，<span className={hit.length ? "text-[var(--goldInk)]" : "text-fail"}>{hit.length} 個</span>在 Google 第一頁
      </p>
      {hit.length > 0 && <p className="text-[15px] text-ink2">{hit.map((r) => `${r.keyword} 第 ${r.selfRank} 名`).join("、")}</p>}
    </div>
  );
}

// Google 第一頁 10 格：金色＝你、灰色＝討論區／平台、白色＝其他網站
function SerpStrip({ r }: { r: KeywordRank }) {
  return (
    <div>
      <div className="grid grid-cols-11 gap-1">
        {r.top.map((t) => (
          <a
            key={t.rank}
            href={t.url}
            target="_blank"
            rel="noopener noreferrer"
            title={`${t.rank}. ${t.domain}｜${t.title}`}
            style={{ textDecoration: "none" }}
            className={`flex h-9 flex-col items-center justify-center rounded border text-[12px] leading-tight no-underline ${t.isSelf ? "border-[var(--goldInk)] bg-lime font-bold text-ink" : t.isPlatform ? "border-line bg-inset text-ink3" : "border-line bg-card text-ink2 hover:border-ink"}`}
          >
            <span className="tabular-nums">{t.rank}</span>
            <span className="w-full truncate px-0.5 text-center text-[10px]">{t.isSelf ? "你" : t.domain.replace(/^www\./, "").split(".")[0]}</span>
          </a>
        ))}
        {!r.selfRank && (
          <span className="col-start-11 flex h-9 flex-col items-center justify-center rounded border border-dashed border-[var(--goldInk)] text-[12px] leading-tight text-[var(--goldInk)]">
            <span>你</span>
            <span className="text-[10px]">10 名外</span>
          </span>
        )}
      </div>
      <p className="mt-1 text-[12px] text-ink3">Google 第一頁：金色是你、灰色是討論區或平台</p>
      {/* 12-03 小積木：「原文呢」——標題直接列出來，點了開原文；前 3 個攤開，其他收起來 */}
      <TopList items={r.top.slice(0, 3)} />
      {r.top.length > 3 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[14px] font-medium text-ink2">第 4～{r.top.length} 名</summary>
          <TopList items={r.top.slice(3)} />
        </details>
      )}
    </div>
  );
}

function TopList({ items }: { items: KeywordRank["top"] }) {
  return (
    <ol className="mt-2 space-y-1 text-[15px]">
      {items.map((t) => (
        <li key={t.rank} className={`flex gap-2 rounded px-1.5 py-0.5 ${t.isSelf ? "bg-lime/20" : ""}`}>
          <span className="w-[1.4em] shrink-0 text-right tabular-nums text-ink3">{t.rank}</span>
          <span className="min-w-0 flex-1">
            <a href={t.url} target="_blank" rel="noopener noreferrer" className={`report-table-link ${t.isSelf ? "font-bold" : ""}`}>
              {t.title || t.domain}
            </a>
            <span className="ml-2 text-[13px] text-ink3">
              {t.domain.replace(/^www\./, "")}
              {t.isPlatform ? "・討論區／平台" : ""}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function Result({ r }: { r: KeywordRank }) {
  const [first, ...rest] = r.todos;
  return (
    <div id={`kw-${encodeURIComponent(r.keyword)}`} className="scroll-mt-4 rounded-xl border border-line bg-card shadow-[0_1px_3px_rgba(48,60,84,.07)] p-5">
      <div className="grid gap-5 sm:grid-cols-[110px_minmax(0,1fr)]">
        <div className={`flex flex-col items-center justify-center rounded-lg py-3 ${r.selfRank ? "bg-lime/25" : "bg-inset"}`}>
          {r.selfRank ? (
            <>
              <span className="text-[40px] font-bold leading-none tabular-nums text-ink">{r.selfRank}</span>
              <span className="mt-1 text-[13px] text-ink2">Google 第 {r.selfRank} 名</span>
            </>
          ) : (
            <>
              <span className="text-[22px] font-bold leading-none text-ink3">未上榜</span>
              <span className="mt-1 text-[13px] text-ink3">第一頁沒有你</span>
            </>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-[18px] font-bold text-ink">{r.keyword}</p>
          {r.verdict ? <p className="mt-1 text-[16px] leading-relaxed text-ink">{r.verdict}</p> : <p className="mt-1 text-[15px] text-ink3">這次沒有產生建議，可以重查一次。</p>}
          {first && (
            <div className="mt-3 rounded-lg border border-lime/60 bg-lime/[.08] px-4 py-3">
              <p className="text-[13px] font-semibold text-[var(--goldInk)]">先補這段</p>
              <p className="mt-0.5 text-[15px] leading-relaxed text-ink">{first.what}</p>
            </div>
          )}
          {r.titleSuggestion && (
            <p className="mt-3 text-[15px]">
              <span className="mr-2 rounded bg-inset px-2 py-0.5 text-[13px] text-ink2">建議網頁標題</span>
              <span className="font-medium text-ink">{r.titleSuggestion}</span>
            </p>
          )}
          {r.selfPage && (
            <p className="mt-2 text-[13px] text-ink3">
              要改的是這頁：
              <a href={r.selfPage.url} target="_blank" rel="noopener noreferrer" className="report-table-link">
                {r.selfPage.title.split(/[｜|]/)[0].trim() || r.selfPage.url}
              </a>
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 border-t border-line pt-4">
        <SerpStrip r={r} />
      </div>
      {rest.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[14px] font-medium text-ink2">還可以補的 {rest.length} 點</summary>
          <ul className="mt-2 space-y-2 pl-1">
            {rest.map((t) => (
              <li key={t.what} className="text-[15px] leading-relaxed text-ink">
                • {t.what}
                {t.basis && <span className="block pl-3 text-[13px] text-ink3">為什麼：{t.basis}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function SeoKeywords({ jobId, initial, onDone }: { jobId: string | null; initial?: KeywordRank[] | null; onDone?: (r: KeywordRank[]) => void }) {
  const [results, setResults] = useState<KeywordRank[] | null>(initial ?? null);
  const [cands, setCands] = useState<KeywordCandidate[] | null>(null);
  const [picked, setPicked] = useState<string[]>(initial?.map((r) => r.keyword) ?? []);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // 候選字：網站讀完由 AI 列，小白不用自己想（11-18「我的客戶是小白，哪有關鍵字的概念」）；預設勾前 3 個
  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    fetch(`/api/seo/keywords?jobId=${encodeURIComponent(jobId)}`)
      .then((r) => r.json())
      .then((d: { candidates?: KeywordCandidate[] }) => {
        if (!alive) return;
        const c = d.candidates ?? [];
        setCands(c);
        setPicked((p) => (p.length ? p : c.slice(0, MAX).map((x) => x.keyword)));
      })
      .catch(() => alive && setCands([]));
    return () => {
      alive = false;
    };
  }, [jobId]);

  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : p.length >= MAX ? p : [...p, k]));
  const addCustom = () => {
    const k = custom.trim();
    if (!k || picked.includes(k) || picked.length >= MAX) return;
    setCands((c) => [...(c ?? []), { keyword: k, who: "你自己加的" }]);
    setPicked((p) => [...p, k]);
    setCustom("");
  };

  const run = async () => {
    if (!jobId || picked.length === 0) return;
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/seo/keywords", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId, keywords: picked }) });
      const d = (await res.json()) as { seoKeywords?: KeywordRank[]; error?: string; failed?: string[] };
      if (!res.ok || !d.seoKeywords) throw new Error(d.error || "查詢失敗");
      setResults(d.seoKeywords);
      onDone?.(d.seoKeywords);
      if (d.failed?.length) setErr(`「${d.failed.join("、")}」這次沒查到，可以再查一次。`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "查詢失敗");
    } finally {
      setBusy(false);
    }
  };

  // 版面照 GEO 推薦題勾選（QuestionPicker）：單欄清單、深色勾選框、底部一顆主按鈕
  const picker = (
      <div className="rounded-xl border border-line bg-card shadow-[0_1px_3px_rgba(48,60,84,.07)] p-5">
        <h3 className="text-[16px] font-semibold text-ink">
          客人可能會搜的字 <span className="font-normal text-ink3">從你的網站推估，勾最多 {MAX} 個</span>
        </h3>
        {cands === null ? (
          <p className="mt-2 text-[15px] text-ink3">正在看你的網站，列出客人可能會搜的字…</p>
        ) : cands.length === 0 ? (
          <p className="mt-2 text-[15px] text-ink3">這次沒有列出關鍵字，可以在下面自己加。</p>
        ) : (
          <ul className="mt-2 space-y-0.5">
            {cands.map((c) => {
              const on = picked.includes(c.keyword);
              const off = !on && picked.length >= MAX;
              return (
                <li key={c.keyword}>
                  <label className={`flex gap-3 rounded-lg px-3 py-2.5 ${off ? "opacity-50" : "cursor-pointer hover:bg-paper"} ${on ? "bg-paper" : ""}`}>
                    <input type="checkbox" checked={on} disabled={off} onChange={() => toggle(c.keyword)} className="mt-[5px] h-4 w-4 shrink-0 accent-ink" />
                    <span className="min-w-0">
                      <span className="text-[16px] text-ink">{c.keyword}</span>
                      {c.who && <span className="ml-2 text-[14px] text-ink3">{c.who}</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}

        <h3 className="mt-6 text-[16px] font-semibold text-ink">自己加</h3>
        <div className="mt-2 flex gap-2">
          <input
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addCustom()}
            placeholder="想查別的字，例如：台中 n8n 外包"
            maxLength={40}
            className="min-w-0 flex-1 rounded-lg border border-line bg-paper px-3 py-2 text-[15px] text-ink"
          />
          <button type="button" onClick={addCustom} disabled={busy || !custom.trim() || picked.length >= MAX} className="rounded-lg border border-line px-4 py-2 text-[15px] font-semibold text-ink disabled:opacity-50">
            加入
          </button>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <button type="button" onClick={run} disabled={busy || picked.length === 0} className="rounded-lg bg-ink px-5 py-2.5 text-[15px] font-semibold text-paper disabled:opacity-50">
            {busy ? "查詢中，約 1 分鐘…" : results ? `重新查（${picked.length} 個）` : `查排名（${picked.length} 個）`}
          </button>
          <span className="text-[14px] text-ink3">會實際在 Google 搜一次，約 1 分鐘</span>
          {err && <p className="text-[15px] text-fail">✗ {err}</p>}
        </div>
      </div>
  );

  // 查過之後：總表 → 每個關鍵字一張卡 → 換關鍵字收在最下面
  if (results?.length)
    return (
      <div className="space-y-4">
        <Headline rows={results} />
        {results.map((r) => (
          <Result key={r.keyword} r={r} />
        ))}
        <details className="rounded-xl border border-line bg-card shadow-[0_1px_3px_rgba(48,60,84,.07)] px-5 py-3">
          <summary className="cursor-pointer text-[15px] font-medium text-ink2">換關鍵字重查</summary>
          <div className="mt-3">{picker}</div>
        </details>
      </div>
    );
  return picker;
}
