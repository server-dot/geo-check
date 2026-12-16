"use client";

// ── SEO 健檢：關鍵字排名＋為什麼排不上去 ─────────────────────
// 11-18 小積木：「目前 SEO 還是很陽春」。照 GEO 的流程：自己填 ≤3 個關鍵字 → Google 第一頁 →
// 你排第幾、前 10 名是誰 → 你最接近的頁跟前 3 名同業比，這頁具體要補什麼（lib/seo-keyword-rank.ts）。
// 第一眼：關鍵字＋名次；前 10 名一行一家；建議用條列，依據小字放後面（11-21 報告太多字）。

import { useEffect, useState } from "react";
import type { Direction, KeywordCandidate, KeywordRank } from "@/lib/seo-keyword-rank";
import { needsNewPage } from "@/lib/seo-new-page";
import { LockStrip } from "./LockStrip";

const MAX = 3;

// 11-18 小積木看第一版：「我要怎讀？」——兩欄等重、十名清單和五點建議全攤開，不知道先看哪。
// 改成固定的閱讀順序：最上面一張總表（每個關鍵字一行：排名＋一句話）→ 每個關鍵字一張卡，
// 第一眼只有「為什麼」一句＋「先補這段」一點＋建議標題；其他建議、第一頁 10 個結果收進展開（11-21 報告太多字）。

// 12-03 小積木：「好醜不直觀」。拿掉跟卡片重複的總表，最上面一句結論；
// 每個關鍵字一張卡：左邊大字名次，右邊為什麼＋先補這段＋建議標題；下面一排 10 格就是 Google 第一頁（你在哪格一眼看到）
function Headline({ rows }: { rows: KeywordRank[] }) {
  const hit = rows.filter((r) => r.selfRank).length;
  return (
    <div className="flex items-center gap-4 rounded-xl border border-line bg-card shadow-[0_1px_3px_rgba(48,60,84,.07)] px-5 py-4">
      <p className="text-[17px] font-bold text-ink">
        <span className={`mr-2 text-[28px] tabular-nums ${hit ? "text-[var(--goldInk)]" : "text-fail"}`}>
          {hit} / {rows.length}
        </span>
        個字上了 Google 第一頁
      </p>
    </div>
  );
}

// 12-11 小積木：「盡量圖像化 emoji 字少是大原則，或是細節收合」
// 第一眼：關鍵字＋名次、第一頁 10 格（logo＋網頁標題）、一句要做什麼；原因、段落收在「看細節」
// 網址解不開的社群結果 domain 只有「Reddit」這種名字，補成 .com 才抓得到 logo
const logoOf = (d: string) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(d.includes(".") ? d : `${d.toLowerCase()}.com`)}&sz=64`;

function SerpStrip({ r }: { r: KeywordRank }) {
  // 12-11 小積木：「純 icon 看不懂，至少要附上大概的網頁標題」
  return (
    <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
      {r.top.map((t) => (
        <a
          key={t.rank}
          href={t.url}
          target="_blank"
          rel="noopener noreferrer"
          title={t.title}
          style={{ textDecoration: "none" }}
          className={`flex flex-col gap-1.5 rounded-lg border p-3 ${t.isSelf ? "border-[var(--goldInk)] bg-lime/30" : "border-line bg-card hover:border-ink"}`}
        >
          <span className="flex items-center gap-2">
            <span className="text-[17px] font-bold tabular-nums text-ink">{t.rank}</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoOf(t.domain)} alt="" width={20} height={20} className="shrink-0 rounded" />
            <span className="min-w-0 truncate text-[13px] text-ink2">{t.domain.replace(/^www\./, "")}</span>
            {t.isSelf && <span className="ml-auto shrink-0 rounded bg-lime px-1.5 text-[13px] font-bold text-ink">你</span>}
          </span>
          <span className="line-clamp-2 text-[15px] leading-snug text-ink">{t.title || t.domain}</span>
        </a>
      ))}
      {!r.selfRank && (
        <span className="flex items-center justify-center gap-2 rounded-lg border-2 border-dashed border-fail p-3 text-[15px] font-bold text-fail">
          沒有你
        </span>
      )}
    </div>
  );
}

const ACTION: Record<Direction, { label: string; list: string }> = {
  write: { label: "另外寫一篇", list: "這篇要寫的段落" },
  fix: { label: "改這一頁的標題和內容", list: "要補的內容" },
  community: { label: "去討論區分享經驗", list: "可以分享什麼" },
  switch: { label: "換成客人更可能搜的字", list: "" },
};

function Result({ r, locked }: { r: KeywordRank; locked?: boolean }) {
  // 舊報告沒有 direction：沒有對應的頁＝另外寫一篇，其他＝改那一頁
  const dir: Direction = r.direction ?? (needsNewPage(r) ? "write" : "fix");
  const act = ACTION[dir];
  const main = dir === "switch" ? (r.altKeywords ?? []).join("、") : r.titleSuggestion || r.todos[0]?.what;
  const talk = r.top.filter((t) => t.isPlatform).length;
  return (
    <div id={`kw-${encodeURIComponent(r.keyword)}`} className="scroll-mt-4 rounded-xl border border-line bg-card shadow-[0_1px_3px_rgba(48,60,84,.07)] p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="text-[20px] font-bold text-ink">{r.keyword}</p>
        {r.selfRank ? (
          <span className="rounded-full bg-lime px-3 py-0.5 text-[15px] font-bold text-ink">✓ 第 {r.selfRank} 名</span>
        ) : (
          <span className="rounded-full border border-fail px-3 py-0.5 text-[15px] font-bold text-fail">✗ 不在第一頁</span>
        )}
      </div>

      <SerpStrip r={r} />

      {talk > 0 && (
        <p className="mt-3 text-[15px] text-ink2">
          第一頁 {r.top.length} 個有 <b className="text-ink">{talk} 個</b>是討論區或平台
        </p>
      )}

      {locked && (
        <div className="mt-4">
          <LockStrip source="keywords" label="原因與建議" text={`${r.selfRank ? "怎麼再往前排" : "為什麼排不上"}、該改哪一頁或另寫一篇`} />
        </div>
      )}
      {!locked && main && (
        <div className="mt-3 flex items-center gap-4 rounded-lg border border-lime/60 bg-lime/[.08] px-4 py-3">
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-[var(--goldInk)]">{act.label}{dir === "write" && needsNewPage(r) ? "，首頁不用改" : ""}</p>
            <p className="text-[17px] font-bold text-ink">{main}</p>
          </div>
        </div>
      )}

      {!locked && <details className="mt-3">
        <summary className="cursor-pointer text-[15px] font-medium text-ink2">看細節</summary>
        <div className="mt-3 space-y-5 text-[16px] leading-relaxed text-ink">
          <div>
            <p className="font-bold">為什麼</p>
            <p className="mt-1">{r.verdict || "這次沒有產生建議，可以重查一次。"}</p>
          </div>
          {r.todos.length > 0 && (
            <div>
              <p className="font-bold">{act.list}</p>
              {r.selfPage && dir === "fix" && (
                <p className="mt-1">
                  <a href={r.selfPage.url} target="_blank" rel="noopener noreferrer" className="report-table-link">
                    {r.selfPage.title.split(/[｜|]/)[0].trim() || r.selfPage.url}
                  </a>
                </p>
              )}
              <ol className="mt-1 list-decimal space-y-2 pl-6">
                {r.todos.map((t) => (
                  <li key={t.what}>
                    {t.what}
                    {t.basis && <span className="block text-[14px] text-ink2">{t.basis}</span>}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </details>}
    </div>
  );
}

export function SeoKeywords({ jobId, initial, onDone, locked }: { locked?: boolean; jobId: string | null; initial?: KeywordRank[] | null; onDone?: (r: KeywordRank[]) => void }) {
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
          <Result key={r.keyword} r={r} locked={locked} />
        ))}
        <details className="rounded-xl border border-line bg-card shadow-[0_1px_3px_rgba(48,60,84,.07)] px-5 py-3">
          <summary className="cursor-pointer text-[15px] font-medium text-ink2">換關鍵字重查</summary>
          <div className="mt-3">{picker}</div>
        </details>
      </div>
    );
  return picker;
}
