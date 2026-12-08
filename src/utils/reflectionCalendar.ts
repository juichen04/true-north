export interface CalendarDayCell {
  date: string | null; // YYYY-MM-DD or null for leading/trailing padding cells
  dayNumber: number | null;
}

/**
 * Shifts a YYYY-MM string by `deltaMonths` (-1 or +1).
 */
export function shiftYearMonth(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Builds a Sunday-first 7-column calendar grid for the given YYYY-MM month.
 */
export function buildCalendarMonthGrid(ym: string): CalendarDayCell[] {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return [];

  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0 (Sun) .. 6 (Sat)
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < firstWeekday; i++) {
    cells.push({ date: null, dayNumber: null });
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    cells.push({ date: dateStr, dayNumber: day });
  }

  while (cells.length % 7 !== 0) {
    cells.push({ date: null, dayNumber: null });
  }

  return cells;
}
