import type { LinePlan } from './line-plan-types';
import { pageName } from './line-plan-types';
import { AI_TEXT, FORUM_KINDS, FORUM_SITES, cleanForumTitle, forumAdvice, forumKind, type ForumAdvice, pagePath, rankText, rivalSentences, topSplit, topTitle, type PlanForumPost, type TopHit } from './line-plan-view';

// 作戰清單「下載報告（HTML）」：一個檔案就能打開，不用登入、不連我們的網站。
// 12-02 小積木：用戶可以選報告版（HTML）或 Excel。報告版「多點圖、不要細節到太誇張」：
// 先看圖和大數字，依據、完整清單收起來或留給 Excel。

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const link = (url: string, text: string) => (/^https?:\/\//.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text));
const hitLi = (t: TopHit) => `<li><a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(topTitle(t))}</a> <span class="muted">${esc(t.domain)}${t.isSelf ? '（你）' : ''}</span></li>`;
const topsHtml = (top: TopHit[]) => {
  if (!top.length) return '<span class="muted">—</span>';
  const { first, rest } = topSplit(top);
  return `<ol>${first.map(hitLi).join('')}</ol>${rest.length ? `<details><summary>看第 4～${3 + rest.length} 名</summary><ol start="4">${rest.map(hitLi).join('')}</ol></details>` : ''}`;
};
// 健檢時問過的題目：沒查 Google，只有三家 AI
const askedHtml = (rows: NonNullable<LinePlan['asked']>) =>
  rows.length
    ? `<tr><td colspan="6" class="sub">健檢時問過的題目（沒重問）</td></tr>${rows
        .map((q) => `<tr><td class="b">${esc(q.question)}</td><td class="muted">—</td><td class="muted">—</td>${q.ai.map((a) => `<td class="nowrap ${a.state === 'named' ? 'y' : a.state === 'not' ? 'n' : 'muted'}">${AI_TEXT[a.state]}</td>`).join('')}</tr>`)
        .join('')}`
    : '';
const section = (id: string, title: string, note: string, body: string) =>
  `<section id="${id}"><div class="h"><h2>${esc(title)}</h2>${note ? `<span>${esc(note)}</span>` : ''}</div>${body}</section>`;

// 類型圖示（跟報告「網友相關問題」同一組）
const ST = 'fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"';
const ICON: Record<string, string> = {
  price: `<circle cx="24" cy="24" r="17" ${ST}/><path d="M29 18c-1.500-2-9-3-9.500 1.500C19 25 29.500 23 29 28.500 28.500 33 20.500 32 19 29.500M24 13v3.500M24 31.500V35" ${ST}/>`,
  recommend: `<path d="M8 22h7v18H8zM15 23l8-15c4 0 5 3 4.500 6l-1 5H37c3 0 4 2 3.500 4.500l-2.500 12c-.5 2.500-2 4.500-5 4.500H15" ${ST}/>`,
  experience: `<path d="M6 9h26v18H17l-7 6v-6H6z" ${ST}/><path d="M36 17h6v17h-4v6l-7-6H21" ${ST}/>`,
  howto: `<path d="M17 33c0-5-6-7-6-15a13 13 0 0 1 26 0c0 8-6 10-6 15zM18 38h12M20 43h8" ${ST}/>`,
  other: `<circle cx="24" cy="24" r="18" ${ST}/><path d="M18.500 19c0-7 11-7 11-.5 0 4.500-5.500 4.500-5.500 9M24 33.500v.5" ${ST}/>`,
};
const icon = (id: string, px: number) => `<svg viewBox="0 0 48 48" width="${px}" height="${px}" aria-hidden="true">${ICON[id] ?? ICON.other}</svg>`;

// logos：平台 Logo 的 data: 網址（export route 從 public/forum 讀進來），下載的檔案離線也看得到
export type ForumLogos = Record<string, string>;
function siteMark(site: string, px: number, logos: ForumLogos): string {
  const s = FORUM_SITES[site];
  const src = s ? logos[s.logo] : undefined;
  if (!s || !src) return `<span class="mark" style="width:${px}px;height:${px}px;background:${s?.color ?? '#5f6a80'};font-size:${Math.round(px * 0.42)}px">${esc(site.slice(0, 1))}</span>`;
  const inner = s.small ? Math.min(px * 0.6, 18) : px;
  return `<span class="mark" style="width:${px}px;height:${px}px;border-radius:${Math.round(px * 0.24)}px;${s.small ? `background:${s.small}` : ''}"><img src="${src}" alt="" width="${inner}" height="${inner}"></span>`;
}

const FORUM_FIRST = 8; // 每個平台先列幾則，其他收起來

export function planForumHtml(forum: PlanForumPost[], logos: ForumLogos = {}, advice: ForumAdvice[] = []): string {
  if (!forum.length) return '<p class="muted">這次沒搜到網友發問（不代表沒人問）。</p>';
  const kinds = FORUM_KINDS.map((k) => ({ ...k, n: forum.filter((f) => forumKind(f.title).id === k.id).length }))
    .filter((k) => k.n > 0)
    .sort((a, b) => Number(a.id === 'other') - Number(b.id === 'other') || b.n - a.n);
  const sites = [...new Set(forum.map((f) => f.site))].map((s) => ({ s, n: forum.filter((f) => f.site === s).length })).sort((a, b) => b.n - a.n);
  const max = sites[0].n;
  const pill = (f: PlanForumPost) => {
    const k = forumKind(f.title);
    return `<li><a class="pill" href="${esc(f.link)}" target="_blank" rel="noopener noreferrer"><span class="chip" style="background:${k.color}1f;color:${k.color}">${esc(k.label)}</span>${f.line ? `<span class="chip line">${esc(f.line)}</span>` : ''}<span>${esc(cleanForumTitle(f.title))}</span><span class="muted" aria-hidden="true">↗</span></a></li>`;
  };
  const adv = advice.length
    ? `<div class="fadv"><b>建議</b><ol>${advice.map((a) => `<li><b>${esc(a.title)}</b><p>${esc(a.why)}</p><ul class="pills">${a.examples.map(pill).join('')}</ul></li>`).join('')}</ol></div>`
    : '';
  return `${adv}<div class="fgrid">
<div class="fcard"><b>網友在問什麼</b><div class="kinds">${kinds.map((k) => `<div class="kind"><span class="ring" style="background:${k.color}1f;color:${k.color}">${icon(k.id, 40)}</span><span>${esc(k.label)}</span><b>${k.n}<small> 則</small></b></div>`).join('')}</div></div>
<div class="fcard"><b>在哪裡問</b><ul class="bars">${sites.map(({ s, n }) => `<li>${siteMark(s, 36, logos)}<span class="sn">${esc(s)}</span><span class="bar"><i style="width:${(n / max) * 100}%;background:${FORUM_SITES[s]?.color ?? '#5f6a80'}"></i></span><b>${n} 則</b></li>`).join('')}</ul></div>
</div>
${sites
  .map(({ s, n }) => {
    const list = forum.filter((f) => f.site === s);
    const more = list.slice(FORUM_FIRST);
    return `<div class="fsite">${siteMark(s, 48, logos)}<div><b>${esc(s)} <small class="muted">${n} 則</small></b><ul class="pills">${list.slice(0, FORUM_FIRST).map(pill).join('')}</ul>${more.length ? `<details><summary>還有 ${more.length} 則</summary><ul class="pills">${more.map(pill).join('')}</ul></details>` : ''}</div></div>`;
  })
  .join('\n')}
<p class="muted">則數是這次搜到的文章數，不是搜尋量。類型依標題用字判斷，灰色小標是對得上的產品線。點標題看原文。</p>`;
}

// 大方向的圖示：看標題講哪一類
const DIR_ICON: [RegExp, string, string][] = [
  [/心得|口碑|社群|評價/, '#2a78d6', `<path d="M6 9h26v18H17l-7 6v-6H6z" ${ST}/><path d="M36 17h6v17h-4v6l-7-6H21" ${ST}/>`],
  [/通路|上架/, '#1f7a4d', `<path d="M8 18h32l-3-9H11zM10 18v20h28V18M20 38V27h8v11" ${ST}/>`],
  [/文章|內容|講清楚/, '#6550d2', `<path d="M12 6h17l7 7v29H12zM29 6v7h7M17 22h14M17 28h14M17 34h9" ${ST}/>`],
  [/推薦文|媒體|第三方/, '#8a5a12', `<path d="M8 10h26v28H12a4 4 0 0 1-4-4zM34 18h6v16a4 4 0 0 1-8 0M14 17h14M14 23h14M14 29h8" ${ST}/>`],
  [/AI|認得|知道/, '#b8342c', `<path d="M17 33c0-5-6-7-6-15a13 13 0 0 1 26 0c0 8-6 10-6 15zM18 38h12M20 43h8" ${ST}/>`],
];
const dirIcon = (title: string) => DIR_ICON.find(([re]) => re.test(title)) ?? ['#5f6a80', '#5f6a80', ICON.other];

const ENGINES = ['Perplexity', 'ChatGPT', 'Google AI'] as const;

export function buildPlanHtml(plan: LinePlan, forum: PlanForumPost[], logos: ForumLogos = {}): string {
  const date = new Date(plan.checkedAt).toLocaleDateString('zh-TW');
  const kws = plan.keywords;
  const n = kws.length;

  // ① 三張大數字卡
  const onPage = kws.filter((k) => typeof k.rank === 'number').length;
  const gFailed = kws.filter((k) => k.rank === 'failed').length;
  const aiAny = kws.filter((k) => k.ai.some((a) => a.state === 'named')).length;
  const perEngine = ENGINES.map((e, i) => ({ e, n: kws.filter((k) => k.ai[i]?.state === 'named').length }));
  // 12-03 小積木：卡片只有數字看不出是哪幾個字 → 列出進第一頁的字和名次，一個都沒有就指去下面表格
  const ranked = kws.filter((k) => typeof k.rank === 'number').sort((a, b) => (a.rank as number) - (b.rank as number));
  const gNote = `${ranked.length ? `<ul class="muted">${ranked.map((k) => `<li>${esc(k.keyword)} 第 ${k.rank} 名</li>`).join('')}</ul>` : `<span class="muted">${n} 個字都不在第一頁</span>`}${gFailed ? `<span class="muted">${gFailed} 個字查詢失敗</span>` : ''}<a href="#position" class="muted">看每個字的名次 ↓</a>`;
  const asked = plan.asked ?? [];
  const askedNamed = asked.filter((q) => q.ai.some((a) => a.state === 'named')).length;
  const cards = `<div class="cards">
<div class="card"><span class="cap">Google 第一頁</span><b>${onPage}<small> / ${n} 個字</small></b><div class="meter"><i style="width:${(onPage / Math.max(1, n)) * 100}%"></i></div>${gNote}</div>
<div class="card"><span class="cap">AI 有提到你</span><b>${aiAny}<small> / ${n} 個字</small></b>${perEngine.map((x) => `<div class="eng"><span>${x.e}</span><span class="track"><i style="width:${(x.n / Math.max(1, n)) * 100}%"></i></span><span>${x.n}</span></div>`).join('')}${asked.length ? `<span class="muted">健檢問過的 ${asked.length} 題，有推你 ${askedNamed} 題${askedNamed ? `（${[...new Set(asked.flatMap((q) => q.ai.filter((a) => a.state === 'named').map((a) => a.engine)))].join('、')}）` : ''}</span>` : ''}</div>
<div class="card"><span class="cap">網友發問</span><b>${forum.length}<small> 則</small></b><span class="muted">${[...new Set(forum.map((f) => f.site))].slice(0, 4).map(esc).join('、')}${forum.length ? ' 等' : ''}</span><a href="#forum" class="muted">看網友在問什麼 ↓</a></div>
</div>`;

  // ② 現在的位置（12-02 小積木試過名次刻度圖，嫌太籠統 → 回到表格，留「Google 前面是誰」）
  const pos = section('position', '現在的位置', 'Google 第一頁和三家 AI 有沒有推你',
    `<table><thead><tr><th>關鍵字</th><th>Google</th><th>Google 前幾名（點標題看原文）</th>${ENGINES.map((e) => `<th>${e}</th>`).join('')}</tr></thead><tbody>${kws
      .map((k) => `<tr><td class="b">${esc(k.keyword)}</td><td class="nowrap">${rankText(k.rank)}</td><td class="tops">${topsHtml(k.top)}</td>${k.ai
        .map((a) => `<td class="nowrap ${a.state === 'named' ? 'y' : a.state === 'not' ? 'n' : 'muted'}">${AI_TEXT[a.state]}</td>`)
        .join('')}</tr>`)
      .join('')}${askedHtml(plan.asked ?? [])}</tbody></table>`);

  // ③ 大方向（12-02 試過圖示卡＋一句話，嫌太少 → 回到完整文字，保留圖示）
  const dirs = plan.directions?.length
    ? section('directions', '大方向', '3～6 個月，每條附這次查到的依據',
        `<ol class="dirs">${plan.directions
          .map((d) => {
            const [, color, svg] = dirIcon(d.title);
            return `<li><span class="ring sm" style="background:${color}1f;color:${color}"><svg viewBox="0 0 48 48" width="26" height="26" aria-hidden="true">${svg}</svg></span><div><b>${esc(d.title)}</b><p>${esc(d.why)}${/心得|口碑|社群/.test(d.title) && forum.length ? ` <a href="#forum">看網友在問什麼 ↓</a>` : ''}</p>${d.evidence.length ? `<ul class="muted">${d.evidence.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}<p class="muted">三個月後看：${esc(d.check)}</p></div></li>`;
          })
          .join('')}</ol>`)
    : '';

  // ④ 改善細項（12-02 原本叫「這個月要改的」，是照 Relove 手寫版取的，不精準）
  const names = new Map(plan.pageWords.filter((w) => w.currentTitle).map((w) => [w.url, pageName({ title: w.currentTitle, url: w.url })]));
  const groups = new Map<string, LinePlan['todos']>();
  // 「https://x.com」跟「https://x.com/」是同一頁
  for (const t of plan.todos) {
    const k = t.url.replace(/\/+$/, '');
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  // 讀不到標題的頁（91APP 的頁面靠網頁程式畫）：用產品線名稱叫它，不要只秀一串數字
  const ownHost = (() => {
    try {
      return new URL(kws[0]?.page ?? '').host;
    } catch {
      return '';
    }
  })();
  const otherSite = (url: string) => {
    try {
      return ownHost && new URL(url).host !== ownHost ? new URL(url).host : '';
    } catch {
      return '';
    }
  };
  const pageLabel = (url: string, ts: LinePlan['todos']) => names.get(url) ?? (otherSite(url) ? `外部媒體（${otherSite(url)}）` : pagePath(url) === '首頁' ? '首頁' : ts[0]?.line && ts[0].line !== '全部' ? `${ts[0].line}的頁` : pagePath(url));
  const tone = (p: string) => (p === '高' ? 'hi' : p === '中' ? 'mid' : 'lo');
  // 12-02 試過長條圖＋只列「高」，他要還原 → 照頁面分，全部列
  const todos = section('todos', '改善細項', '照頁面分，點頁名開那一頁',
    [...groups.entries()]
      .map(([url, ts]) => `<h3>${link(url, `${pageLabel(url, ts)} ↗`)}</h3><ul class="todos">${ts
        .map((t) => `<li><span class="tag ${tone(t.priority)}">${esc(t.priority)}</span><div><b>${esc(t.todo)}</b>${t.suggest ? `<p class="muted">草稿：${esc(t.suggest)}</p>` : ''}</div><span class="muted">${esc(t.role)}</span></li>`)
        .join('')}</ul>`)
      .join(''));

  const forumSec = section('forum', '網友在問什麼', '照平台分；點標題看原文', planForumHtml(forum, logos, forumAdvice(forum, plan.brand, [...new Set(kws.map((k) => k.line))])));

  // ⑥ 跟對手網站比：你 vs 對手勾叉
  const { gaps, strongItems } = rivalSentences(plan);
  const rivals = gaps.length || strongItems.length
    ? section('rivals', '跟對手網站比', '✓ 有、✗ 沒有；對手名字點了開他那頁',
        `<div class="vs">${gaps
          .map((g) => `<div class="vrow"><span class="item">${esc(g.item)}</span><span class="me n">你 ✗</span><span class="them">${g.who.map((w) => `<span class="y">✓ ${link(w.url, w.name)}</span>`).join('')}</span></div>`)
          .join('')}${strongItems.map((it) => `<div class="vrow"><span class="item">${esc(it)}</span><span class="me y">你 ✓</span><span class="them muted">對手大多沒有</span></div>`).join('')}</div>`)
    : '';

  return `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(plan.brand)} 作戰清單 ${esc(date)}</title>
<style>
:root{--paper:#f6f5ef;--card:#fff;--ink:#303c54;--ink2:#4a5468;--ink3:#5f6a80;--line:#dcdfe6;--gold:#fcb418;--goldInk:#8a5a05;--ok:#1f7a4d;--warn:#96590a;--fail:#b8342c}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.65 -apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif}
main{max-width:1000px;margin:0 auto;padding:40px 20px 64px}
header{border-bottom:4px solid var(--gold);padding-bottom:16px;margin-bottom:20px}header h1{margin:0;font-size:30px;line-height:1.2}header p{margin:6px 0 0;color:var(--ink3)}
section{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px 20px;margin-bottom:18px}
.h{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;margin-bottom:14px}.h h2{margin:0;font-size:20px}.h span{color:var(--ink3);font-size:14px}
h3{font-size:16px;margin:18px 0 6px}a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--goldInk);text-underline-offset:3px}
.muted{color:var(--ink3);font-size:14px}details summary{cursor:pointer;color:var(--ink2);font-size:14px;margin-top:6px}
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-bottom:18px}@media(max-width:720px){.cards{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px;display:flex;flex-direction:column;gap:6px}.cap{font-weight:600;color:var(--ink2)}.card>b{font-size:40px;line-height:1.1}.card .meter{flex:none}.card small{font-size:16px;font-weight:400;color:var(--ink3)}.card ul{margin:0;padding-left:18px}
.meter,.track{display:block;height:10px;background:#eef0f4;border-radius:5px;overflow:hidden;flex:1}.meter i,.track i{display:block;height:100%;background:var(--gold);border-radius:5px}
.eng{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--ink2)}.eng span:first-child{width:78px}
.ring{width:60px;height:60px;border-radius:50%;display:flex;align-items:center;justify-content:center}
.b{font-weight:600}td.sub{background:var(--inset,#f1efe6);color:var(--ink2);font-size:14px;font-weight:600}.nowrap{white-space:nowrap}.tops ol{margin:0;padding-left:20px}.tops li{margin:2px 0}.tops a{color:var(--ink)}
table{width:100%;border-collapse:collapse;font-size:15px}th{text-align:left;font-weight:500;color:var(--ink3);font-size:14px;padding:6px 10px;border-bottom:1px solid var(--line)}td{padding:8px 10px;border-top:1px solid var(--line);vertical-align:top}
ol.dirs{list-style:none;margin:0;padding:0}ol.dirs>li{display:flex;gap:14px;padding:12px 0;border-top:1px solid var(--line)}ol.dirs>li:first-child{border:0;padding-top:0}ol.dirs p{margin:4px 0;color:var(--ink2)}ol.dirs ul{margin:4px 0;padding-left:18px}.ring.sm{width:44px;height:44px;flex:none}
ul.todos{list-style:none;margin:0;padding:0}ul.todos li{display:grid;grid-template-columns:44px 1fr auto;gap:12px;align-items:baseline;padding:8px 0;border-bottom:1px solid var(--line)}ul.todos li:last-child{border:0}ul.todos p{margin:2px 0 0}
.tag{border-radius:999px;padding:1px 10px;font-size:13px;font-weight:700;justify-self:start}.hi{background:#b8342c1a;color:var(--fail)}.mid{background:#96590a26;color:var(--warn)}.lo{background:#eef0f4;color:var(--ink2)}
.vs .vrow{display:grid;grid-template-columns:150px 70px minmax(0,1fr);gap:10px;align-items:baseline;padding:9px 0;border-top:1px solid var(--line)}.vs .vrow:first-child{border:0}.item{font-weight:600}.me{font-weight:700}.y{color:var(--ok)}.n{color:var(--fail)}.them{display:flex;flex-wrap:wrap;gap:4px 14px}
.fgrid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:14px;margin-bottom:14px}@media(max-width:760px){.fgrid{grid-template-columns:1fr}}
.fcard{border:1px solid var(--line);border-radius:12px;padding:14px}.kinds{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:10px;margin-top:10px}
.kind{background:var(--paper);border-radius:12px;padding:12px 8px;display:flex;flex-direction:column;align-items:center;text-align:center;font-size:14px;font-weight:600}.kind b{font-size:22px;line-height:1.3}.kind small{font-size:13px;font-weight:400;color:var(--ink3)}
.kind .ring{width:64px;height:64px;margin-bottom:6px}
ul.bars{list-style:none;margin:10px 0 0;padding:0}ul.bars li{display:flex;align-items:center;gap:10px;padding:5px 0}.sn{width:76px;flex:none;font-size:15px}.bar{flex:1;height:14px}.bar i{display:block;height:100%;border-radius:4px}ul.bars b{width:44px;text-align:right;font-size:15px}
.mark{display:inline-flex;flex:none;align-items:center;justify-content:center;overflow:hidden;border-radius:50%;color:#fff;font-weight:700}.mark img{display:block}
.fsite{display:flex;gap:14px;border-top:1px solid var(--line);padding:14px 0}.fsite small{font-weight:400}
ul.pills{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:8px}.pill{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--paper);border-radius:999px;padding:5px 14px 5px 6px;font-size:15px;text-decoration:none;color:var(--ink)}.pill:hover{border-color:var(--goldInk)}
.fadv{background:var(--paper);border-radius:12px;padding:14px 16px;margin-bottom:14px}.fadv ol{margin:8px 0 0;padding-left:22px}.fadv>ol>li{padding:8px 0;border-top:1px solid var(--line)}.fadv>ol>li:first-child{border:0}.fadv p{margin:2px 0 0;color:var(--ink2);font-size:15px}
.chip{flex:none;border-radius:999px;padding:1px 8px;font-size:13px}.chip.line{background:#eef0f4;color:var(--ink2);border-radius:4px}
footer{color:var(--ink3);font-size:13px;margin-top:8px}
@media print{body{background:#fff}section,.card{break-inside:avoid}details{display:block}}
</style></head><body><main>
<header><h1>${esc(plan.brand)} 作戰清單</h1><p>${esc(date)} 查・${esc(kws.map((k) => k.keyword).join('、'))}</p></header>
${cards}${pos}${dirs}${todos}${forumSec}${rivals}
<details class="muted"><summary>這次沒查到的部分</summary><p>${esc(plan.notes.join('；') || '無')}</p></details>
<footer>積木 GEO 健檢產出。Google 名次和 AI 回答會隨時間變，以查詢當天為準。</footer>
</main></body></html>`;
}
