/**
 * Spreadsheets run cells that start with = + - or @ as formulas. A quote mark in front makes
 * them plain text, so a hostile user name cannot attack whoever opens the export.
 */
function cell(value: unknown): string {
  let text = value === null || value === undefined ? '' : value instanceof Date ? value.toISOString() : String(value)
  if (/^\s*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(cell).join(','))
  return '\uFEFF' + lines.join('\r\n') + '\r\n' // the first mark tells Excel the file is UTF-8
}
