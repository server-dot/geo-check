import type { LinePlan } from './line-plan-types';
import { AI_TEXT, aiStateOf, planEngines, FORUM_KINDS, FORUM_SITES, cleanForumTitle, forumAdvice, planSelfForms, forumKind, type ForumAdvice, pagePath, rankText, fallbackPageName, pageKind, samePage, cleanPageName, uniqueLabels, NO_DATA_NOTE, RIVAL_LEGEND, RIVAL_MARK_TEXT, rivalMatrix, type RivalMark, topHref, topSplit, topTitle, type PlanForumPost, type TopHit } from './line-plan-view';

// 作戰清單「下載報告（HTML）」：一個檔案就能打開，不用登入、不連我們的網站。
// 12-02 小積木：用戶可以選報告版（HTML）或 Excel。報告版「多點圖、不要細節到太誇張」：
// 先看圖和大數字，依據、完整清單收起來或留給 Excel。

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const link = (url: string, text: string) => (/^https?:\/\//.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text));
// 12-09 小積木：整份要跟「網友相關問題」一樣是圖示＋膠囊，不是純文字清單
// 網站小圓標：網域第一個字母＋固定顏色（離線檔案不能去抓各站 favicon）
const MARK_COLORS = ['#2a78d6', '#1f7a4d', '#6550d2', '#b8342c', '#8a5a12', '#0b6a94', '#d9669b', '#5f6a80'];
// buildPlanHtml 開頭設定（同步產生，不會互相干擾）
let FAVICONS: Record<string, string> = {};
const domainMark = (domain: string, self = false) => {
  const fav = FAVICONS[domain];
  if (fav) return `<span class="mark fav${self ? ' me' : ''}"><img src="${fav}" alt="" width="18" height="18"></span>`;
  const name = domain.replace(/^(www|m|shop|tw|blog)\./, '');
  const color = self ? '#fcb418' : MARK_COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % MARK_COLORS.length];
  return `<span class="mark" style="width:22px;height:22px;background:${color};font-size:12px;${self ? 'color:#303c54' : ''}">${esc(name.slice(0, 1).toUpperCase())}</span>`;
};
const hitLi = (t: TopHit) =>
  `<li><a class="pill${t.isSelf ? ' self' : ''}" href="${esc(topHref(t))}" target="_blank" rel="noopener noreferrer"><span class="rk">${t.rank}</span>${domainMark(t.domain, t.isSelf)}<span>${esc(topTitle(t))}${t.isSelf ? '<b class="you">你</b>' : ''}</span><span class="muted" aria-hidden="true">↗</span></a></li>`;
const topsHtml = (top: TopHit[]) => {
  if (!top.length) return '<span class="muted">—</span>';
  const { first, rest } = topSplit(top);
  return `<ul class="pills col">${first.map(hitLi).join('')}</ul>${rest.length ? `<details><summary>看第 4～${3 + rest.length} 名</summary><ul class="pills col">${rest.map(hitLi).join('')}</ul></details>` : ''}`;
};
// 健檢時問過的題目：沒查 Google，只有各家 AI
const askedHtml = (rows: NonNullable<LinePlan['asked']>, engines: string[]) =>
  rows.length
    ? `<tr><td colspan="${3 + engines.length}" class="sub">健檢時問過的題目（沒重問）</td></tr>${rows
        .map((q) => `<tr><td class="b">${esc(q.question)}</td><td class="muted">—</td><td class="muted">—</td>${engines.map((e) => aiStateOf(q, e)).map((st) => `<td class="nowrap ${st === 'named' ? 'y' : st === 'not' ? 'n' : 'muted'}">${AI_TEXT[st]}</td>`).join('')}</tr>`)
        .join('')}`
    : '';
const section = (id: string, title: string, note: string, body: string, iconSvg = '', color = '#5f6a80') =>
  `<section id="${id}"><div class="h">${iconSvg ? `<span class="ring sm" style="background:${color}1f;color:${color}"><svg viewBox="0 0 48 48" width="26" height="26" aria-hidden="true">${iconSvg}</svg></span>` : ''}<div><h2>${esc(title)}</h2>${note ? `<span>${esc(note)}</span>` : ''}</div></div>${body}</section>`;

// 類型圖示（跟報告「網友相關問題」同一組）
const ST = 'fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"';
const ICON: Record<string, string> = {
  price: `<circle cx="24" cy="24" r="17" ${ST}/><path d="M29 18c-1.500-2-9-3-9.500 1.500C19 25 29.500 23 29 28.500 28.500 33 20.500 32 19 29.500M24 13v3.500M24 31.500V35" ${ST}/>`,
  recommend: `<path d="M8 22h7v18H8zM15 23l8-15c4 0 5 3 4.500 6l-1 5H37c3 0 4 2 3.500 4.500l-2.500 12c-.5 2.500-2 4.500-5 4.500H15" ${ST}/>`,
  experience: `<path d="M6 9h26v18H17l-7 6v-6H6z" ${ST}/><path d="M36 17h6v17h-4v6l-7-6H21" ${ST}/>`,
  howto: `<path d="M17 33c0-5-6-7-6-15a13 13 0 0 1 26 0c0 8-6 10-6 15zM18 38h12M20 43h8" ${ST}/>`,
  other: `<circle cx="24" cy="24" r="18" ${ST}/><path d="M18.500 19c0-7 11-7 11-.5 0 4.500-5.500 4.500-5.500 9M24 33.500v.5" ${ST}/>`,
};
const SEC_ICON = {
  plan: `<path d="M24 6l4 10h11l-9 7 3 11-9-6-9 6 3-11-9-7h11z" ${ST}/>`,
  position: `<circle cx="21" cy="21" r="12" ${ST}/><path d="M30 30l11 11" ${ST}/>`,
  todos: `<path d="M12 6h17l7 7v29H12zM29 6v7h7M17 24l4 4 8-8M17 34h14" ${ST}/>`,
  forum: `<path d="M6 9h26v18H17l-7 6v-6H6z" ${ST}/><path d="M36 17h6v17h-4v6l-7-6H21" ${ST}/>`,
  rivals: `<path d="M10 38V22M20 38V12M30 38V26M40 38V16" ${ST}/>`,
};
const ROLE_ICON: Record<string, string> = {
  文案: `<path d="M30 8l10 10-22 22H8V30z" ${ST}/>`,
  公關: `<path d="M8 20v8h6l14 9V11L14 20zM34 18c3 2 3 10 0 12" ${ST}/>`,
};
const PRIORITY: Record<string, [string, string]> = { 高: ['先做', 'hi'], 中: ['接著做', 'mid'], 低: ['有空再做', 'lo'] };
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
    return `<li><a class="pill" href="${esc(f.link)}" target="_blank" rel="noopener noreferrer">${siteMark(f.site, 22, logos)}<span class="chip" style="background:${k.color}1f;color:${k.color}">${esc(k.label)}</span>${f.line ? `<span class="chip line">${esc(f.line)}</span>` : ''}<span>${esc(cleanForumTitle(f.title))}</span><span class="muted" aria-hidden="true">↗</span></a></li>`;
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
  [/官網寫文章|內容|講清楚/, '#6550d2', `<path d="M12 6h17l7 7v29H12zM29 6v7h7M17 22h14M17 28h14M17 34h9" ${ST}/>`],
  [/推薦文|媒體|部落客/, '#8a5a12', `<path d="M8 10h26v28H12a4 4 0 0 1-4-4zM34 18h6v16a4 4 0 0 1-8 0M14 17h14M14 23h14M14 29h8" ${ST}/>`],
  [/廣告|宣稱/, '#96590a', `<path d="M24 6l18 32H6z" ${ST}/><path d="M24 18v10M24 33v1" ${ST}/>`],
  [/AI|認得|知道/, '#b8342c', `<path d="M17 33c0-5-6-7-6-15a13 13 0 0 1 26 0c0 8-6 10-6 15zM18 38h12M20 43h8" ${ST}/>`],
];
const dirIcon = (title: string) => DIR_ICON.find(([re]) => re.test(title)) ?? ['#5f6a80', '#5f6a80', ICON.other];

// 同一張 Logo 會出現幾十次，每次都塞整張圖檔案會到 1.5MB：改成每張圖只在樣式裡放一份，各處用 class 共用。
// print-color-adjust：列印／存 PDF 時瀏覽器預設不印背景圖，要開起來 Logo 才會在
function shareImages(html: string): string {
  const ids = new Map<string, number>();
  const body = html.replace(/<img src="(data:image\/[^"]+)" alt="" width="([\d.]+)" height="([\d.]+)">/g, (_, src: string, w: string, h: string) => {
    if (!ids.has(src)) ids.set(src, ids.size);
    return `<i class="im im${ids.get(src)}" style="width:${w}px;height:${h}px"></i>`;
  });
  if (!ids.size) return html;
  const css = `.im{display:block;flex:none;background:center/contain no-repeat;-webkit-print-color-adjust:exact;print-color-adjust:exact}${[...ids].map(([src, i]) => `.im${i}{background-image:url("${src}")}`).join('')}`;
  return body.replace('</style>', () => `${css}\n</style>`);
}

export function buildPlanHtml(plan: LinePlan, forum: PlanForumPost[], logos: ForumLogos = {}, favicons: Record<string, string> = {}, pageTitles: Record<string, string> = {}): string {
  FAVICONS = favicons;
  const date = new Date(plan.checkedAt).toLocaleDateString('zh-TW');
  const kws = plan.keywords;
  const n = kws.length;
  const engines = planEngines([...kws, ...(plan.asked ?? [])]);
  const engineName = (e: string) => (e === 'Google' ? 'Google AI' : e);

  // ① 三張大數字卡
  const onPage = kws.filter((k) => typeof k.rank === 'number').length;
  const aiAny = kws.filter((k) => k.ai.some((a) => a.state === 'named')).length;
  const perEngine = engines.map((e) => ({ e: engineName(e), n: kws.filter((k) => aiStateOf(k, e) === 'named').length }));
  // 12-03 小積木：卡片只有數字看不出是哪幾個字 → 列出進第一頁的字和名次
  // 12-09 小積木：「我看得懂但客戶小白」→ 每張卡一句白話講這個數字是什麼；AI（GEO）放第一張；網友發問卡拿掉（不是你的現況，下面有自己一塊）
  const ranked = kws.filter((k) => typeof k.rank === 'number').sort((a, b) => (a.rank as number) - (b.rank as number));
  const failedKw = kws.filter((k) => k.rank === 'failed').map((k) => k.keyword);
  const aiNamedKw = kws.filter((k) => k.ai.some((a) => a.state === 'named')).map((k) => k.keyword);
  const asked = plan.asked ?? [];
  const askedNamed = asked.filter((q) => q.ai.some((a) => a.state === 'named')).length;
  const cards = `<div class="cards two">
<div class="card"><span class="cap">問 AI 時，有提到你嗎？</span><b>${aiAny}<small> / ${n} 個關鍵字</small></b><p class="say">拿這 ${n} 個關鍵字去問 AI，有 ${aiAny} 個關鍵字的回答提到你${aiAny ? `（${aiNamedKw.slice(0, 4).map(esc).join('、')}${aiNamedKw.length > 4 ? ' 等' : ''}）` : ''}。</p>${perEngine.map((x) => `<div class="eng"><span>${x.e}</span><span class="track"><i style="width:${(x.n / Math.max(1, n)) * 100}%"></i></span><span>${x.n} 個關鍵字</span></div>`).join('')}${asked.length ? `<span class="muted">另外健檢時問過 ${asked.length} 題，有 ${askedNamed} 題推薦你</span>` : ''}</div>
<div class="card"><span class="cap">搜 Google 時，第一頁有你嗎？</span><b>${onPage}<small> / ${n} 個關鍵字</small></b><p class="say">在 Google 搜這 ${n} 個關鍵字，你出現在第一頁的有 ${onPage} 個${ranked.length ? `：${ranked.map((k) => `${esc(k.keyword)}（第 ${k.rank} 名）`).join('、')}` : ''}。</p>${failedKw.length ? `<span class="muted">${failedKw.map(esc).join('、')}無資料（這次系統沒取得名次，不代表不在第一頁）</span>` : ''}</div>
</div>`;

  // ② 目前戰況（原「現在的位置」）：Google 前幾名改成跟網友發問一樣的膠囊，前面放網站小圓標
  const aiCell = (state: keyof typeof AI_TEXT) => `<td class="nowrap"><span class="st ${state === 'named' ? 'y' : state === 'not' ? 'n' : 'na'}">${AI_TEXT[state]}</span></td>`;
  const pos = section('position', 'AI 搜尋能見度', `我們依你的網站挑了 ${n} 個客人會搜的關鍵字，替你拿去問 AI、查 Google，看有沒有出現你`,
    `${cards}<table><thead><tr><th>關鍵字</th><th>Google 名次</th><th>Google 排在前面的網頁</th>${engines.map((e) => `<th>${engineName(e)}</th>`).join('')}</tr></thead><tbody>${kws
      .map((k) => `<tr><td class="b">${esc(k.keyword)}</td><td class="nowrap"><span class="st ${typeof k.rank === 'number' ? 'y' : k.rank === 'failed' ? 'na' : 'n'}">${rankText(k.rank)}</span></td><td class="tops">${topsHtml(k.top)}</td>${engines.map((e) => aiCell(aiStateOf(k, e))).join('')}</tr>`)
      .join('')}${askedHtml(plan.asked ?? [], engines)}</tbody></table><p class="muted">${NO_DATA_NOTE}</p>`, SEC_ICON.position, '#2a78d6');

  // 品牌作戰方略（原「大方向」）：12-10 Belle 要放最下面，讓積木能服務的往上（12-09 原本放第一塊）；名字要一看就懂；每條一張圖示卡，文字保留完整
  const dirs = plan.directions?.length
    ? section('directions', '品牌作戰方略', '接下來 3～6 個月先做這幾件事',
        `<ol class="dirs">${plan.directions
          .map((d, i) => {
            const [, color, svg] = dirIcon(d.title);
            return `<li class="dcard" style="border-top-color:${color}"><div class="dhead"><span class="ring" style="background:${color}1f;color:${color}"><svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">${svg}</svg></span><div><span class="dn" style="color:${color}">方略 ${i + 1}</span><b>${esc(d.title)}</b></div></div><p>${esc(d.why)}${/心得|口碑|社群/.test(d.title) && forum.length ? ` <a href="#forum">看網友在問什麼 ↑</a>` : ''}</p><p class="check"><b>三個月後看</b>${esc(d.check)}</p>${d.evidence.length ? `<details><summary>看依據</summary><ul class="ev">${d.evidence.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></details>` : ''}</li>`;
          })
          .join('')}</ol>`, SEC_ICON.plan, '#8a5a05')
    : '';

  // ③ 逐頁修改清單（原「改善細項」）
  const names = new Map(plan.pageWords.filter((w) => w.currentTitle).map((w) => [samePage(w.url), cleanPageName(w.currentTitle, w.url, plan.brand)]));
  // 下載時另外抓到的頁名（存檔沒標題的頁）
  for (const [u, t] of Object.entries(pageTitles)) if (!names.has(samePage(u))) names.set(samePage(u), cleanPageName(t, u, plan.brand));
  const groups = new Map<string, LinePlan['todos']>();
  // 「https://x.com」跟「https://x.com/」是同一頁
  // 12-09 小積木：媒體那條是一串網域（還重複）看不懂 → 抽出來另做一張卡
  // 舊報告的「確認『…』是不是事實」是一條一條存的 → 顯示時收成一條（新產生的已經是一條）
  const oldNeg = plan.todos.filter((t) => t.category === '宣稱與口碑' && /^確認「.+」是不是事實/.test(t.todo));
  const merged: LinePlan['todos'] = oldNeg.length > 1
    ? [...plan.todos.filter((t) => !oldNeg.includes(t)), { ...oldNeg[0], todo: `AI 介紹你時提到這些缺點：${oldNeg.map((t) => `「${t.todo.match(/^確認「(.+)」是不是事實/)![1]}」`).join('')}。逐條確認：是真的，就在商品頁講清楚（例如為什麼值這個價）；不是真的，就在商品頁寫出正確的資訊` }]
    : plan.todos;
  const BRAND = '__brand';
  for (const t of merged.filter((x) => x.category !== '媒體曝光')) {
    // 品牌整體的（AI 講的缺點）不是哪一頁的事，不要掛在首頁底下
    const k = t.line === '品牌整體' ? BRAND : samePage(t.url);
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
  const pageLabel = (url: string, ts: LinePlan['todos']) => names.get(url) ?? (otherSite(url) ? `外部媒體（${otherSite(url)}）` : pagePath(url) === '首頁' ? '首頁' : fallbackPageName(url, ts[0]));
  const roleChip = (r: string) => `<span class="role">${ROLE_ICON[r] ? `<svg viewBox="0 0 48 48" width="16" height="16" aria-hidden="true">${ROLE_ICON[r]}</svg>` : ''}${esc(r)}</span>`;
  // 寫過對手、還沒寫你的媒體／部落客文章：每篇一顆膠囊（網站小 Logo＋寫了誰），點了開那篇
  const mediaTodo = plan.todos.find((t) => t.category === '媒體曝光');
  // 同一個網站寫好幾篇的合成一顆（寫了誰合併），點了開第一篇
  const mediaGap = mediaTodo
    ? [...plan.media
        .filter((m) => m.type === '媒體文章' && !m.mentions.split('、').includes(plan.brand))
        .reduce((acc, m) => {
          const cur = acc.get(m.site);
          acc.set(m.site, cur ? { ...cur, mentions: [...new Set([...cur.mentions.split('、'), ...m.mentions.split('、')])].join('、') } : m);
          return acc;
        }, new Map<string, (typeof plan.media)[number]>())
        .values()].slice(0, 8)
    : [];
  const mediaCard = mediaGap.length
    ? `<div class="pcard"><h3>可以聯絡的部落客、媒體<small class="muted">${mediaGap.length} 個網站</small></h3><ul class="todos"><li><span class="tag ${(PRIORITY[mediaTodo!.priority] ?? ['', 'lo'])[1]}">${(PRIORITY[mediaTodo!.priority] ?? [mediaTodo!.priority])[0]}</span><div><b>這些網站寫了對手、還沒寫到你。可以聯絡作者，談投稿、寄試用或邀請評測。</b><ul class="pills">${mediaGap
        .map((m) => `<li><a class="pill" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">${domainMark(m.site)}<span>${esc(m.site.replace(/^www\./, ''))}</span><span class="chip line">寫了 ${esc(m.mentions)}</span><span class="muted" aria-hidden="true">↗</span></a></li>`)
        .join('')}</ul></div>${roleChip(mediaTodo!.role)}</li></ul></div>`
    : '';
  // 12-09 小積木嫌 AI 缺點那條一大坨字 → 先一句怎麼做，缺點一條一行
  const todoBody = (t: LinePlan['todos'][number]) => {
    const m = t.todo.match(/^AI 介紹你時提到這些缺點：(.+?)。(逐條確認.*)$/);
    if (!m) return `<b>${esc(t.todo)}</b>`;
    const items = [...m[1].matchAll(/「([^」]+)」/g)].map((x) => x[1]);
    return `<b>AI 介紹你時提到下面幾點，逐條確認</b><ul class="cons">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="muted">是真的：在商品頁講清楚（例如為什麼值這個價）。不是真的：在商品頁寫出正確的資訊。</p>`;
  };
  const prio = (p: string) => PRIORITY[p] ?? [p, 'lo'];
  const legend = `<p class="legend">${Object.values(PRIORITY).map(([l, c]) => `<span class="tag ${c}">${l}</span>`).join('')}<span class="muted">右邊標的是誰來做：文案（改網頁文字）、公關（聯絡媒體）、法規（確認廣告用語）</span></p>`;
  const labels = uniqueLabels([...groups.entries()], pageLabel);
  // 12-09 小積木：只有頁名看不出是哪種頁 → 後面標「分類頁／產品頁／文章」
  const kindChip = (url: string) => (otherSite(url) || pagePath(url) === '首頁' || url === BRAND ? '' : `<span class="chip line">${pageKind(url)}</span>`);
  const todos = section('todos', '逐頁修改清單', '照網頁分，點頁名打開那一頁',
    legend +
      [...groups.entries()]
        .map(([url, ts]) => `<div class="pcard"><h3>${url === BRAND ? 'AI 講到的缺點（不限哪一頁）' : link(url, `${labels.get(url) ?? pageLabel(url, ts)} ↗`)}${kindChip(url)}<small class="muted">${ts.length} 項</small></h3><ul class="todos">${ts
          .map((t) => `<li><span class="tag ${prio(t.priority)[1]}">${prio(t.priority)[0]}</span><div>${todoBody(t)}${t.suggest ? `<p class="muted">建議標題：${esc(t.suggest)}</p>` : ''}</div>${roleChip(t.role)}</li>`)
          .join('')}</ul></div>`)
        .join('') + mediaCard, SEC_ICON.todos, '#1f7a4d');

  const forumSec = section('forum', '網友在問什麼', '網友在 PTT、Dcard 等論壇問過、跟你產品有關的問題；點標題看原文', planForumHtml(forum, logos, forumAdvice(forum, plan.brand, [...new Set(kws.map((k) => k.line))], planSelfForms(plan))), SEC_ICON.forum, '#6550d2');

  // ⑥ 跟對手網站比：你 vs 對手勾叉
  // 12-09 小積木：「完全看不懂在比啥，而且我不是一堆對手嗎」→ 一張表（判斷在 line-plan-view rivalMatrix，報告頁共用）
  const mx = rivalMatrix(plan);
  const hostOf = (u: string) => {
    try {
      return new URL(u).hostname;
    } catch {
      return '';
    }
  };
  const cell = (m: { mark: RivalMark; text: string }) => `<span class="${m.mark === 'yes' ? 'y' : m.mark === 'no' ? 'n' : m.mark === 'some' ? 'mid2' : 'muted'}"${m.text ? ` title="${esc(m.text)}"` : ''}>${RIVAL_MARK_TEXT[m.mark]}</span>`;
  const brandHead = (name: string, url: string, self = false) => `<th class="bh${self ? ' me' : ''}">${domainMark(hostOf(url), self)}<span>${self ? `${esc(name)}（你）` : link(url, name)}</span></th>`;
  const rivals = mx.rows.length && mx.cols.length
    ? section('rivals', '跟對手網站比', `打開你和 AI 推薦的 ${mx.cols.length} 家同業的商品頁，看客人買之前想知道的東西有沒有寫`,
        `<div class="scroll"><table class="vsx"><thead><tr><th></th>${brandHead(plan.brand, mx.selfUrl, true)}${mx.cols.map((c) => brandHead(c.name, c.url)).join('')}</tr></thead><tbody>${mx.rows
          .map((r) => `<tr><td class="b">${esc(r.label)}</td><td class="me">${cell(r.self)}</td>${r.cells.map((c) => `<td>${cell(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div><p class="muted">${RIVAL_LEGEND}${mx.unread.length ? `　｜　${mx.unread.map(esc).join('、')} 的網站打不開，沒有列` : ''}</p>`, SEC_ICON.rivals, '#b8342c')
    : '';

  return shareImages(`<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(plan.brand)} 作戰清單 ${esc(date)}</title>
<style>
:root{--paper:#f6f5ef;--card:#fff;--ink:#303c54;--ink2:#4a5468;--ink3:#5f6a80;--line:#dcdfe6;--gold:#fcb418;--goldInk:#8a5a05;--ok:#1f7a4d;--warn:#96590a;--fail:#b8342c}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.65 -apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif}
main{margin:0;padding:40px 48px 64px}
header{border-bottom:4px solid var(--gold);padding-bottom:16px;margin-bottom:20px}header h1{margin:0;font-size:30px;line-height:1.2}header p{margin:6px 0 0;color:var(--ink3)}
section{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px 20px;margin-bottom:18px}
.h{display:flex;align-items:center;gap:12px;margin-bottom:14px}.h h2{margin:0;font-size:21px;line-height:1.3}.h div>span{color:var(--ink3);font-size:14px}
h3{font-size:16px;margin:18px 0 6px}a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--goldInk);text-underline-offset:3px}
.muted{color:var(--ink3);font-size:14px}details summary{cursor:pointer;color:var(--ink2);font-size:14px;margin-top:6px}
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-bottom:18px}@media(max-width:720px){.cards{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px;display:flex;flex-direction:column;gap:6px}.cap{font-weight:600;color:var(--ink2)}.card>b{font-size:40px;line-height:1.1}.card .meter{flex:none}.card small{font-size:16px;font-weight:400;color:var(--ink3)}.card ul{margin:0;padding-left:18px}
.meter,.track{display:block;height:10px;background:#eef0f4;border-radius:5px;overflow:hidden;flex:1}.meter i,.track i{display:block;height:100%;background:var(--gold);border-radius:5px}
.eng{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--ink2)}.eng span:first-child{width:78px}
.ring{width:60px;height:60px;border-radius:50%;display:flex;align-items:center;justify-content:center}
.b{font-weight:600}td.sub{background:var(--inset,#f1efe6);color:var(--ink2);font-size:14px;font-weight:600}.nowrap{white-space:nowrap}.tops{min-width:300px}#position td.b{white-space:nowrap}.tops ol{margin:0;padding-left:20px}.tops li{margin:2px 0}.tops a{color:var(--ink)}
table{width:100%;border-collapse:collapse;font-size:15px}th{text-align:left;font-weight:500;color:var(--ink3);font-size:14px;padding:6px 10px;border-bottom:1px solid var(--line)}td{padding:8px 10px;border-top:1px solid var(--line);vertical-align:top}
ol.dirs{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px}@media(max-width:760px){ol.dirs{grid-template-columns:1fr}}
.dcard{background:var(--paper);border-radius:12px;border-top:4px solid;padding:16px}.dhead{display:flex;gap:12px;align-items:center;margin-bottom:8px}.dhead b{display:block;font-size:17px;line-height:1.4}.dn{font-size:13px;font-weight:700}.dcard p{margin:6px 0;color:var(--ink2)}
ul.ev{margin:6px 0;padding-left:18px;color:var(--ink3);font-size:14px}.check{background:#fff;border-radius:8px;padding:8px 10px;font-size:14px}.check b{color:var(--goldInk);margin-right:8px}
.ring.sm{width:44px;height:44px;flex:none}.ring.xs{width:32px;height:32px;flex:none;background:#eef0f4;color:var(--ink2)}.ring{flex:none}
.pcard{border:1px solid var(--line);border-radius:12px;padding:6px 16px 8px;margin-top:12px}.pcard h3{display:flex;align-items:center;gap:10px;margin:8px 0}.pcard h3 small{font-weight:400}
.legend{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0}.role{display:inline-flex;align-items:center;gap:4px;font-size:13px;color:var(--ink2);background:#eef0f4;border-radius:999px;padding:1px 9px}
.st{display:inline-block;border-radius:999px;padding:2px 10px;font-size:14px;font-weight:600}.st.y{background:#1f7a4d1a;color:var(--ok)}.st.n{background:#b8342c14;color:var(--fail)}.st.na{background:#eef0f4;color:var(--ink3)}
ul.pills.col{flex-direction:column;align-items:flex-start;gap:6px;margin:0}.pill .rk{font-size:12px;color:var(--ink3);width:14px;text-align:right}.pill.kw{padding:4px 12px;background:#fff}.pill.self{border-color:var(--gold);background:#fcb4181f}.you{margin-left:6px;font-size:12px;background:var(--gold);border-radius:4px;padding:0 5px}
.cards{margin-bottom:16px}.cards.two{grid-template-columns:repeat(2,minmax(0,1fr))}@media(max-width:720px){.cards.two{grid-template-columns:1fr}}.say{margin:2px 0 6px;color:var(--ink2);font-size:15px}.eng span:last-child{width:84px;text-align:right;white-space:nowrap}.card{background:var(--paper);border:0}
ul.todos{list-style:none;margin:0;padding:0}ul.todos>li{display:grid;grid-template-columns:auto 1fr auto;gap:12px;align-items:baseline;padding:8px 0;border-bottom:1px solid var(--line)}ul.todos>li:last-child{border:0}ul.todos p{margin:2px 0 0}ul.cons{margin:6px 0;padding-left:20px}ul.cons li{margin:3px 0}
.tag{border-radius:999px;padding:1px 10px;font-size:13px;font-weight:700;justify-self:start;white-space:nowrap}.hi{background:#b8342c1a;color:var(--fail)}.mid{background:#96590a26;color:var(--warn)}.lo{background:#eef0f4;color:var(--ink2)}
.scroll{overflow-x:auto}table.vsx th,table.vsx td{text-align:center;white-space:nowrap}table.vsx td.b{text-align:left;white-space:normal;min-width:11em}table.vsx .bh{vertical-align:bottom;font-weight:600;color:var(--ink)}table.vsx .bh .mark{margin:0 auto 4px;display:flex}table.vsx .bh span{display:block;font-size:13px}table.vsx .me{background:#fcb41814}table.vsx td{font-size:18px;font-weight:700}.mid2{color:var(--warn)}ul.vs{list-style:none;margin:0;padding:0}ul.vs li{display:flex;gap:10px;padding:9px 0;border-top:1px solid var(--line)}ul.vs li:first-child{border:0}.vs .vrow{display:grid;grid-template-columns:150px 70px minmax(0,1fr);gap:10px;align-items:baseline;padding:9px 0;border-top:1px solid var(--line)}.vs .vrow:first-child{border:0}.item{font-weight:600}.me{font-weight:700}.y{color:var(--ok)}.n{color:var(--fail)}.them{display:flex;flex-wrap:wrap;gap:4px 14px}
.fgrid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:14px;margin-bottom:14px}@media(max-width:760px){.fgrid{grid-template-columns:1fr}}
.fcard{border:1px solid var(--line);border-radius:12px;padding:14px}.kinds{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:10px;margin-top:10px}
.kind{background:var(--paper);border-radius:12px;padding:12px 8px;display:flex;flex-direction:column;align-items:center;text-align:center;font-size:14px;font-weight:600}.kind b{font-size:22px;line-height:1.3}.kind small{font-size:13px;font-weight:400;color:var(--ink3)}
.kind .ring{width:64px;height:64px;margin-bottom:6px}
ul.bars{list-style:none;margin:10px 0 0;padding:0}ul.bars li{display:flex;align-items:center;gap:10px;padding:5px 0}.sn{width:76px;flex:none;font-size:15px}.bar{flex:1;height:14px}.bar i{display:block;height:100%;border-radius:4px}ul.bars b{width:44px;text-align:right;font-size:15px}
.mark{display:inline-flex;flex:none;align-items:center;justify-content:center;overflow:hidden;border-radius:50%;color:#fff;font-weight:700}.mark img{display:block}.mark.fav{width:24px;height:24px;background:#fff;border:1px solid var(--line)}.mark.fav.big{width:32px;height:32px;border-radius:8px}.mark.fav.me{border-color:var(--gold)}
.fsite{display:flex;gap:14px;border-top:1px solid var(--line);padding:14px 0}.fsite small{font-weight:400}
ul.pills{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:8px}.pill{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--paper);border-radius:999px;padding:5px 14px 5px 6px;font-size:15px;text-decoration:none;color:var(--ink)}.pill:hover{border-color:var(--goldInk)}
.fadv{background:var(--paper);border-radius:12px;padding:14px 16px;margin-bottom:14px}.fadv ol{margin:8px 0 0;padding-left:22px}.fadv>ol>li{padding:8px 0;border-top:1px solid var(--line)}.fadv>ol>li:first-child{border:0}.fadv p{margin:2px 0 0;color:var(--ink2);font-size:15px}
.chip{flex:none;border-radius:999px;padding:1px 8px;font-size:13px}.chip.line{background:#eef0f4;color:var(--ink2);border-radius:4px}
footer{color:var(--ink3);font-size:13px;margin-top:8px}
@media print{body{background:#fff}section,.card{break-inside:avoid}details{display:block}}
</style></head><body><main>
<header><h1>${esc(plan.brand)} 作戰清單</h1><p>${esc(date)} 查詢</p></header>
${pos}${todos}${forumSec}${rivals}${dirs}
<footer>積木 GEO 健檢產出。Google 名次和 AI 回答會隨時間變，以查詢當天為準。</footer>
</main></body></html>`);
}
