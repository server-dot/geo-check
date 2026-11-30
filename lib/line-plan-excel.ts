import ExcelJS from 'exceljs';
import type { LinePlan } from './line-plan-types';
import { pageName } from './line-plan-types';

// 作戰清單的試算表（交給 Drive 轉成 Google 試算表）。11-30 小積木定案：只要一張「建議要做啥」的待辦表，
// 分析都在線上報告看。網址只顯示頁面名稱，深藍標題＋金線、只留淡橫線。
const NAVY = 'FF303C54', GOLD = 'FFFCB418', INK = 'FF26303F', SUB = 'FF6B7485', LINE = 'FFE6E9EF', SOFT = 'FFF6F7F9';
const fill = (c: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });
const font = (size = 10, bold = false, color = INK): Partial<ExcelJS.Font> => ({ name: 'Noto Sans TC', size, bold, color: { argb: color } });
type Cell = string | number | { link: string; text: string };

// 內容來自網頁和模型，開頭是 = + - @ 會被試算表當公式執行
export const safeText = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

const RED: [string, string] = ['FFFBE3DF', 'FFB3382A'], YEL: [string, string] = ['FFFFF1CC', 'FF8A6100'], GRY: [string, string] = ['FFEDEFF3', 'FF5F6A80'], GRN: [string, string] = ['FFE2F3E8', 'FF2B7A4B'], BLU: [string, string] = ['FFE3EEFB', 'FF2563A8'];

function chips(ws: ExcelJS.Worksheet, ref: string, m: Record<string, [string, string]>) {
  ws.addConditionalFormatting({
    ref,
    rules: Object.entries(m).map(([k, [bg, fg]], i) => ({ type: 'cellIs', operator: 'equal', priority: i + 1, formulae: [`"${k}"`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: bg } }, font: { bold: true, color: { argb: fg } } } })),
  });
}

function sheet(wb: ExcelJS.Workbook, name: string, title: string, note: string, heads: string[], rows: Cell[][], widths: number[], opt: { center?: number[]; bold?: number[]; tab?: string } = {}) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }], properties: { tabColor: { argb: opt.tab ?? NAVY } }, pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = widths.map((width) => ({ width }));
  const n = heads.length;
  for (let c = 1; c <= n; c++) {
    ws.getCell(1, c).fill = fill(NAVY);
    ws.getCell(2, c).fill = fill(NAVY);
    ws.getCell(3, c).fill = fill(GOLD);
  }
  Object.assign(ws.getCell(1, 1), { value: safeText(title), font: font(18, true, 'FFFFFFFF'), alignment: { vertical: 'middle' } });
  Object.assign(ws.getCell(2, 1), { value: safeText(note), font: font(10, false, 'FFC9CFDB'), alignment: { vertical: 'middle' } });
  ws.getRow(1).height = 38;
  ws.getRow(2).height = 24;
  ws.getRow(3).height = 4;
  ws.getRow(4).height = 30;
  heads.forEach((h, i) => {
    const c = ws.getCell(4, i + 1);
    c.value = h;
    c.font = font(10, true, SUB);
    c.fill = fill(SOFT);
    c.alignment = { vertical: 'middle', horizontal: opt.center?.includes(i + 1) ? 'center' : 'left' };
    c.border = { bottom: { style: 'medium', color: { argb: NAVY } } };
  });
  rows.forEach((row, ri) => {
    let lines = 1;
    row.forEach((v, i) => {
      const c = ws.getCell(5 + ri, i + 1);
      const bold = !!opt.bold?.includes(i + 1);
      c.font = font(bold ? 11 : 10, bold);
      if (typeof v === 'object' && 'link' in v) {
        // 只放 http(s) 連結
        if (/^https?:\/\//.test(v.link)) {
          c.value = { text: safeText(v.text), hyperlink: v.link };
          c.font = { ...font(10, false, 'FF2563A8'), underline: true };
        } else c.value = safeText(v.text);
      } else c.value = typeof v === 'string' ? safeText(v) : v;
      c.alignment = { wrapText: true, vertical: 'middle', horizontal: opt.center?.includes(i + 1) ? 'center' : 'left' };
      c.border = { bottom: { style: 'thin', color: { argb: LINE } } };
      const t = typeof v === 'object' ? v.text : String(v);
      const w = [...t].reduce((s, ch) => s + (ch.charCodeAt(0) > 255 ? 2 : 1), 0) * (bold ? 1.12 : 1);
      lines = Math.max(lines, Math.ceil(w / Math.max(1, widths[i] - 4)));
    });
    ws.getRow(5 + ri).height = lines * 15 + 14;
  });
  return ws;
}

const path = (u: string) => {
  try {
    const p = decodeURIComponent(new URL(u).pathname).replace(/\/+$/, '');
    return p ? p.split('/').pop()!.slice(0, 22) : '首頁';
  } catch {
    return u;
  }
};

export async function buildPlanWorkbook(plan: LinePlan): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const titles = new Map(plan.pageWords.map((w) => [w.url, pageName({ title: w.currentTitle, url: w.url })]));
  const link = (u: string): Cell => ({ link: u, text: titles.get(u) ?? path(u) });
  const n = plan.todos.length;
  const end = 4 + n;
  const td = sheet(
    wb,
    '待辦清單',
    `${plan.brand}　待辦清單`,
    `${plan.checkedAt.slice(0, 10)} 查，共 ${n} 項，由上往下做。藍字可點開頁面；建議文字是草稿。`,
    ['#', '優先', '關鍵字', '要做什麼', '改哪頁', '建議文字（草稿）', '做完怎麼確認', '誰做', '狀態', '期限'],
    plan.todos.map((t, i) => [i + 1, t.priority, t.keyword, t.todo.replace(/，名單在「媒體名單」$/, `：${t.basis}`), link(t.url), t.suggest, t.accept, t.role, '未開始', '']),
    [6, 8, 16, 46, 20, 50, 26, 12, 11, 11],
    { center: [1, 2, 8, 9, 10], bold: [4], tab: GOLD },
  );
  for (let r = 5; r <= end; r++) {
    td.getCell(`B${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"高,中,低"'] };
    td.getCell(`I${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"未開始,進行中,待確認,完成,不做"'] };
    td.getCell(`J${r}`).numFmt = 'm/d';
  }
  if (n > 0) {
    chips(td, `B5:B${end}`, { 高: RED, 中: YEL, 低: GRY });
    chips(td, `I5:I${end}`, { 進行中: BLU, 待確認: YEL, 完成: GRN, 不做: GRY });
    td.autoFilter = `A4:J${end}`;
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
