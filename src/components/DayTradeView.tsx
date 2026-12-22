import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  PieChart as PieChartIcon,
  TrendingUp,
} from 'lucide-react';
import { Fragment, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getTaipeiToday } from '../services/storageService';
import type { DayTradeReflection, StockTrade } from '../types/lifeos';
import {
  buildDayTradeAvailableMonths,
  buildMonthlyDayTradeBars,
  computeDayTradePnL,
  computeDayTradePnLByCurrency,
  formatDayTradeAvgPrice,
  formatDayTradeIntCurrency,
  round2,
} from '../utils/dayTradeMath';
import { getDefaultDayTradeReflectionDate } from '../utils/dayTradeReflection';
import {
  DEFAULT_CURRENCY,
  EXPENSE_CHART_COLORS,
  formatMoney,
  formatMonthLabel,
  getCurrencyLabelOrder,
} from '../utils/financeMath';
import { DayTradeReflectionSection } from './DayTradeReflectionSection';
import { MonthPickerField } from './ui/MonthPickerField';

export interface CurrencyUnrealizedSummary {
  unrealizedPnL: number;
  unrealizedReturnPct: number;
  longTermCount: number;
}

interface DayTradeViewProps {
  trades: StockTrade[];
  unrealizedPnL?: number;
  unrealizedReturnPct?: number;
  longTermCount?: number;
  unrealizedByCurrency?: Record<string, CurrencyUnrealizedSummary>;
  dayTradeReflections?: Record<string, DayTradeReflection>;
  onSaveDayTradeReflection?: (reflection: DayTradeReflection) => void;
  onDeleteDayTradeReflection?: (date: string) => void;
}

type PendingReflectionNav =
  | { kind: 'month'; month: string }
  | { kind: 'date'; date: string; scroll?: boolean };

type DonutTab = 'profit' | 'loss';

function getPnLTextColorClass(value: number): string {
  const rounded = Math.round(value);
  if (rounded > 0) return 'text-rose-600 dark:text-rose-400';
  if (rounded < 0) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-500 dark:text-zinc-400';
}

interface DayTradeDonutSlice {
  symbol: string;
  name: string;
  label: string;
  rawPnL: number;
  amount: number;
  percentage: number;
  dayCount: number;
  color: string;
}

export function DayTradeView({
  trades,
  unrealizedPnL = 0,
  unrealizedReturnPct = 0,
  longTermCount = 0,
  unrealizedByCurrency,
  dayTradeReflections = {},
  onSaveDayTradeReflection,
  onDeleteDayTradeReflection,
}: DayTradeViewProps) {
  const today = getTaipeiToday();
  const currentMonth = today.slice(0, 7);

  const availableMonths = useMemo(
    () => buildDayTradeAvailableMonths(trades, currentMonth),
    [trades, currentMonth]
  );

  const [monthFilter, setMonthFilter] = useState<string>(currentMonth);
  const [selectedCurrency, setSelectedCurrency] = useState<string>(DEFAULT_CURRENCY);
  const [donutTab, setDonutTab] = useState<DonutTab>('profit');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [hoveredSymbol, setHoveredSymbol] = useState<string | null>(null);
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});
  const [selectedReflectionDate, setSelectedReflectionDate] = useState<string>(
    () => today
  );
  const [reflectionDirty, setReflectionDirty] = useState(false);
  const [pendingNav, setPendingNav] = useState<PendingReflectionNav | null>(
    null
  );
  const saveReflectionRef = useRef<(() => boolean) | null>(null);
  const reflectionSectionRef = useRef<HTMLElement | null>(null);

  const earliestMonth =
    availableMonths[availableMonths.length - 1] ?? currentMonth;
  const latestMonth = availableMonths[0] ?? currentMonth;

  const effectiveMonth =
    /^\d{4}-\d{2}$/.test(monthFilter) &&
    monthFilter >= earliestMonth &&
    monthFilter <= latestMonth
      ? monthFilter
      : latestMonth;

  const prevAvailableMonth = useMemo(
    () => availableMonths.find((ym) => ym < effectiveMonth),
    [availableMonths, effectiveMonth]
  );
  const nextAvailableMonth = useMemo(() => {
    for (let i = availableMonths.length - 1; i >= 0; i -= 1) {
      if (availableMonths[i] > effectiveMonth) return availableMonths[i];
    }
    return undefined;
  }, [availableMonths, effectiveMonth]);

  const canGoPrevMonth = Boolean(prevAvailableMonth);
  const canGoNextMonth = Boolean(nextAvailableMonth);

  const monthByCurrency = useMemo(
    () => computeDayTradePnLByCurrency(trades, effectiveMonth),
    [trades, effectiveMonth]
  );

  const availableCurrencies = useMemo(() => {
    const merged = [
      ...monthByCurrency.currencies,
      ...Object.keys(unrealizedByCurrency ?? {}),
    ];
    return getCurrencyLabelOrder(merged.length > 0 ? merged : [DEFAULT_CURRENCY]);
  }, [monthByCurrency.currencies, unrealizedByCurrency]);

  const activeCurrency = availableCurrencies.includes(selectedCurrency)
    ? selectedCurrency
    : availableCurrencies.includes(DEFAULT_CURRENCY)
    ? DEFAULT_CURRENCY
    : availableCurrencies[0] ?? DEFAULT_CURRENCY;

  const emptyDayTradeResult = useMemo(() => computeDayTradePnL([], effectiveMonth), [effectiveMonth]);
  const monthResult = monthByCurrency.byCurrency[activeCurrency] ?? emptyDayTradeResult;

  const activeUnrealized: CurrencyUnrealizedSummary = unrealizedByCurrency
    ? unrealizedByCurrency[activeCurrency] ?? {
        unrealizedPnL: 0,
        unrealizedReturnPct: 0,
        longTermCount: 0,
      }
    : {
        unrealizedPnL,
        unrealizedReturnPct,
        longTermCount,
      };

  const effectiveReflectionDate = selectedReflectionDate.startsWith(
    `${effectiveMonth}-`
  )
    ? selectedReflectionDate
    : getDefaultDayTradeReflectionDate(effectiveMonth, today, monthResult.days);

  const executeNav = (nav: PendingReflectionNav) => {
    if (nav.kind === 'month') {
      const nextDays = computeDayTradePnL(trades, nav.month).days;
      setMonthFilter(nav.month);
      setSelectedSymbol(null);
      setHoveredSymbol(null);
      setExpandedDates({});
      setSelectedReflectionDate(
        getDefaultDayTradeReflectionDate(nav.month, today, nextDays)
      );
      return;
    }

    setSelectedReflectionDate(nav.date);
    if (nav.scroll) {
      window.setTimeout(() => {
        reflectionSectionRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 0);
    }
  };

  const handleSelectMonth = (nextMonth: string) => {
    if (nextMonth === effectiveMonth) return;
    if (reflectionDirty) {
      setPendingNav({ kind: 'month', month: nextMonth });
      return;
    }
    executeNav({ kind: 'month', month: nextMonth });
  };

  const handleRequestSelectReflectionDate = (
    nextDate: string,
    scroll = false
  ) => {
    if (nextDate === effectiveReflectionDate) {
      if (scroll) {
        reflectionSectionRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }
      return;
    }
    if (reflectionDirty) {
      setPendingNav({ kind: 'date', date: nextDate, scroll });
      return;
    }
    executeNav({ kind: 'date', date: nextDate, scroll });
  };

  const handleStepMonth = (delta: -1 | 1) => {
    const target = delta === -1 ? prevAvailableMonth : nextAvailableMonth;
    if (target) {
      handleSelectMonth(target);
    }
  };

  const todayPnL = useMemo(() => {
    const todayTrades = trades.filter((t) => t.date === today);
    const byCur = computeDayTradePnLByCurrency(todayTrades);
    return byCur.byCurrency[activeCurrency]?.summary.netPnL ?? 0;
  }, [trades, today, activeCurrency]);

  const profitSlices = useMemo<DayTradeDonutSlice[]>(() => {
    const winners = monthResult.bySymbol
      .filter((s) => s.totalPnL > 0)
      .sort((a, b) => b.totalPnL - a.totalPnL);
    const total = winners.reduce((sum, s) => sum + s.totalPnL, 0);
    return winners.map((s, idx) => ({
      symbol: s.symbol,
      name: s.name,
      label: s.name && s.name !== s.symbol ? `${s.symbol} ${s.name}` : s.symbol,
      rawPnL: s.totalPnL,
      amount: s.totalPnL,
      percentage: total > 0 ? (s.totalPnL / total) * 100 : 0,
      dayCount: s.dayCount,
      color: EXPENSE_CHART_COLORS[idx % EXPENSE_CHART_COLORS.length],
    }));
  }, [monthResult.bySymbol]);

  const lossSlices = useMemo<DayTradeDonutSlice[]>(() => {
    const losers = monthResult.bySymbol
      .filter((s) => s.totalPnL < 0)
      .sort((a, b) => Math.abs(b.totalPnL) - Math.abs(a.totalPnL));
    const total = losers.reduce((sum, s) => sum + Math.abs(s.totalPnL), 0);
    return losers.map((s, idx) => {
      const absVal = Math.abs(s.totalPnL);
      return {
        symbol: s.symbol,
        name: s.name,
        label: s.name && s.name !== s.symbol ? `${s.symbol} ${s.name}` : s.symbol,
        rawPnL: s.totalPnL,
        amount: absVal,
        percentage: total > 0 ? (absVal / total) * 100 : 0,
        dayCount: s.dayCount,
        color: EXPENSE_CHART_COLORS[idx % EXPENSE_CHART_COLORS.length],
      };
    });
  }, [monthResult.bySymbol]);

  const activeSlices = donutTab === 'profit' ? profitSlices : lossSlices;

  const barData = useMemo(
    () => buildMonthlyDayTradeBars(monthResult.days, effectiveMonth),
    [monthResult.days, effectiveMonth]
  );

  const filteredDays = useMemo(() => {
    if (!selectedSymbol) return monthResult.days;
    return monthResult.days
      .map((day) => {
        const items = day.items.filter((it) => it.symbol === selectedSymbol);
        if (items.length === 0) return null;
        return {
          date: day.date,
          stockCount: items.length,
          totalPnL: round2(items.reduce((sum, it) => sum + it.pnl, 0)),
          items,
        };
      })
      .filter((d): d is NonNullable<typeof d> => d !== null);
  }, [monthResult.days, selectedSymbol]);

  const handleToggleSymbolFilter = (sym: string) => {
    setSelectedSymbol((prev) => (prev === sym ? null : sym));
  };

  const handleToggleDateExpand = (date: string) => {
    setExpandedDates((prev) => ({ ...prev, [date]: !prev[date] }));
  };

  const selectedSymbolLabel = useMemo(() => {
    if (!selectedSymbol) return '';
    const hit = monthResult.bySymbol.find((s) => s.symbol === selectedSymbol);
    if (!hit || !hit.name || hit.name === hit.symbol) return selectedSymbol;
    return `${hit.symbol} ${hit.name}`;
  }, [selectedSymbol, monthResult.bySymbol]);

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 pb-24 lg:pb-8">
      {/* Month Picker Bar (matching FinanceView 歷史統計月份) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            當沖損益統計（{activeCurrency}）
          </span>
          {availableCurrencies.length > 1 && (
            <div
              role="tablist"
              aria-label="切換當沖統計幣別"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800"
            >
              {availableCurrencies.map((code) => (
                <button
                  key={code}
                  type="button"
                  role="tab"
                  aria-selected={activeCurrency === code}
                  onClick={() => {
                    setSelectedCurrency(code);
                    setSelectedSymbol(null);
                    setHoveredSymbol(null);
                    setExpandedDates({});
                  }}
                  className={`px-2.5 py-0.5 rounded-md text-xs font-mono font-medium transition-colors whitespace-nowrap ${
                    activeCurrency === code
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-50'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <label
            htmlFor="daytrade-month-filter"
            className="text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap mr-1"
          >
            歷史統計月份
          </label>
          <button
            type="button"
            onClick={() => handleStepMonth(-1)}
            disabled={!canGoPrevMonth}
            aria-label="上一個月"
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <MonthPickerField
            id="daytrade-month-filter"
            ariaLabel="歷史統計月份"
            value={effectiveMonth}
            min={earliestMonth}
            max={latestMonth}
            onChange={handleSelectMonth}
          />
          <button
            type="button"
            onClick={() => handleStepMonth(1)}
            disabled={!canGoNextMonth}
            aria-label="下一個月"
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>

          {effectiveMonth !== currentMonth && (
            <button
              type="button"
              onClick={() => handleSelectMonth(currentMonth)}
              className="ml-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-blue-600 hover:bg-blue-50 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-950 dark:text-blue-400"
            >
              回到本月
            </button>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            {activeCurrency} 今日當沖損益（{today}）
          </div>
          <div
            className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${getPnLTextColorClass(
              todayPnL
            )}`}
          >
            {formatDayTradeIntCurrency(todayPnL, activeCurrency)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            {activeCurrency} 本月當沖損益（{formatMonthLabel(effectiveMonth)}）
          </div>
          <div
            className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${getPnLTextColorClass(
              monthResult.summary.netPnL
            )}`}
          >
            {formatDayTradeIntCurrency(monthResult.summary.netPnL, activeCurrency)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            本月勝率（{activeCurrency}）
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
              {monthResult.summary.tradingDays > 0
                ? `${monthResult.summary.winRate.toFixed(1)}%`
                : '0%'}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
              {monthResult.summary.winDays} 勝 {monthResult.summary.lossDays} 敗
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            {activeCurrency} 未實現損益（含手續費成本）
          </div>
          <div
            className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
              activeUnrealized.unrealizedPnL >= 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatMoney(activeUnrealized.unrealizedPnL, activeCurrency, true)}{' '}
            <span className="text-xs font-medium">
              ({activeUnrealized.unrealizedReturnPct >= 0 ? '+' : ''}
              {activeUnrealized.unrealizedReturnPct.toFixed(2)}%)
            </span>
          </div>
          {activeUnrealized.longTermCount > 0 && (
            <div className="mt-1 text-xs text-slate-400 dark:text-zinc-500">
              不含 {activeUnrealized.longTermCount} 檔長期持股
            </div>
          )}
        </div>
      </div>

      {/* Empty State for Entire Month */}
      {monthResult.days.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <TrendingUp
            className="mx-auto h-8 w-8 text-slate-300 dark:text-zinc-600 mb-3"
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
            本月尚無當沖紀錄。同一天對同一檔股票有買進也有賣出，才會計入當沖。
          </p>
        </div>
      ) : (
        <>
          {/* Donut Chart Section */}
          <section
            aria-label="個股當沖損益占比"
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-zinc-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                  個股當沖損益占比
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  {formatMonthLabel(effectiveMonth)} · 點擊扇形或圖例可篩選下方每日明細；再點一次取消篩選
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {selectedSymbol && (
                  <button
                    type="button"
                    onClick={() => setSelectedSymbol(null)}
                    className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap dark:text-blue-400"
                  >
                    取消篩選（{selectedSymbol}）
                  </button>
                )}

                <div
                  role="tablist"
                  aria-label="切換獲利或虧損分布"
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={donutTab === 'profit'}
                    onClick={() => setDonutTab('profit')}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      donutTab === 'profit'
                        ? 'bg-white text-rose-600 shadow-xs dark:bg-zinc-900 dark:text-rose-400'
                        : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                    }`}
                  >
                    獲利
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={donutTab === 'loss'}
                    onClick={() => setDonutTab('loss')}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      donutTab === 'loss'
                        ? 'bg-white text-emerald-600 shadow-xs dark:bg-zinc-900 dark:text-emerald-400'
                        : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                    }`}
                  >
                    虧損
                  </button>
                </div>
              </div>
            </div>

            {activeSlices.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <PieChartIcon
                  className="h-8 w-8 text-slate-300 dark:text-zinc-600 mb-2"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-slate-600 dark:text-zinc-300">
                  {formatMonthLabel(effectiveMonth)} 尚無
                  {donutTab === 'profit' ? '獲利' : '虧損'}的當沖個股
                </p>
                <p className="text-xs text-slate-400 dark:text-zinc-500 mt-1">
                  切換上方「獲利／虧損」頁籤或調整統計月份以檢視其他資料
                </p>
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                {/* Donut Chart */}
                <div className="lg:col-span-5 relative h-64 min-h-[256px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={activeSlices}
                        dataKey="amount"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius="58%"
                        outerRadius="86%"
                        paddingAngle={2}
                        stroke="#ffffff"
                        strokeWidth={2}
                        onMouseEnter={(_, idx) => {
                          const item = activeSlices[idx];
                          if (item) setHoveredSymbol(item.symbol);
                        }}
                        onMouseLeave={() => setHoveredSymbol(null)}
                        onClick={(_, idx) => {
                          const item = activeSlices[idx];
                          if (item) handleToggleSymbolFilter(item.symbol);
                        }}
                      >
                        {activeSlices.map((slice) => {
                          const isDimmed =
                            (hoveredSymbol && hoveredSymbol !== slice.symbol) ||
                            (!hoveredSymbol &&
                              selectedSymbol &&
                              selectedSymbol !== slice.symbol);
                          return (
                            <Cell
                              key={slice.symbol}
                              fill={slice.color}
                              fillOpacity={isDimmed ? 0.35 : 1}
                              className="cursor-pointer transition-opacity duration-150"
                            />
                          );
                        })}
                      </Pie>
                      <Tooltip
                        formatter={(_value: unknown, _name: unknown, props: any) => {
                          const payload = props?.payload as
                            | DayTradeDonutSlice
                            | undefined;
                          if (!payload) return ['', ''];
                          return [
                            `${formatDayTradeIntCurrency(payload.rawPnL, activeCurrency)} (${payload.percentage.toFixed(1)}%)`,
                            payload.label,
                          ];
                        }}
                        contentStyle={{
                          backgroundColor: '#ffffff',
                          borderColor: '#e2e8f0',
                          borderRadius: '0.5rem',
                          fontSize: '12px',
                          fontFamily: 'var(--font-sans)',
                          color: '#0f172a',
                          boxShadow: '0 4px 12px rgba(15, 23, 42, 0.12)',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>

                  {/* Center Metric Overlay */}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                    <span className="text-xs text-slate-400 dark:text-zinc-400">
                      本月當沖淨損益
                    </span>
                    <span
                      className={`mt-0.5 text-lg font-semibold font-mono tabular-nums ${getPnLTextColorClass(
                        monthResult.summary.netPnL
                      )}`}
                    >
                      {formatDayTradeIntCurrency(monthResult.summary.netPnL, activeCurrency)}
                    </span>
                  </div>
                </div>

                {/* Right Legend List */}
                <div className="lg:col-span-7 divide-y divide-slate-100 dark:divide-zinc-800">
                  {activeSlices.map((slice) => {
                    const isSelected = selectedSymbol === slice.symbol;
                    const isHovered = hoveredSymbol === slice.symbol;
                    return (
                      <button
                        key={slice.symbol}
                        type="button"
                        onMouseEnter={() => setHoveredSymbol(slice.symbol)}
                        onMouseLeave={() => setHoveredSymbol(null)}
                        onClick={() => handleToggleSymbolFilter(slice.symbol)}
                        className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors rounded-lg ${
                          isSelected
                            ? 'bg-slate-100 dark:bg-zinc-800'
                            : isHovered
                            ? 'bg-slate-50 dark:bg-zinc-800/50'
                            : 'hover:bg-slate-50 dark:hover:bg-zinc-800/40'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="h-2.5 w-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: slice.color }}
                            aria-hidden="true"
                          />
                          <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                            {slice.label}
                          </span>
                          <span className="text-xs text-slate-400 dark:text-zinc-400 font-mono tabular-nums whitespace-nowrap">
                            {slice.dayCount} 天
                          </span>
                        </div>

                        <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                          <span
                            className={`text-sm font-semibold ${getPnLTextColorClass(
                              slice.rawPnL
                            )}`}
                          >
                            {formatDayTradeIntCurrency(slice.rawPnL, activeCurrency)}
                          </span>
                          <span className="w-14 text-right text-xs text-slate-500 dark:text-zinc-400">
                            {slice.percentage.toFixed(1)}%
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Daily Bar Chart Section */}
          <section
            aria-label="每日當沖損益長條圖"
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="pb-4 border-b border-slate-200 dark:border-zinc-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                每日當沖損益長條圖
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                {formatMonthLabel(effectiveMonth)} · 1 日至月底每日損益分布（無當沖日不顯示長條）
              </p>
            </div>

            <div className="mt-4 h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={barData}
                  margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#e2e8f0"
                  />
                  <XAxis
                    dataKey="day"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickLine={false}
                    axisLine={{ stroke: '#cbd5e1' }}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    width={58}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val) =>
                      Math.round(Number(val)).toLocaleString('zh-TW')
                    }
                  />
                  <ReferenceLine y={0} stroke="#94a3b8" />
                  <Tooltip
                    formatter={(value: unknown) => {
                      if (value === null || value === undefined) return ['無當沖', ''];
                      return [formatDayTradeIntCurrency(Number(value), activeCurrency), '當沖損益'];
                    }}
                    labelFormatter={(_label: unknown, payload: any) => {
                      const date = payload?.[0]?.payload?.date;
                      return date ? `日期：${date}` : '';
                    }}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#e2e8f0',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                      fontFamily: 'var(--font-sans)',
                      color: '#0f172a',
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.12)',
                    }}
                  />
                  <Bar dataKey="pnl" radius={[3, 3, 0, 0]} maxBarSize={22}>
                    {barData.map((entry) => (
                      <Cell
                        key={entry.date}
                        fill={
                          entry.pnl !== null && entry.pnl < 0
                            ? '#059669'
                            : '#e11d48'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Daily Breakdown Table */}
          <section aria-label="每日當沖明細表" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                每日當沖明細
              </h2>
              {selectedSymbol && (
                <button
                  type="button"
                  onClick={() => setSelectedSymbol(null)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-blue-400"
                >
                  僅顯示 {selectedSymbolLabel} · 點擊取消篩選
                </button>
              )}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
                    <th className="px-4 py-2.5 whitespace-nowrap">日期</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">
                      當沖檔數
                    </th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">
                      當日損益
                    </th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">
                      反思
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm dark:divide-zinc-800/80">
                  {filteredDays.map((day) => {
                    const isExpanded = Boolean(expandedDates[day.date]);
                    const hasReflection = Boolean(dayTradeReflections[day.date]);
                    return (
                      <Fragment key={day.date}>
                        <tr
                          onClick={() => handleToggleDateExpand(day.date)}
                          className="cursor-pointer hover:bg-slate-50/70 dark:hover:bg-zinc-800/30"
                        >
                          <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              {isExpanded ? (
                                <ChevronDown
                                  className="h-3.5 w-3.5 text-slate-400"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ChevronRight
                                  className="h-3.5 w-3.5 text-slate-400"
                                  aria-hidden="true"
                                />
                              )}
                              {day.date}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                            {day.stockCount} 檔
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${getPnLTextColorClass(
                              day.totalPnL
                            )}`}
                          >
                            {formatDayTradeIntCurrency(day.totalPnL, activeCurrency)}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRequestSelectReflectionDate(
                                  day.date,
                                  true
                                );
                              }}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
                            >
                              {hasReflection ? '看反思' : '寫反思'}
                            </button>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50/70 dark:bg-zinc-950/50">
                            <td colSpan={4} className="px-4 py-3">
                              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
                                <table className="w-full text-left border-collapse text-xs">
                                  <thead>
                                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
                                      <th className="px-3 py-2 whitespace-nowrap">
                                        代號
                                      </th>
                                      <th className="px-3 py-2 whitespace-nowrap">
                                        名稱
                                      </th>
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
                                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                                    {day.items.map((item) => (
                                      <tr key={`${day.date}-${item.symbol}`}>
                                        <td className="px-3 py-2 font-mono font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                                          {item.symbol}
                                        </td>
                                        <td className="px-3 py-2 text-slate-900 dark:text-zinc-100 whitespace-nowrap">
                                          {item.name}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                                          {item.matchedShares.toLocaleString(
                                            'zh-TW'
                                          )}{' '}
                                          股
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                                          {formatDayTradeAvgPrice(
                                            item.avgBuyPrice
                                          )}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                                          {formatDayTradeAvgPrice(
                                            item.avgSellPrice
                                          )}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                                          {formatMoney(item.feesAndTax, activeCurrency)}
                                        </td>
                                        <td
                                          className={`px-3 py-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${getPnLTextColorClass(
                                            item.pnl
                                          )}`}
                                        >
                                          {formatDayTradeIntCurrency(item.pnl, activeCurrency)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <DayTradeReflectionSection
        month={effectiveMonth}
        today={today}
        selectedDate={effectiveReflectionDate}
        currency={activeCurrency}
        monthDays={monthResult.days}
        reflections={dayTradeReflections}
        onRequestSelectDate={(date) =>
          handleRequestSelectReflectionDate(date, false)
        }
        onDirtyChange={setReflectionDirty}
        saveRef={saveReflectionRef}
        onSaveReflection={onSaveDayTradeReflection}
        onDeleteReflection={onDeleteDayTradeReflection}
        sectionRef={reflectionSectionRef}
      />

      {pendingNav && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="daytrade-unsaved-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900 space-y-4">
            <h3
              id="daytrade-unsaved-title"
              className="text-base font-semibold text-slate-900 dark:text-zinc-50"
            >
              尚未儲存當沖反思
            </h3>
            <p className="text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">
              尚未儲存，要儲存後切換、放棄修改，還是取消？
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingNav(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingNav;
                  setPendingNav(null);
                  setReflectionDirty(false);
                  executeNav(target);
                }}
                className="px-3.5 py-2 rounded-lg border border-rose-300 bg-white text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-zinc-950 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                放棄修改
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingNav;
                  const saved = saveReflectionRef.current?.() ?? false;
                  setPendingNav(null);
                  if (saved) {
                    executeNav(target);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-btn text-xs font-medium text-white hover:bg-btn-hover transition-colors"
              >
                儲存後切換
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
