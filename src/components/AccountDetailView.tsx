import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { Account, AccountType, StockTrade, Transaction } from '../types/lifeos';
import {
  BALANCE_ADJUSTMENT_CATEGORY,
  buildTransactionDisplayRows,
  clampFinanceMonth,
  computeAccountMonthlyStats,
  computeAccountPostingBalance,
  computeExpenseBreakdown,
  computeIncomeBreakdown,
  DAY_TRADE_PNL_CATEGORY,
  formatMoney,
  formatMonthLabel,
  getTransferCashflowStatusLabel,
  MIN_FINANCE_MONTH,
  normalizeCurrencyCode,
  resolveTransactionCurrency,
} from '../utils/financeMath';
import {
  buildStockTradeMap,
  getTaipeiToday,
  type MarketHolidaysByMarketInput,
} from '../utils/postingDate';
import { ExpenseDonutCard } from './ExpenseDonutCard';
import { MonthPickerField } from './ui/MonthPickerField';

interface AccountDetailViewProps {
  account: Account;
  allAccounts: Account[];
  transactions: Transaction[];
  stockTrades?: StockTrade[];
  holidaysByMarket?: MarketHolidaysByMarketInput;
  expenseCategories: string[];
  incomeCategories: string[];
  dayTradeExclusions: ReadonlyMap<string, number>;
  dayTradeRemainderTxIds: ReadonlySet<string>;
  monthFilter: string;
  availableMonths: string[];
  maxMonth: string;
  currentMonth: string;
  todayOverride?: string;
  onBack: () => void;
  onChangeMonth: (nextMonth: string) => void;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
  onBatchUpdateCategory: (ids: string[], newCategory: string) => void;
  onBatchDeleteTransactions: (ids: string[]) => void;
}

export function AccountDetailView({
  account,
  allAccounts,
  transactions,
  stockTrades = [],
  holidaysByMarket,
  expenseCategories,
  incomeCategories,
  dayTradeExclusions,
  dayTradeRemainderTxIds,
  monthFilter,
  availableMonths,
  maxMonth,
  currentMonth,
  todayOverride,
  onBack,
  onChangeMonth,
  onEditTransaction,
  onDeleteTransaction,
  onBatchUpdateCategory,
  onBatchDeleteTransactions,
}: AccountDetailViewProps) {
  const today = todayOverride ?? getTaipeiToday();
  const accountCurrency = normalizeCurrencyCode(account.currency);
  const [expandedDayTradeIds, setExpandedDayTradeIds] = useState<Set<string>>(
    () => new Set()
  );

  const toggleExpandDayTrade = (rowId: string) => {
    setExpandedDayTradeIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const accountNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of allAccounts) map.set(acc.id, acc.name);
    return map;
  }, [allAccounts]);

  const accountCurrencyMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of allAccounts) {
      map.set(acc.id, normalizeCurrencyCode(acc.currency));
    }
    return map;
  }, [allAccounts]);

  const accountTypeMap = useMemo(() => {
    const map = new Map<string, AccountType>();
    for (const acc of allAccounts) {
      map.set(acc.id, acc.type);
    }
    return map;
  }, [allAccounts]);

  const stockById = useMemo(() => buildStockTradeMap(stockTrades), [stockTrades]);

  const postingBalance = useMemo(
    () =>
      computeAccountPostingBalance(
        account,
        transactions,
        stockTrades,
        today,
        accountCurrencyMap,
        holidaysByMarket
      ),
    [account, transactions, stockTrades, today, accountCurrencyMap, holidaysByMarket]
  );

  useEffect(() => {
    if (import.meta.env?.DEV && Math.abs(postingBalance.balanceDiff) > 0.01) {
      console.debug(
        '[postingDate] Account balance diff vs DB balance:',
        account.id,
        account.name,
        postingBalance.balanceDiff
      );
    }
  }, [account.id, account.name, postingBalance.balanceDiff]);

  const stats = useMemo(
    () =>
      computeAccountMonthlyStats(
        account.id,
        transactions,
        monthFilter,
        dayTradeExclusions,
        dayTradeRemainderTxIds,
        accountTypeMap,
        stockById,
        holidaysByMarket
      ),
    [
      account.id,
      transactions,
      monthFilter,
      dayTradeExclusions,
      dayTradeRemainderTxIds,
      accountTypeMap,
      stockById,
      holidaysByMarket,
    ]
  );

  // Scoped to transactions related to this account (including incoming transfers for income donut)
  const accountRelatedTransactions = useMemo(
    () =>
      transactions.filter(
        (tx) => tx.accountId === account.id || tx.toAccountId === account.id
      ),
    [transactions, account.id]
  );

  const expenseBreakdown = useMemo(
    () =>
      computeExpenseBreakdown(
        accountRelatedTransactions,
        monthFilter,
        accountCurrency,
        accountCurrencyMap,
        dayTradeExclusions,
        dayTradeRemainderTxIds,
        accountTypeMap,
        account.id,
        stockById,
        holidaysByMarket
      ),
    [
      accountRelatedTransactions,
      monthFilter,
      accountCurrency,
      accountCurrencyMap,
      dayTradeExclusions,
      dayTradeRemainderTxIds,
      accountTypeMap,
      account.id,
      stockById,
      holidaysByMarket,
    ]
  );

  const incomeBreakdown = useMemo(
    () =>
      computeIncomeBreakdown(
        accountRelatedTransactions,
        monthFilter,
        accountCurrency,
        accountCurrencyMap,
        dayTradeExclusions,
        dayTradeRemainderTxIds,
        accountTypeMap,
        account.id,
        stockById,
        holidaysByMarket
      ),
    [
      accountRelatedTransactions,
      monthFilter,
      accountCurrency,
      accountCurrencyMap,
      dayTradeExclusions,
      dayTradeRemainderTxIds,
      accountTypeMap,
      account.id,
      stockById,
      holidaysByMarket,
    ]
  );

  const allAccountDisplayRows = useMemo(
    () =>
      buildTransactionDisplayRows({
        transactions: accountRelatedTransactions,
        stockTrades,
        dayTradeExclusions,
        dayTradeRemainderTxIds,
        accountCurrencyMap,
        accountNameMap,
        today,
        holidaysByMarket,
      }),
    [
      accountRelatedTransactions,
      stockTrades,
      dayTradeExclusions,
      dayTradeRemainderTxIds,
      accountCurrencyMap,
      accountNameMap,
      today,
      holidaysByMarket,
    ]
  );

  const monthDisplayRows = useMemo(
    () =>
      allAccountDisplayRows.filter((row) =>
        row.postingDate.startsWith(monthFilter)
      ),
    [allAccountDisplayRows, monthFilter]
  );

  const currentMonthIdx = availableMonths.indexOf(monthFilter);
  const canGoPrevMonth =
    currentMonthIdx >= 0 && currentMonthIdx < availableMonths.length - 1;
  const canGoNextMonth = currentMonthIdx > 0;

  const handleStepMonth = (delta: -1 | 1) => {
    if (currentMonthIdx < 0) return;
    const nextIdx = delta === -1 ? currentMonthIdx + 1 : currentMonthIdx - 1;
    if (nextIdx >= 0 && nextIdx < availableMonths.length) {
      onChangeMonth(availableMonths[nextIdx]);
    }
  };

  const isCreditCard = account.type === '信用卡';
  const hasCreditLimit =
    isCreditCard &&
    account.creditLimit != null &&
    Number.isFinite(account.creditLimit);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            返回多帳戶記帳
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-slate-900 truncate">
                {account.name}
              </h1>
              <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                {account.type} · {accountCurrency}
              </span>
            </div>
            {isCreditCard ? (
              <div className="mt-0.5 space-y-0.5">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs text-slate-600">
                  <span>
                    已刷未繳金額：
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        postingBalance.settledBalance < 0
                          ? 'text-rose-600'
                          : 'text-slate-900'
                      }`}
                    >
                      {formatMoney(
                        postingBalance.settledBalance === 0
                          ? 0
                          : -postingBalance.settledBalance,
                        accountCurrency
                      )}
                    </span>
                  </span>
                  {hasCreditLimit && (
                    <span>
                      可用額度：
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatMoney(
                          account.creditLimit! + postingBalance.settledBalance,
                          accountCurrency
                        )}
                      </span>
                    </span>
                  )}
                </div>
                {postingBalance.pendingSettlement !== 0 && (
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">
                    待入帳{' '}
                    <span
                      className={
                        postingBalance.pendingSettlement >= 0
                          ? 'text-emerald-600'
                          : 'text-rose-600'
                      }
                    >
                      {formatMoney(
                        postingBalance.pendingSettlement,
                        accountCurrency,
                        true
                      )}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-0.5 space-y-0.5">
                <div className="text-xs text-slate-600">
                  目前餘額：
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      postingBalance.settledBalance >= 0
                        ? 'text-slate-900'
                        : 'text-rose-600'
                    }`}
                  >
                    {formatMoney(postingBalance.settledBalance, accountCurrency)}
                  </span>
                </div>
                {postingBalance.pendingSettlement !== 0 && (
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">
                    待交割{' '}
                    <span
                      className={
                        postingBalance.pendingSettlement >= 0
                          ? 'text-emerald-600'
                          : 'text-rose-600'
                      }
                    >
                      {formatMoney(
                        postingBalance.pendingSettlement,
                        accountCurrency,
                        true
                      )}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Month Picker (reuses FinanceView style) */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <label
            htmlFor="account-detail-month-filter"
            className="text-xs font-medium text-slate-500 whitespace-nowrap mr-1"
          >
            歷史統計月份
          </label>
          <button
            type="button"
            onClick={() => handleStepMonth(-1)}
            disabled={!canGoPrevMonth}
            aria-label="上一個月"
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <MonthPickerField
            id="account-detail-month-filter"
            ariaLabel="歷史統計月份"
            value={monthFilter}
            min={MIN_FINANCE_MONTH}
            max={maxMonth}
            onChange={(nextMonth) => {
              onChangeMonth(
                clampFinanceMonth(nextMonth, maxMonth, MIN_FINANCE_MONTH)
              );
            }}
          />
          <button
            type="button"
            onClick={() => handleStepMonth(1)}
            disabled={!canGoNextMonth}
            aria-label="下一個月"
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>

          {monthFilter !== currentMonth && (
            <button
              type="button"
              onClick={() => onChangeMonth(currentMonth)}
              className="ml-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-blue-600 hover:bg-blue-50 whitespace-nowrap"
            >
              回到本月
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 pb-24 lg:pb-8">
        {/* 4 Summary Cards */}
        <section
          aria-label="帳戶本月統計"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
            <div className="text-xs text-slate-500">
              本月收入（含帳戶互轉，不含信用卡還款與當沖）
            </div>
            <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-600">
              {formatMoney(stats.monthlyIncome, accountCurrency, true)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
            <div className="text-xs text-slate-500">
              本月支出（含帳戶互轉與手續費，不含信用卡還款與當沖）
            </div>
            <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-rose-600">
              -{formatMoney(stats.monthlyExpense, accountCurrency)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
            <div className="text-xs text-slate-500">本月淨收支</div>
            <div
              className={`mt-1 text-xl font-semibold font-mono tabular-nums ${
                stats.monthlyNet >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {formatMoney(stats.monthlyNet, accountCurrency, true)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
            <div className="text-xs text-slate-500">
              本月轉入與轉出（信用卡還款預設不計入收支）
            </div>
            <div className="mt-1 space-y-0.5 text-sm font-semibold font-mono tabular-nums">
              <div className="text-emerald-600">
                轉入 {formatMoney(stats.monthlyTransferIn, accountCurrency, true)}
              </div>
              <div className="text-slate-700">
                轉出 -{formatMoney(stats.monthlyTransferOut, accountCurrency)}
              </div>
            </div>
          </div>
        </section>

        {/* Expense & Income Donut Charts stacked below summary cards */}
        <ExpenseDonutCard
          kind="expense"
          currency={accountCurrency}
          monthFilter={monthFilter}
          slices={expenseBreakdown.slices}
          totalAmount={expenseBreakdown.totalExpense}
          transactions={accountRelatedTransactions}
          stockById={stockById}
          holidaysByMarket={holidaysByMarket}
          todayOverride={today}
          accountNameMap={accountNameMap}
          accountCurrencyMap={accountCurrencyMap}
          accountTypeMap={accountTypeMap}
          scopedAccountId={account.id}
          dayTradeExclusions={dayTradeExclusions}
          dayTradeRemainderTxIds={dayTradeRemainderTxIds}
          categories={expenseCategories}
          onBatchUpdateCategory={onBatchUpdateCategory}
          onBatchDeleteTransactions={onBatchDeleteTransactions}
          onEditTransaction={onEditTransaction}
          onDeleteTransaction={onDeleteTransaction}
        />

        <ExpenseDonutCard
          kind="income"
          currency={accountCurrency}
          monthFilter={monthFilter}
          slices={incomeBreakdown.slices}
          totalAmount={incomeBreakdown.totalIncome}
          transactions={accountRelatedTransactions}
          stockById={stockById}
          holidaysByMarket={holidaysByMarket}
          todayOverride={today}
          accountNameMap={accountNameMap}
          accountCurrencyMap={accountCurrencyMap}
          accountTypeMap={accountTypeMap}
          scopedAccountId={account.id}
          dayTradeExclusions={dayTradeExclusions}
          dayTradeRemainderTxIds={dayTradeRemainderTxIds}
          categories={incomeCategories}
          onBatchUpdateCategory={onBatchUpdateCategory}
          onBatchDeleteTransactions={onBatchDeleteTransactions}
          onEditTransaction={onEditTransaction}
          onDeleteTransaction={onDeleteTransaction}
        />

        {/* Account Transaction Detail Table */}
        <section aria-label="帳戶交易明細" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              {formatMonthLabel(monthFilter)} 帳戶明細（{monthDisplayRows.length} 筆）
            </h2>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            {monthDisplayRows.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {formatMonthLabel(monthFilter)} 此帳戶尚無交易紀錄。
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-2.5 whitespace-nowrap">日期</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">類型</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">分類與備註</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">對象 / 流向</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">金額</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {monthDisplayRows.map((row) => {
                    if (row.kind === 'merged-daytrade') {
                      const isExpanded = expandedDayTradeIds.has(row.id);
                      const isPositiveOrZero = row.signedNetPnL >= 0;
                      return (
                        <Fragment key={row.id}>
                          <tr
                            role="button"
                            tabIndex={0}
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpandDayTrade(row.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleExpandDayTrade(row.id);
                              }
                            }}
                            className="cursor-pointer hover:bg-slate-50/80 focus-visible:outline-none focus-visible:bg-slate-50"
                          >
                            <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                              {row.date}
                            </td>
                            <td className="px-4 py-3 text-xs font-semibold whitespace-nowrap">
                              <span
                                className={
                                  isPositiveOrZero
                                    ? 'text-emerald-600'
                                    : 'text-rose-600'
                                }
                              >
                                當沖淨損益
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-medium text-slate-900">
                                  {row.displayTitle}
                                </span>
                                {row.isPendingSettlement && (
                                  <span className="text-[11px] font-medium text-amber-600">
                                    待交割
                                  </span>
                                )}
                                {row.isDefaultSettleDays && (
                                  <span className="text-[11px] text-slate-400">
                                    交割日預設 T+2
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
                                {row.tradeSettleText && (
                                  <span className="font-mono">
                                    {row.tradeSettleText}
                                  </span>
                                )}
                                <span>
                                  {isExpanded
                                    ? '點擊收合原始買賣'
                                    : `點擊展開原始買賣（${row.rawLegs.length} 筆唯讀）`}
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                              {account.name}
                            </td>
                            <td
                              className={`px-4 py-3 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                                isPositiveOrZero
                                  ? 'text-emerald-600'
                                  : 'text-rose-600'
                              }`}
                            >
                              {formatMoney(row.signedNetPnL, row.currency, true)}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap text-slate-400">
                              {isExpanded ? (
                                <ChevronDown
                                  className="inline-block h-4 w-4"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ChevronRight
                                  className="inline-block h-4 w-4"
                                  aria-hidden="true"
                                />
                              )}
                            </td>
                          </tr>
                          {isExpanded &&
                            row.rawLegs.map((leg) => (
                              <tr
                                key={`${row.id}__leg__${leg.id}`}
                                className="bg-slate-50/80 text-xs text-slate-600"
                              >
                                <td className="pl-7 pr-4 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap border-l-2 border-l-slate-300">
                                  {leg.date}
                                </td>
                                <td className="px-4 py-2.5 font-semibold whitespace-nowrap">
                                  <span
                                    className={
                                      leg.side === 'buy'
                                        ? 'text-rose-600'
                                        : 'text-emerald-600'
                                    }
                                  >
                                    {leg.side === 'buy' ? '買進' : '賣出'}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-800">
                                    <span>
                                      {leg.symbol} {leg.name}{' '}
                                      {leg.side === 'buy' ? '買進' : '賣出'}{' '}
                                      {leg.shares.toLocaleString('zh-TW')} 股 @{' '}
                                      {leg.price}
                                    </span>
                                    {(leg.fee > 0 || leg.tax > 0) && (
                                      <span className="text-[11px] text-slate-500">
                                        手續費 {leg.fee}
                                        {leg.tax > 0 ? ` · 稅 ${leg.tax}` : ''}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    {leg.noteText}
                                  </div>
                                </td>
                                <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                                  {account.name}
                                </td>
                                <td
                                  className={`px-4 py-2.5 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                                    leg.side === 'buy'
                                      ? 'text-rose-600'
                                      : 'text-emerald-600'
                                  }`}
                                >
                                  {leg.side === 'buy'
                                    ? `-${formatMoney(leg.amount, leg.currency)}`
                                    : formatMoney(leg.amount, leg.currency, true)}
                                </td>
                                <td className="px-4 py-2.5 text-right whitespace-nowrap text-[11px] text-slate-400">
                                  唯讀
                                </td>
                              </tr>
                            ))}
                        </Fragment>
                      );
                    }

                    const tx = row.tx;
                    const isTransfer = tx.type === 'transfer';
                    const isOutgoingTransfer =
                      isTransfer && tx.accountId === account.id;
                    const isIncomingTransfer =
                      isTransfer && tx.toAccountId === account.id;

                    const activeSourceName = tx.accountId
                      ? accountNameMap.get(tx.accountId)
                      : undefined;
                    const sourceLabel = activeSourceName
                      ? activeSourceName
                      : tx.accountName
                      ? `${tx.accountName}(已刪除)`
                      : '已刪除帳戶';

                    const activeDestName = tx.toAccountId
                      ? accountNameMap.get(tx.toAccountId)
                      : undefined;
                    const destLabel = activeDestName
                      ? activeDestName
                      : tx.toAccountName
                      ? `${tx.toAccountName}(已刪除)`
                      : '已刪除帳戶';

                    const fromCurrency = resolveTransactionCurrency(
                      tx,
                      accountCurrencyMap
                    );
                    const toCurrency = tx.toAccountId
                      ? normalizeCurrencyCode(accountCurrencyMap.get(tx.toAccountId))
                      : fromCurrency;
                    const incomingAmount =
                      tx.toAmount != null && Number.isFinite(tx.toAmount)
                        ? tx.toAmount
                        : tx.amount;

                    const isAdjustment =
                      tx.category === BALANCE_ADJUSTMENT_CATEGORY;
                    const isDayTradePnL =
                      tx.category === DAY_TRADE_PNL_CATEGORY;
                    const transferStatusLabel = getTransferCashflowStatusLabel(
                      tx,
                      accountTypeMap
                    );

                    return (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                          {row.date}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold whitespace-nowrap">
                          {tx.type === 'income' && (
                            <span className="text-emerald-600">
                              {isDayTradePnL
                                ? '當沖損益 · 收入'
                                : isAdjustment
                                ? '校正 · 收入'
                                : '收入'}
                            </span>
                          )}
                          {tx.type === 'expense' && (
                            <span className="text-rose-600">
                              {isDayTradePnL
                                ? '當沖損益 · 支出'
                                : isAdjustment
                                ? '校正 · 支出'
                                : '支出'}
                            </span>
                          )}
                          {isTransfer && (
                            <span className="text-blue-600">
                              {isOutgoingTransfer ? '轉出' : '轉入'}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-medium text-slate-900">
                              {tx.category}
                            </span>
                            {row.remainderShares != null && row.originalShares != null ? (
                              <span className="text-[11px] font-normal text-slate-500">
                                未配對 {row.remainderShares.toLocaleString('zh-TW')} 股（原{' '}
                                {row.originalShares.toLocaleString('zh-TW')} 股）
                              </span>
                            ) : (
                              row.excludedDayTradeAmount > 0 && (
                                <span className="text-[11px] font-normal text-slate-500">
                                  含當沖{' '}
                                  {formatMoney(row.excludedDayTradeAmount, fromCurrency)}
                                  ，未計入統計
                                </span>
                              )
                            )}
                            {row.isPendingSettlement && (
                              <span className="text-[11px] font-medium text-amber-600">
                                待交割
                              </span>
                            )}
                            {row.stockDateInfo?.isDefaultSettleDays && (
                              <span className="text-[11px] text-slate-400">
                                交割日預設 T+2
                              </span>
                            )}
                          </div>
                          {tx.note && (
                            <div className="text-xs text-slate-500">{tx.note}</div>
                          )}
                          {row.stockDateInfo?.tradeSettleText && (
                            <div className="text-[11px] font-mono text-slate-400">
                              {row.stockDateInfo.tradeSettleText}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                          {isOutgoingTransfer ? (
                            <span>
                              轉至 {destLabel}
                              {tx.fee && tx.fee > 0 ? (
                                <span className="ml-1.5 font-mono text-slate-400">
                                  （手續費 {formatMoney(tx.fee, fromCurrency)}）
                                </span>
                              ) : null}
                            </span>
                          ) : isIncomingTransfer ? (
                            <span>來自 {sourceLabel}</span>
                          ) : (
                            <span>{account.name}</span>
                          )}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                            isOutgoingTransfer
                              ? 'text-slate-900'
                              : isIncomingTransfer
                              ? 'text-emerald-600'
                              : tx.type === 'income'
                              ? 'text-emerald-600'
                              : 'text-rose-600'
                          }`}
                        >
                          {isOutgoingTransfer ? (
                            <div className="space-y-0.5">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {transferStatusLabel && (
                                  <span className="text-[11px] font-normal font-sans text-slate-500">
                                    {transferStatusLabel}
                                  </span>
                                )}
                                <span>-{formatMoney(tx.amount, fromCurrency)}</span>
                              </div>
                              {tx.toAmount != null &&
                                Number.isFinite(tx.toAmount) &&
                                (fromCurrency !== toCurrency ||
                                  tx.toAmount !== tx.amount) && (
                                  <div className="text-[11px] font-normal text-slate-500">
                                    對方入帳 {formatMoney(tx.toAmount, toCurrency)}
                                  </div>
                                )}
                            </div>
                          ) : isIncomingTransfer ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {transferStatusLabel && (
                                <span className="text-[11px] font-normal font-sans text-slate-500">
                                  {transferStatusLabel}
                                </span>
                              )}
                              <span>{formatMoney(incomingAmount, toCurrency, true)}</span>
                            </div>
                          ) : tx.type === 'income' ? (
                            formatMoney(row.displayAmount, fromCurrency, true)
                          ) : (
                            `-${formatMoney(row.displayAmount, fromCurrency)}`
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              aria-label={`編輯 ${row.date} ${tx.category} 交易`}
                              className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteTransaction(tx.id)}
                              aria-label={`刪除 ${row.date} ${tx.category} 交易`}
                              className="p-1.5 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
