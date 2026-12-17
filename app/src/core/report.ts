/** CSV (UTF-8 BOM so Excel opens Arabic correctly) and Excel-compatible SpreadsheetML export. */
const needsQuote = /[",\r\n;]/;
/** Neutralise spreadsheet formula injection: cells starting with = + - @ are prefixed with an apostrophe. */
export function safeCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return s;
}
export function toCSV(rows: (string | number | null | undefined)[][]): string {
  const body = rows.map((r) => r.map((c) => { const s = safeCell(c); return needsQuote.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
  return '\uFEFF' + body + '\r\n';
}
const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function toExcelXml(sheet: string, rows: (string | number | null | undefined)[][]): string {
  const trs = rows.map((r) => `<Row>${r.map((c) => {
    const num = typeof c === 'number' && Number.isFinite(c);
    return `<Cell><Data ss:Type="${num ? 'Number' : 'String'}">${x(num ? String(c) : safeCell(c))}</Data></Cell>`;
  }).join('')}</Row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="${x(sheet).slice(0, 31)}" ss:RightToLeft="1"><Table>${trs}</Table></Worksheet></Workbook>`;
}
export function download(name: string, mime: string, data: string) {
  const url = URL.createObjectURL(new Blob([data], { type: `${mime};charset=utf-8` }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
