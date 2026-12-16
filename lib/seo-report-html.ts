// SEO 健檢報告下載版（12-03 照 m2 PDF 的版型）：封面分數 → 總覽分數條＋最優先處理／馬上能改 → 各類做得好／需要改善 → 改善時程 → 檢測方式。
// 一個 HTML 檔就能開，用瀏覽器「列印 → 存成 PDF」就是 PDF 版。

import { allIssues, overallScore, PRIORITY_ORDER, type SeoIssue, type SeoReport } from './seo-report';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// 12-10：顏色、卡片跟作戰清單下載版（lib/line-plan-html.ts）同一套；燈號一律符號＋顏色
const color = (n: number) => (n >= 80 ? '#1f7a4d' : n >= 60 ? '#96590a' : '#b8342c');
const mark = (n: number) => (n >= 80 ? '✓' : n >= 60 ? '!' : '✗');
const TAG: Record<SeoIssue['priority'], string> = { 緊急: 'p1', 高: 'p2', 中: 'p3', 低: 'p4' };
// 待辦一行：建議做法的第一句；太短（「只保留一個」）就前面補問題標題
const todo = (i: SeoIssue) => {
  if (!i.fix) return i.title; // 私人帳號：建議上鎖（lib/report-lock.ts）
  const f = i.fix.split('。')[0].replace(/[；;].*$/, '');
  return f.length < 12 ? `${i.title}：${f}` : f;
};
const STAGES = [
  { n: 1, name: '第一階段：優先修正', when: '第 1 週' },
  { n: 2, name: '第二階段：頁面優化', when: '第 2–3 週' },
  { n: 3, name: '第三階段：內容與權威', when: '第 2 個月' },
  { n: 4, name: '第四階段：平台與追蹤', when: '持續' },
] as const;

export function buildSeoHtml(r: SeoReport, brand = ''): string {
  const total = overallScore(r);
  const date = new Date(r.checkedAt);
  const dateText = `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  const name = brand ? `${r.host}（${brand}）` : r.host;
  const issues = allIssues(r);
  const top = issues.slice(0, 5);
  const quick = issues.filter((i) => i.quick).slice(0, 5);
  const card = (i: SeoIssue) => `<div class="iss"><p class="it"><b>${esc(i.title)}</b><span class="tag ${TAG[i.priority]}">優先度：${i.priority}</span></p><p class="d">${esc(i.detail)}</p>${i.fix ? `<p class="fix"><b>建議做法</b>${esc(i.fix)}</p>` : ''}</div>`;
  const cats = r.categories
    .map((c, k) => {
      const issues = [...c.issues].sort((a, b) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority));
      return `<section><h2>${k + 1}. ${esc(c.name)}<span style="color:${c.score === null ? '#5f6a80' : color(c.score)}">${c.score === null ? '沒查到' : `${mark(c.score)} ${c.score} 分`}</span></h2>${c.good.length ? `<h3>做得好的地方</h3><ul class="good">${c.good.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>` : ''}${issues.length ? `<h3>需要改善</h3>${issues.map(card).join('')}` : c.score !== null ? '<p class="muted">這次沒查到要改的地方。</p>' : ''}</section>`;
    })
    .join('');
  const stages = STAGES.map((s) => ({ ...s, items: issues.filter((i) => i.stage === s.n) }))
    .filter((s) => s.items.length)
    .map((s) => `<div class="stage"><p class="sh"><b>${s.name}</b><span>${s.when}</span></p><ul>${s.items.map((i) => `<li>□ ${esc(todo(i))}</li>`).join('')}</ul></div>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(brand || r.host)} SEO 健檢報告 ${date.toLocaleDateString('zh-TW')}</title>
<style>
:root{--paper:#f6f5ef;--ink:#303c54;--ink2:#4a5468;--ink3:#5f6a80;--line:#dcdfe6;--inset:#eef0f4;--gold:#fcb418;--goldInk:#8a5a05;--ok:#1f7a4d;--warn:#96590a;--fail:#b8342c}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.7 -apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{max-width:960px;margin:0 auto;padding:32px 24px 48px}
.cover{text-align:center;padding:72px 0 56px;border-bottom:4px solid var(--gold);margin-bottom:24px}.cover .en{letter-spacing:.3em;color:var(--goldInk);font-size:14px;margin:0}.cover h1{font-size:38px;line-height:1.3;margin:10px 0}.cover .site{font-size:20px;color:var(--ink2);margin:0}
.big{display:inline-block;background:#fff;border:1px solid var(--line);border-radius:14px;padding:26px 56px;margin:36px 0 28px}.big b{font-size:72px;line-height:1.1}.big small{font-size:22px;color:var(--ink3)}.big p{margin:4px 0 0;color:var(--ink2)}
.cover .meta{color:var(--ink2);font-size:15px;line-height:2;margin:0}
section{background:#fff;border:1px solid var(--line);border-radius:14px;padding:22px 26px;margin:0 0 20px}
h2{font-size:21px;line-height:1.3;margin:0 0 12px;display:flex;gap:14px;align-items:baseline}h2 span{font-size:17px}
h3{color:var(--ink3);font-size:14px;font-weight:600;margin:16px 0 6px}
.row{display:grid;grid-template-columns:140px 1fr 64px;gap:14px;align-items:center;margin:10px 0}.track{height:12px;background:var(--inset);border-radius:8px;overflow:hidden}.track i{display:block;height:100%;border-radius:8px}.row b{text-align:right;font-size:17px}.row b i{font-style:normal}
.box{background:var(--paper);border-radius:12px;border-top:4px solid;padding:16px 20px;margin:18px 0 0}.box.red{border-color:var(--fail)}.box.green{border-color:var(--ok)}.box p{margin:0 0 8px;font-weight:700}.box ol{margin:0;padding-left:22px}
ul.good{list-style:none;color:var(--ink2);margin:0;padding:0}ul.good li::before{content:"✓";color:var(--ok);font-weight:700;margin-right:8px}
.iss{border-top:1px solid var(--line);padding:14px 0;break-inside:avoid}.iss:last-child{padding-bottom:0}.iss p{margin:4px 0}.iss .d{color:var(--ink2)}.iss .fix{background:var(--paper);border-radius:8px;padding:10px 14px;margin-top:8px}.fix b{color:var(--goldInk);margin-right:8px}
.it{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.tag{font-size:13px;font-weight:600;padding:1px 10px;border-radius:999px;white-space:nowrap}.p1{background:var(--fail);color:#fff}.p2{background:#b8342c1a;color:var(--fail)}.p3{background:#96590a1f;color:var(--warn)}.p4{background:var(--inset);color:var(--ink2)}
.stage{background:var(--paper);border-radius:12px;padding:14px 20px;margin:12px 0 0;break-inside:avoid}.sh{display:flex;justify-content:space-between;margin:0 0 6px}.sh span{color:var(--ink3);font-size:14px}.stage ul{list-style:none;margin:0;padding:0}
.muted{color:var(--ink3);font-size:14px;margin:0}
@media print{body{background:#fff}.page{padding:0;max-width:none}.cover{page-break-after:always}h2,h3{break-after:avoid}}
</style></head><body><div class="page">
<div class="cover"><p class="en">SEO AUDIT REPORT</p><h1>網站 SEO 健檢報告</h1><p class="site">${esc(name)}</p>
<div class="big"><b style="color:${color(total)}">${total}</b> <small>/ 100</small><p>SEO 健康分數</p></div>
<p class="meta">檢測日期：${dateText}<br>製作：積木媒體行銷 STACK</p></div>

<section><h2>總覽</h2><p>網站類型：${esc(r.siteKind)}</p>
${r.categories.map((c) => `<div class="row"><span>${esc(c.name)}</span><span class="track"><i style="width:${c.score ?? 0}%;background:${c.score === null ? '#dcdfe6' : color(c.score)}"></i></span><b><i style="color:${c.score === null ? '#5f6a80' : color(c.score)}">${c.score === null ? '?' : mark(c.score)}</i> ${c.score ?? '—'}</b></div>`).join('')}
${top.length ? `<div class="box red"><p>最需要優先處理的問題</p><ol>${top.map((i) => `<li>${esc(i.title)}</li>`).join('')}</ol></div>` : ''}
${quick.length ? `<div class="box green"><p>馬上就能改、效果明顯的項目</p><ol>${quick.map((i) => `<li>${esc(todo(i))}</li>`).join('')}</ol></div>` : ''}
</section>
${cats}
${stages ? `<section><h2>改善時程建議</h2>${stages}</section>` : ''}
<section><h2>檢測方式說明</h2><p class="muted">${esc(r.method)}</p></section>
</div></body></html>`;
}
