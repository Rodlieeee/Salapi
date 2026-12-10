import { parse } from 'csv-parse/sync';

export type DateFormat = 'auto' | 'YMD' | 'MDY' | 'DMY';

export function parseCsv(buf: Buffer): string[][] {
  const text = buf.toString('utf8').replace(/^﻿/, '');
  const rows: string[][] = parse(text, {
    skip_empty_lines: true,
    relax_column_count: true,
    relax_quotes: true,
    trim: true,
    delimiter: [',', ';', '\t'],
  });
  return rows.filter((r) => r.some((c) => c !== ''));
}

/** Guess which column holds what, based on common bank / e-wallet export headers. */
export function suggestMapping(headers: string[]) {
  const find = (...patterns: RegExp[]) => {
    const i = headers.findIndex((h) => patterns.some((p) => p.test(h)));
    return i >= 0 ? i : null;
  };
  return {
    date: find(/date/i, /posted/i, /time/i),
    description: find(/desc/i, /narrat/i, /particular/i, /details?/i, /memo/i, /note/i, /remark/i, /merchant/i, /payee/i),
    amount: find(/^amount$/i, /amount/i, /^amt/i, /value/i),
    debit: find(/debit/i, /withdraw/i, /money ?out/i, /^out$/i),
    credit: find(/credit/i, /deposit/i, /money ?in/i, /^in$/i),
    category: find(/categ/i),
  };
}

/** "₱1,234.50", "(1,234.50)", "-1234.5", "1.234,50 PHP" → number. Returns null if not a number. */
export function parseAmount(raw: string | undefined): number | null {
  if (raw == null) return null;
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  if (/-\s*$/.test(s) || /^-/.test(s.replace(/[^\d.,-]/g, ''))) negative = true;
  if (/\bDR\b/i.test(s)) negative = true;
  s = s.replace(/[^\d.,]/g, '');
  if (!s) return null;
  // European style "1.234,56"
  if (/,\d{1,2}$/.test(s) && (s.match(/,/g) ?? []).length === 1) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');

function valid(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function parseDate(raw: string | undefined, fmt: DateFormat = 'auto'): string | null {
  if (!raw) return null;
  const s = raw.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    const a = +m[1], b = +m[2], y = +m[3];
    if (fmt === 'DMY') return valid(y, b, a);
    if (fmt === 'MDY') return valid(y, a, b);
    // auto: if first part > 12 it must be the day
    return a > 12 ? valid(y, b, a) : valid(y, a, b);
  }
  // "Dec 10, 2026" / "10 Dec 2026" / "December 10 2026"
  m = s.match(/^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m) {
    const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    if (mi >= 0) return valid(+m[3], mi + 1, +m[2]);
  }
  m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,})[\s-]+(\d{2,4})/);
  if (m) {
    const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    if (mi >= 0) return valid(+m[3], mi + 1, +m[1]);
  }
  return null;
}
