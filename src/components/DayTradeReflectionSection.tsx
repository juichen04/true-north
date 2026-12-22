import { Check, Save, Trash2 } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
  type RefObject,
} from 'react';
import type { DayTradeReflection, ReflectionMood } from '../types/lifeos';
import {
  formatDayTradeAvgPrice,
  formatDayTradeIntCurrency,
  type DayTradeDaySummary,
} from '../utils/dayTradeMath';
import {
  areDayTradeReflectionsEqual,
  buildDayTradeCalendarCells,
  cleanSymbolNotes,
  DAYTRADE_MOODS,
  DEFAULT_DAYTRADE_MOOD,
  DEFAULT_DISCIPLINE_SCORE,
  getMonthlyDayTradeReflections,
  getOrphanSymbolNoteKeys,
  getPendingDayTradeReflectionDates,
  isDayTradeReflectionBlank,
} from '../utils/dayTradeReflection';
import { DEFAULT_CURRENCY, formatMoney, formatMonthLabel } from '../utils/financeMath';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

interface DayTradeReflectionSectionProps {
  month: string;
  today: string;
  selectedDate: string;
  currency?: string;
  monthDays: DayTradeDaySummary[];
  reflections: Record<string, DayTradeReflection>;
  onRequestSelectDate: (date: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  saveRef: MutableRefObject<(() => boolean) | null>;
  onSaveReflection?: (reflection: DayTradeReflection) => void;
  onDeleteReflection?: (date: string) => void;
  sectionRef?: RefObject<HTMLElement | null>;
}

function getPnLTextColorClass(value: number): string {
  const rounded = Math.round(value);
  if (rounded > 0) return 'text-rose-600 dark:text-rose-400';
  if (rounded < 0) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-500 dark:text-zinc-400';
}

export function DayTradeReflectionSection({
  month,
  today,
  selectedDate,
  currency = DEFAULT_CURRENCY,
  monthDays,
  reflections,
  onRequestSelectDate,
  onDirtyChange,
  saveRef,
  onSaveReflection,
  onDeleteReflection,
  sectionRef,
}: DayTradeReflectionSectionProps) {
  const existing = reflections[selectedDate];

  const [mood, setMood] = useState<ReflectionMood>(
    existing?.mood ?? DEFAULT_DAYTRADE_MOOD
  );
  const [disciplineScore, setDisciplineScore] = useState<number>(
    existing?.disciplineScore ?? DEFAULT_DISCIPLINE_SCORE
  );
  const [why, setWhy] = useState<string>(existing?.why ?? '');
  const [symbolNotes, setSymbolNotes] = useState<Record<string, string>>(
    existing?.symbolNotes ?? {}
  );
  const [review, setReview] = useState<string>(existing?.review ?? '');
  const [improvement, setImprovement] = useState<string>(
    existing?.improvement ?? ''
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const entry = reflections[selectedDate];
    setMood(entry?.mood ?? DEFAULT_DAYTRADE_MOOD);
    setDisciplineScore(entry?.disciplineScore ?? DEFAULT_DISCIPLINE_SCORE);
    setWhy(entry?.why ?? '');
    setSymbolNotes(entry?.symbolNotes ? { ...entry.symbolNotes } : {});
    setReview(entry?.review ?? '');
    setImprovement(entry?.improvement ?? '');
    setValidationError(null);
    setConfirmDeleteOpen(false);
  }, [selectedDate, reflections]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const baseline = useMemo(
    () => ({
      mood: existing?.mood ?? DEFAULT_DAYTRADE_MOOD,
      disciplineScore: existing?.disciplineScore ?? DEFAULT_DISCIPLINE_SCORE,
      why: existing?.why ?? '',
      symbolNotes: existing?.symbolNotes ?? {},
      review: existing?.review ?? '',
      improvement: existing?.improvement ?? '',
    }),
    [existing]
  );

  const currentDraft = useMemo(
    () => ({
      mood,
      disciplineScore,
      why,
      symbolNotes,
      review,
      improvement,
    }),
    [mood, disciplineScore, why, symbolNotes, review, improvement]
  );

  const isDirty = useMemo(
    () => !areDayTradeReflectionsEqual(currentDraft, baseline),
    [currentDraft, baseline]
  );

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  const dayMap = useMemo(() => {
    const map = new Map<string, DayTradeDaySummary>();
    for (const d of monthDays) {
      map.set(d.date, d);
    }
    return map;
  }, [monthDays]);

  const selectedDay = dayMap.get(selectedDate) ?? null;

  const currentDaySymbols = useMemo(
    () => (selectedDay ? selectedDay.items.map((it) => it.symbol) : []),
    [selectedDay]
  );

  const orphanSymbolKeys = useMemo(
    () => getOrphanSymbolNoteKeys(symbolNotes, currentDaySymbols),
    [symbolNotes, currentDaySymbols]
  );

  const writtenDayCount = useMemo(
    () => monthDays.filter((d) => Boolean(reflections[d.date])).length,
    [monthDays, reflections]
  );

  const calendarCells = useMemo(
    () => buildDayTradeCalendarCells(month, monthDays, reflections),
    [month, monthDays, reflections]
  );

  const pendingDays = useMemo(
    () => getPendingDayTradeReflectionDates(monthDays, reflections),
    [monthDays, reflections]
  );

  const monthlyReflections = useMemo(
    () => getMonthlyDayTradeReflections(month, reflections),
    [month, reflections]
  );

  const attemptSave = (): boolean => {
    if (isDayTradeReflectionBlank(currentDraft)) {
      setValidationError(
        '請至少填寫一項反思內容，或調整狀態與執行紀律後再儲存。'
      );
      return false;
    }

    setValidationError(null);
    const payload: DayTradeReflection = {
      date: selectedDate,
      mood,
      disciplineScore,
      why: why.trim(),
      symbolNotes: cleanSymbolNotes(symbolNotes),
      review: review.trim(),
      improvement: improvement.trim(),
      updatedAt: new Date().toISOString(),
    };
    onSaveReflection?.(payload);
    setSavedToast(true);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setSavedToast(false);
    }, 2400);
    return true;
  };

  useEffect(() => {
    saveRef.current = attemptSave;
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    attemptSave();
  };

  const handleSymbolNoteChange = (sym: string, val: string) => {
    setValidationError(null);
    setSymbolNotes((prev) => ({
      ...prev,
      [sym]: val,
    }));
  };

  const handleConfirmDelete = () => {
    setConfirmDeleteOpen(false);
    setValidationError(null);
    onDeleteReflection?.(selectedDate);
  };

  return (
    <section
      ref={sectionRef}
      aria-label="當沖反思"
      className="space-y-4 pt-2"
    >
      {/* Section Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
          當沖反思
        </h2>
        <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
          本月 {monthDays.length} 天有當沖，已寫反思 {writtenDayCount} 天
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Day Trade Reflection Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 space-y-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-zinc-800 dark:bg-zinc-900"
        >
          {/* Read-only Day Trade Summary */}
          <div className="space-y-3 pb-4 border-b border-slate-200 dark:border-zinc-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  當日當沖概況
                </span>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                  {selectedDate}
                </span>
              </div>
              {selectedDay ? (
                <span
                  className={`font-mono text-sm font-semibold tabular-nums ${getPnLTextColorClass(
                    selectedDay.totalPnL
                  )}`}
                >
                  合計 {formatDayTradeIntCurrency(selectedDay.totalPnL, currency)}
                </span>
              ) : (
                <span className="text-xs text-slate-400 dark:text-zinc-500">
                  這天沒有當沖紀錄
                </span>
              )}
            </div>

            {selectedDay ? (
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50/70 dark:border-zinc-800 dark:bg-zinc-950/50">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
                      <th className="px-3 py-2 whitespace-nowrap">個股</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">
                        配對股數
                      </th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">
                        買進均價
                      </th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">
                        賣出均價
                      </th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">
                        手續費與稅
                      </th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">
                        損益
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-zinc-800">
                    {selectedDay.items.map((item) => (
                      <tr key={item.symbol}>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-900 dark:text-zinc-100">
                          <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 mr-1.5">
                            {item.symbol}
                          </span>
                          {item.name}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                          {item.matchedShares.toLocaleString('zh-TW')} 股
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                          {formatDayTradeAvgPrice(item.avgBuyPrice)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                          {formatDayTradeAvgPrice(item.avgSellPrice)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          {formatMoney(item.feesAndTax, currency)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${getPnLTextColorClass(
                            item.pnl
                          )}`}
                        >
                          {formatDayTradeIntCurrency(item.pnl, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                這天沒有當沖紀錄，仍可記錄盤中觀察、停看原因或交易心得。
              </p>
            )}
          </div>

          {/* Mood & Discipline Score */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                今天的狀態
              </span>
              <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800">
                {DAYTRADE_MOODS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setValidationError(null);
                      setMood(m);
                    }}
                    className={`py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      mood === m
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-950 dark:text-zinc-100'
                        : 'text-slate-500 hover:text-slate-900 dark:text-zinc-400'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                執行紀律（{disciplineScore} / 5）
              </span>
              <div className="grid grid-cols-5 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800">
                {[1, 2, 3, 4, 5].map((score) => (
                  <button
                    key={score}
                    type="button"
                    onClick={() => {
                      setValidationError(null);
                      setDisciplineScore(score);
                    }}
                    className={`py-1.5 rounded-md text-xs font-mono font-semibold transition-colors ${
                      disciplineScore === score
                        ? 'bg-btn text-white'
                        : 'text-slate-500 hover:text-slate-900 dark:text-zinc-400'
                    }`}
                  >
                    {score}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-slate-400 dark:text-zinc-500">
                是否照原本的計畫操作
              </p>
            </div>
          </div>

          {/* Why */}
          <div>
            <label
              htmlFor="dt-ref-why"
              className="block text-sm font-semibold text-slate-900 dark:text-zinc-100 mb-1.5"
            >
              為什麼這樣操作
            </label>
            <textarea
              id="dt-ref-why"
              rows={3}
              value={why}
              onChange={(e) => {
                setValidationError(null);
                setWhy(e.target.value);
              }}
              placeholder="今天為什麼選這幾檔？進場與出場是依據什麼？"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          {/* Symbol Notes */}
          {(selectedDay && selectedDay.items.length > 0) ||
          orphanSymbolKeys.length > 0 ? (
            <div className="space-y-3">
              <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                各檔操作理由
              </div>

              {selectedDay?.items.map((item) => (
                <div
                  key={item.symbol}
                  className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2 dark:border-zinc-800 dark:bg-zinc-950/40"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-900 dark:text-zinc-100">
                      <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 mr-1.5">
                        {item.symbol}
                      </span>
                      {item.name}
                    </span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${getPnLTextColorClass(
                        item.pnl
                      )}`}
                    >
                      {formatDayTradeIntCurrency(item.pnl, currency)}
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    aria-label={`${item.symbol} ${item.name} 操作理由`}
                    value={symbolNotes[item.symbol] ?? ''}
                    onChange={(e) =>
                      handleSymbolNoteChange(item.symbol, e.target.value)
                    }
                    placeholder="這檔為什麼這樣操作"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
              ))}

              {orphanSymbolKeys.map((sym) => (
                <div
                  key={sym}
                  className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2 dark:border-zinc-800 dark:bg-zinc-950/40"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                      {sym}
                    </span>
                    <span className="text-slate-400 dark:text-zinc-500">
                      該日目前沒有當沖配對
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    aria-label={`${sym} 操作理由`}
                    value={symbolNotes[sym] ?? ''}
                    onChange={(e) => handleSymbolNoteChange(sym, e.target.value)}
                    placeholder="這檔為什麼這樣操作"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
              ))}
            </div>
          ) : null}

          {/* Review */}
          <div>
            <label
              htmlFor="dt-ref-review"
              className="block text-sm font-semibold text-slate-900 dark:text-zinc-100 mb-1.5"
            >
              結果檢討
            </label>
            <textarea
              id="dt-ref-review"
              rows={3}
              value={review}
              onChange={(e) => {
                setValidationError(null);
                setReview(e.target.value);
              }}
              placeholder="今天做對了什麼？哪裡太早出、太晚出或沒遵守停損停利？"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          {/* Improvement */}
          <div>
            <label
              htmlFor="dt-ref-improvement"
              className="block text-sm font-semibold text-slate-900 dark:text-zinc-100 mb-1.5"
            >
              下次改進
            </label>
            <textarea
              id="dt-ref-improvement"
              rows={3}
              value={improvement}
              onChange={(e) => {
                setValidationError(null);
                setImprovement(e.target.value);
              }}
              placeholder="下次遇到相同盤勢時，要優先執行或調整哪一個動作？"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          {validationError && (
            <p
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {validationError}
            </p>
          )}

          {/* Delete Confirmation Box */}
          {confirmDeleteOpen && existing && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 flex flex-wrap items-center justify-between gap-2 dark:border-rose-900/60 dark:bg-rose-950/30">
              <span className="text-xs font-medium text-rose-800 dark:text-rose-200">
                確定要刪除 <span className="font-mono">{selectedDate}</span> 的當沖反思嗎？
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-xs text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-2.5 py-1 rounded-md bg-rose-600 text-xs font-medium text-white hover:bg-rose-700"
                >
                  確定刪除
                </button>
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div>
              {existing && !confirmDeleteOpen && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-rose-600 dark:text-zinc-500 dark:hover:text-rose-400 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  刪除這天的反思
                </button>
              )}
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg bg-btn px-5 py-2.5 text-sm font-medium text-white hover:bg-btn-hover transition-colors whitespace-nowrap"
            >
              {savedToast ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  已儲存反思
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  儲存反思
                </>
              )}
            </button>
          </div>
        </form>

        {/* Right Column: Calendar + Preview + Pending/Saved Lists */}
        <aside
          aria-label="當沖反思日曆與列表"
          className="lg:col-span-5 rounded-xl border border-slate-200 bg-white overflow-hidden dark:border-zinc-800 dark:bg-zinc-900"
        >
          {/* Calendar Header & Grid */}
          <div className="border-b border-slate-200 p-3 sm:p-4 space-y-3 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {formatMonthLabel(month)} 當沖日曆
              </h3>
              <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                圓點代表已寫反思
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-400 dark:text-zinc-500">
              {WEEKDAYS.map((w) => (
                <div key={w} className="py-1">
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell, idx) => {
                if (!cell.date || !cell.dayNumber) {
                  return <div key={`empty-${idx}`} className="h-12 sm:h-13" />;
                }

                const isSelected = cell.date === selectedDate;
                const isToday = cell.date === today;

                let cellStyle =
                  'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800/60';
                if (isSelected) {
                  cellStyle = 'border-btn bg-btn text-white';
                } else if (cell.hasDayTrade) {
                  cellStyle =
                    'border-slate-200 bg-slate-50/80 text-slate-800 hover:bg-slate-100/80 dark:border-zinc-700 dark:bg-zinc-800/40 dark:text-zinc-100 dark:hover:bg-zinc-800';
                }

                const pnlClass = isSelected
                  ? 'text-white/95'
                  : cell.hasDayTrade && cell.pnl !== null
                  ? getPnLTextColorClass(cell.pnl)
                  : 'text-slate-300 dark:text-zinc-600';

                const titleParts = [cell.date];
                if (cell.hasDayTrade && cell.pnl !== null) {
                  titleParts.push(`損益 ${formatDayTradeIntCurrency(cell.pnl, currency)}`);
                } else {
                  titleParts.push('無當沖');
                }
                titleParts.push(cell.hasReflection ? '已有反思' : '尚未寫反思');

                return (
                  <button
                    key={cell.date}
                    type="button"
                    onClick={() => onRequestSelectDate(cell.date!)}
                    title={titleParts.join(' · ')}
                    aria-label={titleParts.join('，')}
                    aria-pressed={isSelected}
                    className={`relative h-12 sm:h-13 min-w-0 overflow-hidden rounded-lg border px-0.5 py-1 flex flex-col items-center justify-between transition-colors ${cellStyle}`}
                  >
                    {cell.hasReflection && (
                      <span
                        aria-hidden="true"
                        className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${
                          isSelected ? 'bg-white' : 'bg-btn'
                        }`}
                      />
                    )}
                    <span
                      className={`text-[11px] font-mono tabular-nums leading-none ${
                        isToday && !isSelected
                          ? 'font-bold text-blue-600 dark:text-blue-400 underline'
                          : 'font-semibold'
                      }`}
                    >
                      {cell.dayNumber}
                    </span>
                    <span
                      className={`max-w-full truncate text-[9px] sm:text-[10px] font-mono tabular-nums font-medium leading-tight whitespace-nowrap ${pnlClass}`}
                    >
                      {cell.pnlLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Date Preview */}
          <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3 space-y-1.5 dark:border-zinc-800 dark:bg-zinc-950/60">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                {selectedDate} 當天內容預覽
              </span>
              {existing ? (
                <span className="font-medium text-slate-600 dark:text-zinc-300">
                  {existing.mood} · 紀律 {existing.disciplineScore}/5
                </span>
              ) : (
                <span className="text-slate-400 dark:text-zinc-500">
                  尚未撰寫
                </span>
              )}
            </div>

            {existing ? (
              <div className="space-y-1 text-xs text-slate-600 dark:text-zinc-300">
                {existing.why && (
                  <p className="line-clamp-2">
                    <span className="font-medium text-slate-800 dark:text-zinc-100">
                      操作原因：
                    </span>
                    {existing.why}
                  </p>
                )}
                {Object.keys(existing.symbolNotes).length > 0 && (
                  <p className="line-clamp-1">
                    <span className="font-medium text-slate-800 dark:text-zinc-100">
                      個股紀錄：
                    </span>
                    {Object.entries(existing.symbolNotes)
                      .map(([sym, txt]) => `${sym} ${txt}`)
                      .join('；')}
                  </p>
                )}
                {existing.review && (
                  <p className="line-clamp-2">
                    <span className="font-medium text-slate-800 dark:text-zinc-100">
                      結果檢討：
                    </span>
                    {existing.review}
                  </p>
                )}
                {existing.improvement && (
                  <p className="line-clamp-2">
                    <span className="font-medium text-slate-800 dark:text-zinc-100">
                      下次改進：
                    </span>
                    {existing.improvement}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400 dark:text-zinc-500">
                此日期尚無反思紀錄，可直接在左側填寫並儲存。
              </p>
            )}
          </div>

          {/* Pending Day Trade Days */}
          <div className="border-b border-slate-200 dark:border-zinc-800">
            <div className="px-4 py-2.5 bg-slate-50/40 dark:bg-zinc-950/30 border-b border-slate-100 dark:border-zinc-800/80">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                尚未寫反思的當沖日
              </h4>
            </div>
            {monthDays.length === 0 ? (
              <div className="px-4 py-4 text-xs text-slate-400 dark:text-zinc-500">
                本月尚無當沖交易日。
              </div>
            ) : pendingDays.length === 0 ? (
              <div className="px-4 py-4 text-xs text-slate-500 dark:text-zinc-400">
                本月的當沖日都已寫反思
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-40 overflow-y-auto dark:divide-zinc-800/80">
                {pendingDays.map((day) => {
                  const isSelected = day.date === selectedDate;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => onRequestSelectDate(day.date)}
                      className={`w-full flex items-center justify-between gap-2 px-4 py-2 text-left text-xs transition-colors ${
                        isSelected
                          ? 'bg-slate-100 dark:bg-zinc-800'
                          : 'hover:bg-slate-50 dark:hover:bg-zinc-800/40'
                      }`}
                    >
                      <span className="font-mono font-semibold text-slate-800 dark:text-zinc-100">
                        {day.date}
                      </span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${getPnLTextColorClass(
                          day.totalPnL
                        )}`}
                      >
                        {formatDayTradeIntCurrency(day.totalPnL, currency)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Monthly Saved Reflections */}
          <div>
            <div className="px-4 py-2.5 bg-slate-50/40 dark:bg-zinc-950/30 border-b border-slate-100 dark:border-zinc-800/80">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                本月已寫反思
              </h4>
            </div>
            {monthlyReflections.length === 0 ? (
              <div className="px-4 py-5 text-xs text-slate-400 dark:text-zinc-500 text-center">
                本月尚無已儲存的當沖反思。
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto dark:divide-zinc-800/80">
                {monthlyReflections.map((ref) => {
                  const isSelected = ref.date === selectedDate;
                  const daySummary = dayMap.get(ref.date);
                  const previewRaw =
                    ref.why ||
                    ref.review ||
                    ref.improvement ||
                    Object.values(ref.symbolNotes)[0] ||
                    `${ref.mood} · 紀律 ${ref.disciplineScore}/5`;
                  const previewText =
                    previewRaw.length > 40
                      ? `${previewRaw.slice(0, 40)}…`
                      : previewRaw;

                  return (
                    <button
                      key={ref.date}
                      type="button"
                      onClick={() => onRequestSelectDate(ref.date)}
                      className={`w-full text-left px-4 py-2.5 transition-colors ${
                        isSelected
                          ? 'bg-slate-100 dark:bg-zinc-800'
                          : 'hover:bg-slate-50 dark:hover:bg-zinc-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                          {ref.date}
                        </span>
                        {daySummary ? (
                          <span
                            className={`font-mono tabular-nums font-semibold ${getPnLTextColorClass(
                              daySummary.totalPnL
                            )}`}
                          >
                            {formatDayTradeIntCurrency(daySummary.totalPnL, currency)}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                            無當沖
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400 truncate">
                        {previewText}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
