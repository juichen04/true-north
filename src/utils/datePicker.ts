export const WHEEL_WEEKDAYS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'] as const;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Returns the number of days in the given 1-indexed month (1..12) of a year.
 */
export function daysInMonth(year: number, month: number): number {
  if (!Number.isFinite(year) || !Number.isFinite(month)) return 31;
  const m = Math.trunc(month);
  const y = Math.trunc(year);
  if (m < 1 || m > 12) return 31;
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  if (m === 4 || m === 6 || m === 9 || m === 11) return 30;
  return 31;
}

export function parseYearMonth(
  str?: string
): { year: number; month: number } | null {
  if (!str) return null;
  const trimmed = str.trim();
  const dateMatch = DATE_RE.exec(trimmed);
  if (dateMatch) {
    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    if (month >= 1 && month <= 12) return { year, month };
    return null;
  }
  const monthMatch = MONTH_RE.exec(trimmed);
  if (monthMatch) {
    const year = Number(monthMatch[1]);
    const month = Number(monthMatch[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }
  return null;
}

export function parseYearMonthDay(
  str?: string
): { year: number; month: number; day: number } | null {
  if (!str) return null;
  const trimmed = str.trim();
  const match = DATE_RE.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  const maxD = daysInMonth(year, month);
  if (day < 1) return { year, month, day: 1 };
  if (day > maxD) return { year, month, day: maxD };
  return { year, month, day };
}

export function formatYMD(year: number, month: number, day: number): string {
  const y = String(Math.trunc(year)).padStart(4, '0');
  const m = String(Math.trunc(month)).padStart(2, '0');
  const d = String(Math.trunc(day)).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatYM(year: number, month: number): string {
  const y = String(Math.trunc(year)).padStart(4, '0');
  const m = String(Math.trunc(month)).padStart(2, '0');
  return `${y}-${m}`;
}

function normalizeBoundDate(
  bound: string | undefined,
  edge: 'min' | 'max'
): string | null {
  if (!bound) return null;
  const trimmed = bound.trim();
  const full = DATE_RE.exec(trimmed);
  if (full) {
    const y = Number(full[1]);
    const m = Math.min(12, Math.max(1, Number(full[2])));
    const maxD = daysInMonth(y, m);
    const d = Math.min(maxD, Math.max(1, Number(full[3])));
    return formatYMD(y, m, d);
  }
  const ym = MONTH_RE.exec(trimmed);
  if (ym) {
    const y = Number(ym[1]);
    const m = Math.min(12, Math.max(1, Number(ym[2])));
    const d = edge === 'min' ? 1 : daysInMonth(y, m);
    return formatYMD(y, m, d);
  }
  return null;
}

/**
 * Clamps a "YYYY-MM-DD" or "YYYY-MM" string into [min, max].
 * Also normalizes overflow days (e.g., "2026-02-31" -> "2026-02-28").
 */
export function clampDate(value: string, min?: string, max?: string): string {
  const trimmed = value.trim();
  if (MONTH_RE.test(trimmed)) {
    const parsed = parseYearMonth(trimmed);
    if (!parsed) return trimmed;
    let current = formatYM(parsed.year, parsed.month);
    const minYm = parseYearMonth(min);
    const maxYm = parseYearMonth(max);
    const minStr = minYm ? formatYM(minYm.year, minYm.month) : null;
    const maxStr = maxYm ? formatYM(maxYm.year, maxYm.month) : null;
    if (minStr && maxStr && minStr > maxStr) {
      return current < minStr ? minStr : current;
    }
    if (minStr && current < minStr) current = minStr;
    if (maxStr && current > maxStr) current = maxStr;
    return current;
  }

  const parsed = parseYearMonthDay(trimmed);
  if (!parsed) return trimmed;
  let current = formatYMD(parsed.year, parsed.month, parsed.day);
  const minStr = normalizeBoundDate(min, 'min');
  const maxStr = normalizeBoundDate(max, 'max');
  if (minStr && maxStr && minStr > maxStr) {
    return current < minStr ? minStr : current;
  }
  if (minStr && current < minStr) current = minStr;
  if (maxStr && current > maxStr) current = maxStr;
  return current;
}

/**
 * Builds the selectable year list.
 * Default range is [currentYear - 10, currentYear + 5], automatically expanded
 * to include value, min, and max, and strictly bounded within [minYear, maxYear]
 * when min or max are provided.
 */
export function buildYearList(
  currentYear: number,
  min?: string,
  max?: string,
  value?: string
): number[] {
  const minParsed = parseYearMonth(min);
  const maxParsed = parseYearMonth(max);
  const valParsed = parseYearMonth(value);

  let startYear = currentYear - 10;
  let endYear = currentYear + 5;

  if (valParsed) {
    startYear = Math.min(startYear, valParsed.year);
    endYear = Math.max(endYear, valParsed.year);
  }
  if (minParsed) {
    startYear = Math.min(startYear, minParsed.year);
    endYear = Math.max(endYear, minParsed.year);
  }
  if (maxParsed) {
    startYear = Math.min(startYear, maxParsed.year);
    endYear = Math.max(endYear, maxParsed.year);
  }

  if (minParsed) {
    startYear = minParsed.year;
  }
  if (maxParsed) {
    endYear = maxParsed.year;
  }

  if (startYear > endYear) {
    return [startYear];
  }

  const years: number[] = [];
  for (let y = startYear; y <= endYear; y += 1) {
    years.push(y);
  }
  return years;
}

/**
 * Builds valid months (1..12) for a given year constrained by [min, max].
 */
export function buildMonthList(
  year: number,
  min?: string,
  max?: string
): number[] {
  const minParsed = parseYearMonth(min);
  const maxParsed = parseYearMonth(max);

  if (minParsed && year < minParsed.year) return [];
  if (maxParsed && year > maxParsed.year) return [];

  const startMonth =
    minParsed && year === minParsed.year ? minParsed.month : 1;
  const endMonth =
    maxParsed && year === maxParsed.year ? maxParsed.month : 12;

  if (startMonth > endMonth) return [];

  const months: number[] = [];
  for (let m = startMonth; m <= endMonth; m += 1) {
    months.push(m);
  }
  return months;
}

/**
 * Builds valid days (1..daysInMonth) for (year, month) constrained by [min, max].
 */
export function buildDayList(
  year: number,
  month: number,
  min?: string,
  max?: string
): number[] {
  if (month < 1 || month > 12) return [];
  const total = daysInMonth(year, month);

  const minFull = normalizeBoundDate(min, 'min');
  const maxFull = normalizeBoundDate(max, 'max');
  const minParsed = minFull ? parseYearMonthDay(minFull) : null;
  const maxParsed = maxFull ? parseYearMonthDay(maxFull) : null;

  if (minParsed) {
    if (
      year < minParsed.year ||
      (year === minParsed.year && month < minParsed.month)
    ) {
      return [];
    }
  }
  if (maxParsed) {
    if (
      year > maxParsed.year ||
      (year === maxParsed.year && month > maxParsed.month)
    ) {
      return [];
    }
  }

  const startDay =
    minParsed && year === minParsed.year && month === minParsed.month
      ? minParsed.day
      : 1;
  const endDay =
    maxParsed && year === maxParsed.year && month === maxParsed.month
      ? Math.min(total, maxParsed.day)
      : total;

  if (startDay > endDay) return [];

  const days: number[] = [];
  for (let d = startDay; d <= endDay; d += 1) {
    days.push(d);
  }
  return days;
}

/**
 * Reconciles (year, month, day) after changing year or month:
 * clamps day to daysInMonth and clamps the full date into [min, max].
 */
export function reconcileDateParts(
  year: number,
  month: number,
  day: number,
  min?: string,
  max?: string
): string {
  const validMonths = buildMonthList(year, min, max);
  let targetMonth = month;
  if (validMonths.length > 0 && !validMonths.includes(targetMonth)) {
    targetMonth =
      targetMonth < validMonths[0]
        ? validMonths[0]
        : validMonths[validMonths.length - 1];
  }
  const maxD = daysInMonth(year, targetMonth);
  const clampedDay = Math.min(Math.max(1, day), maxD);
  return clampDate(formatYMD(year, targetMonth, clampedDay), min, max);
}

/**
 * Reconciles (year, month) after changing year, clamping into [min, max].
 */
export function reconcileMonthParts(
  year: number,
  month: number,
  min?: string,
  max?: string
): string {
  const validMonths = buildMonthList(year, min, max);
  let targetMonth = Math.min(12, Math.max(1, month));
  if (validMonths.length > 0 && !validMonths.includes(targetMonth)) {
    targetMonth =
      targetMonth < validMonths[0]
        ? validMonths[0]
        : validMonths[validMonths.length - 1];
  }
  return clampDate(formatYM(year, targetMonth), min, max);
}

/**
 * Formats "YYYY-MM-DD" as "YYYY/MM/DD 週X" (e.g. "2026/12/08 週二").
 */
export function formatDateLabel(dateStr: string): string {
  const parsed = parseYearMonthDay(dateStr);
  if (!parsed) return dateStr;
  const { year, month, day } = parsed;
  const weekdayIdx = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const weekday = WHEEL_WEEKDAYS[weekdayIdx] ?? '';
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}/${m}/${d} ${weekday}`;
}

/**
 * Formats "YYYY-MM" as "YYYY 年 MM 月".
 */
export function formatMonthPickerLabel(monthStr: string): string {
  const parsed = parseYearMonth(monthStr);
  if (!parsed) return monthStr;
  return `${parsed.year} 年 ${String(parsed.month).padStart(2, '0')} 月`;
}
