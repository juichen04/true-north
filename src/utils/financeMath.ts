import type {
  Account,
  StockHolding,
  StockTrade,
  Transaction,
} from '../types/lifeos';

export const MIN_FINANCE_MONTH = '2025-06';
export const BALANCE_ADJUSTMENT_CATEGORY = '餘額校正';

export const EXPENSE_CHART_COLORS = [
  '#2563EB', // Blue
  '#059669', // Emerald
  '#D97706', // Amber
  '#DC2626', // Crimson
  '#7C3AED', // Violet
  '#0891B2', // Cyan
  '#EA580C', // Orange
  '#475569', // Slate
];

export interface ExpenseCategorySlice {
  category: string;
  amount: number;
  percentage: number;
  count: number;
  color: string;
}

/**
 * Applies (direction = 1) or reverses (direction = -1) a single transaction onto account balances.
 */
export function applyTransactionToAccounts(
  accounts: Account[],
  tx: Pick<Transaction, 'type' | 'amount' | 'fee' | 'accountId' | 'toAccountId'>,
  direction: 1 | -1 = 1
): Account[] {
  return applyTransactionsBatchToAccounts(accounts, [tx], direction);
}

/**
 * Applies (direction = 1) or reverses (direction = -1) multiple transactions onto account balances.
 */
export function applyTransactionsBatchToAccounts(
  accounts: Account[],
  txList: Array<
    Pick<Transaction, 'type' | 'amount' | 'fee' | 'accountId' | 'toAccountId'>
  >,
  direction: 1 | -1 = 1
): Account[] {
  if (txList.length === 0) return accounts;

  const deltaMap = new Map<string, number>();
  const addDelta = (accountId: string | undefined, delta: number) => {
    if (!accountId || !Number.isFinite(delta) || delta === 0) return;
    deltaMap.set(accountId, (deltaMap.get(accountId) ?? 0) + delta);
  };

  for (const tx of txList) {
    const sign = direction;
    if (tx.type === 'income') {
      addDelta(tx.accountId, sign * tx.amount);
    } else if (tx.type === 'expense') {
      addDelta(tx.accountId, -sign * tx.amount);
    } else if (tx.type === 'transfer') {
      const fee = tx.fee ?? 0;
      addDelta(tx.accountId, -sign * (tx.amount + fee));
      addDelta(tx.toAccountId, sign * tx.amount);
    }
  }

  return accounts.map((acc) => {
    const delta = deltaMap.get(acc.id) ?? 0;
    return delta === 0 ? acc : { ...acc, balance: acc.balance + delta };
  });
}

/**
 * Builds an automatic balance adjustment transaction when editing an account's current balance.
 * Returns null when oldBalance === newBalance.
 */
export function createBalanceAdjustmentPayload(
  accountId: string,
  oldBalance: number,
  newBalance: number,
  date: string
): Omit<Transaction, 'id' | 'createdAt'> | null {
  if (!Number.isFinite(oldBalance) || !Number.isFinite(newBalance)) return null;
  const diff = Math.round((newBalance - oldBalance) * 100) / 100;
  if (diff === 0) return null;

  if (diff > 0) {
    return {
      date,
      type: 'income',
      amount: diff,
      fee: 0,
      accountId,
      category: BALANCE_ADJUSTMENT_CATEGORY,
      note: `修改金額 +${diff}`,
    };
  }

  const absDiff = Math.abs(diff);
  return {
    date,
    type: 'expense',
    amount: absDiff,
    fee: 0,
    accountId,
    category: BALANCE_ADJUSTMENT_CATEGORY,
    note: `修改金額 -${absDiff}`,
  };
}

/**
 * Computes total net worth and monthly cashflow totals (including transfer fees and balance adjustments).
 */
export function computeFinanceSummary(
  accounts: Account[],
  transactions: Transaction[],
  monthPrefix: string // e.g. '2026-11'
) {
  const netWorth = accounts.reduce((sum, acc) => sum + acc.balance, 0);

  let monthlyIncome = 0;
  let monthlyExpense = 0;

  for (const tx of transactions) {
    if (!tx.date.startsWith(monthPrefix)) continue;
    if (tx.type === 'income') {
      monthlyIncome += tx.amount;
    } else if (tx.type === 'expense') {
      monthlyExpense += tx.amount;
    } else if (tx.type === 'transfer' && tx.fee && tx.fee > 0) {
      monthlyExpense += tx.fee;
    }
  }

  return {
    netWorth,
    monthlyIncome,
    monthlyExpense,
    monthlyNet: monthlyIncome - monthlyExpense,
  };
}

/**
 * Aggregates expense-only transactions for the selected YYYY-MM month by category.
 * Automatically excludes 'income' and 'transfer' transactions.
 */
export function computeExpenseBreakdown(
  transactions: Transaction[],
  monthPrefix: string
): {
  slices: ExpenseCategorySlice[];
  totalExpense: number;
} {
  const categoryTotals = new Map<string, { amount: number; count: number }>();
  let totalExpense = 0;

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    if (!tx.date.startsWith(monthPrefix)) continue;
    if (!Number.isFinite(tx.amount) || tx.amount <= 0) continue;

    const category = (tx.category || '').trim() || '其他';
    const existing = categoryTotals.get(category) ?? { amount: 0, count: 0 };
    existing.amount += tx.amount;
    existing.count += 1;
    categoryTotals.set(category, existing);
    totalExpense += tx.amount;
  }

  const sorted = Array.from(categoryTotals.entries()).sort(
    (a, b) => b[1].amount - a[1].amount
  );

  const slices: ExpenseCategorySlice[] = sorted.map(([category, info], index) => ({
    category,
    amount: info.amount,
    count: info.count,
    percentage: totalExpense > 0 ? (info.amount / totalExpense) * 100 : 0,
    color: EXPENSE_CHART_COLORS[index % EXPENSE_CHART_COLORS.length],
  }));

  return { slices, totalExpense };
}

/**
 * Generates descending YYYY-MM list from maxMonth down to minMonth ('2025-06').
 */
export function buildAvailableMonths(
  maxMonth: string,
  minMonth = MIN_FINANCE_MONTH
): string[] {
  const clampedMax = maxMonth < minMonth ? minMonth : maxMonth;
  const [minY, minM] = minMonth.split('-').map(Number);
  const [maxY, maxM] = clampedMax.split('-').map(Number);

  const months: string[] = [];
  let y = maxY;
  let m = maxM;

  while (y > minY || (y === minY && m >= minM)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return months;
}

export function clampFinanceMonth(
  month: string,
  maxMonth: string,
  minMonth = MIN_FINANCE_MONTH
): string {
  if (!/^\d{4}-\d{2}$/.test(month)) return maxMonth < minMonth ? minMonth : maxMonth;
  if (month < minMonth) return minMonth;
  if (month > maxMonth) return maxMonth;
  return month;
}

export function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  if (!y || !m) return ym;
  return `${y} 年 ${m} 月`;
}

/**
 * Calculates stock holdings using moving weighted average cost.
 * Buy adds (shares * price + fee) to total cost; Sell reduces shares at current avgCost
 * and books realized P&L = (sellPrice * sellShares - fee - tax) - (avgCost * sellShares).
 */
export function computeStockPortfolio(
  trades: StockTrade[],
  currentPrices: Record<string, number>
): {
  holdings: StockHolding[];
  totalInvested: number;
  totalMarketValue: number;
  totalUnrealizedPnL: number;
  totalRealizedPnL: number;
} {
  const sorted = trades.slice().sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.createdAt.localeCompare(b.createdAt);
  });

  const ledger = new Map<
    string,
    {
      symbol: string;
      name: string;
      shares: number;
      totalCost: number;
      realizedPnL: number;
      lastPrice: number;
    }
  >();

  for (const trade of sorted) {
    const key = trade.symbol.trim().toUpperCase();
    const existing = ledger.get(key) ?? {
      symbol: key,
      name: trade.name,
      shares: 0,
      totalCost: 0,
      realizedPnL: 0,
      lastPrice: trade.price,
    };

    existing.name = trade.name || existing.name;
    existing.lastPrice = trade.price;

    if (trade.side === 'buy') {
      const buyCost = trade.shares * trade.price + trade.fee + trade.tax;
      existing.shares += trade.shares;
      existing.totalCost += buyCost;
    } else {
      const sellShares = Math.min(trade.shares, existing.shares);
      const avgCost = existing.shares > 0 ? existing.totalCost / existing.shares : 0;
      const costBasisSold = avgCost * sellShares;
      const netProceeds = trade.shares * trade.price - trade.fee - trade.tax;
      existing.realizedPnL += netProceeds - costBasisSold;
      existing.shares = Math.max(0, existing.shares - sellShares);
      existing.totalCost = Math.max(0, existing.totalCost - costBasisSold);
    }

    ledger.set(key, existing);
  }

  const holdings: StockHolding[] = [];
  let totalInvested = 0;
  let totalMarketValue = 0;
  let totalUnrealizedPnL = 0;
  let totalRealizedPnL = 0;

  for (const pos of ledger.values()) {
    totalRealizedPnL += pos.realizedPnL;
    if (pos.shares <= 0) continue;

    const avgCost = pos.totalCost / pos.shares;
    const currentPrice = currentPrices[pos.symbol] ?? pos.lastPrice;
    const marketValue = pos.shares * currentPrice;
    const unrealizedPnL = marketValue - pos.totalCost;
    const unrealizedReturnPct = pos.totalCost > 0 ? (unrealizedPnL / pos.totalCost) * 100 : 0;

    holdings.push({
      symbol: pos.symbol,
      name: pos.name,
      shares: pos.shares,
      avgCost,
      totalInvested: pos.totalCost,
      realizedPnL: pos.realizedPnL,
      currentPrice,
      marketValue,
      unrealizedPnL,
      unrealizedReturnPct,
    });

    totalInvested += pos.totalCost;
    totalMarketValue += marketValue;
    totalUnrealizedPnL += unrealizedPnL;
  }

  holdings.sort((a, b) => b.marketValue - a.marketValue);

  return {
    holdings,
    totalInvested,
    totalMarketValue,
    totalUnrealizedPnL,
    totalRealizedPnL,
  };
}

/**
 * Formats TWD currency cleanly without decimals unless fractional.
 */
export function formatCurrency(value: number, showSign = false): string {
  const rounded = Math.round(value);
  const absFormatted = Math.abs(rounded).toLocaleString('zh-TW');
  if (rounded < 0) return `-$${absFormatted}`;
  if (showSign && rounded > 0) return `+$${absFormatted}`;
  return `$${absFormatted}`;
}
