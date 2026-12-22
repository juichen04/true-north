import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Pencil,
  PieChart as PieChartIcon,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import type { AccountType, CategoryKind, StockTrade, Transaction } from '../types/lifeos';
import {
  DAY_TRADE_PNL_CATEGORY,
  DEFAULT_CURRENCY,
  formatMoney,
  formatMonthLabel,
  getDayTradeExcludedAmount,
  getEffectiveTransactionAmount,
  getFallbackCategoryName,
  getLinkedStockDateInfo,
  getTransferDestinationAmount,
  isBalanceSystemCategory,
  normalizeCurrencyCode,
  resolveTransactionCurrency,
  resolveTransferCountsAsCashflow,
  TRANSFER_IN_CATEGORY,
  TRANSFER_OUT_CATEGORY,
  type ExpenseCategorySlice,
} from '../utils/financeMath';
import {
  getPostingDate,
  getTaipeiToday,
  type MarketHolidaysByMarketInput,
} from '../utils/postingDate';

interface ExpenseDonutCardProps {
  kind?: CategoryKind;
  currency?: string;
  monthFilter: string;
  slices: ExpenseCategorySlice[];
  totalExpense?: number;
  totalAmount?: number;
  transactions: Transaction[];
  stockById?: ReadonlyMap<string, StockTrade>;
  holidaysByMarket?: MarketHolidaysByMarketInput;
  todayOverride?: string;
  accountNameMap: Map<string, string>;
  accountCurrencyMap?: Map<string, string>;
  accountTypeMap?: ReadonlyMap<string, AccountType>;
  scopedAccountId?: string;
  dayTradeExclusions?: ReadonlyMap<string, number>;
  dayTradeRemainderTxIds?: ReadonlySet<string>;
  expenseCategories?: string[];
  categories?: string[];
  selectedCategory?: string | null;
  onSelectCategory?: (category: string | null) => void;
  onBatchUpdateCategory?: (ids: string[], newCategory: string) => void;
  onBatchDeleteTransactions?: (ids: string[]) => void;
  onEditTransaction?: (tx: Transaction) => void;
  onDeleteTransaction?: (id: string) => void;
}

export function triggerDetailRowEdit(
  tx: Transaction,
  closeDetail: () => void,
  onEditTransaction?: (tx: Transaction) => void
) {
  if (!onEditTransaction) return;
  closeDetail();
  onEditTransaction(tx);
}

interface CategoryDetailRowActionsProps {
  tx: Transaction;
  fallbackLabel: string;
  isEditMode: boolean;
  isChecked: boolean;
  onToggleRow: (id: string, checked: boolean) => void;
  onEditClick?: (tx: Transaction) => void;
  onDeleteTransaction?: (id: string) => void;
}

export function CategoryDetailRowActions({
  tx,
  fallbackLabel,
  isEditMode,
  isChecked,
  onToggleRow,
  onEditClick,
  onDeleteTransaction,
}: CategoryDetailRowActionsProps) {
  const rowLabel = `${tx.date} ${tx.note || fallbackLabel}`;

  if (isEditMode) {
    return (
      <input
        type="checkbox"
        aria-label={`勾選 ${rowLabel}`}
        checked={isChecked}
        onChange={(e) => onToggleRow(tx.id, e.target.checked)}
        className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500 cursor-pointer"
      />
    );
  }

  if (!onEditClick && !onDeleteTransaction) {
    return null;
  }

  return (
    <div className="inline-flex items-center justify-center gap-1">
      {onEditClick && (
        <button
          type="button"
          onClick={() => onEditClick(tx)}
          aria-label={`編輯 ${rowLabel}`}
          className="p-1.5 rounded text-slate-400 hover:bg-slate-900 hover:text-white transition-colors"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      {onDeleteTransaction && (
        <button
          type="button"
          onClick={() => onDeleteTransaction(tx.id)}
          aria-label={`刪除 ${rowLabel}`}
          className="p-1.5 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function ExpenseDonutCard({
  kind = 'expense',
  currency = DEFAULT_CURRENCY,
  monthFilter,
  slices,
  totalExpense,
  totalAmount,
  transactions,
  stockById,
  holidaysByMarket,
  todayOverride,
  accountNameMap,
  accountCurrencyMap,
  accountTypeMap,
  scopedAccountId,
  dayTradeExclusions,
  dayTradeRemainderTxIds,
  expenseCategories,
  categories,
  selectedCategory,
  onSelectCategory,
  onBatchUpdateCategory,
  onBatchDeleteTransactions,
  onEditTransaction,
  onDeleteTransaction,
}: ExpenseDonutCardProps) {
  const today = todayOverride ?? getTaipeiToday();
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
  const [detailCategory, setDetailCategory] = useState<string | null>(null);
  const [isEditMode, setIsEditMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetCategory, setTargetCategory] = useState<string>('');
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const isIncome = kind === 'income';
  const kindLabel = isIncome ? '收入' : '支出';
  const otherKindLabel = isIncome ? '支出' : '收入';
  const resolvedCurrency = normalizeCurrencyCode(currency);
  const fallbackCategory = getFallbackCategoryName(kind);
  const resolvedTotal = totalAmount ?? totalExpense ?? 0;
  const resolvedCategories = useMemo(
    () => categories ?? expenseCategories ?? [],
    [categories, expenseCategories]
  );

  const activeSlice =
    slices.find((s) => s.category === (hoveredCategory || selectedCategory)) ??
    null;

  const detailSlice = useMemo(
    () => slices.find((s) => s.category === detailCategory) ?? null,
    [slices, detailCategory]
  );

  const isTransferDetailCategory =
    detailCategory === TRANSFER_OUT_CATEGORY ||
    detailCategory === TRANSFER_IN_CATEGORY;

  const detailTransactions = useMemo(() => {
    if (!detailCategory) return [];
    const effDate = (tx: Transaction) =>
      stockById ? getPostingDate(tx, stockById, holidaysByMarket) : tx.date;
    return transactions
      .filter((tx) => {
        if (!effDate(tx).startsWith(monthFilter)) return false;

        if (tx.type === 'transfer') {
          if (!resolveTransferCountsAsCashflow(tx, accountTypeMap)) return false;
          if (!isIncome && detailCategory === TRANSFER_OUT_CATEGORY) {
            if (scopedAccountId && tx.accountId !== scopedAccountId) return false;
            if (
              accountCurrencyMap &&
              resolveTransactionCurrency(tx, accountCurrencyMap) !== resolvedCurrency
            ) {
              return false;
            }
            return true;
          }
          if (isIncome && detailCategory === TRANSFER_IN_CATEGORY) {
            if (scopedAccountId && tx.toAccountId !== scopedAccountId) return false;
            if (accountCurrencyMap) {
              const toCode = tx.toAccountId
                ? normalizeCurrencyCode(accountCurrencyMap.get(tx.toAccountId))
                : resolveTransactionCurrency(tx, accountCurrencyMap);
              if (toCode !== resolvedCurrency) return false;
            }
            return true;
          }
          return false;
        }

        if (isTransferDetailCategory) return false;
        if (tx.type !== kind) return false;
        if (scopedAccountId && tx.accountId !== scopedAccountId) return false;
        if (isBalanceSystemCategory(tx.category)) return false;
        if (
          accountCurrencyMap &&
          resolveTransactionCurrency(tx, accountCurrencyMap) !== resolvedCurrency
        ) {
          return false;
        }
        const cat = (tx.category || '').trim() || fallbackCategory;
        return cat === detailCategory;
      })
      .sort((a, b) => {
        const da = effDate(a);
        const db = effDate(b);
        if (da !== db) return db.localeCompare(da);
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [
    transactions,
    stockById,
    holidaysByMarket,
    kind,
    isIncome,
    monthFilter,
    fallbackCategory,
    detailCategory,
    isTransferDetailCategory,
    accountCurrencyMap,
    accountTypeMap,
    scopedAccountId,
    resolvedCurrency,
  ]);

  const getRowDisplayAmount = (tx: Transaction) =>
    isIncome && tx.type === 'transfer' ? getTransferDestinationAmount(tx) : tx.amount;

  const detailTotal = useMemo(
    () =>
      detailTransactions.reduce(
        (sum, tx) =>
          sum +
          (isIncome && tx.type === 'transfer'
            ? getTransferDestinationAmount(tx)
            : tx.amount),
        0
      ),
    [detailTransactions, isIncome]
  );

  const detailEffectiveTotal = useMemo(
    () =>
      detailTransactions.reduce(
        (sum, tx) =>
          sum +
          (tx.type === 'transfer'
            ? isIncome
              ? getTransferDestinationAmount(tx)
              : tx.amount
            : getEffectiveTransactionAmount(
                tx,
                dayTradeExclusions,
                dayTradeRemainderTxIds
              )),
        0
      ),
    [detailTransactions, isIncome, dayTradeExclusions, dayTradeRemainderTxIds]
  );

  const detailExcludedTotal = Math.max(0, detailTotal - detailEffectiveTotal);

  const transferOptions = useMemo(() => {
    const merged = new Set([
      ...resolvedCategories,
      ...slices.map((s) => s.category),
    ]);
    return Array.from(merged).filter((cat) => cat !== detailCategory);
  }, [resolvedCategories, slices, detailCategory]);

  useEffect(() => {
    setIsEditMode(false);
    setSelectedIds([]);
    setActionFeedback(null);
  }, [detailCategory, monthFilter]);

  useEffect(() => {
    if (!detailCategory) return;
    const firstOther = transferOptions[0] ?? '';
    setTargetCategory((prev) =>
      prev && prev !== detailCategory && transferOptions.includes(prev)
        ? prev
        : firstOther
    );
  }, [detailCategory, transferOptions]);

  const allSelected =
    detailTransactions.length > 0 &&
    detailTransactions.every((tx) => selectedIds.includes(tx.id));

  const handleToggleSelectAll = (checked: boolean) => {
    setActionFeedback(null);
    if (checked) {
      setSelectedIds(detailTransactions.map((tx) => tx.id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleToggleRow = (id: string, checked: boolean) => {
    setActionFeedback(null);
    setSelectedIds((prev) =>
      checked ? [...prev, id] : prev.filter((item) => item !== id)
    );
  };

  const handleEnterEditMode = () => {
    setIsEditMode(true);
    setSelectedIds([]);
    setActionFeedback(null);
  };

  const handleExitEditMode = () => {
    setIsEditMode(false);
    setSelectedIds([]);
  };

  const handleConfirmTransfer = () => {
    if (!onBatchUpdateCategory || selectedIds.length === 0 || !targetCategory) {
      return;
    }
    const count = selectedIds.length;
    onBatchUpdateCategory(selectedIds, targetCategory);
    setSelectedIds([]);
    setActionFeedback(`已將 ${count} 筆紀錄轉移至「${targetCategory}」`);
  };

  const handleConfirmBatchDelete = () => {
    if (!onBatchDeleteTransactions || selectedIds.length === 0) return;
    const count = selectedIds.length;
    onBatchDeleteTransactions(selectedIds);
    setSelectedIds([]);
    setActionFeedback(`已刪除 ${count} 筆紀錄`);
  };

  const handleEditSingleTransaction = (tx: Transaction) => {
    triggerDetailRowEdit(tx, () => setDetailCategory(null), onEditTransaction);
  };

  return (
    <section
      aria-label={`當月${kindLabel}分類分析`}
      className="rounded-xl border border-slate-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            當月{kindLabel}分類分析（{resolvedCurrency}）
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {formatMonthLabel(monthFilter)} · {resolvedCurrency} · 統計{kindLabel}項目（含計入收支的帳戶互轉；信用卡還款預設不計入，已排除{otherKindLabel}、餘額調整與當沖交易）· 點擊分類可檢視明細與備註
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {selectedCategory && onSelectCategory && (
            <button
              type="button"
              onClick={() => onSelectCategory(null)}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              取消分類篩選（{selectedCategory}）
            </button>
          )}
        </div>
      </div>

      {slices.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <PieChartIcon
            className="h-8 w-8 text-slate-300 mb-2"
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-slate-600">
            {formatMonthLabel(monthFilter)} 尚無{kindLabel}紀錄
          </p>
          <p className="text-xs text-slate-400 mt-1">
            新增或匯入該月份的{kindLabel}交易後，系統將自動繪製分類圓餅圖
          </p>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Donut Chart */}
          <div className="lg:col-span-5 relative h-64 min-h-[256px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={slices}
                  dataKey="amount"
                  nameKey="category"
                  cx="50%"
                  cy="50%"
                  innerRadius="58%"
                  outerRadius="86%"
                  paddingAngle={slices.length > 1 ? 2 : 0}
                  stroke="#ffffff"
                  strokeWidth={2}
                  onMouseEnter={(_, idx) => {
                    const item = slices[idx];
                    if (item) setHoveredCategory(item.category);
                  }}
                  onMouseLeave={() => setHoveredCategory(null)}
                  onClick={(_, idx) => {
                    const item = slices[idx];
                    if (!item) return;
                    setDetailCategory(item.category);
                  }}
                >
                  {slices.map((slice) => {
                    const isDimmed =
                      (hoveredCategory && hoveredCategory !== slice.category) ||
                      (!hoveredCategory &&
                        selectedCategory &&
                        selectedCategory !== slice.category);
                    return (
                      <Cell
                        key={slice.category}
                        fill={slice.color}
                        fillOpacity={isDimmed ? 0.35 : 1}
                        className="cursor-pointer transition-opacity duration-150"
                      />
                    );
                  })}
                </Pie>
                <Tooltip
                  formatter={(value: unknown, _name: unknown, props: any) => {
                    const num = Number(value || 0);
                    const pct = props?.payload?.percentage ?? 0;
                    return [
                      `${formatMoney(num, resolvedCurrency)} (${pct.toFixed(1)}%)`,
                      props?.payload?.category ?? '',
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
              <span className="text-xs text-slate-400 truncate max-w-[120px]">
                {activeSlice ? activeSlice.category : `當月總${kindLabel}`}
              </span>
              <span className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {formatMoney(activeSlice ? activeSlice.amount : resolvedTotal, resolvedCurrency)}
              </span>
              {activeSlice && (
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {activeSlice.percentage.toFixed(1)}%
                </span>
              )}
            </div>
          </div>

          {/* Right Legend List */}
          <div className="lg:col-span-7 divide-y divide-slate-100">
            {slices.map((slice) => {
              const isSelected = selectedCategory === slice.category;
              const isHovered = hoveredCategory === slice.category;
              return (
                <button
                  key={slice.category}
                  type="button"
                  onMouseEnter={() => setHoveredCategory(slice.category)}
                  onMouseLeave={() => setHoveredCategory(null)}
                  onClick={() => setDetailCategory(slice.category)}
                  aria-label={`檢視「${slice.category}」${kindLabel}詳細紀錄`}
                  className={`group w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors rounded-lg ${
                    isSelected
                      ? 'bg-slate-100'
                      : isHovered
                      ? 'bg-slate-50'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: slice.color }}
                      aria-hidden="true"
                    />
                    <span className="text-sm font-medium text-slate-900 truncate">
                      {slice.category}
                    </span>
                    <span className="text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap">
                      {slice.count} 筆
                    </span>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-sm font-semibold text-slate-900">
                      {formatMoney(slice.amount, resolvedCurrency)}
                    </span>
                    <span className="w-14 text-right text-xs text-slate-500">
                      {slice.percentage.toFixed(1)}%
                    </span>
                    <ChevronRight
                      className="h-3.5 w-3.5 text-slate-400 group-hover:text-slate-700 transition-colors"
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Category Detail Modal */}
      {detailCategory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`category-detail-title-${kind}`}
          onClick={() => setDetailCategory(null)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="h-3 w-3 rounded-xs shrink-0"
                  style={{
                    backgroundColor: detailSlice?.color ?? '#2563EB',
                  }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h3
                    id={`category-detail-title-${kind}`}
                    className="text-base font-semibold text-slate-900 truncate"
                  >
                    「{detailCategory}」{kindLabel}詳細記錄
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                    {formatMonthLabel(monthFilter)} · {resolvedCurrency} · 共 {detailTransactions.length}{' '}
                    筆 · 合計 {formatMoney(detailTotal, resolvedCurrency)}
                    {detailExcludedTotal > 1e-9 && (
                      <> · 統計計入 {formatMoney(detailEffectiveTotal, resolvedCurrency)}</>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setDetailCategory(null)}
                  aria-label="關閉分類詳細記錄視窗"
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Batch Action Toolbar (only shown when Edit Mode is active) */}
            {isEditMode && detailTransactions.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-2.5">
                <div className="flex items-center gap-3 text-xs text-slate-600 font-mono tabular-nums">
                  <span>
                    已勾選{' '}
                    <strong className="text-slate-900">{selectedIds.length}</strong>{' '}
                    / {detailTransactions.length} 筆
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onBatchUpdateCategory && !isTransferDetailCategory && (
                    <>
                      <span className="text-xs text-slate-600 whitespace-nowrap">
                        轉移至
                      </span>
                      <select
                        aria-label="選擇轉移目標分類"
                        value={targetCategory}
                        onChange={(e) => setTargetCategory(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900"
                      >
                        {transferOptions.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={selectedIds.length === 0 || !targetCategory}
                        onClick={handleConfirmTransfer}
                        className="inline-flex items-center gap-1 rounded-lg bg-btn px-3 py-1.5 text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-35 transition-colors whitespace-nowrap"
                      >
                        <span>批次轉移</span>
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </>
                  )}

                  {onBatchDeleteTransactions && (
                    <button
                      type="button"
                      disabled={selectedIds.length === 0}
                      onClick={handleConfirmBatchDelete}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-100 disabled:opacity-35 whitespace-nowrap"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span>批次刪除</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleExitEditMode}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
                  >
                    完成
                  </button>
                </div>
              </div>
            )}

            {actionFeedback && (
              <div className="flex items-center gap-1.5 border-b border-emerald-200 bg-emerald-50 px-6 py-2 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{actionFeedback}</span>
              </div>
            )}

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto">
              {detailTransactions.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  「{detailCategory}」在 {formatMonthLabel(monthFilter)}{' '}
                  已無{kindLabel}明細記錄。
                </div>
              ) : (
                <table className="w-full text-left border-separate border-spacing-0">
                  <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 px-5 py-2.5 whitespace-nowrap">日期</th>
                      <th className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 px-4 py-2.5 whitespace-nowrap">資金帳戶</th>
                      <th className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 px-4 py-2.5">備註明細</th>
                      <th className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 px-5 py-2.5 text-right whitespace-nowrap">
                        金額
                      </th>
                      <th className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 px-4 py-2.5 text-center whitespace-nowrap">
                        {isEditMode ? (
                          <label className="inline-flex items-center justify-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              aria-label="全選此分類所有紀錄"
                              checked={allSelected}
                              onChange={(e) =>
                                handleToggleSelectAll(e.target.checked)
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                            />
                            <span>全選</span>
                          </label>
                        ) : (
                          <button
                            type="button"
                            onClick={handleEnterEditMode}
                            className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                          >
                            批次編輯
                          </button>
                        )}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {detailTransactions.map((tx) => {
                      const isChecked = selectedIds.includes(tx.id);
                      const effDate = stockById
                        ? getPostingDate(tx, stockById, holidaysByMarket)
                        : tx.date;
                      const stockDateInfo = stockById
                        ? getLinkedStockDateInfo(tx, stockById, holidaysByMarket)
                        : null;
                      const isPendingSettlement = effDate > today;
                      const displayDate =
                        stockDateInfo?.tradeDate &&
                        tx.category !== DAY_TRADE_PNL_CATEGORY
                          ? stockDateInfo.tradeDate
                          : effDate;
                      const excludedAmount = getDayTradeExcludedAmount(
                        tx,
                        dayTradeExclusions,
                        dayTradeRemainderTxIds
                      );
                      return (
                        <tr
                          key={tx.id}
                          className={`align-top transition-colors ${
                            isEditMode && isChecked
                              ? 'bg-blue-50/50'
                              : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="px-5 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                            {displayDate}
                          </td>
                          <td className="px-4 py-3 text-xs whitespace-nowrap">
                            {tx.type === 'transfer' ? (
                              <span className="text-slate-600">
                                {tx.accountId && accountNameMap.get(tx.accountId)
                                  ? accountNameMap.get(tx.accountId)
                                  : tx.accountName
                                    ? `${tx.accountName}(已刪除)`
                                    : '已刪除帳戶'}
                                {' → '}
                                {tx.toAccountId && accountNameMap.get(tx.toAccountId)
                                  ? accountNameMap.get(tx.toAccountId)
                                  : tx.toAccountName
                                    ? `${tx.toAccountName}(已刪除)`
                                    : '已刪除帳戶'}
                              </span>
                            ) : tx.accountId && accountNameMap.get(tx.accountId) ? (
                              <span className="text-slate-600">
                                {accountNameMap.get(tx.accountId)}
                              </span>
                            ) : (
                              <span className="text-slate-400">
                                {tx.accountName ? `${tx.accountName}(已刪除)` : '已刪除帳戶'}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-sm text-slate-900 break-words">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span>
                                {tx.note ? (
                                  tx.note
                                ) : (
                                  <span className="text-xs text-slate-400">
                                    （無備註）
                                  </span>
                                )}
                              </span>
                              {isPendingSettlement && (
                                <span className="text-[11px] font-medium text-amber-600">
                                  待交割
                                </span>
                              )}
                              {stockDateInfo?.isDefaultSettleDays && (
                                <span className="text-[11px] text-slate-400">
                                  交割日預設 T+2
                                </span>
                              )}
                            </div>
                            {stockDateInfo?.tradeSettleText && (
                              <div className="mt-0.5 text-[11px] font-mono text-slate-400">
                                {stockDateInfo.tradeSettleText}
                              </div>
                            )}
                            {excludedAmount > 0 && (
                              <div className="mt-0.5 text-[11px] font-normal text-slate-500">
                                含當沖 {formatMoney(excludedAmount, resolvedCurrency)}，未計入統計
                              </div>
                            )}
                          </td>
                          <td
                            className={`px-5 py-3 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                              isIncome ? 'text-emerald-600' : 'text-rose-600'
                            }`}
                          >
                            {isIncome
                              ? formatMoney(getRowDisplayAmount(tx), resolvedCurrency, true)
                              : `-${formatMoney(getRowDisplayAmount(tx), resolvedCurrency)}`}
                          </td>
                          <td className="px-4 py-3 text-center whitespace-nowrap">
                            <CategoryDetailRowActions
                              tx={tx}
                              fallbackLabel={detailCategory}
                              isEditMode={isEditMode}
                              isChecked={isChecked}
                              onToggleRow={handleToggleRow}
                              onEditClick={
                                onEditTransaction
                                  ? handleEditSingleTransaction
                                  : undefined
                              }
                              onDeleteTransaction={onDeleteTransaction}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3">
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                小計：{detailTransactions.length} 筆 ·{' '}
                <strong className="text-slate-900">
                  {formatMoney(detailTotal, resolvedCurrency)}
                </strong>
                {detailExcludedTotal > 1e-9 && (
                  <>
                    {' '}· 統計計入{' '}
                    <strong className="text-slate-900">
                      {formatMoney(detailEffectiveTotal, resolvedCurrency)}
                    </strong>
                  </>
                )}
              </span>
              <button
                type="button"
                onClick={() => setDetailCategory(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                關閉
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
