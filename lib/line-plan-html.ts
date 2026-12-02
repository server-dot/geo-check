import type { LinePlan } from './line-plan-types';
import { pageName } from './line-plan-types';
import { AI_TEXT, FORUM_KINDS, FORUM_SITES, cleanForumTitle, forumKind, pagePath, rankText, rivalSentences, type PlanForumPost } from './line-plan-view';

// 作戰清單「下載報告（HTML）」：一個檔案就能打開，不用登入、不連我們的網站。
// 12-02 小積木：用戶可以選報告版（HTML）或 Excel。版面跟線上的作戰清單同一個順序。

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const link = (url: string, text: string) => (/^https?:\/\//.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text));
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

export function planForumHtml(forum: PlanForumPost[], logos: ForumLogos = {}): string {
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
  return `<div class="fgrid">
<div class="fcard"><b>網友在問什麼</b><div class="kinds">${kinds.map((k) => `<div class="kind"><span class="ring" style="background:${k.color}1f;color:${k.color}">${icon(k.id, 40)}</span><span>${esc(k.label)}</span><b>${k.n}<small> 則</small></b></div>`).join('')}</div></div>
<div class="fcard"><b>在哪裡問</b><ul class="bars">${sites.map(({ s, n }) => `<li>${siteMark(s, 36, logos)}<span class="sn">${esc(s)}</span><span class="bar"><i style="width:${(n / max) * 100}%;background:${FORUM_SITES[s]?.color ?? '#5f6a80'}"></i></span><b>${n} 則</b></li>`).join('')}</ul></div>
</div>
${sites
  .map(({ s, n }) => `<div class="fsite">${siteMark(s, 48, logos)}<div><b>${esc(s)} <small class="muted">${n} 則</small></b><ul class="pills">${forum.filter((f) => f.site === s).map(pill).join('')}</ul></div></div>`)
  .join('\n')}
<p class="muted">則數是這次搜到的文章數，不是搜尋量。類型依標題用字判斷，灰色小標是對得上的產品線。點標題看原文。</p>`;
}

export function buildPlanHtml(plan: LinePlan, forum: PlanForumPost[], logos: ForumLogos = {}): string {
  const date = new Date(plan.checkedAt).toLocaleDateString('zh-TW');
  const names = new Map(plan.pageWords.filter((w) => w.currentTitle).map((w) => [w.url, pageName({ title: w.currentTitle, url: w.url })]));
  // 讀不到標題的頁（91APP 的頁面靠網頁程式畫）：用產品線名稱叫它，不要只秀一串數字
  const pageLabel = (url: string, ts: LinePlan['todos']) => names.get(url) ?? (pagePath(url) === '首頁' ? '首頁' : ts[0]?.line && ts[0].line !== '全部' ? `${ts[0].line}的頁` : pagePath(url));
  const groups = new Map<string, LinePlan['todos']>();
  // 「https://x.com」跟「https://x.com/」是同一頁
  for (const t of plan.todos) {
    const k = t.url.replace(/\/+$/, '');
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const { gaps, strong } = rivalSentences(plan);
  const tone = (p: string) => (p === '高' ? 'hi' : p === '中' ? 'mid' : 'lo');

  const dirs = plan.directions?.length
    ? section('directions', '大方向', '3～6 個月，每條附這次查到的依據',
        `<ol class="dirs">${plan.directions
          .map((d) => `<li><b>${esc(d.title)}</b><p>${esc(d.why)}${/心得|口碑|社群/.test(d.title) && forum.length ? ` <a href="#forum">看網友在問什麼 ↓</a>` : ''}</p>${d.evidence.length ? `<ul class="muted">${d.evidence.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}<p class="muted">三個月後看：${esc(d.check)}</p></li>`)
          .join('')}</ol>`)
    : '';
  const todos = section('todos', '這個月要改的', '照頁面分，點頁名開那一頁',
    [...groups.entries()]
      .map(([url, ts]) => `<h3>${link(url, `${pageLabel(url, ts)} ↗`)}</h3><ul class="todos">${ts
        .map((t) => `<li><span class="tag ${tone(t.priority)}">${esc(t.priority)}</span><div><b>${esc(t.todo)}</b>${t.suggest ? `<p class="muted">草稿：${esc(t.suggest)}</p>` : ''}</div><span class="muted">${esc(t.role)}</span></li>`)
        .join('')}</ul>`)
      .join(''));
  const pos = section('position', '現在的位置', 'Google 第一頁和三家 AI 有沒有推你',
    `<table><thead><tr><th>關鍵字</th><th>Google</th><th>Google 前面是誰</th><th>Perplexity</th><th>ChatGPT</th><th>Google AI</th></tr></thead><tbody>${plan.keywords
      .map((k) => `<tr><td class="b">${esc(k.keyword)}</td><td class="nowrap">${rankText(k.rank)}</td><td>${esc(k.top.filter((t) => !t.isSelf && !t.isPlatform && (typeof k.rank !== 'number' || t.rank < k.rank)).slice(0, 3).map((t) => t.domain).join('、') || '—')}</td>${k.ai
        .map((a) => `<td class="nowrap ${a.state === 'named' ? 'ok' : a.state === 'not' ? 'fail' : 'muted'}">${AI_TEXT[a.state]}</td>`)
        .join('')}</tr>`)
      .join('')}</tbody></table>`);
  const forumSec = section('forum', '網友在問什麼', '網友在 Dcard、PTT、Threads、Mobile01 等問過的，照平台分；點標題看原文', planForumHtml(forum, logos));
  const rivals = gaps.length || strong.length
    ? section('rivals', '跟對手網站比', '對手名字點了開他那頁',
        `<ul>${gaps.map((g) => `<li>${g.who.map((w) => link(w.url, w.name)).join('、')}${esc(g.say)}</li>`).join('')}${strong.map((t) => `<li class="ok">${esc(t)}</li>`).join('')}</ul>`)
    : '';

  return `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(plan.brand)} 作戰清單 ${esc(date)}</title>
<style>
:root{--paper:#f6f5ef;--card:#fff;--ink:#303c54;--ink2:#4a5468;--ink3:#5f6a80;--line:#dcdfe6;--gold:#fcb418;--goldInk:#8a5a05;--ok:#1f7a4d;--warn:#96590a;--fail:#b8342c}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.7 -apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif}
main{max-width:980px;margin:0 auto;padding:40px 24px 64px}
header{border-bottom:4px solid var(--gold);padding-bottom:16px;margin-bottom:24px}header h1{margin:0;font-size:28px}header p{margin:4px 0 0;color:var(--ink3)}
section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 20px;margin-bottom:20px}
.h{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;border-bottom:1px solid var(--line);padding-bottom:10px;margin-bottom:12px}.h h2{margin:0;font-size:19px}.h span{color:var(--ink3);font-size:14px}
h3{font-size:16px;margin:18px 0 4px}a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--goldInk);text-underline-offset:3px}
.muted{color:var(--ink3);font-size:14px}.b{font-weight:600}.nowrap{white-space:nowrap}.ok{color:var(--ok)}.fail{color:var(--fail)}
ol.dirs{margin:0;padding-left:22px}ol.dirs>li{padding:8px 0;border-bottom:1px solid var(--line)}ol.dirs>li:last-child{border:0}ol.dirs p{margin:4px 0;color:var(--ink2)}ol.dirs ul{margin:4px 0;padding-left:18px}
ul.todos{list-style:none;margin:0;padding:0}ul.todos li{display:grid;grid-template-columns:44px 1fr auto;gap:12px;align-items:baseline;padding:8px 0;border-bottom:1px solid var(--line)}ul.todos li:last-child{border:0}ul.todos p{margin:2px 0 0}
.tag{border-radius:999px;padding:1px 10px;font-size:13px;font-weight:700;justify-self:start}.hi{background:#b8342c1a;color:var(--fail)}.mid{background:#96590a26;color:var(--warn)}.lo{background:#eef0f4;color:var(--ink2)}
table{width:100%;border-collapse:collapse;font-size:15px}th{text-align:left;font-weight:500;color:var(--ink3);font-size:14px;padding:6px 10px;border-bottom:1px solid var(--line)}td{padding:8px 10px;border-top:1px solid var(--line);vertical-align:top}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-bottom:10px}.stat{background:var(--paper);border-radius:10px;padding:12px;text-align:center}.stat b{display:block;font-size:26px;line-height:1.2}.stat span{font-size:14px;color:var(--ink2)}
footer{color:var(--ink3);font-size:13px}
.fgrid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:14px;margin-bottom:14px}@media(max-width:760px){.fgrid{grid-template-columns:1fr}}
.fcard{border:1px solid var(--line);border-radius:12px;padding:14px}.kinds{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:10px;margin-top:10px}
.kind{background:var(--paper);border-radius:12px;padding:12px 8px;display:flex;flex-direction:column;align-items:center;text-align:center;font-size:14px;font-weight:600}.kind b{font-size:22px;line-height:1.3}.kind small{font-size:13px;font-weight:400;color:var(--ink3)}
.ring{width:64px;height:64px;border-radius:50%;display:flex;align-items:center;justify-content:center;margin-bottom:6px}
ul.bars{list-style:none;margin:10px 0 0;padding:0}ul.bars li{display:flex;align-items:center;gap:10px;padding:5px 0}.sn{width:76px;flex:none;font-size:15px}.bar{flex:1;height:14px}.bar i{display:block;height:100%;border-radius:4px}ul.bars b{width:44px;text-align:right;font-size:15px}
.mark{display:inline-flex;flex:none;align-items:center;justify-content:center;overflow:hidden;border-radius:50%;color:#fff;font-weight:700}.mark img{display:block}
.fsite{display:flex;gap:14px;border-top:1px solid var(--line);padding:14px 0}.fsite small{font-weight:400}
ul.pills{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:8px}.pill{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--paper);border-radius:999px;padding:5px 14px 5px 6px;font-size:15px;text-decoration:none;color:var(--ink)}.pill:hover{border-color:var(--goldInk)}
.chip{flex:none;border-radius:999px;padding:1px 8px;font-size:13px}.chip.line{background:#eef0f4;color:var(--ink2);border-radius:4px}
@media print{body{background:#fff}section{break-inside:avoid}}
</style></head><body><main>
<header><h1>${esc(plan.brand)} 作戰清單</h1><p>${esc(date)} 查・${esc(plan.keywords.map((k) => k.keyword).join('、'))}</p></header>
${dirs}${todos}${pos}${forumSec}${rivals}
${plan.notes.length ? `<p class="muted">⚠ ${esc(plan.notes.join('；'))}</p>` : ''}
<footer>積木 GEO 健檢產出。Google 名次和 AI 回答會隨時間變，以查詢當天為準。</footer>
</main></body></html>`;
}
