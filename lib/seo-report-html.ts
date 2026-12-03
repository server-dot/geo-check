// SEO 健檢報告下載版（12-03 照 m2 PDF 的版型）：封面分數 → 總覽分數條＋最優先處理／馬上能改 → 各類做得好／需要改善 → 改善時程 → 檢測方式。
// 一個 HTML 檔就能開，用瀏覽器「列印 → 存成 PDF」就是 PDF 版。

import { allIssues, overallScore, PRIORITY_ORDER, type SeoIssue, type SeoReport } from './seo-report';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const color = (n: number) => (n >= 80 ? '#1f8a4c' : n >= 60 ? '#e07b1a' : '#c0392b');
const TAG: Record<SeoIssue['priority'], string> = { 緊急: '#c0392b', 高: '#d35400', 中: '#b7950b', 低: '#7f8c8d' };
// 待辦一行：建議做法的第一句；太短（「只保留一個」）就前面補問題標題
const todo = (i: SeoIssue) => {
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
  const card = (i: SeoIssue) => `<div class="iss" style="border-color:${TAG[i.priority]}"><p class="it"><b>${esc(i.title)}</b><span class="tag" style="background:${TAG[i.priority]}">優先度：${i.priority}</span></p><p>${esc(i.detail)}</p><p><b>建議做法：</b>${esc(i.fix)}</p></div>`;
  const cats = r.categories
    .map((c, k) => {
      const issues = [...c.issues].sort((a, b) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority));
      return `<section><h2>${k + 1}. ${esc(c.name)}<span style="color:${c.score === null ? '#999' : color(c.score)}">${c.score === null ? '沒查到' : `${c.score} 分`}</span></h2>${c.good.length ? `<h3>做得好的地方</h3><ul class="good">${c.good.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>` : ''}${issues.length ? `<h3>需要改善</h3>${issues.map(card).join('')}` : c.score !== null ? '<p class="muted">這次沒查到要改的地方。</p>' : ''}</section>`;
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
:root{--ink:#1c2b4a;--ink2:#4a5568;--blue:#2b63e0;--line:#dfe3ea}
*{box-sizing:border-box}body{margin:0;background:#f4f5f7;color:var(--ink);font:16px/1.75 -apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif}
.page{max-width:820px;margin:24px auto;background:#fff;padding:56px 64px;border-radius:6px}
.bar{height:14px;background:var(--blue);border-radius:3px}
.cover{text-align:center;padding:120px 0 80px}.cover .en{letter-spacing:.3em;color:var(--blue);font-size:14px}.cover h1{font-size:40px;margin:12px 0}.cover .site{font-size:20px;color:var(--ink2)}
.big{display:inline-block;border:2px solid var(--line);border-radius:14px;padding:28px 56px;margin:40px 0}.big b{font-size:72px}.big small{font-size:24px;color:#999}.big p{margin:4px 0 0;color:var(--ink2)}
.cover .meta{color:var(--ink2);font-size:15px;line-height:2}
h2{font-size:26px;border-bottom:2px solid var(--blue);padding-bottom:8px;margin:48px 0 18px;display:flex;gap:18px;align-items:baseline}
h3{color:var(--blue);font-size:18px;margin:22px 0 10px}
.row{display:grid;grid-template-columns:140px 1fr 48px;gap:14px;align-items:center;margin:10px 0}.track{height:14px;background:#eef0f4;border-radius:8px;overflow:hidden}.track i{display:block;height:100%;border-radius:8px}.row b{text-align:right;font-size:20px}
.box{border-left:6px solid;border-radius:8px;padding:18px 22px;margin:18px 0}.box.red{background:#fdecea;border-color:#c0392b}.box.green{background:#eaf7ee;border-color:#27ae60}.box p{margin:0 0 8px;font-weight:700}.box ol{margin:0;padding-left:22px}
ul.good{color:#1f8a4c;margin:0;padding-left:22px}
.iss{background:#f7f8fa;border-left:6px solid;border-radius:8px;padding:16px 20px;margin:14px 0;break-inside:avoid}.iss p{margin:4px 0}.it{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.tag{color:#fff;font-size:13px;padding:1px 8px;border-radius:4px}
.stage{border:1px solid var(--line);border-radius:8px;padding:14px 20px;margin:14px 0;break-inside:avoid}.sh{display:flex;justify-content:space-between;margin:0 0 6px;color:var(--blue)}.sh span{color:var(--ink2)}.stage ul{margin:0;padding-left:20px}
.muted{color:#777;font-size:15px}
@media print{body{background:#fff}.page{margin:0;padding:0 8mm;max-width:none}.cover{page-break-after:always}section,.stage{break-inside:avoid-page}h2{break-after:avoid}}
</style></head><body><div class="page">
<div class="bar"></div>
<div class="cover"><p class="en">SEO AUDIT REPORT</p><h1>網站 SEO 健檢報告</h1><p class="site">${esc(name)}</p>
<div class="big"><b style="color:${color(total)}">${total}</b> <small>/ 100</small><p>SEO 健康分數</p></div>
<p class="meta">檢測日期：${dateText}<br>製作：積木媒體行銷 STACK</p></div>

<section><h2>總覽</h2><p>網站類型：${esc(r.siteKind)}</p>
${r.categories.map((c) => `<div class="row"><span>${esc(c.name)}</span><span class="track"><i style="width:${c.score ?? 0}%;background:${c.score === null ? '#ccc' : color(c.score)}"></i></span><b style="color:${c.score === null ? '#999' : color(c.score)}">${c.score ?? '—'}</b></div>`).join('')}
${top.length ? `<div class="box red"><p>最需要優先處理的問題</p><ol>${top.map((i) => `<li>${esc(i.title)}</li>`).join('')}</ol></div>` : ''}
${quick.length ? `<div class="box green"><p>馬上就能改、效果明顯的項目</p><ol>${quick.map((i) => `<li>${esc(todo(i))}</li>`).join('')}</ol></div>` : ''}
</section>
${cats}
${stages ? `<section><h2>改善時程建議</h2>${stages}</section>` : ''}
<section><h2>檢測方式說明</h2><p class="muted">${esc(r.method)}</p></section>
</div></body></html>`;
}
