"use client";

// 網友相關問題（11-23 小積木：「關鍵字查詢」拿掉，換成網友相關搜尋問題的 tag；客戶偏小白，要大 icon、圖表、好讀）。
// 資料就是健檢時去論壇搜到的那批（跟選題畫面「網友問過的」同一份），不另外查、不花錢。
// 顯示原文標題而不是 AI 改寫過的 question：改寫版會自己補「有推薦的嗎」，不是網友原話。
// 分類是看標題用字的規則，不叫 AI；則數只是這次搜到幾則，不是搜尋量。

import { useState, type ReactNode } from "react";
import type { QuestionCandidates } from "./QuestionPicker";
import { FORUM_SITES, forumKind } from "@/lib/line-plan-view";

type Forum = QuestionCandidates["forum"][number];

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const KINDS: { id: string; label: string; color: string; icon: ReactNode }[] = [
  {
    id: "price",
    label: "在意價格",
    color: "#8a5a12",
    icon: (
      <>
        <circle cx="24" cy="24" r="17" {...stroke} />
        <path d="M29 18c-1.500-2-9-3-9.500 1.500C19 25 29.500 23 29 28.500 28.500 33 20.500 32 19 29.500M24 13v3.500M24 31.500V35" {...stroke} />
      </>
    ),
  },
  {
    id: "recommend",
    label: "想找推薦",
    color: "#1f7a4d",
    icon: <path d="M8 22h7v18H8zM15 23l8-15c4 0 5 3 4.500 6l-1 5H37c3 0 4 2 3.500 4.500l-2.500 12c-.5 2.500-2 4.500-5 4.500H15" {...stroke} />,
  },
  {
    id: "experience",
    label: "想聽別人的經驗",
    color: "#2a78d6",
    icon: (
      <>
        <path d="M6 9h26v18H17l-7 6v-6H6z" {...stroke} />
        <path d="M36 17h6v17h-4v6l-7-6H21" {...stroke} />
      </>
    ),
  },
  {
    id: "howto",
    label: "想知道怎麼做",
    color: "#6550d2",
    icon: <path d="M17 33c0-5-6-7-6-15a13 13 0 0 1 26 0c0 8-6 10-6 15zM18 38h12M20 43h8" {...stroke} />,
  },
  {
    id: "other",
    label: "其他疑問",
    color: "#5f6a80",
    icon: (
      <>
        <circle cx="24" cy="24" r="18" {...stroke} />
        <path d="M18.500 19c0-7 11-7 11-.5 0 4.500-5.500 4.500-5.500 9M24 33.500v.5" {...stroke} />
      </>
    ),
  },
];

// 平台用真正的 Logo（11-25 小積木），檔案在 public/forum；名單在 lib/line-plan-view.ts（下載檔也用）
const siteOf = (s: string): { logo: string; color: string; small?: string } => FORUM_SITES[s] ?? { logo: "", color: "#5f6a80" };

// 「[請益] 電商訂單管理系統」「#發問Line有電話客服嗎？」→ 去掉版上的分類標記
const clean = (f: Forum) => f.source.title.replace(/^\s*(?:\[[^\]]*\]|【[^】]*】|#\S{2}(?=\S))\s*/, "").trim() || f.question;
// 分類規則跟作戰清單、下載檔同一套（lib/line-plan-view.ts）
const kindOf = (f: Forum) => KINDS.find((k) => k.id === forumKind(clean(f)).id) ?? KINDS[KINDS.length - 1];

function SiteMark({ site, size }: { site: string; size: number }) {
  const s = siteOf(site);
  if (!s.logo)
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white" style={{ width: size, height: size, background: s.color, fontSize: size * 0.42 }}>
        {site.slice(0, 1)}
      </span>
    );
  const inner = s.small ? Math.min(size * 0.6, 18) : size;
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center overflow-hidden" style={{ width: size, height: size, borderRadius: size * 0.24, background: s.small }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 固定小圖 */}
      <img src={`/forum/${s.logo}.webp`} alt="" width={inner} height={inner} />
    </span>
  );
}

const FIRST = 10; // 每類先列幾則

export function ForumTags({ candidates }: { candidates: QuestionCandidates }) {
  // 舊報告只有挑題目那份
  const forum: Forum[] = candidates.forumAll?.length ? candidates.forumAll.map((source) => ({ question: source.title, source })) : candidates.forum;
  return <ForumBoard forum={forum} empty={candidates.forumFailed ? "這次論壇搜尋失敗，沒查到網友問過的問題（不代表沒人問）。" : "論壇上找不到網友問過的相關問題。"} />;
}

// 作戰清單也用這塊（12-02）：tag 前面多標產品線
export function ForumBoard({ forum, empty, label }: { forum: Forum[]; empty: string; label?: (f: Forum) => string | undefined }) {
  const [pick, setPick] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  // 12-02 小積木：「還要分平台」→ 下面的清單可以照類型分或照平台分；上面兩張卡都能點來只看那一類／那個平台
  const [by, setBy] = useState<"kind" | "site">("kind");
  if (forum.length === 0) return <p className="text-[15px] text-ink3">{empty}</p>;

  const groups = KINDS.map((k) => ({ ...k, list: forum.filter((f) => kindOf(f).id === k.id) }))
    .filter((g) => g.list.length > 0)
    .sort((a, b) => Number(a.id === "other") - Number(b.id === "other") || b.list.length - a.list.length);
  const sites = [...new Set(forum.map((f) => f.source.site))]
    .map((s) => ({ s, n: forum.filter((f) => f.source.site === s).length }))
    .sort((a, b) => b.n - a.n);
  const max = sites[0].n;
  type Group = { id: string; label: string; list: Forum[]; head: ReactNode };
  const listGroups: Group[] =
    by === "kind"
      ? groups.map((g) => ({
          id: g.id,
          label: g.label,
          list: g.list,
          head: (
            <span className="flex h-[56px] w-[56px] shrink-0 items-center justify-center rounded-full" style={{ background: `${g.color}1f`, color: g.color }}>
              <svg viewBox="0 0 48 48" width="32" height="32" aria-hidden="true">
                {g.icon}
              </svg>
            </span>
          ),
        }))
      : sites.map(({ s }) => ({ id: `site:${s}`, label: s, list: forum.filter((f) => f.source.site === s), head: <SiteMark site={s} size={56} /> }));
  const on = listGroups.some((g) => g.id === pick) ? pick : null;
  const choose = (id: string, mode: "kind" | "site") => {
    setBy(mode);
    setPick(pick === id ? null : id);
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="rounded-xl border border-line bg-card p-5">
          <p className="text-[16px] font-bold text-ink">網友在問什麼</p>
          <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-3">
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                aria-pressed={on === g.id}
                onClick={() => choose(g.id, "kind")}
                className={`flex flex-col items-center rounded-xl border-2 px-3 py-4 text-center ${on === g.id ? "border-ink bg-paper" : "border-transparent bg-paper hover:border-line"}`}
              >
                <span className="flex h-[76px] w-[76px] items-center justify-center rounded-full" style={{ background: `${g.color}1f`, color: g.color }}>
                  <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true">
                    {g.icon}
                  </svg>
                </span>
                <span className="mt-2.5 text-[15px] font-semibold text-ink">{g.label}</span>
                <span className="mt-0.5 text-[24px] font-bold leading-tight tabular-nums text-ink">
                  {g.list.length}
                  <span className="ml-1 text-[14px] font-normal text-ink3">則</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-card p-5">
          <p className="text-[16px] font-bold text-ink">在哪裡問</p>
          <ul className="mt-4 space-y-3">
            {sites.map(({ s, n }) => (
              <li key={s}>
                <button
                  type="button"
                  aria-pressed={on === `site:${s}`}
                  onClick={() => choose(`site:${s}`, "site")}
                  className={`flex w-full items-center gap-3 rounded-lg border-2 p-1 text-left ${on === `site:${s}` ? "border-ink" : "border-transparent hover:border-line"}`}
                >
                  <SiteMark site={s} size={40} />
                  <span className="w-[78px] shrink-0 text-[15px] font-medium text-ink">{s}</span>
                  <span className="h-4 min-w-0 flex-1">
                    <span className="block h-full rounded" style={{ width: `${(n / max) * 100}%`, background: siteOf(s).color }} />
                  </span>
                  <span className="w-[40px] shrink-0 text-right text-[15px] font-semibold tabular-nums text-ink">{n} 則</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex items-center gap-2 text-[15px]">
        <span className="text-ink3">清單照</span>
        {(["kind", "site"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={by === m}
            onClick={() => {
              setBy(m);
              setPick(null);
            }}
            className={`rounded-full border px-3.5 py-1 ${by === m ? "border-ink bg-ink text-paper" : "border-line bg-card text-ink2 hover:border-ink"}`}
          >
            {m === "kind" ? "類型分" : "平台分"}
          </button>
        ))}
      </div>

      {listGroups
        .filter((g) => !on || g.id === on)
        .map((g) => (
          <div key={g.id} className="flex gap-5 rounded-xl border border-line bg-card p-5">
            {g.head}
            <div className="min-w-0">
              <p className="text-[16px] font-bold text-ink">
                {g.label}
                <span className="ml-2 text-[14px] font-normal text-ink3">{g.list.length} 則</span>
              </p>
              <ul className="mt-2.5 flex flex-wrap gap-2.5">
                {(on === g.id || open.has(g.id) ? g.list : g.list.slice(0, FIRST)).map((f) => (
                  <li key={f.source.link} className="max-w-full">
                    <a
                      href={f.source.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="plain-link inline-flex max-w-full items-center gap-2.5 rounded-full border border-line bg-paper py-1.5 pr-4 pl-1.5 text-[15px] text-ink hover:border-lime-dark"
                    >
                      {by === "kind" ? <SiteMark site={f.source.site} size={28} /> : <span className="shrink-0 rounded-full px-2 py-0.5 text-[13px]" style={{ background: `${kindOf(f).color}1f`, color: kindOf(f).color }}>{kindOf(f).label}</span>}
                      <span className="sr-only">{f.source.site}：</span>
                      {label?.(f) && <span className="shrink-0 rounded bg-inset px-1.5 text-[13px] text-ink2">{label(f)}</span>}
                      <span className="min-w-0">{clean(f)}</span>
                      <span aria-hidden="true" className="shrink-0 text-ink3">↗</span>
                    </a>
                  </li>
                ))}
              </ul>
              {on !== g.id && !open.has(g.id) && g.list.length > FIRST && (
                <button type="button" onClick={() => setOpen(new Set([...open, g.id]))} className="mt-3 text-[15px] font-semibold text-ink2 underline hover:text-ink">
                  看全部（還有 {g.list.length - FIRST} 則）
                </button>
              )}
            </div>
          </div>
        ))}
      <p className="text-[13px] text-ink3">則數是這次搜到的文章數，不是搜尋量。分類依標題用字判斷，點標籤看原文。</p>
    </div>
  );
}
