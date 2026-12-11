// CSV for compliance teams who live in Excel. Every cell is quoted, and a cell
// starting with = + - @ (or tab / carriage return) gets a leading apostrophe so
// a spreadsheet shows it as text instead of running it as a formula (CSV
// injection: an asset title like =HYPERLINK(...) must not execute).
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
