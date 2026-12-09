import type { DayTradeReflection, ReflectionMood } from '../types/lifeos';
import type { DayTradeDaySummary } from './dayTradeMath';
import { buildCalendarMonthGrid } from './reflectionCalendar';

export const DAYTRADE_MOODS: ReflectionMood[] = ['極佳', '平穩', '疲憊', '焦慮'];
export const DEFAULT_DAYTRADE_MOOD: ReflectionMood = '平穩';
export const DEFAULT_DISCIPLINE_SCORE = 3;

export interface DayTradeCalendarCell {
  date: string | null;
  dayNumber: number | null;
  hasDayTrade: boolean;
  pnl: number | null;
  pnlLabel: string;
  hasReflection: boolean;
  reflection: DayTradeReflection | null;
}

/**
 * Formats compact P&L for narrow calendar cells:
 * - |v| >= 10,000 => "+1.2萬" / "-3.4萬"
 * - |v| < 10,000 => "+4,960" / "-4,960" / "0"
 */
export function formatDayTradeCompactPnL(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value);
  const safe = Object.is(rounded, -0) ? 0 : rounded;
  if (safe === 0) return '0';
  const sign = safe > 0 ? '+' : '-';
  const abs = Math.abs(safe);
  if (abs >= 10000) {
    return `${sign}${(abs / 10000).toFixed(1)}萬`;
  }
  return `${sign}${abs.toLocaleString('zh-TW', { maximumFractionDigits: 0 })}`;
}

/**
 * Picks the default selected date when switching to a month:
 * 1. Today if today belongs to `month`
 * 2. Otherwise the latest day-trade date in `month`
 * 3. Otherwise the 1st day of `month` ("YYYY-MM-01")
 */
export function getDefaultDayTradeReflectionDate(
  month: string,
  today: string,
  monthDays: DayTradeDaySummary[]
): string {
  if (today.startsWith(`${month}-`)) {
    return today;
  }
  let latestDayTradeDate: string | null = null;
  for (const d of monthDays) {
    if (d.date.startsWith(`${month}-`)) {
      if (!latestDayTradeDate || d.date > latestDayTradeDate) {
        latestDayTradeDate = d.date;
      }
    }
  }
  if (latestDayTradeDate) return latestDayTradeDate;
  return `${month}-01`;
}

/**
 * Builds 7-column calendar cells combining day-trade P&L and reflection markers.
 */
export function buildDayTradeCalendarCells(
  month: string,
  monthDays: DayTradeDaySummary[],
  reflections: Record<string, DayTradeReflection>
): DayTradeCalendarCell[] {
  const baseCells = buildCalendarMonthGrid(month);
  const dayMap = new Map<string, DayTradeDaySummary>();
  for (const d of monthDays) {
    dayMap.set(d.date, d);
  }

  return baseCells.map((cell) => {
    if (!cell.date || !cell.dayNumber) {
      return {
        date: null,
        dayNumber: null,
        hasDayTrade: false,
        pnl: null,
        pnlLabel: '',
        hasReflection: false,
        reflection: null,
      };
    }
    const daySummary = dayMap.get(cell.date);
    const hasDayTrade = Boolean(daySummary);
    const pnl = daySummary ? daySummary.totalPnL : null;
    const reflection = reflections[cell.date] ?? null;

    return {
      date: cell.date,
      dayNumber: cell.dayNumber,
      hasDayTrade,
      pnl,
      pnlLabel: hasDayTrade && pnl !== null ? formatDayTradeCompactPnL(pnl) : '·',
      hasReflection: Boolean(reflection),
      reflection,
    };
  });
}

/**
 * Returns day-trade days in the month that do not yet have a saved reflection,
 * sorted newest first.
 */
export function getPendingDayTradeReflectionDates(
  monthDays: DayTradeDaySummary[],
  reflections: Record<string, DayTradeReflection>
): DayTradeDaySummary[] {
  return monthDays
    .filter((day) => !reflections[day.date])
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Returns saved reflections belonging to `month`, sorted newest first.
 */
export function getMonthlyDayTradeReflections(
  month: string,
  reflections: Record<string, DayTradeReflection>
): DayTradeReflection[] {
  return Object.values(reflections)
    .filter((ref) => ref.date.startsWith(`${month}-`))
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Returns symbol keys stored in `symbolNotes` that are not present in the
 * current day's matched day-trade symbol list.
 */
export function getOrphanSymbolNoteKeys(
  symbolNotes: Record<string, string>,
  currentSymbols: string[]
): string[] {
  const activeSet = new Set(currentSymbols.map((s) => s.trim().toUpperCase()));
  return Object.keys(symbolNotes)
    .filter((sym) => !activeSet.has(sym.trim().toUpperCase()))
    .sort();
}

/**
 * Normalizes a symbolNotes dictionary by removing empty/whitespace-only entries.
 */
export function cleanSymbolNotes(
  notes: Record<string, string> | undefined | null
): Record<string, string> {
  if (!notes || typeof notes !== 'object') return {};
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(notes)) {
    const cleanKey = String(key).trim().toUpperCase();
    const cleanVal = typeof val === 'string' ? val.trim() : String(val ?? '').trim();
    if (cleanKey && cleanVal) {
      result[cleanKey] = cleanVal;
    }
  }
  return result;
}

/**
 * Checks whether all reflection text fields are blank AND mood/disciplineScore
 * remain at their default values.
 */
export function isDayTradeReflectionBlank(draft: {
  mood: ReflectionMood;
  disciplineScore: number;
  why: string;
  symbolNotes: Record<string, string>;
  review: string;
  improvement: string;
}): boolean {
  if (draft.mood !== DEFAULT_DAYTRADE_MOOD) return false;
  if (draft.disciplineScore !== DEFAULT_DISCIPLINE_SCORE) return false;
  if (draft.why.trim() !== '') return false;
  if (draft.review.trim() !== '') return false;
  if (draft.improvement.trim() !== '') return false;
  return Object.keys(cleanSymbolNotes(draft.symbolNotes)).length === 0;
}

/**
 * Checks whether two draft/reflection states differ materially.
 */
export function areDayTradeReflectionsEqual(
  a: {
    mood: ReflectionMood;
    disciplineScore: number;
    why: string;
    symbolNotes: Record<string, string>;
    review: string;
    improvement: string;
  },
  b: {
    mood: ReflectionMood;
    disciplineScore: number;
    why: string;
    symbolNotes: Record<string, string>;
    review: string;
    improvement: string;
  }
): boolean {
  if (a.mood !== b.mood) return false;
  if (a.disciplineScore !== b.disciplineScore) return false;
  if (a.why.trim() !== b.why.trim()) return false;
  if (a.review.trim() !== b.review.trim()) return false;
  if (a.improvement.trim() !== b.improvement.trim()) return false;

  const cleanA = cleanSymbolNotes(a.symbolNotes);
  const cleanB = cleanSymbolNotes(b.symbolNotes);
  const keysA = Object.keys(cleanA);
  const keysB = Object.keys(cleanB);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (cleanA[k] !== cleanB[k]) return false;
  }
  return true;
}
