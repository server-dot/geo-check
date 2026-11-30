import ExcelJS from 'exceljs';
import type { LinePlan } from './line-plan-types';
import { pageName } from './line-plan-types';

// 作戰清單的試算表（交給 Drive 轉成 Google 試算表）。11-30 小積木定案：只要一張「建議要做啥」的待辦表，
// 不要樣式（不上色、不加標題列），第一列就是欄名；列高留空、連結藍字（他嫌擠、連結沒變色）。分析都在線上報告看。

// 內容來自網頁和模型，開頭是 = + - @ 會被試算表當公式執行
export const safeText = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

const path = (u: string) => {
  try {
    const p = decodeURIComponent(new URL(u).pathname).replace(/\/+$/, '');
    return p ? p.split('/').pop()! : '首頁';
  } catch {
    return u;
  }
};

export async function buildPlanWorkbook(plan: LinePlan): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const titles = new Map(plan.pageWords.map((w) => [w.url, pageName({ title: w.currentTitle, url: w.url })]));
  const ws = wb.addWorksheet('待辦清單', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    ['#', 5], ['優先', 6], ['關鍵字', 16], ['要做什麼', 50], ['改哪頁', 24], ['建議文字（草稿）', 36], ['做完怎麼確認', 24], ['誰做', 8], ['狀態', 9], ['期限', 9],
  ].map(([header, width]) => ({ header: header as string, width: width as number }));
  const F = { name: 'Arial', size: 11 };
  const widths = ws.columns.map((c) => c.width ?? 10);
  const cw = (t: string) => [...t].reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
  Object.assign(ws.getRow(1), { font: { ...F, bold: true }, height: 30, alignment: { vertical: 'middle' } });
  plan.todos.forEach((t, i) => {
    const okLink = /^https?:\/\//.test(t.url);
    const page = safeText(titles.get(t.url) ?? path(t.url));
    const row = ws.addRow([
      i + 1, t.priority, safeText(t.keyword), safeText(t.todo.replace(/，名單在「媒體名單」$/, `：${t.basis}`)),
      okLink ? { text: page, hyperlink: t.url } : page, safeText(t.suggest), safeText(t.accept), t.role, '未開始', '',
    ]);
    let lines = 1;
    row.eachCell((c, i) => {
      const v = c.value as { text?: string; hyperlink?: string } | string | number;
      const t = typeof v === 'object' && v ? v.text ?? '' : String(v ?? '');
      lines = Math.max(lines, Math.ceil(cw(t) / Math.max(1, widths[i - 1] - 2)));
      c.font = typeof v === 'object' && v?.hyperlink ? { ...F, color: { argb: 'FF1155CC' }, underline: true } : F;
      c.alignment = { wrapText: true, vertical: 'middle' };
    });
    row.height = lines * 18 + 16;
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
