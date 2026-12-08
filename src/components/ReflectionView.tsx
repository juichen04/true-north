import { Check, ChevronLeft, ChevronRight, Save } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { DailyReflection, TimeBlock } from '../types/lifeos';
import { computeDailyTimeStats } from '../utils/timeSlots';
import {
  buildCalendarMonthGrid,
  shiftYearMonth,
} from '../utils/reflectionCalendar';
import { getTaipeiToday } from '../services/storageService';

const MOODS: Array<DailyReflection['mood']> = ['極佳', '平穩', '疲憊', '焦慮'];
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

const MOOD_CELL_STYLES: Record<DailyReflection['mood'], string> = {
  極佳: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  平穩: 'bg-blue-50 text-blue-700 border-blue-200',
  疲憊: 'bg-amber-50 text-amber-700 border-amber-200',
  焦慮: 'bg-rose-50 text-rose-700 border-rose-200',
};

interface ReflectionViewProps {
  selectedDate: string;
  onChangeDate: (date: string) => void;
  timeBlocks: TimeBlock[];
  reflections: Record<string, DailyReflection>;
  onSaveReflection: (reflection: DailyReflection) => void;
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function ReflectionView({
  selectedDate,
  onChangeDate,
  timeBlocks,
  reflections,
  onSaveReflection,
}: ReflectionViewProps) {
  const today = getTaipeiToday();
  const existing = reflections[selectedDate];

  const [mood, setMood] = useState<DailyReflection['mood']>(
    existing?.mood ?? '平穩'
  );
  const [focusScore, setFocusScore] = useState<number>(
    existing?.focusScore ?? 4
  );
  const [highlights, setHighlights] = useState(existing?.highlights ?? '');
  const [timeReview, setTimeReview] = useState(existing?.timeReview ?? '');
  const [tomorrowMit, setTomorrowMit] = useState(existing?.tomorrowMit ?? '');
  const [savedToast, setSavedToast] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(selectedDate.slice(0, 7));

  useEffect(() => {
    const entry = reflections[selectedDate];
    setMood(entry?.mood ?? '平穩');
    setFocusScore(entry?.focusScore ?? 4);
    setHighlights(entry?.highlights ?? '');
    setTimeReview(entry?.timeReview ?? '');
    setTomorrowMit(entry?.tomorrowMit ?? '');
    setSavedToast(false);
    setCalendarMonth(selectedDate.slice(0, 7));
  }, [selectedDate, reflections]);

  const calendarCells = useMemo(
    () => buildCalendarMonthGrid(calendarMonth),
    [calendarMonth]
  );

  const calendarMonthLabel = useMemo(() => {
    const [y, m] = calendarMonth.split('-');
    return y && m ? `${y} 年 ${m} 月` : calendarMonth;
  }, [calendarMonth]);

  const dayStats = useMemo(
    () => computeDailyTimeStats(timeBlocks, selectedDate),
    [timeBlocks, selectedDate]
  );

  const archiveList = useMemo(
    () =>
      Object.values(reflections).sort((a, b) => b.date.localeCompare(a.date)),
    [reflections]
  );

  const handleSubmit = (e?: FormEvent) => {
    if (e) e.preventDefault();
    onSaveReflection({
      date: selectedDate,
      mood,
      focusScore,
      highlights: highlights.trim(),
      timeReview: timeReview.trim(),
      tomorrowMit: tomorrowMit.trim(),
      updatedAt: new Date().toISOString(),
    });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2400);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-3.5 dark:border-zinc-800 dark:bg-zinc-950">
        <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-zinc-50 whitespace-nowrap shrink-0">
          每日省思與復盤
        </h1>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onChangeDate(shiftDate(selectedDate, -1))}
            aria-label="前一天省思"
            className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <input
            type="date"
            aria-label="選擇省思日期"
            value={selectedDate}
            onChange={(e) => {
              if (e.target.value) onChangeDate(e.target.value);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-mono text-slate-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <button
            type="button"
            onClick={() => onChangeDate(today)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900 whitespace-nowrap"
          >
            今天
          </button>
          <button
            type="button"
            onClick={() => onChangeDate(shiftDate(selectedDate, 1))}
            aria-label="後一天省思"
            className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => handleSubmit()}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 whitespace-nowrap shrink-0"
        >
          {savedToast ? (
            <>
              <Check className="h-4 w-4" aria-hidden="true" />
              已儲存省思
            </>
          ) : (
            <>
              <Save className="h-4 w-4" aria-hidden="true" />
              儲存今日省思
            </>
          )}
        </button>
      </header>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-6 pb-24 lg:pb-8">
        <div className="mx-auto max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Reflection Form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-8 space-y-5 rounded-xl border border-slate-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900"
          >
            {/* Linked Timeboxing Context */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-600 dark:text-zinc-400">
              <span>
                當日時間軸執行摘要（<span className="font-mono">{selectedDate}</span>）
              </span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-zinc-100">
                計畫 {dayStats.planHours.toFixed(1)} 小時 · 實際{' '}
                {dayStats.logHours.toFixed(1)} 小時 · 達成率{' '}
                {dayStats.executionRate}%
              </span>
            </div>

            {/* Mood & Focus Score */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                  今日整體狀態
                </span>
                <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800">
                  {MOODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMood(m)}
                      className={`py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        mood === m
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-950 dark:text-zinc-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                  專注度自評（{focusScore} / 5）
                </span>
                <div className="grid grid-cols-5 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800">
                  {[1, 2, 3, 4, 5].map((score) => (
                    <button
                      key={score}
                      type="button"
                      onClick={() => setFocusScore(score)}
                      className={`py-1.5 rounded-md text-xs font-mono font-semibold transition-colors ${
                        focusScore === score
                          ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                          : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400'
                      }`}
                    >
                      {score}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="ref-highlights"
                className="block text-sm font-semibold text-slate-900 dark:text-zinc-100 mb-1.5"
              >
                今日成就與值得感謝的三件事
              </label>
              <textarea
                id="ref-highlights"
                rows={4}
                value={highlights}
                onChange={(e) => setHighlights(e.target.value)}
                placeholder="寫下今天完成的重要進展，或讓你感到踏實的小事..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="ref-time"
                className="block text-sm font-semibold text-slate-900 dark:text-zinc-100 mb-1.5"
              >
                時間箱落差檢視（計畫 vs 實際）
              </label>
              <textarea
                id="ref-time"
                rows={4}
                value={timeReview}
                onChange={(e) => setTimeReview(e.target.value)}
                placeholder="哪些時段比預期順暢？哪些任務被中斷或低估了所需時間？"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="ref-mit"
                className="block text-sm font-semibold text-slate-900 dark:text-zinc-100 mb-1.5"
              >
                明日最重要的一件事（MIT）
              </label>
              <input
                id="ref-mit"
                type="text"
                value={tomorrowMit}
                onChange={(e) => setTomorrowMit(e.target.value)}
                placeholder="明天只要完成這件事，這一天就算成功..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div className="flex items-center justify-end pt-2">
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                儲存省思紀錄
              </button>
            </div>
          </form>

          {/* Right: Mini Calendar + Selected Day Preview + Archive List */}
          <aside
            aria-label="省思小日曆與歷史列表"
            className="lg:col-span-4 rounded-xl border border-slate-200 bg-white overflow-hidden"
          >
            {/* Mini Calendar Header + Grid (Focused element) */}
            <div className="border-b border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    省思小日曆
                  </h2>
                  <p className="text-xs font-mono text-slate-500">
                    {calendarMonthLabel} · 共 {archiveList.length} 篇紀錄
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setCalendarMonth((m) => shiftYearMonth(m, -1))
                    }
                    aria-label="小日曆上個月"
                    className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCalendarMonth(today.slice(0, 7));
                      onChangeDate(today);
                    }}
                    className="px-2 py-1 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    本月
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCalendarMonth((m) => shiftYearMonth(m, 1))
                    }
                    aria-label="小日曆下個月"
                    className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
                  >
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Weekday Headers */}
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-400">
                {WEEKDAYS.map((w) => (
                  <div key={w} className="py-1">
                    {w}
                  </div>
                ))}
              </div>

              {/* Calendar Day Cells with Mood & Focus Preview */}
              <div className="grid grid-cols-7 gap-1">
                {calendarCells.map((cell, idx) => {
                  if (!cell.date || !cell.dayNumber) {
                    return <div key={`empty-${idx}`} className="h-14" />;
                  }

                  const entry = reflections[cell.date];
                  const isSelected = cell.date === selectedDate;
                  const isToday = cell.date === today;

                  return (
                    <button
                      key={cell.date}
                      type="button"
                      onClick={() => onChangeDate(cell.date!)}
                      title={
                        entry
                          ? `${cell.date} · 狀態：${entry.mood} · 專注度：${entry.focusScore}/5`
                          : `${cell.date} · 尚無省思紀錄`
                      }
                      aria-label={
                        entry
                          ? `${cell.date}，狀態 ${entry.mood}，專注度 ${entry.focusScore} 分`
                          : `${cell.date}，尚無紀錄`
                      }
                      aria-pressed={isSelected}
                      className={`h-14 rounded-lg border px-0.5 py-1 flex flex-col items-center justify-between transition-colors ${
                        isSelected
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : entry
                          ? `${MOOD_CELL_STYLES[entry.mood]} hover:brightness-95`
                          : 'border-slate-100 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`text-[11px] font-mono tabular-nums leading-none ${
                          isToday && !isSelected
                            ? 'font-bold text-blue-600 underline'
                            : 'font-semibold'
                        }`}
                      >
                        {cell.dayNumber}
                      </span>

                      {entry ? (
                        <div className="flex flex-col items-center leading-tight">
                          <span className="text-[10px] font-medium whitespace-nowrap">
                            {entry.mood}
                          </span>
                          <span
                            className={`text-[10px] font-mono tabular-nums ${
                              isSelected ? 'text-slate-300' : 'opacity-80'
                            }`}
                          >
                            {entry.focusScore}/5
                          </span>
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-300 leading-none">
                          ·
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-xs bg-emerald-500" />
                    極佳
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-xs bg-blue-500" />
                    平穩
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-xs bg-amber-500" />
                    疲憊
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-xs bg-rose-500" />
                    焦慮
                  </span>
                </div>
                <span className="font-mono">數字為專注度 /5</span>
              </div>
            </div>

            {/* Selected Date Content Preview */}
            <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-semibold text-slate-900">
                  {selectedDate} 當天內容預覽
                </span>
                {existing ? (
                  <span className="font-medium text-slate-700">
                    {existing.mood} · 專注 {existing.focusScore}/5
                  </span>
                ) : (
                  <span className="text-slate-400">尚未撰寫</span>
                )}
              </div>

              {existing ? (
                <div className="space-y-1 text-xs text-slate-600">
                  {existing.highlights && (
                    <p className="line-clamp-2">
                      <span className="font-medium text-slate-800">成就：</span>
                      {existing.highlights}
                    </p>
                  )}
                  {existing.timeReview && (
                    <p className="line-clamp-2">
                      <span className="font-medium text-slate-800">落差：</span>
                      {existing.timeReview}
                    </p>
                  )}
                  {existing.tomorrowMit && (
                    <p className="truncate">
                      <span className="font-medium text-slate-800">明日 MIT：</span>
                      {existing.tomorrowMit}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  此日期尚無紀錄，可直接在左側表單填寫並儲存。
                </p>
              )}
            </div>

            {/* Historical Archive Quick List */}
            {archiveList.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                尚無已儲存的省思紀錄。
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[260px] overflow-y-auto">
                {archiveList.map((entry) => {
                  const isSelected = entry.date === selectedDate;
                  return (
                    <button
                      key={entry.date}
                      type="button"
                      onClick={() => onChangeDate(entry.date)}
                      className={`w-full text-left px-4 py-2.5 transition-colors ${
                        isSelected ? 'bg-slate-100' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-semibold text-slate-900">
                          {entry.date}
                        </span>
                        <span className="text-slate-500">
                          {entry.mood} · 專注 {entry.focusScore}/5
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 line-clamp-1">
                        {entry.tomorrowMit || entry.highlights || '無內容摘要'}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
