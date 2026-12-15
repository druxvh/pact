/** CSV the way a spreadsheet wants it, and safe to open in one: quoted where needed, and a cell that starts like a formula is made plain text. */
export type Cell = string | number | null | undefined;

export function csvCell(v: Cell): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // `=`, `+`, `-`, `@`, tab and CR start a formula in Excel / Sheets: a leading apostrophe turns it into text (numbers pass untouched)
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return `${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
