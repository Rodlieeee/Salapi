const pad = (n: number) => String(n).padStart(2, '0');

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** First occurrence of `day` (clamped to month length) on or after `fromISO`. */
export function firstDueOnOrAfter(fromISO: string, day: number): string {
  let [y, m, d] = fromISO.split('-').map(Number);
  const clamped = Math.min(day, daysInMonth(y, m));
  if (clamped >= d) return `${y}-${pad(m)}-${pad(clamped)}`;
  m += 1;
  if (m > 12) { m = 1; y += 1; }
  return `${y}-${pad(m)}-${pad(Math.min(day, daysInMonth(y, m)))}`;
}

/** The due date one month after `currentISO`, keeping the bill's intended day (e.g. 31 → Feb 28 → Mar 31). */
export function nextMonthlyDue(currentISO: string, day: number): string {
  let [y, m] = currentISO.split('-').map(Number);
  m += 1;
  if (m > 12) { m = 1; y += 1; }
  return `${y}-${pad(m)}-${pad(Math.min(day, daysInMonth(y, m)))}`;
}

/** 'YYYY-MM' → ['YYYY-MM-01', first day of next month] */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return [`${y}-${pad(m)}-01`, `${ny}-${pad(nm)}-01`];
}

export const monthSchemaRegex = /^\d{4}-(0[1-9]|1[0-2])$/;
export const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
