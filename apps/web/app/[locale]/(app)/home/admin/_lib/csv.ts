export type CsvCell = string | number | null;

/**
 * Rows as CSV that Excel opens with Bangla intact (the byte order mark). A text cell that
 * starts like a formula gets a leading ', so a spreadsheet shows it and never runs it
 * (OWASP, CSV injection): audit values and titles come from people.
 */
export function toCsv(rows: CsvCell[][]) {
  return `﻿${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

function cell(value: CsvCell) {
  if (value === null) {
    return '';
  }

  if (typeof value === 'number') {
    return String(value);
  }

  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;

  return /[",\r\n']/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function csvResponse(name: string, rows: CsvCell[][]) {
  return new Response(toCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  });
}
