import ExcelJS from 'exceljs';
import { safeText } from './line-plan-excel';
import type { GeoTracker } from './geo-tracker';

// GEO 進度表 Excel：照「Relove GEO 進度表」範本（12-08）——檢查項目／具體檢查內容／是否有數據／GEO 建議事項，
// 每家 AI 一段，段首一列寫日期和 AI 名稱。底色照範本：標題橘、段首淺橘、內容列淺黃白相間。
export async function buildTrackerWorkbook(t: GeoTracker): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('GEO 進度表', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: '檢查項目', width: 16 },
    { header: '具體檢查內容', width: 60 },
    { header: '是否有數據', width: 12 },
    { header: 'GEO 建議事項', width: 50 },
  ];
  const F = { name: 'Arial', size: 10 };
  const fill = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } });
  const head = ws.getRow(1);
  head.eachCell((c) => {
    c.font = { ...F, bold: true };
    c.fill = fill('FFF6B26B');
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  head.height = 22;
  const cw = (s: string) => [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
  const widths = [16, 60, 12, 50];

  for (const e of t.engines) {
    const d = ws.addRow([`日期：${e.date}`, e.engine, '', '']);
    d.eachCell({ includeEmpty: true }, (c, k) => {
      c.font = { ...F, bold: k === 2 };
      c.fill = fill('FFFCE5CD');
      c.alignment = { horizontal: k === 1 ? 'center' : 'left', vertical: 'middle' };
    });
    e.rows.forEach((r, i) => {
      const row = ws.addRow([r.item, safeText(r.detail), r.hasData, safeText(r.advice)]);
      let lines = 1;
      row.eachCell({ includeEmpty: true }, (c, k) => {
        c.font = F;
        c.fill = fill(i % 2 ? 'FFFFF8E1' : 'FFFFFFFF');
        c.alignment = { wrapText: true, vertical: 'middle', horizontal: k === 1 || k === 3 ? 'center' : 'left' };
        const s = String(c.value ?? '');
        lines = Math.max(lines, s.split('\n').reduce((n, x) => n + Math.max(1, Math.ceil(cw(x) / Math.max(1, widths[k - 1] - 2))), 0));
      });
      row.height = lines * 15 + 8;
    });
  }
  if (t.notes.length) {
    ws.addRow([]);
    ws.addRow(['備註', t.notes.join('\n')]);
  }
  ws.addRow([]);
  ws.addRow(['題數', `一般題 ${t.general} 題、問到品牌 ${t.aboutBrand} 題；每題問 ChatGPT、Perplexity、Google、Gemini 各一次（Google 只有出 AI 摘要的題才算）`]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
