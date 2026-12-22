import type {
  Account,
  CategoryKind,
  FinanceCategory,
  StockHolding,
  StockMarket,
  StockSession,
  StockSide,
  StockTrade,
  Transaction,
} from '../types/lifeos';

export const PRESET_CURRENCIES = ['TWD', 'USD', 'JPY', 'HKD', 'CNY', 'EUR'] as const;
export const DEFAULT_CURRENCY = 'TWD';

export const STOCK_MARKET_OPTIONS: ReadonlyArray<{
  value: StockMarket;
  label: string;
  defaultCurrency: string;
  defaultSettleDays: 1 | 2;
}> = [
  { value: 'TW', label: 'TW 台股', defaultCurrency: 'TWD', defaultSettleDays: 2 },
  { value: 'US', label: 'US 美股', defaultCurrency: 'USD', defaultSettleDays: 1 },
  { value: 'JP', label: 'JP 日股', defaultCurrency: 'JPY', defaultSettleDays: 2 },
  { value: 'OTHER', label: 'OTHER 其他', defaultCurrency: 'TWD', defaultSettleDays: 2 },
];

export function normalizeCurrencyCode(raw?: string | null): string {
  const cleaned = (raw ?? '').trim().toUpperCase();
  return cleaned || DEFAULT_CURRENCY;
}

export function isValidCurrencyCode(raw?: string | null): boolean {
  return /^[A-Z]{3}$/.test((raw ?? '').trim().toUpperCase());
}

export function normalizeStockMarket(raw?: string | null): StockMarket {
  const upper = (raw ?? '').trim().toUpperCase();
  if (upper === 'US' || upper === 'JP' || upper === 'OTHER') return upper;
  return 'TW';
}

export function normalizeStockSession(raw?: string | null): StockSession {
  return (raw ?? '').trim().toLowerCase() === 'night' ? 'night' : 'regular';
}

export function normalizeTradeTime(raw?: string | null): string | undefined {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return undefined;
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return undefined;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  const ss = match[3] !== undefined ? Number(match[3]) : undefined;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return undefined;
  if (ss !== undefined && (ss < 0 || ss > 59)) return undefined;
  const hStr = String(hh).padStart(2, '0');
  const mStr = String(mm).padStart(2, '0');
  if (ss !== undefined) {
    return `${hStr}:${mStr}:${String(ss).padStart(2, '0')}`;
  }
  return `${hStr}:${mStr}`;
}

export function getMarketDefaults(market: StockMarket): {
  currency: string;
  settleDays: 1 | 2;
} {
  const found = STOCK_MARKET_OPTIONS.find((m) => m.value === market);
  return {
    currency: found?.defaultCurrency ?? DEFAULT_CURRENCY,
    settleDays: found?.defaultSettleDays ?? 2,
  };
}

export function roundMoney2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function compareStockTradesChronologically(
  a: Pick<StockTrade, 'date' | 'session' | 'tradeTime' | 'createdAt'>,
  b: Pick<StockTrade, 'date' | 'session' | 'tradeTime' | 'createdAt'>
): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date);
  const sessA = normalizeStockSession(a.session) === 'night' ? 1 : 0;
  const sessB = normalizeStockSession(b.session) === 'night' ? 1 : 0;
  if (sessA !== sessB) return sessA - sessB;

  const timeA = normalizeTradeTime(a.tradeTime);
  const timeB = normalizeTradeTime(b.tradeTime);
  if (timeA && timeB) {
    const paddedA = timeA.length === 5 ? `${timeA}:00` : timeA;
    const paddedB = timeB.length === 5 ? `${timeB}:00` : timeB;
    if (paddedA !== paddedB) return paddedA.localeCompare(paddedB);
  } else if (timeA && !timeB) {
    return -1;
  } else if (!timeA && timeB) {
    return 1;
  }

  return (a.createdAt || '').localeCompare(b.createdAt || '');
}

export function validateStockShares(
  rawShares: string | number,
  market: StockMarket = 'TW'
): { valid: true; shares: number } | { valid: false; message: string } {
  const text = typeof rawShares === 'number' ? String(rawShares) : rawShares.trim();
  const num = Number(text);
  if (!text || !Number.isFinite(num) || num <= 0) {
    return { valid: false, message: '股數必須大於 0' };
  }
  if (market === 'TW' && !Number.isInteger(num)) {
    return { valid: false, message: '台股股數必須為整數（支援零股 1～999 股）' };
  }
  return { valid: true, shares: num };
}

export function isJpNonLotWarning(market: StockMarket, shares: number): boolean {
  if (market !== 'JP') return false;
  if (!Number.isFinite(shares) || shares <= 0) return false;
  const remainder = Math.abs(shares % 100);
  return remainder > 1e-9 && Math.abs(100 - remainder) > 1e-9;
}

export function buildStockPriceKey(symbol: string, currency?: string): string {
  const sym = symbol.trim().toUpperCase();
  const cur = normalizeCurrencyCode(currency);
  return cur === DEFAULT_CURRENCY ? sym : `${sym}:${cur}`;
}

export function getCurrencyLabelOrder(currencies: string[]): string[] {
  const unique = Array.from(new Set(currencies.map(normalizeCurrencyCode)));
  const rank = (code: string) => {
    const idx = (PRESET_CURRENCIES as readonly string[]).indexOf(code);
    return idx >= 0 ? idx : PRESET_CURRENCIES.length;
  };
  return unique.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export const MIN_FINANCE_MONTH = '2025-06';
export const BALANCE_ADJUSTMENT_CATEGORY = '餘額校正';
export const INITIAL_BALANCE_CATEGORY = '初始餘額';
export const STOCK_TRADE_CATEGORY = '投資交易';

export const RESERVED_CATEGORIES = [
  INITIAL_BALANCE_CATEGORY,
  BALANCE_ADJUSTMENT_CATEGORY,
  STOCK_TRADE_CATEGORY,
] as const;

export const ADD_CATEGORY_OPTION_VALUE = '__ADD_CATEGORY__';

export const DEFAULT_EXPENSE_CATEGORY_NAMES = [
  '吃',
  '喝',
  '交通',
  '購物',
  '居住',
  '娛樂',
  '投資手續費',
  '軟體訂閱',
  '醫療健康',
  '其他',
] as const;

export const DEFAULT_INCOME_CATEGORY_NAMES = [
  '薪資收入',
  '獎金紅利',
  '股息配息',
  '接案收入',
  '退款回饋',
  '其他收入',
] as const;

export const PROTECTED_FALLBACK_EXPENSE = '其他';
export const PROTECTED_FALLBACK_INCOME = '其他收入';

export const EXPENSE_CHART_COLORS = [
  '#2563EB', // Royal Blue
  '#E11D48', // Crimson Rose
  '#10B981', // Emerald Green
  '#F59E0B', // Golden Amber
  '#7C3AED', // Deep Violet
  '#06B6D4', // Bright Cyan
  '#EA580C', // Vivid Orange
  '#65A30D', // Lime Olive
  '#DB2777', // Magenta Pink
  '#0F766E', // Deep Teal
  '#854D0E', // Warm Brown
  '#4F46E5', // Indigo
  '#DC2626', // Pure Red
  '#0284C7', // Sky Blue
  '#A21CAF', // Fuchsia Purple
  '#334155', // Charcoal Slate
];

const DEFAULT_CATEGORY_COLOR_MAP: Record<string, string> = {
  // Default expense categories (distinct hues)
  吃: EXPENSE_CHART_COLORS[1],
  喝: EXPENSE_CHART_COLORS[5],
  交通: EXPENSE_CHART_COLORS[0],
  購物: EXPENSE_CHART_COLORS[3],
  居住: EXPENSE_CHART_COLORS[4],
  娛樂: EXPENSE_CHART_COLORS[2],
  投資手續費: EXPENSE_CHART_COLORS[6],
  軟體訂閱: EXPENSE_CHART_COLORS[11],
  醫療健康: EXPENSE_CHART_COLORS[7],
  其他: EXPENSE_CHART_COLORS[15],
  // Default income categories (distinct hues)
  薪資收入: EXPENSE_CHART_COLORS[0],
  獎金紅利: EXPENSE_CHART_COLORS[3],
  股息配息: EXPENSE_CHART_COLORS[2],
  接案收入: EXPENSE_CHART_COLORS[4],
  退款回饋: EXPENSE_CHART_COLORS[6],
  其他收入: EXPENSE_CHART_COLORS[5],
  // Investment transaction category
  投資交易: EXPENSE_CHART_COLORS[8],
};

export interface ExpenseCategorySlice {
  category: string;
  amount: number;
  percentage: number;
  count: number;
  color: string;
}

export type CategoryChartSlice = ExpenseCategorySlice;

export function getCategoryChartColor(categoryName: string): string {
  const normalized = (categoryName || '').trim() || PROTECTED_FALLBACK_EXPENSE;
  const preset = DEFAULT_CATEGORY_COLOR_MAP[normalized];
  if (preset) return preset;

  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = (hash >>> 0) % EXPENSE_CHART_COLORS.length;
  return EXPENSE_CHART_COLORS[index];
}

export function getFallbackCategoryName(kind: CategoryKind): string {
  return kind === 'income' ? PROTECTED_FALLBACK_INCOME : PROTECTED_FALLBACK_EXPENSE;
}

export function isReservedCategory(name: string): boolean {
  const trimmed = name.trim();
  return (RESERVED_CATEGORIES as readonly string[]).includes(trimmed);
}

export function isProtectedFallbackCategory(kind: CategoryKind, name: string): boolean {
  const trimmed = name.trim();
  return trimmed === getFallbackCategoryName(kind);
}

export function createDefaultCategories(
  makeId: (kind: CategoryKind, index: number) => string = (kind, idx) =>
    `cat-${kind}-${idx + 1}`,
  nowIso = new Date().toISOString()
): FinanceCategory[] {
  const expenseItems: FinanceCategory[] = DEFAULT_EXPENSE_CATEGORY_NAMES.map(
    (name, idx) => ({
      id: makeId('expense', idx),
      kind: 'expense',
      name,
      sortOrder: idx,
      createdAt: nowIso,
    })
  );
  const incomeItems: FinanceCategory[] = DEFAULT_INCOME_CATEGORY_NAMES.map(
    (name, idx) => ({
      id: makeId('income', idx),
      kind: 'income',
      name,
      sortOrder: idx,
      createdAt: nowIso,
    })
  );
  return [...expenseItems, ...incomeItems];
}

export function ensureDefaultCategories(
  categories: FinanceCategory[] | undefined | null,
  makeId?: (kind: CategoryKind, index: number) => string,
  nowIso?: string
): FinanceCategory[] {
  if (Array.isArray(categories) && categories.length > 0) {
    return categories;
  }
  return createDefaultCategories(makeId, nowIso);
}

export function getSortedCategoriesByKind(
  categories: FinanceCategory[],
  kind: CategoryKind
): FinanceCategory[] {
  return categories
    .filter((c) => c.kind === kind)
    .slice()
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.createdAt.localeCompare(b.createdAt);
    });
}

export function validateCategoryName(
  kind: CategoryKind,
  rawName: string,
  existingCategories: FinanceCategory[],
  excludeId?: string
): { valid: boolean; name?: string; message?: string } {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return { valid: false, message: '分類名稱不可為空白' };
  }
  if (trimmed.length > 12) {
    return { valid: false, message: '分類名稱不可超過 12 個字元' };
  }
  if (isReservedCategory(trimmed)) {
    return {
      valid: false,
      message: `「${trimmed}」為系統保留分類，不可新增或使用`,
    };
  }
  const duplicated = existingCategories.some(
    (cat) => cat.kind === kind && cat.id !== excludeId && cat.name === trimmed
  );
  if (duplicated) {
    return {
      valid: false,
      message: `${kind === 'expense' ? '支出' : '收入'}分類中已存在「${trimmed}」`,
    };
  }
  return { valid: true, name: trimmed };
}

/**
 * Validates a candidate category name against a list of existing category names
 * for the specified kind, reusing validateCategoryName for consistent messages.
 */
export function validateCategoryNameForList(
  kind: CategoryKind,
  rawName: string,
  existingNames: string[]
): { valid: boolean; name?: string; message?: string } {
  const asCategories: FinanceCategory[] = existingNames.map((name, idx) => ({
    id: `${kind}-${idx}`,
    kind,
    name,
    sortOrder: idx,
    createdAt: '',
  }));
  return validateCategoryName(kind, rawName, asCategories);
}

/**
 * Returns dropdown category options keeping any orphaned/deleted current value visible.
 */
export function buildCategoryDropdownOptions(
  baseList: string[],
  currentValue?: string
): string[] {
  if (currentValue && !baseList.includes(currentValue)) {
    return [currentValue, ...baseList];
  }
  return baseList;
}

export function addCategoryLocal(
  categories: FinanceCategory[],
  kind: CategoryKind,
  rawName: string,
  id: string,
  createdAt = new Date().toISOString()
): { categories: FinanceCategory[]; created: FinanceCategory } {
  const check = validateCategoryName(kind, rawName, categories);
  if (check.valid === false) {
    throw new Error(check.message ?? '分類名稱格式不正確');
  }
  const validName = check.name ?? rawName.trim();
  const sameKind = getSortedCategoriesByKind(categories, kind);
  const nextSortOrder =
    sameKind.length > 0
      ? Math.max(...sameKind.map((c) => c.sortOrder)) + 1
      : 0;
  const created: FinanceCategory = {
    id,
    kind,
    name: validName,
    sortOrder: nextSortOrder,
    createdAt,
  };
  return {
    categories: [...categories, created],
    created,
  };
}

export function renameCategoryWithTransactionsLocal(
  categories: FinanceCategory[],
  transactions: Transaction[],
  categoryId: string,
  nextRawName: string
): {
  categories: FinanceCategory[];
  transactions: Transaction[];
  oldName: string;
  newName: string;
  affectedCount: number;
} {
  const target = categories.find((c) => c.id === categoryId);
  if (!target) {
    throw new Error('找不到指定的分類');
  }
  if (isReservedCategory(target.name)) {
    throw new Error(`「${target.name}」為系統保留分類，不可改名`);
  }
  const check = validateCategoryName(
    target.kind,
    nextRawName,
    categories,
    target.id
  );
  if (check.valid === false) {
    throw new Error(check.message ?? '分類名稱格式不正確');
  }

  const oldName = target.name;
  const newName = check.name ?? nextRawName.trim();
  if (oldName === newName) {
    return {
      categories,
      transactions,
      oldName,
      newName,
      affectedCount: 0,
    };
  }

  let affectedCount = 0;
  const nextTransactions = transactions.map((tx) => {
    if (tx.type === target.kind && tx.category === oldName) {
      affectedCount += 1;
      return { ...tx, category: newName };
    }
    return tx;
  });

  const nextCategories = categories.map((c) =>
    c.id === categoryId ? { ...c, name: newName } : c
  );

  return {
    categories: nextCategories,
    transactions: nextTransactions,
    oldName,
    newName,
    affectedCount,
  };
}

export function deleteCategoryWithModeLocal(
  categories: FinanceCategory[],
  transactions: Transaction[],
  categoryId: string,
  mode: 'keep' | 'reassign' = 'keep'
): {
  categories: FinanceCategory[];
  transactions: Transaction[];
  deletedCategory: FinanceCategory;
  affectedCount: number;
} {
  const target = categories.find((c) => c.id === categoryId);
  if (!target) {
    throw new Error('找不到指定的分類');
  }
  if (isReservedCategory(target.name)) {
    throw new Error(`「${target.name}」為系統保留分類，不可刪除`);
  }
  if (isProtectedFallbackCategory(target.kind, target.name)) {
    throw new Error(`「${target.name}」為預設保留分類，不可刪除`);
  }

  const fallbackName = getFallbackCategoryName(target.kind);
  let affectedCount = 0;
  const nextTransactions =
    mode === 'reassign'
      ? transactions.map((tx) => {
          if (tx.type === target.kind && tx.category === target.name) {
            affectedCount += 1;
            return { ...tx, category: fallbackName };
          }
          return tx;
        })
      : transactions.map((tx) => {
          if (tx.type === target.kind && tx.category === target.name) {
            affectedCount += 1;
          }
          return tx;
        });

  return {
    categories: categories.filter((c) => c.id !== categoryId),
    transactions: nextTransactions,
    deletedCategory: target,
    affectedCount,
  };
}

export function reorderCategoryLocal(
  categories: FinanceCategory[],
  categoryId: string,
  direction: 'up' | 'down'
): {
  categories: FinanceCategory[];
  updatedSortOrders: Array<{ id: string; sortOrder: number }>;
} {
  const target = categories.find((c) => c.id === categoryId);
  if (!target) {
    return { categories, updatedSortOrders: [] };
  }

  const sameKind = getSortedCategoriesByKind(categories, target.kind);
  const idx = sameKind.findIndex((c) => c.id === categoryId);
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (idx < 0 || swapIdx < 0 || swapIdx >= sameKind.length) {
    return { categories, updatedSortOrders: [] };
  }

  const reordered = sameKind.slice();
  const [moved] = reordered.splice(idx, 1);
  reordered.splice(swapIdx, 0, moved);

  const normalizedMap = new Map<string, number>();
  const updatedSortOrders: Array<{ id: string; sortOrder: number }> = [];
  reordered.forEach((item, order) => {
    normalizedMap.set(item.id, order);
    updatedSortOrders.push({ id: item.id, sortOrder: order });
  });

  const nextCategories = categories.map((cat) =>
    normalizedMap.has(cat.id)
      ? { ...cat, sortOrder: normalizedMap.get(cat.id)! }
      : cat
  );

  return {
    categories: nextCategories,
    updatedSortOrders,
  };
}

/**
 * Applies (direction = 1) or reverses (direction = -1) a single transaction onto account balances.
 */
export function applyTransactionToAccounts(
  accounts: Account[],
  tx: Pick<Transaction, 'type' | 'amount' | 'toAmount' | 'fee' | 'accountId' | 'toAccountId'>,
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
    Pick<Transaction, 'type' | 'amount' | 'toAmount' | 'fee' | 'accountId' | 'toAccountId'>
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
      const destAmount =
        tx.toAmount != null && Number.isFinite(tx.toAmount) ? tx.toAmount : tx.amount;
      addDelta(tx.accountId, -sign * (tx.amount + fee));
      addDelta(tx.toAccountId, sign * destAmount);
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

export function isBalanceSystemCategory(category?: string | null): boolean {
  const trimmed = (category || '').trim();
  return (
    trimmed === INITIAL_BALANCE_CATEGORY ||
    trimmed === BALANCE_ADJUSTMENT_CATEGORY
  );
}

/**
 * Computes per-stock-trade day-trade exclusion ratios using the exact same
 * grouping and matching rules as dayTradeMath.ts computeDayTradePnL:
 * - Only considers 'buy' and 'sell' trades with valid date, symbol, positive finite shares and price.
 * - Groups by (date, normalized symbol, normalized currency).
 * - Matched shares M = min(B, S); skips groups where M <= 0.
 * - Returns Map<stockTradeId, excludedRatio> where buy trades get M / B and sell trades get M / S.
 */
export function computeDayTradeExclusions(
  stockTrades: StockTrade[]
): Map<string, number> {
  interface DaySymbolTradeBucket {
    buyShares: number;
    sellShares: number;
    buyIds: string[];
    sellIds: string[];
  }

  const buckets = new Map<string, DaySymbolTradeBucket>();

  for (const t of stockTrades) {
    if (t.side !== 'buy' && t.side !== 'sell') continue;
    if (!t.date || !t.symbol) continue;
    if (
      !Number.isFinite(t.shares) ||
      !Number.isFinite(t.price) ||
      t.shares <= 0 ||
      t.price <= 0
    ) {
      continue;
    }

    const sym = t.symbol.trim().toUpperCase();
    const cur = normalizeCurrencyCode(t.currency);
    const key = `${t.date}\u0000${sym}\u0000${cur}`;
    const bucket = buckets.get(key) ?? {
      buyShares: 0,
      sellShares: 0,
      buyIds: [],
      sellIds: [],
    };

    if (t.side === 'buy') {
      bucket.buyShares += t.shares;
      if (t.id) bucket.buyIds.push(t.id);
    } else {
      bucket.sellShares += t.shares;
      if (t.id) bucket.sellIds.push(t.id);
    }

    buckets.set(key, bucket);
  }

  const exclusions = new Map<string, number>();

  for (const b of buckets.values()) {
    const matchedShares = Math.min(b.buyShares, b.sellShares);
    if (matchedShares <= 0) continue;

    const buyRatio = matchedShares / b.buyShares;
    const sellRatio = matchedShares / b.sellShares;

    for (const id of b.buyIds) {
      exclusions.set(id, buyRatio);
    }
    for (const id of b.sellIds) {
      exclusions.set(id, sellRatio);
    }
  }

  return exclusions;
}

/**
 * Returns the effective cashflow statistics amount after subtracting any day-trade portion.
 */
export function getEffectiveTransactionAmount(
  tx: Pick<Transaction, 'amount' | 'stockTradeId'>,
  dayTradeExclusions?: ReadonlyMap<string, number>
): number {
  if (!dayTradeExclusions || !tx.stockTradeId) return tx.amount;
  const ratio = dayTradeExclusions.get(tx.stockTradeId);
  if (ratio == null || !Number.isFinite(ratio) || ratio <= 0) return tx.amount;
  const clamped = Math.min(1, ratio);
  if (clamped >= 1) return 0;
  const effective = roundMoney2(tx.amount * (1 - clamped));
  return effective <= 1e-9 ? 0 : effective;
}

/**
 * Returns the excluded day-trade portion of a transaction's amount (0 if not excluded).
 */
export function getDayTradeExcludedAmount(
  tx: Pick<Transaction, 'amount' | 'stockTradeId'>,
  dayTradeExclusions?: ReadonlyMap<string, number>
): number {
  if (!dayTradeExclusions || !tx.stockTradeId) return 0;
  const ratio = dayTradeExclusions.get(tx.stockTradeId);
  if (ratio == null || !Number.isFinite(ratio) || ratio <= 0) return 0;
  const effective = getEffectiveTransactionAmount(tx, dayTradeExclusions);
  return Math.max(0, roundMoney2(tx.amount - effective));
}

/**
 * Computes total net worth (sum of account balances, never credit limits) and monthly cashflow totals
 * (including transfer fees, excluding opening balance, balance adjustment, and day-trade portions).
 */
export function computeFinanceSummary(
  accounts: Account[],
  transactions: Transaction[],
  monthPrefix: string, // e.g. '2026-11'
  dayTradeExclusions?: ReadonlyMap<string, number>
) {
  const netWorth = accounts.reduce((sum, acc) => sum + acc.balance, 0);

  let monthlyIncome = 0;
  let monthlyExpense = 0;

  for (const tx of transactions) {
    if (!tx.date.startsWith(monthPrefix)) continue;
    if (isBalanceSystemCategory(tx.category)) continue;
    if (tx.type === 'income') {
      const effectiveAmount = getEffectiveTransactionAmount(tx, dayTradeExclusions);
      if (effectiveAmount > 0) monthlyIncome += effectiveAmount;
    } else if (tx.type === 'expense') {
      const effectiveAmount = getEffectiveTransactionAmount(tx, dayTradeExclusions);
      if (effectiveAmount > 0) monthlyExpense += effectiveAmount;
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

export interface CurrencyFinanceSummary {
  currency: string;
  netWorth: number;
  monthlyIncome: number;
  monthlyExpense: number;
  monthlyNet: number;
}

export function resolveTransactionCurrency(
  tx: Pick<Transaction, 'accountId'>,
  accountCurrencyMap: Map<string, string>
): string {
  if (!tx.accountId) return DEFAULT_CURRENCY;
  return normalizeCurrencyCode(accountCurrencyMap.get(tx.accountId));
}

/**
 * Computes net worth and monthly cashflow totals grouped strictly by account currency
 * without cross-currency summing (excluding opening balance, balance adjustment, and day-trade portions).
 */
export function computeFinanceSummaryByCurrency(
  accounts: Account[],
  transactions: Transaction[],
  monthPrefix: string,
  dayTradeExclusions?: ReadonlyMap<string, number>
): CurrencyFinanceSummary[] {
  const accountCurrencyMap = new Map<string, string>();
  const buckets = new Map<string, CurrencyFinanceSummary>();

  const ensureBucket = (cur: string): CurrencyFinanceSummary => {
    const code = normalizeCurrencyCode(cur);
    let bucket = buckets.get(code);
    if (!bucket) {
      bucket = {
        currency: code,
        netWorth: 0,
        monthlyIncome: 0,
        monthlyExpense: 0,
        monthlyNet: 0,
      };
      buckets.set(code, bucket);
    }
    return bucket;
  };

  for (const acc of accounts) {
    const code = normalizeCurrencyCode(acc.currency);
    accountCurrencyMap.set(acc.id, code);
    const bucket = ensureBucket(code);
    bucket.netWorth += acc.balance;
  }

  for (const tx of transactions) {
    if (!tx.date.startsWith(monthPrefix)) continue;
    if (isBalanceSystemCategory(tx.category)) continue;
    const code = resolveTransactionCurrency(tx, accountCurrencyMap);
    const bucket = ensureBucket(code);
    if (tx.type === 'income') {
      const effectiveAmount = getEffectiveTransactionAmount(tx, dayTradeExclusions);
      if (effectiveAmount > 0) bucket.monthlyIncome += effectiveAmount;
    } else if (tx.type === 'expense') {
      const effectiveAmount = getEffectiveTransactionAmount(tx, dayTradeExclusions);
      if (effectiveAmount > 0) bucket.monthlyExpense += effectiveAmount;
    } else if (tx.type === 'transfer' && tx.fee && tx.fee > 0) {
      bucket.monthlyExpense += tx.fee;
    }
  }

  if (buckets.size === 0) {
    ensureBucket(DEFAULT_CURRENCY);
  }

  const orderedCodes = getCurrencyLabelOrder(Array.from(buckets.keys()));
  return orderedCodes.map((code) => {
    const b = buckets.get(code)!;
    return {
      currency: b.currency,
      netWorth: roundMoney2(b.netWorth),
      monthlyIncome: roundMoney2(b.monthlyIncome),
      monthlyExpense: roundMoney2(b.monthlyExpense),
      monthlyNet: roundMoney2(b.monthlyIncome - b.monthlyExpense),
    };
  });
}

/**
 * Assigns distinct colors to a list of category names deterministically (independent of amounts/ranking).
 */
function buildDistinctCategoryColorMap(categories: string[]): Map<string, string> {
  const map = new Map<string, string>();
  const usedColors = new Set<string>();
  const sortedNames = categories.slice().sort((a, b) => a.localeCompare(b, 'zh-Hant'));

  for (const name of sortedNames) {
    const preferred = getCategoryChartColor(name);
    if (!usedColors.has(preferred)) {
      map.set(name, preferred);
      usedColors.add(preferred);
      continue;
    }

    const baseIdx = EXPENSE_CHART_COLORS.indexOf(preferred);
    let assigned = preferred;
    for (let step = 1; step < EXPENSE_CHART_COLORS.length; step += 1) {
      const candidate =
        EXPENSE_CHART_COLORS[(Math.max(0, baseIdx) + step) % EXPENSE_CHART_COLORS.length];
      if (!usedColors.has(candidate)) {
        assigned = candidate;
        break;
      }
    }
    map.set(name, assigned);
    usedColors.add(assigned);
  }

  return map;
}

/**
 * Aggregates expense-only or income-only transactions for the selected YYYY-MM month by category.
 * Automatically excludes 'transfer', '初始餘額', '餘額校正', and day-trade portions.
 */
export function computeCategoryBreakdown(
  transactions: Transaction[],
  monthPrefix: string,
  kind: CategoryKind,
  currencyFilter?: string,
  accountCurrencyMap?: Map<string, string>,
  dayTradeExclusions?: ReadonlyMap<string, number>
): {
  slices: CategoryChartSlice[];
  totalAmount: number;
} {
  const categoryTotals = new Map<string, { amount: number; count: number }>();
  const fallbackCategory = getFallbackCategoryName(kind);
  let totalAmount = 0;
  const targetCurrency = currencyFilter
    ? normalizeCurrencyCode(currencyFilter)
    : undefined;

  for (const tx of transactions) {
    if (tx.type !== kind) continue;
    if (!tx.date.startsWith(monthPrefix)) continue;
    if (isBalanceSystemCategory(tx.category)) continue;
    if (!Number.isFinite(tx.amount) || tx.amount <= 0) continue;
    if (targetCurrency && accountCurrencyMap) {
      if (resolveTransactionCurrency(tx, accountCurrencyMap) !== targetCurrency) {
        continue;
      }
    }

    const effectiveAmount = getEffectiveTransactionAmount(tx, dayTradeExclusions);
    if (!Number.isFinite(effectiveAmount) || effectiveAmount <= 0) continue;

    const category = (tx.category || '').trim() || fallbackCategory;
    const existing = categoryTotals.get(category) ?? { amount: 0, count: 0 };
    existing.amount += effectiveAmount;
    existing.count += 1;
    categoryTotals.set(category, existing);
    totalAmount += effectiveAmount;
  }

  const colorMap = buildDistinctCategoryColorMap(Array.from(categoryTotals.keys()));
  const sorted = Array.from(categoryTotals.entries()).sort(
    (a, b) => b[1].amount - a[1].amount
  );

  const slices: CategoryChartSlice[] = sorted.map(([category, info]) => ({
    category,
    amount: info.amount,
    count: info.count,
    percentage: totalAmount > 0 ? (info.amount / totalAmount) * 100 : 0,
    color: colorMap.get(category) ?? getCategoryChartColor(category),
  }));

  return { slices, totalAmount };
}

/**
 * Aggregates expense-only transactions for the selected YYYY-MM month by category.
 * Automatically excludes 'income', 'transfer', '初始餘額', '餘額校正', and day-trade portions.
 */
export function computeExpenseBreakdown(
  transactions: Transaction[],
  monthPrefix: string,
  currencyFilter?: string,
  accountCurrencyMap?: Map<string, string>,
  dayTradeExclusions?: ReadonlyMap<string, number>
): {
  slices: ExpenseCategorySlice[];
  totalExpense: number;
} {
  const { slices, totalAmount } = computeCategoryBreakdown(
    transactions,
    monthPrefix,
    'expense',
    currencyFilter,
    accountCurrencyMap,
    dayTradeExclusions
  );
  return { slices, totalExpense: totalAmount };
}

/**
 * Aggregates income-only transactions for the selected YYYY-MM month by category.
 * Automatically excludes 'expense', 'transfer', '初始餘額', '餘額校正', and day-trade portions.
 */
export function computeIncomeBreakdown(
  transactions: Transaction[],
  monthPrefix: string,
  currencyFilter?: string,
  accountCurrencyMap?: Map<string, string>,
  dayTradeExclusions?: ReadonlyMap<string, number>
): {
  slices: CategoryChartSlice[];
  totalIncome: number;
} {
  const { slices, totalAmount } = computeCategoryBreakdown(
    transactions,
    monthPrefix,
    'income',
    currencyFilter,
    accountCurrencyMap,
    dayTradeExclusions
  );
  return { slices, totalIncome: totalAmount };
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

export function validateStockUnitPrice(
  rawPrice: string | number,
  side: StockTrade['side']
): { valid: true; price: number } | { valid: false; message: string } {
  const text = typeof rawPrice === 'number' ? String(rawPrice) : rawPrice.trim();
  const label = side === 'dividend' ? '每股股利' : '成交單價';
  const num = Number(text);
  if (!text || !Number.isFinite(num) || num <= 0) {
    return { valid: false, message: `${label}必須大於 0` };
  }
  if (/[eE]/.test(text)) {
    if (Math.abs(Math.round(num * 10000) / 10000 - num) > 1e-12) {
      return { valid: false, message: `${label}最多允許 4 位小數` };
    }
  } else {
    const decimalMatch = text.match(/\.(\d+)/);
    if (decimalMatch && decimalMatch[1].length > 4) {
      return { valid: false, message: `${label}最多允許 4 位小數` };
    }
  }
  return { valid: true, price: num };
}

export const STOCK_FEE_TAX_FORMAT_ERROR = '格式請輸入 手續費 或 手續費+交易稅';

export function normalizeStockSettleDays(value: unknown): 1 | 2 {
  return Number(value) === 1 ? 1 : 2;
}

/**
 * Shifts a YYYY-MM-DD trade execution date forward by `settleDays` business days,
 * skipping only Saturdays and Sundays.
 */
export function computeSettlementDate(
  tradeDate: string,
  settleDays: number = 2
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tradeDate.trim());
  if (!match) return tradeDate;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return tradeDate;
  }

  let remaining = normalizeStockSettleDays(settleDays);
  while (remaining > 0) {
    dt.setUTCDate(dt.getUTCDate() + 1);
    const weekday = dt.getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      remaining -= 1;
    }
  }

  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatStockFeeTaxInput(
  fee: number,
  tax: number,
  side: StockSide = 'buy'
): string {
  const safeFee = Number.isFinite(fee) && fee > 0 ? fee : 0;
  const safeTax = Number.isFinite(tax) && tax > 0 ? tax : 0;
  if (side === 'dividend') {
    return safeFee > 0 ? String(safeFee) : '';
  }
  if (safeTax > 0) {
    return `${safeFee}+${safeTax}`;
  }
  return safeFee > 0 ? String(safeFee) : '';
}

export function parseStockFeeAndTax(
  rawInput: string | number,
  side: StockSide = 'buy'
):
  | { valid: true; fee: number; tax: number }
  | { valid: false; message: string } {
  if (side === 'dividend') {
    const parsed = parseOptionalStockFee(rawInput);
    if (!parsed.valid) return parsed;
    return { valid: true, fee: parsed.fee, tax: 0 };
  }

  const text = (typeof rawInput === 'number' ? String(rawInput) : rawInput).trim();
  if (!text) {
    return { valid: true, fee: 0, tax: 0 };
  }

  const normalized = text.replace(/＋/g, '+');
  const parts = normalized.split('+');
  if (parts.length > 2) {
    return { valid: false, message: STOCK_FEE_TAX_FORMAT_ERROR };
  }

  const parsedParts: number[] = [];
  for (const part of parts) {
    const seg = part.trim();
    if (!seg || !/^\d+(?:\.\d+)?$/.test(seg)) {
      return { valid: false, message: STOCK_FEE_TAX_FORMAT_ERROR };
    }
    const num = Number(seg);
    if (!Number.isFinite(num) || num < 0) {
      return { valid: false, message: STOCK_FEE_TAX_FORMAT_ERROR };
    }
    parsedParts.push(num);
  }

  return {
    valid: true,
    fee: parsedParts[0] ?? 0,
    tax: parsedParts[1] ?? 0,
  };
}

export function parseOptionalStockFee(
  rawFee: string | number
): { valid: true; fee: number } | { valid: false; message: string } {
  const text = typeof rawFee === 'number' ? String(rawFee) : rawFee.trim();
  if (!text) {
    return { valid: true, fee: 0 };
  }
  const num = Number(text);
  if (!Number.isFinite(num) || num < 0) {
    return { valid: false, message: '手續費不可為負數' };
  }
  return { valid: true, fee: num };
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
    .sort(compareStockTradesChronologically);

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
  > & {
    id?: string;
    settleDays?: 1 | 2;
    currency?: string;
    fxRate?: number;
  },
  accountId: string,
  accountCurrency?: string
): Omit<Transaction, 'id' | 'createdAt'> | null {
  if (!accountId) return null;
  const gross = trade.shares * trade.price;
  const fee = trade.fee ?? 0;
  const tax = trade.tax ?? 0;
  const sym = trade.symbol.trim().toUpperCase();
  const label = trade.name?.trim() ? `${sym} ${trade.name.trim()}` : sym;
  const stockTradeField = trade.id ? { stockTradeId: trade.id } : {};
  const settlementDate = computeSettlementDate(trade.date, trade.settleDays ?? 2);

  const tradeCur = normalizeCurrencyCode(trade.currency);
  const accCur = accountCurrency ? normalizeCurrencyCode(accountCurrency) : tradeCur;
  const isCrossCurrency = tradeCur !== accCur;
  const rawFxRate = trade.fxRate;
  const effectiveFxRate = isCrossCurrency
    ? rawFxRate != null && Number.isFinite(rawFxRate) && rawFxRate > 0
      ? rawFxRate
      : null
    : 1;

  if (effectiveFxRate === null) return null;

  const fxNoteSuffix = isCrossCurrency
    ? `，${tradeCur} 匯率 ${effectiveFxRate} 兌 ${accCur}`
    : '';

  if (trade.side === 'buy') {
    const amount = roundMoney2((gross + fee + tax) * effectiveFxRate);
    if (amount <= 0) return null;
    const costNote = tax > 0 ? `含手續費 ${fee}、稅 ${tax}` : `含手續費 ${fee}`;
    return {
      date: settlementDate,
      type: 'expense',
      amount,
      fee: 0,
      accountId,
      ...stockTradeField,
      category: '投資交易',
      note: `${label} 買入 ${trade.shares} 股 @ ${trade.price}（${costNote}${fxNoteSuffix}）`,
    };
  }

  if (trade.side === 'sell') {
    const amount = roundMoney2((gross - fee - tax) * effectiveFxRate);
    if (amount <= 0) return null;
    return {
      date: settlementDate,
      type: 'income',
      amount,
      fee: 0,
      accountId,
      ...stockTradeField,
      category: '投資交易',
      note: `${label} 賣出 ${trade.shares} 股 @ ${trade.price}（扣手續費 ${fee}、稅 ${tax}${fxNoteSuffix}）`,
    };
  }

  const amount = roundMoney2((gross - fee - tax) * effectiveFxRate);
  if (amount <= 0) return null;
  return {
    date: trade.date,
    type: 'income',
    amount,
    fee: 0,
    accountId,
    ...stockTradeField,
    category: '股息配息',
    note: `${label} 現金股利（${trade.shares} 股 × ${trade.price}${fxNoteSuffix}）`,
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
    const destAccount = state.accounts.find((a) => a.id === linkedAccountId);
    const nextPayload = createLinkedStockTransactionPayload(
      updatedTrade,
      linkedAccountId,
      destAccount?.currency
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

export interface DayTradePairPreview {
  buyGross: number;
  buyCost: number;
  buyTotal: number;
  sellGross: number;
  sellCost: number;
  sellTotal: number;
  grossPnL: number;
  netPnL: number;
}

/**
 * Pure preview calculation for a single day-trade pair (shared shares, buy + sell).
 */
export function computeDayTradePairPreview(params: {
  shares: number;
  buyPrice: number;
  buyFee: number;
  buyTax: number;
  sellPrice: number;
  sellFee: number;
  sellTax: number;
}): DayTradePairPreview {
  const shares = params.shares > 0 && Number.isFinite(params.shares) ? params.shares : 0;
  const buyPrice = params.buyPrice > 0 && Number.isFinite(params.buyPrice) ? params.buyPrice : 0;
  const sellPrice = params.sellPrice > 0 && Number.isFinite(params.sellPrice) ? params.sellPrice : 0;
  const buyFee = params.buyFee >= 0 && Number.isFinite(params.buyFee) ? params.buyFee : 0;
  const buyTax = params.buyTax >= 0 && Number.isFinite(params.buyTax) ? params.buyTax : 0;
  const sellFee = params.sellFee >= 0 && Number.isFinite(params.sellFee) ? params.sellFee : 0;
  const sellTax = params.sellTax >= 0 && Number.isFinite(params.sellTax) ? params.sellTax : 0;

  const buyGross = roundMoney2(shares * buyPrice);
  const buyCost = roundMoney2(buyFee + buyTax);
  const buyTotal = roundMoney2(buyGross + buyCost);
  const sellGross = roundMoney2(shares * sellPrice);
  const sellCost = roundMoney2(sellFee + sellTax);
  const sellTotal = roundMoney2(Math.max(0, sellGross - sellCost));
  const grossPnL = roundMoney2(sellGross - buyGross);
  const netPnL = roundMoney2(grossPnL - buyCost - sellCost);

  return {
    buyGross,
    buyCost,
    buyTotal,
    sellGross,
    sellCost,
    sellTotal,
    grossPnL,
    netPnL,
  };
}

export interface DayTradePairFormInput {
  pairId?: string;
  symbol: string;
  name: string;
  date: string;
  market: StockMarket;
  currency: string;
  session: StockSession;
  settleDays: 1 | 2;
  shares: string | number;
  buyPrice: string | number;
  buyFee: string;
  buyTradeTime?: string;
  sellPrice: string | number;
  sellFee: string;
  sellTradeTime?: string;
  note?: string;
  linkAccount?: boolean;
  linkedAccountId?: string;
  linkedAccountCurrency?: string;
  fxRateInput?: string;
}

export function buildDayTradePairPayloads(
  input: DayTradePairFormInput
):
  | {
      valid: true;
      pairId?: string;
      buy: Omit<StockTrade, 'id' | 'createdAt'>;
      sell: Omit<StockTrade, 'id' | 'createdAt'>;
    }
  | { valid: false; message: string } {
  const sym = input.symbol.trim().toUpperCase();
  if (!sym) {
    return { valid: false, message: '請輸入股票代號' };
  }
  const currency = input.currency.trim().toUpperCase();
  if (!isValidCurrencyCode(currency)) {
    return { valid: false, message: '請輸入有效的三碼英文幣別代碼（例如 USD、JPY）' };
  }

  const sharesCheck = validateStockShares(input.shares, input.market);
  if (sharesCheck.valid === false) {
    return { valid: false, message: sharesCheck.message };
  }

  const buyPriceCheck = validateStockUnitPrice(input.buyPrice, 'buy');
  if (buyPriceCheck.valid === false) {
    return { valid: false, message: `買進${buyPriceCheck.message}` };
  }

  const buyFeeCheck = parseStockFeeAndTax(input.buyFee, 'buy');
  if (buyFeeCheck.valid === false) {
    return { valid: false, message: `買進${buyFeeCheck.message}` };
  }

  const sellPriceCheck = validateStockUnitPrice(input.sellPrice, 'sell');
  if (sellPriceCheck.valid === false) {
    return { valid: false, message: `賣出${sellPriceCheck.message}` };
  }

  const sellFeeCheck = parseStockFeeAndTax(input.sellFee, 'sell');
  if (sellFeeCheck.valid === false) {
    return { valid: false, message: `賣出${sellFeeCheck.message}` };
  }

  if (input.linkAccount && !input.linkedAccountId) {
    return { valid: false, message: '請選擇要連動的資金帳戶，或取消勾選連動帳戶' };
  }

  let resolvedFxRate = 1;
  const linkedCur = input.linkedAccountCurrency
    ? normalizeCurrencyCode(input.linkedAccountCurrency)
    : currency;
  const isCrossCurrency = Boolean(input.linkAccount && input.linkedAccountId && currency !== linkedCur);
  if (isCrossCurrency) {
    const rawFxText = (input.fxRateInput ?? '').trim();
    const fx = Number(rawFxText);
    if (!rawFxText || Number.isNaN(fx) || !Number.isFinite(fx) || fx <= 0) {
      return {
        valid: false,
        message: `連動帳戶幣別（${linkedCur}）與交易幣別（${currency}）不同，請填寫大於 0 的匯率`,
      };
    }
    resolvedFxRate = fx;
  }

  const buyTime = normalizeTradeTime(input.buyTradeTime);
  const sellTime = normalizeTradeTime(input.sellTradeTime);
  const trimmedName = input.name.trim() || sym;
  const trimmedNote = (input.note ?? '').trim();
  const settleDays = normalizeStockSettleDays(input.settleDays);
  const market = normalizeStockMarket(input.market);
  const session = normalizeStockSession(input.session);

  const shared = {
    symbol: sym,
    name: trimmedName,
    date: input.date,
    shares: sharesCheck.shares,
    settleDays,
    market,
    currency,
    fxRate: resolvedFxRate,
    session,
    ...(input.pairId ? { pairId: input.pairId } : {}),
    note: trimmedNote,
  };

  return {
    valid: true,
    ...(input.pairId ? { pairId: input.pairId } : {}),
    buy: {
      ...shared,
      side: 'buy',
      price: buyPriceCheck.price,
      fee: buyFeeCheck.fee,
      tax: buyFeeCheck.tax,
      ...(buyTime ? { tradeTime: buyTime } : {}),
    },
    sell: {
      ...shared,
      side: 'sell',
      price: sellPriceCheck.price,
      fee: sellFeeCheck.fee,
      tax: sellFeeCheck.tax,
      ...(sellTime ? { tradeTime: sellTime } : {}),
    },
  };
}

/**
 * Finds both buy and sell legs for a given day-trade pairId.
 */
export function findDayTradePair(
  trades: StockTrade[],
  pairId: string | null | undefined
): { buy: StockTrade; sell: StockTrade } | null {
  if (!pairId) return null;
  const members = trades.filter((t) => t.pairId === pairId);
  const buy = members.find((t) => t.side === 'buy');
  const sell = members.find((t) => t.side === 'sell');
  if (!buy || !sell) return null;
  return { buy, sell };
}

/**
 * Groups paired trades adjacent in chronological display order so connecting lines
 * cleanly link the two legs of the same pairId even if other trades occurred between them.
 */
export function groupPairedTradesForDisplay(sortedTrades: StockTrade[]): Array<{
  trade: StockTrade;
  pairPosition: 'none' | 'single' | 'first' | 'last';
}> {
  const byPair = new Map<string, StockTrade[]>();
  for (const t of sortedTrades) {
    if (!t.pairId) continue;
    const list = byPair.get(t.pairId);
    if (list) list.push(t);
    else byPair.set(t.pairId, [t]);
  }

  const emittedPairs = new Set<string>();
  const result: Array<{
    trade: StockTrade;
    pairPosition: 'none' | 'single' | 'first' | 'last';
  }> = [];

  for (const t of sortedTrades) {
    if (!t.pairId) {
      result.push({ trade: t, pairPosition: 'none' });
      continue;
    }
    if (emittedPairs.has(t.pairId)) continue;
    emittedPairs.add(t.pairId);
    const group = byPair.get(t.pairId) ?? [t];
    if (group.length === 1) {
      result.push({ trade: group[0], pairPosition: 'single' });
      continue;
    }
    group.forEach((member, idx) => {
      result.push({
        trade: member,
        pairPosition:
          idx === 0 ? 'first' : idx === group.length - 1 ? 'last' : 'first',
      });
    });
  }

  return result;
}

/**
 * Local atomic helper: validates and adds both legs of a day-trade pair plus optional
 * linked buy/sell transactions together. Throws on invariant violations so state never partially mutates.
 */
export function addDayTradePairWithLinkedLocal(
  state: StockLinkedLocalState,
  buyTrade: StockTrade,
  sellTrade: StockTrade,
  buyLinkedTx: Transaction | null,
  sellLinkedTx: Transaction | null
): StockLinkedLocalState {
  if (!buyTrade.pairId || buyTrade.pairId !== sellTrade.pairId) {
    throw new Error('當沖兩筆交易必須使用相同的 pairId');
  }
  if (buyTrade.side !== 'buy' || sellTrade.side !== 'sell') {
    throw new Error('當沖組合必須包含一筆買進與一筆賣出');
  }
  if (buyTrade.shares <= 0 || buyTrade.shares !== sellTrade.shares) {
    throw new Error('當沖買賣股數必須大於 0 且相同');
  }
  if (Boolean(buyLinkedTx) !== Boolean(sellLinkedTx)) {
    throw new Error('當沖連動資金交易必須同時產生買進與賣出兩筆');
  }

  const linkedTxs = [buyLinkedTx, sellLinkedTx].filter(
    (tx): tx is Transaction => Boolean(tx)
  );
  return {
    accounts:
      linkedTxs.length > 0
        ? applyTransactionsBatchToAccounts(state.accounts, linkedTxs, 1)
        : state.accounts,
    transactions:
      linkedTxs.length > 0
        ? [...linkedTxs, ...state.transactions]
        : state.transactions,
    stockTrades: [sellTrade, buyTrade, ...state.stockTrades],
  };
}

/**
 * Local atomic helper: updates both legs of a day-trade pair and synchronizes both
 * linked transactions in one pure transition.
 */
export function updateDayTradePairWithLinkedLocal(
  state: StockLinkedLocalState,
  updatedBuy: StockTrade,
  updatedSell: StockTrade,
  linkedAccountId?: string,
  newBuyLinkedTx?: Transaction | null,
  newSellLinkedTx?: Transaction | null
): StockLinkedLocalState {
  const pairId = updatedBuy.pairId;
  if (!pairId || pairId !== updatedSell.pairId) {
    throw new Error('當沖兩筆交易必須使用相同的 pairId');
  }
  const existingPair = findDayTradePair(state.stockTrades, pairId);
  if (!existingPair) {
    throw new Error('找不到完整的當沖交易組合，無法單邊更新');
  }
  if (updatedBuy.side !== 'buy' || updatedSell.side !== 'sell') {
    throw new Error('當沖組合必須包含一筆買進與一筆賣出');
  }
  if (updatedBuy.shares <= 0 || updatedBuy.shares !== updatedSell.shares) {
    throw new Error('當沖買賣股數必須大於 0 且相同');
  }

  let nextState: StockLinkedLocalState = {
    accounts: state.accounts,
    transactions: state.transactions,
    stockTrades: state.stockTrades,
  };

  nextState = updateStockTradeWithLinkedLocal(
    nextState,
    updatedBuy,
    linkedAccountId,
    newBuyLinkedTx
  );
  nextState = updateStockTradeWithLinkedLocal(
    nextState,
    updatedSell,
    linkedAccountId,
    newSellLinkedTx
  );

  return nextState;
}

/**
 * Local atomic helper: deletes both legs of a day-trade pair and cascade-deletes
 * all linked funding transactions while restoring account balances.
 */
export function deleteDayTradePairWithLinkedLocal(
  state: StockLinkedLocalState,
  pairId: string
): StockLinkedLocalState {
  const targetTrades = state.stockTrades.filter((t) => t.pairId === pairId);
  if (targetTrades.length === 0) {
    return state;
  }
  const targetTradeIds = new Set(targetTrades.map((t) => t.id));
  const linkedTxs = state.transactions.filter(
    (t) => t.stockTradeId && targetTradeIds.has(t.stockTradeId)
  );
  return {
    accounts:
      linkedTxs.length > 0
        ? applyTransactionsBatchToAccounts(state.accounts, linkedTxs, -1)
        : state.accounts,
    transactions: state.transactions.filter(
      (t) => !t.stockTradeId || !targetTradeIds.has(t.stockTradeId)
    ),
    stockTrades: state.stockTrades.filter((t) => t.pairId !== pairId),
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
  currentPrices: Record<string, number>,
  longTermSymbols: Set<string> = new Set()
): {
  holdings: StockHolding[];
  totalInvested: number;
  totalMarketValue: number;
  totalUnrealizedPnL: number;
  unrealizedInvested: number;
  totalUnrealizedReturnPct: number;
  longTermCount: number;
  totalRealizedPnL: number;
  totalReturn: number;
  warnings: string[];
} {
  const normalizedLongTerm = new Set(
    Array.from(longTermSymbols, (s) => s.trim().toUpperCase()).filter(Boolean)
  );

  const sorted = trades.slice().sort(compareStockTradesChronologically);

  const ledger = new Map<
    string,
    {
      symbol: string;
      name: string;
      market: StockMarket;
      currency: string;
      shares: number;
      totalCost: number;
      realizedPnL: number;
      lastPrice: number;
    }
  >();

  const warningSet = new Set<string>();

  for (const trade of sorted) {
    const sym = trade.symbol.trim().toUpperCase();
    const cur = normalizeCurrencyCode(trade.currency);
    const market = normalizeStockMarket(trade.market);
    const key = `${sym}\u0000${cur}`;
    const existing = ledger.get(key) ?? {
      symbol: sym,
      name: trade.name,
      market,
      currency: cur,
      shares: 0,
      totalCost: 0,
      realizedPnL: 0,
      lastPrice: trade.side === 'dividend' ? 0 : trade.price,
    };

    existing.name = trade.name || existing.name;
    existing.market = market;

    if (trade.side === 'buy') {
      existing.lastPrice = trade.price;
      const buyCost = trade.shares * trade.price + trade.fee + trade.tax;
      existing.shares += trade.shares;
      existing.totalCost += buyCost;
    } else if (trade.side === 'sell') {
      existing.lastPrice = trade.price;
      if (trade.shares > existing.shares + 1e-9) {
        warningSet.add(`資料異常：${sym} 賣出超過庫存`);
      }
      const sellShares = Math.min(trade.shares, existing.shares);
      const avgCost = existing.shares > 0 ? existing.totalCost / existing.shares : 0;
      const costBasisSold = avgCost * sellShares;
      const netProceeds =
        sellShares > 0 ? sellShares * trade.price - trade.fee - trade.tax : 0;
      existing.realizedPnL += netProceeds - costBasisSold;
      const remainingShares = existing.shares - sellShares;
      existing.shares = remainingShares <= 1e-9 ? 0 : remainingShares;
      const remainingCost = existing.totalCost - costBasisSold;
      existing.totalCost = existing.shares === 0 || remainingCost <= 1e-9 ? 0 : remainingCost;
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
  let unrealizedInvested = 0;
  let longTermCount = 0;
  let totalRealizedPnL = 0;

  for (const pos of ledger.values()) {
    totalRealizedPnL += pos.realizedPnL;
    if (pos.shares <= 0) continue;

    const isLongTerm = normalizedLongTerm.has(pos.symbol);
    const avgCost = pos.totalCost / pos.shares;
    const priceKey = buildStockPriceKey(pos.symbol, pos.currency);
    const currentPrice =
      currentPrices[priceKey] ?? currentPrices[pos.symbol] ?? pos.lastPrice;
    const marketValue = isLongTerm ? pos.totalCost : pos.shares * currentPrice;
    const unrealizedPnL = isLongTerm ? 0 : marketValue - pos.totalCost;
    const unrealizedReturnPct =
      !isLongTerm && pos.totalCost > 0 ? (unrealizedPnL / pos.totalCost) * 100 : 0;

    holdings.push({
      symbol: pos.symbol,
      name: pos.name,
      market: pos.market,
      currency: pos.currency,
      shares: pos.shares,
      avgCost,
      totalInvested: pos.totalCost,
      realizedPnL: pos.realizedPnL,
      currentPrice,
      marketValue,
      unrealizedPnL,
      unrealizedReturnPct,
      isLongTerm,
    });

    totalInvested += pos.totalCost;
    totalMarketValue += marketValue;
    if (isLongTerm) {
      longTermCount += 1;
    } else {
      totalUnrealizedPnL += unrealizedPnL;
      unrealizedInvested += pos.totalCost;
    }
  }

  holdings.sort((a, b) => b.marketValue - a.marketValue);

  const totalUnrealizedReturnPct =
    unrealizedInvested > 0 ? (totalUnrealizedPnL / unrealizedInvested) * 100 : 0;

  return {
    holdings,
    totalInvested,
    totalMarketValue,
    totalUnrealizedPnL,
    unrealizedInvested,
    totalUnrealizedReturnPct,
    longTermCount,
    totalRealizedPnL,
    totalReturn: totalUnrealizedPnL + totalRealizedPnL,
    warnings: Array.from(warningSet),
  };
}

export interface CurrencyStockSummary {
  currency: string;
  totalInvested: number;
  totalMarketValue: number;
  totalUnrealizedPnL: number;
  unrealizedInvested: number;
  totalUnrealizedReturnPct: number;
  longTermCount: number;
  totalRealizedPnL: number;
  totalReturn: number;
}

/**
 * Computes stock portfolio summaries strictly grouped by trade currency without cross-currency summing.
 */
export function computeStockPortfolioByCurrency(
  trades: StockTrade[],
  currentPrices: Record<string, number>,
  longTermSymbols: Set<string> = new Set()
): {
  holdings: StockHolding[];
  groups: CurrencyStockSummary[];
  warnings: string[];
} {
  const byCur = new Map<string, StockTrade[]>();
  for (const trade of trades) {
    const cur = normalizeCurrencyCode(trade.currency);
    const list = byCur.get(cur) ?? [];
    list.push(trade);
    byCur.set(cur, list);
  }

  if (byCur.size === 0) {
    return {
      holdings: [],
      groups: [
        {
          currency: DEFAULT_CURRENCY,
          totalInvested: 0,
          totalMarketValue: 0,
          totalUnrealizedPnL: 0,
          unrealizedInvested: 0,
          totalUnrealizedReturnPct: 0,
          longTermCount: 0,
          totalRealizedPnL: 0,
          totalReturn: 0,
        },
      ],
      warnings: [],
    };
  }

  const orderedCodes = getCurrencyLabelOrder(Array.from(byCur.keys()));
  const holdings: StockHolding[] = [];
  const groups: CurrencyStockSummary[] = [];
  const warningSet = new Set<string>();

  for (const code of orderedCodes) {
    const res = computeStockPortfolio(byCur.get(code)!, currentPrices, longTermSymbols);
    holdings.push(...res.holdings);
    for (const w of res.warnings) warningSet.add(w);
    groups.push({
      currency: code,
      totalInvested: res.totalInvested,
      totalMarketValue: res.totalMarketValue,
      totalUnrealizedPnL: res.totalUnrealizedPnL,
      unrealizedInvested: res.unrealizedInvested,
      totalUnrealizedReturnPct: res.totalUnrealizedReturnPct,
      longTermCount: res.longTermCount,
      totalRealizedPnL: res.totalRealizedPnL,
      totalReturn: res.totalReturn,
    });
  }

  holdings.sort((a, b) => {
    const rankA = orderedCodes.indexOf(a.currency);
    const rankB = orderedCodes.indexOf(b.currency);
    if (rankA !== rankB) return rankA - rankB;
    return b.marketValue - a.marketValue;
  });

  return {
    holdings,
    groups,
    warnings: Array.from(warningSet),
  };
}

/**
 * Centralized multi-currency amount formatter:
 * - TWD => $12,500 (integer)
 * - USD => US$12,500 or US$12.50 (up to 2 decimals)
 * - JPY => ¥12,500 (integer)
 * - Others => CODE 12,500 or CODE 12.50 (up to 2 decimals)
 */
export function formatMoney(
  value: number,
  currency = DEFAULT_CURRENCY,
  showSign = false
): string {
  const code = normalizeCurrencyCode(currency);
  const safeVal = Number.isFinite(value) ? value : 0;

  let isNegative = false;
  let isPositive = false;
  let absFormatted = '0';

  if (code === 'TWD' || code === 'JPY') {
    const rounded = Math.round(safeVal);
    const normalized = Object.is(rounded, -0) ? 0 : rounded;
    isNegative = normalized < 0;
    isPositive = normalized > 0;
    absFormatted = Math.abs(normalized).toLocaleString('zh-TW', {
      maximumFractionDigits: 0,
    });
  } else {
    const rounded = roundMoney2(safeVal);
    isNegative = rounded < 0;
    isPositive = rounded > 0;
    const abs = Math.abs(rounded);
    const hasFraction = Math.abs(abs - Math.round(abs)) > 1e-9;
    absFormatted = abs.toLocaleString('zh-TW', {
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: 2,
    });
  }

  const signPrefix = isNegative ? '-' : showSign && isPositive ? '+' : '';
  if (code === 'TWD') return `${signPrefix}$${absFormatted}`;
  if (code === 'USD') return `${signPrefix}US$${absFormatted}`;
  if (code === 'JPY') return `${signPrefix}¥${absFormatted}`;
  return `${signPrefix}${code} ${absFormatted}`;
}

/**
 * Formats TWD currency cleanly without decimals (default wrapper around formatMoney).
 */
export function formatCurrency(value: number, showSign = false): string {
  return formatMoney(value, 'TWD', showSign);
}
