/** Hands a file to the browser to save. */
export function saveBlob(file: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: file });
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** One CSV cell. Text that a spreadsheet would run as a formula (a customer can type any name) is kept as text. */
export function csvCell(v: string | number) {
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?%?$/.test(v) ? `'${v}` : String(v);
  return `"${s.replace(/"/g, '""')}"`;
}

/** Saves rows as a CSV file Excel opens correctly (the BOM makes it read Arabic). */
export function saveCsv(file: string, lines: (string | number)[][]) {
  saveBlob(file, new Blob(['\uFEFF' + lines.map(l => l.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
}
