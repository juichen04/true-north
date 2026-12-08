import type {
  Account,
  StockHolding,
  StockTrade,
  Transaction,
} from '../types/lifeos';

export const MIN_FINANCE_MONTH = '2025-06';
export const BALANCE_ADJUSTMENT_CATEGORY = '餘額校正';
export const INITIAL_BALANCE_CATEGORY = '初始餘額';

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
  const addDelta = (accountId: string | null | undefined, delta: number) => {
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

export function isDeletedAccountTransaction(
  tx: Pick<Transaction, 'type' | 'accountId' | 'toAccountId'>
): boolean {
  return tx.accountId == null || (tx.type === 'transfer' && !tx.toAccountId);
}

/**
 * Local mode: deletes an account with either 'purge' (removes related txs & reverses
 * impacts on counterparty accounts) or 'keep' (preserves txs with accountName/toAccountName
 * snapshots and sets accountId/toAccountId to null without altering other balances).
 */
export function deleteAccountWithModeLocal(
  accounts: Account[],
  transactions: Transaction[],
  accountId: string,
  mode: 'purge' | 'keep'
): { accounts: Account[]; transactions: Transaction[] } {
  const target = accounts.find((a) => a.id === accountId);
  if (!target) {
    return { accounts, transactions };
  }

  const remainingAccounts = accounts.filter((a) => a.id !== accountId);

  if (mode === 'purge') {
    const relatedTxs = transactions.filter(
      (tx) => tx.accountId === accountId || tx.toAccountId === accountId
    );
    return {
      accounts: applyTransactionsBatchToAccounts(remainingAccounts, relatedTxs, -1),
      transactions: transactions.filter(
        (tx) => tx.accountId !== accountId && tx.toAccountId !== accountId
      ),
    };
  }

  return {
    accounts: remainingAccounts,
    transactions: transactions.map((tx) => {
      const matchesSource = tx.accountId === accountId;
      const matchesDest = tx.toAccountId === accountId;
      if (!matchesSource && !matchesDest) return tx;

      return {
        ...tx,
        ...(matchesSource ? { accountId: null, accountName: target.name } : {}),
        ...(matchesDest ? { toAccountId: null, toAccountName: target.name } : {}),
      };
    }),
  };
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
 * Builds an opening balance transaction when creating a new account so that
 * database triggers compute the initial balance without direct balance writes.
 * Returns null when initialBalance is 0 or non-finite.
 */
export function createInitialBalancePayload(
  accountId: string,
  initialBalance: number,
  date: string
): Omit<Transaction, 'id' | 'createdAt'> | null {
  if (!Number.isFinite(initialBalance)) return null;
  const rounded = Math.round(initialBalance * 100) / 100;
  if (rounded === 0) return null;

  if (rounded > 0) {
    return {
      date,
      type: 'income',
      amount: rounded,
      fee: 0,
      accountId,
      category: INITIAL_BALANCE_CATEGORY,
      note: '開戶初始餘額',
    };
  }

  return {
    date,
    type: 'expense',
    amount: Math.abs(rounded),
    fee: 0,
    accountId,
    category: INITIAL_BALANCE_CATEGORY,
    note: '開戶初始餘額（負債）',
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

export interface TaiwanStockCostInput {
  side: StockTrade['side'];
  shares: number;
  price: number;
  feeDiscount?: number; // e.g. 0.6 for 6折
  minFee?: number; // e.g. 20 (整股) or 1 (零股)
  isEtf?: boolean; // ETF sell tax 0.1% vs ordinary stock 0.3%
}

/**
 * Calculates Taiwan stock brokerage fee and securities transaction tax.
 * Brokerage base rate is 0.1425% with discount (default 0.6 = 6折) and min fee (default 20 or 1 for odd lots).
 * Sell tax is 0.3% for ordinary stocks and 0.1% for ETFs. Dividends have 0 fee/tax by default.
 */
export function calculateTaiwanStockCosts({
  side,
  shares,
  price,
  feeDiscount = 0.6,
  minFee = 20,
  isEtf = false,
}: TaiwanStockCostInput): { fee: number; tax: number } {
  if (
    side === 'dividend' ||
    !Number.isFinite(shares) ||
    !Number.isFinite(price) ||
    shares <= 0 ||
    price <= 0
  ) {
    return { fee: 0, tax: 0 };
  }

  const safeDiscount =
    Number.isFinite(feeDiscount) && feeDiscount > 0 && feeDiscount <= 1
      ? feeDiscount
      : 0.6;
  const safeMinFee = Number.isFinite(minFee) && minFee >= 0 ? minFee : 20;
  const gross = shares * price;
  const rawFee = Math.floor(gross * 0.001425 * safeDiscount);
  const fee = Math.max(safeMinFee, rawFee);
  const taxRate = isEtf ? 0.001 : 0.003;
  const tax = side === 'sell' ? Math.floor(gross * taxRate) : 0;
  return { fee, tax };
}

export interface StockChronologyValidation {
  valid: boolean;
  symbol?: string;
  date?: string;
  shortfall?: number;
  message?: string;
}

/**
 * Simulates trades in chronological order to verify that no stock's held shares
 * become negative at any date (used to guard edits, deletes, and new sells).
 */
export function validateStockTradesChronology(
  trades: StockTrade[],
  targetSymbols?: string[]
): StockChronologyValidation {
  const targetSet =
    targetSymbols && targetSymbols.length > 0
      ? new Set(targetSymbols.map((s) => s.trim().toUpperCase()).filter(Boolean))
      : null;

  const sorted = trades
    .filter((t) => !targetSet || targetSet.has(t.symbol.trim().toUpperCase()))
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.createdAt.localeCompare(b.createdAt);
    });

  const sharesMap = new Map<string, number>();
  for (const t of sorted) {
    const sym = t.symbol.trim().toUpperCase();
    const cur = sharesMap.get(sym) ?? 0;
    if (t.side === 'buy') {
      sharesMap.set(sym, cur + t.shares);
    } else if (t.side === 'sell') {
      const next = cur - t.shares;
      if (next < -1e-9) {
        const shortfall = Math.round(Math.abs(next) * 1000) / 1000;
        return {
          valid: false,
          symbol: sym,
          date: t.date,
          shortfall,
          message: `操作會導致 ${sym} 在 ${t.date} 庫存為負（不足 ${shortfall.toLocaleString('zh-TW')} 股），已阻止此操作。`,
        };
      }
      sharesMap.set(sym, Math.max(0, next));
    }
  }

  return { valid: true };
}

/**
 * Builds a cashflow Transaction payload for a stock trade linked to a funding account.
 * Buy deducts (shares * price + fee + tax) as an expense;
 * Sell / Dividend credits (shares * price - fee - tax) as an income.
 */
export function createLinkedStockTransactionPayload(
  trade: Pick<
    StockTrade,
    'symbol' | 'name' | 'date' | 'side' | 'shares' | 'price' | 'fee' | 'tax'
  > & { id?: string },
  accountId: string
): Omit<Transaction, 'id' | 'createdAt'> | null {
  if (!accountId) return null;
  const gross = trade.shares * trade.price;
  const fee = trade.fee ?? 0;
  const tax = trade.tax ?? 0;
  const sym = trade.symbol.trim().toUpperCase();
  const label = trade.name?.trim() ? `${sym} ${trade.name.trim()}` : sym;
  const stockTradeField = trade.id ? { stockTradeId: trade.id } : {};

  if (trade.side === 'buy') {
    const amount = Math.round((gross + fee + tax) * 100) / 100;
    if (amount <= 0) return null;
    return {
      date: trade.date,
      type: 'expense',
      amount,
      fee: 0,
      accountId,
      ...stockTradeField,
      category: '投資交易',
      note: `${label} 買入 ${trade.shares} 股 @ ${trade.price}（含手續費 ${fee}）`,
    };
  }

  if (trade.side === 'sell') {
    const amount = Math.round((gross - fee - tax) * 100) / 100;
    if (amount <= 0) return null;
    return {
      date: trade.date,
      type: 'income',
      amount,
      fee: 0,
      accountId,
      ...stockTradeField,
      category: '投資交易',
      note: `${label} 賣出 ${trade.shares} 股 @ ${trade.price}（扣手續費 ${fee}、稅 ${tax}）`,
    };
  }

  const amount = Math.round((gross - fee - tax) * 100) / 100;
  if (amount <= 0) return null;
  return {
    date: trade.date,
    type: 'income',
    amount,
    fee: 0,
    accountId,
    ...stockTradeField,
    category: '股息配息',
    note: `${label} 現金股利（${trade.shares} 股 × ${trade.price}）`,
  };
}

export interface StockLinkedLocalState {
  accounts: Account[];
  transactions: Transaction[];
  stockTrades: StockTrade[];
}

/**
 * Local mode: adds a saved stock trade and optional linked funding transaction.
 */
export function addStockTradeWithLinkedLocal(
  state: StockLinkedLocalState,
  savedTrade: StockTrade,
  savedLinkedTx: Transaction | null
): StockLinkedLocalState {
  return {
    accounts: savedLinkedTx
      ? applyTransactionToAccounts(state.accounts, savedLinkedTx, 1)
      : state.accounts,
    transactions: savedLinkedTx
      ? [savedLinkedTx, ...state.transactions]
      : state.transactions,
    stockTrades: [savedTrade, ...state.stockTrades],
  };
}

/**
 * Local mode: updates a stock trade and synchronizes its linked transaction
 * (update existing / delete when unlinked / create when newly linked).
 */
export function updateStockTradeWithLinkedLocal(
  state: StockLinkedLocalState,
  updatedTrade: StockTrade,
  linkedAccountId?: string,
  newLinkedTx?: Transaction | null
): StockLinkedLocalState {
  const existingLinkedTx = state.transactions.find(
    (t) => t.stockTradeId === updatedTrade.id
  );
  const nextStockTrades = state.stockTrades.map((t) =>
    t.id === updatedTrade.id ? updatedTrade : t
  );

  // Case 1: Existing linked transaction + still linked => update in place (no duplicate)
  if (existingLinkedTx && linkedAccountId) {
    const nextPayload = createLinkedStockTransactionPayload(
      updatedTrade,
      linkedAccountId
    );
    if (!nextPayload) {
      return {
        accounts: applyTransactionToAccounts(state.accounts, existingLinkedTx, -1),
        transactions: state.transactions.filter((t) => t.id !== existingLinkedTx.id),
        stockTrades: nextStockTrades,
      };
    }
    const updatedTx: Transaction = {
      ...nextPayload,
      id: existingLinkedTx.id,
      stockTradeId: updatedTrade.id,
      createdAt: existingLinkedTx.createdAt,
    };
    const afterUndo = applyTransactionToAccounts(state.accounts, existingLinkedTx, -1);
    const afterApply = applyTransactionToAccounts(afterUndo, updatedTx, 1);
    return {
      accounts: afterApply,
      transactions: state.transactions.map((t) =>
        t.id === existingLinkedTx.id ? updatedTx : t
      ),
      stockTrades: nextStockTrades,
    };
  }

  // Case 2: Existing linked transaction + unlinked => delete linked transaction & reverse balance
  if (existingLinkedTx && !linkedAccountId) {
    return {
      accounts: applyTransactionToAccounts(state.accounts, existingLinkedTx, -1),
      transactions: state.transactions.filter((t) => t.id !== existingLinkedTx.id),
      stockTrades: nextStockTrades,
    };
  }

  // Case 3: No existing linked transaction + newly linked => add linked transaction
  if (!existingLinkedTx && linkedAccountId && newLinkedTx) {
    return {
      accounts: applyTransactionToAccounts(state.accounts, newLinkedTx, 1),
      transactions: [newLinkedTx, ...state.transactions],
      stockTrades: nextStockTrades,
    };
  }

  // Case 4: Unlinked before & after
  return {
    accounts: state.accounts,
    transactions: state.transactions,
    stockTrades: nextStockTrades,
  };
}

/**
 * Local mode: deletes a stock trade and cascade-deletes its linked transaction(s)
 * while reversing their impact on account balances.
 */
export function deleteStockTradeWithLinkedLocal(
  state: StockLinkedLocalState,
  stockTradeId: string
): StockLinkedLocalState {
  const linkedTxs = state.transactions.filter(
    (t) => t.stockTradeId === stockTradeId
  );
  return {
    accounts:
      linkedTxs.length > 0
        ? applyTransactionsBatchToAccounts(state.accounts, linkedTxs, -1)
        : state.accounts,
    transactions: state.transactions.filter((t) => t.stockTradeId !== stockTradeId),
    stockTrades: state.stockTrades.filter((t) => t.id !== stockTradeId),
  };
}

/**
 * Calculates stock holdings using moving weighted average cost.
 * - Buy adds (shares * price + fee) to total cost.
 * - Sell reduces shares at current avgCost, caps proceeds to actual held shares if oversold,
 *   and books realized P&L = (sellPrice * actualSoldShares - fee - tax) - (avgCost * actualSoldShares).
 * - Dividend adds (shares * price - fee - tax) to realized P&L & total return without altering cost basis or shares.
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
  totalReturn: number;
  warnings: string[];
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

  const warningSet = new Set<string>();

  for (const trade of sorted) {
    const key = trade.symbol.trim().toUpperCase();
    const existing = ledger.get(key) ?? {
      symbol: key,
      name: trade.name,
      shares: 0,
      totalCost: 0,
      realizedPnL: 0,
      lastPrice: trade.side === 'dividend' ? 0 : trade.price,
    };

    existing.name = trade.name || existing.name;

    if (trade.side === 'buy') {
      existing.lastPrice = trade.price;
      const buyCost = trade.shares * trade.price + trade.fee + trade.tax;
      existing.shares += trade.shares;
      existing.totalCost += buyCost;
    } else if (trade.side === 'sell') {
      existing.lastPrice = trade.price;
      if (trade.shares > existing.shares) {
        warningSet.add(`資料異常：${key} 賣出超過庫存`);
      }
      const sellShares = Math.min(trade.shares, existing.shares);
      const avgCost = existing.shares > 0 ? existing.totalCost / existing.shares : 0;
      const costBasisSold = avgCost * sellShares;
      const netProceeds =
        sellShares > 0 ? sellShares * trade.price - trade.fee - trade.tax : 0;
      existing.realizedPnL += netProceeds - costBasisSold;
      existing.shares = Math.max(0, existing.shares - sellShares);
      existing.totalCost = Math.max(0, existing.totalCost - costBasisSold);
    } else if (trade.side === 'dividend') {
      const netDividend = trade.shares * trade.price - trade.fee - trade.tax;
      existing.realizedPnL += netDividend;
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
    totalReturn: totalUnrealizedPnL + totalRealizedPnL,
    warnings: Array.from(warningSet),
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
