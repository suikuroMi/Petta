/**
 * Safe CSV export utilities with RFC-4180 quoting and spreadsheet formula-injection neutralization.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export interface CsvColumn<T> {
  header: string;
  accessor: (row: T) => unknown;
}

export function buildCsvContent<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const headerLine = columns.map((c) => sanitizeCsvCell(c.header)).join(',');
  const bodyLines = rows.map((row) =>
    columns.map((c) => sanitizeCsvCell(c.accessor(row))).join(',')
  );
  return [headerLine, ...bodyLines].join('\r\n');
}

export function downloadCsv<T>(
  filename: string,
  rows: T[],
  columns: CsvColumn<T>[]
): void {
  if (typeof window === 'undefined') return;
  const csv = buildCsvContent(rows, columns);
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
