import ExcelJS from 'exceljs';
import { safeText } from './line-plan-excel';
import type { QaSheet } from './qa-sheet-types';

// QA 清單 Excel：欄位、順序照 Relove QA 20 題範本（12-07）。不上色、第一列就是欄名（跟作戰清單同一套）。
// 圖文分開／FAQ 執行／Schema／llms.txt 是給執行的人勾的，先放 FALSE。
// 推薦好幾個產品時連結全放（範本第 1、4、14 題只放了一個），一行一個。
export async function buildQaWorkbook(sheet: QaSheet): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('常見QA', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    ['編號', 6], ['分類', 9], ['分類題型', 11], ['問題（網友真實提問）', 34], ['問題出處連結', 30], ['回答', 60],
    [`推薦 ${sheet.brand} 產品`, 26], ['產品連結', 40], ['建議導入pages', 16], ['圖文分開', 9], ['FAQ 執行', 9], ['Schema', 9], ['llms.txt', 9], ['備註', 26],
  ].map(([header, width]) => ({ header: header as string, width: width as number }));
  const F = { name: 'Arial', size: 11 };
  const widths = ws.columns.map((c) => c.width ?? 10);
  const cw = (t: string) => [...t].reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
  Object.assign(ws.getRow(1), { font: { ...F, bold: true }, height: 30, alignment: { vertical: 'middle' } });
  sheet.rows.forEach((r, i) => {
    const link = r.source?.link ?? '';
    const productLinks = r.products.map((p) => p.url).join('\n');
    const row = ws.addRow([
      i + 1, safeText(r.category), r.type === '問到品牌' ? `問到 ${sheet.brand}` : '一般問題', safeText(r.question),
      link ? { text: link, hyperlink: link } : '', safeText(r.answer), safeText(r.products.map((p) => p.name).join('／')),
      r.products.length === 1 ? { text: productLinks, hyperlink: productLinks } : productLinks, r.pages.join(', '), false, false, false, false, safeText(r.note),
    ]);
    let lines = 1;
    row.eachCell((c, k) => {
      const v = c.value as { text?: string; hyperlink?: string } | string | number | boolean;
      const t = typeof v === 'object' && v ? v.text ?? '' : String(v ?? '');
      lines = Math.max(lines, t.split('\n').reduce((n, s) => n + Math.ceil(cw(s) / Math.max(1, widths[k - 1] - 2)), 0));
      c.font = typeof v === 'object' && v?.hyperlink ? { ...F, color: { argb: 'FF1155CC' }, underline: true } : F;
      c.alignment = { wrapText: true, vertical: 'middle' };
    });
    row.height = lines * 18 + 16;
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
