import type {
  Account,
  AccountType,
  CategoryKind,
  FinanceCategory,
  StockHolding,
  StockMarket,
  StockSession,
  StockSide,
  StockTrade,
  Transaction,
  TransactionType,
} from '../types/lifeos';
import {
  addBusinessDays,
  buildDayTradeRemainderTxIds,
  buildEffectiveCashflows,
  buildHolidayDateMap,
  buildStockTradeMap,
  computeAccountBalancesFromCashflows,
  computeDayTradeExclusions,
  computeSettleDate,
  getHolidaysForMarket,
  getPostingDate,
  getTaipeiToday,
  isMarketHoliday,
  resolveStockSettleDays,
  resolveTradeSettleDate,
  type AccountBalanceSnapshot,
  type EffectiveCashflow,
  type HolidayDateListInput,
  type MarketHolidaysByMarketInput,
} from './postingDate';

export {
  buildDayTradeRemainderTxIds,
  buildEffectiveCashflows,
  buildHolidayDateMap,
  computeAccountBalancesFromCashflows,
  computeDayTradeExclusions,
  computeSettleDate,
  getHolidaysForMarket,
  isMarketHoliday,
  resolveStockSettleDays,
  resolveTradeSettleDate,
  type AccountBalanceSnapshot,
  type EffectiveCashflow,
  type HolidayDateListInput,
  type MarketHolidaysByMarketInput,
};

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
export const DAY_TRADE_PNL_CATEGORY = '當沖損益';
export const TRANSFER_OUT_CATEGORY = '帳戶互轉(轉出)';
export const TRANSFER_IN_CATEGORY = '帳戶互轉(轉入)';

export const RESERVED_CATEGORIES = [
  INITIAL_BALANCE_CATEGORY,
  BALANCE_ADJUSTMENT_CATEGORY,
  STOCK_TRADE_CATEGORY,
  DAY_TRADE_PNL_CATEGORY,
  TRANSFER_OUT_CATEGORY,
  TRANSFER_IN_CATEGORY,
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

export const DEFAULT_TIMEBLOCK_CATEGORY_NAMES = [
  '深度工作',
  '會議溝通',
  '學習成長',
  '健康運動',
  '生活雜務',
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
  // Transfer cashflow categories (fixed distinct colors)
  '帳戶互轉(轉出)': EXPENSE_CHART_COLORS[13],
  '帳戶互轉(轉入)': EXPENSE_CHART_COLORS[9],
  // Default timeblock categories (distinct hues)
  深度工作: EXPENSE_CHART_COLORS[0],
  會議溝通: EXPENSE_CHART_COLORS[6],
  學習成長: EXPENSE_CHART_COLORS[4],
  健康運動: EXPENSE_CHART_COLORS[2],
  生活雜務: EXPENSE_CHART_COLORS[15],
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

/**
 * Deterministic color helper for timeblock tags using the shared palette.
 * Adding new tags never changes the color of existing tags.
 */
export function getTimeBlockCategoryColor(tagName: string): string {
  return getCategoryChartColor(tagName);
}

export function getFallbackCategoryName(kind: CategoryKind): string {
  if (kind === 'income') return PROTECTED_FALLBACK_INCOME;
  return PROTECTED_FALLBACK_EXPENSE;
}

export function isReservedCategory(name: string): boolean {
  const trimmed = name.trim();
  return (RESERVED_CATEGORIES as readonly string[]).includes(trimmed);
}

export function isProtectedFallbackCategory(kind: CategoryKind, name: string): boolean {
  if (kind === 'timeblock') return false;
  const trimmed = name.trim();
  return trimmed === getFallbackCategoryName(kind);
}

export function createDefaultTimeBlockCategories(
  makeId: (kind: CategoryKind, index: number) => string = (kind, idx) =>
    `cat-${kind}-${idx + 1}`,
  nowIso = new Date().toISOString()
): FinanceCategory[] {
  return DEFAULT_TIMEBLOCK_CATEGORY_NAMES.map((name, idx) => ({
    id: makeId('timeblock', idx),
    kind: 'timeblock',
    name,
    sortOrder: idx,
    createdAt: nowIso,
  }));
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
  const timeblockItems = createDefaultTimeBlockCategories(makeId, nowIso);
  return [...expenseItems, ...incomeItems, ...timeblockItems];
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

/**
 * Ensures the user's categories array contains at least one 'timeblock' category.
 * Legacy datasets that only have expense/income categories automatically receive
 * the five default timeblock tags without altering existing categories.
 */
export function ensureDefaultTimeBlockCategories(
  categories: FinanceCategory[] | undefined | null,
  makeId?: (kind: CategoryKind, index: number) => string,
  nowIso?: string
): FinanceCategory[] {
  const base = ensureDefaultCategories(categories, makeId, nowIso);
  if (base.some((c) => c.kind === 'timeblock')) {
    return base;
  }
  return [...base, ...createDefaultTimeBlockCategories(makeId, nowIso)];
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
  const labelPrefix =
    kind === 'expense'
      ? '支出分類'
      : kind === 'income'
        ? '收入分類'
        : '時間箱標籤';
  const itemLabel = kind === 'timeblock' ? '標籤' : '分類';
  if (!trimmed) {
    return { valid: false, message: `${itemLabel}名稱不可為空白` };
  }
  if (trimmed.length > 12) {
    return { valid: false, message: `${itemLabel}名稱不可超過 12 個字元` };
  }
  if (kind !== 'timeblock' && isReservedCategory(trimmed)) {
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
      message: `${labelPrefix}中已存在「${trimmed}」`,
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

/**
 * Renames a 'timeblock' category tag and synchronizes `block.category` on all matching time blocks.
 */
export function renameCategoryWithTimeBlocksLocal(
  categories: FinanceCategory[],
  timeBlocks: import('../types/lifeos').TimeBlock[],
  categoryId: string,
  nextRawName: string
): {
  categories: FinanceCategory[];
  timeBlocks: import('../types/lifeos').TimeBlock[];
  oldName: string;
  newName: string;
  affectedCount: number;
} {
  const target = categories.find((c) => c.id === categoryId && c.kind === 'timeblock');
  if (!target) {
    throw new Error('找不到指定的標籤');
  }
  const check = validateCategoryName('timeblock', nextRawName, categories, target.id);
  if (check.valid === false) {
    throw new Error(check.message ?? '標籤名稱格式不正確');
  }
  const oldName = target.name;
  const newName = check.name ?? nextRawName.trim();
  if (oldName === newName) {
    return { categories, timeBlocks, oldName, newName, affectedCount: 0 };
  }
  let affectedCount = 0;
  const nextBlocks = timeBlocks.map((block) => {
    if (block.category === oldName) {
      affectedCount += 1;
      return { ...block, category: newName };
    }
    return block;
  });
  const nextCategories = categories.map((c) =>
    c.id === categoryId ? { ...c, name: newName } : c
  );
  return {
    categories: nextCategories,
    timeBlocks: nextBlocks,
    oldName,
    newName,
    affectedCount,
  };
}

/**
 * Deletes a 'timeblock' category tag while keeping existing time blocks' original tag names intact.
 */
export function deleteTimeBlockCategoryLocal(
  categories: FinanceCategory[],
  timeBlocks: import('../types/lifeos').TimeBlock[],
  categoryId: string
): {
  categories: FinanceCategory[];
  timeBlocks: import('../types/lifeos').TimeBlock[];
  deletedCategory: FinanceCategory;
  affectedCount: number;
} {
  const target = categories.find((c) => c.id === categoryId && c.kind === 'timeblock');
  if (!target) {
    throw new Error('找不到指定的標籤');
  }
  const affectedCount = timeBlocks.filter((b) => b.category === target.name).length;
  return {
    categories: categories.filter((c) => c.id !== categoryId),
    timeBlocks,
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
    trimmed === BALANCE_ADJUSTMENT_CATEGORY ||
    trimmed === DAY_TRADE_PNL_CATEGORY
  );
}

export function isCreditCardRepayment(
  tx: Pick<Transaction, 'type' | 'toAccountId'>,
  accountTypeMap?: ReadonlyMap<string, AccountType>
): boolean {
  if (tx.type !== 'transfer' || !tx.toAccountId || !accountTypeMap) return false;
  return accountTypeMap.get(tx.toAccountId) === '信用卡';
}

export function resolveTransferCountsAsCashflow(
  tx: Pick<Transaction, 'type' | 'toAccountId' | 'countsAsCashflow'>,
  accountTypeMap?: ReadonlyMap<string, AccountType>
): boolean {
  if (tx.type !== 'transfer') return true;
  if (typeof tx.countsAsCashflow === 'boolean') {
    return tx.countsAsCashflow;
  }
  return !isCreditCardRepayment(tx, accountTypeMap);
}

export function getTransferDestinationAmount(
  tx: Pick<Transaction, 'amount' | 'toAmount'>
): number {
  return tx.toAmount != null && Number.isFinite(tx.toAmount)
    ? tx.toAmount
    : tx.amount;
}

export function getTransferCashflowStatusLabel(
  tx: Pick<Transaction, 'type' | 'toAccountId' | 'countsAsCashflow'>,
  accountTypeMap?: ReadonlyMap<string, AccountType>
): '計入收支' | '還款不計入' | '未計入' | null {
  if (tx.type !== 'transfer') return null;
  if (resolveTransferCountsAsCashflow(tx, accountTypeMap)) {
    return '計入收支';
  }
  return isCreditCardRepayment(tx, accountTypeMap) ? '還款不計入' : '未計入';
}


/**
 * Returns the effective cashflow statistics amount after subtracting any day-trade portion.
 */
export function getEffectiveTransactionAmount(
  tx: Pick<Transaction, 'amount' | 'stockTradeId'> & { id?: string },
  dayTradeExclusions?: ReadonlyMap<string, number>,
  remainderTxIds?: ReadonlySet<string>
): number {
  if (tx.id && remainderTxIds?.has(tx.id)) return tx.amount;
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
  tx: Pick<Transaction, 'amount' | 'stockTradeId'> & { id?: string },
  dayTradeExclusions?: ReadonlyMap<string, number>,
  remainderTxIds?: ReadonlySet<string>
): number {
  if (tx.id && remainderTxIds?.has(tx.id)) return 0;
  if (!dayTradeExclusions || !tx.stockTradeId) return 0;
  const ratio = dayTradeExclusions.get(tx.stockTradeId);
  if (ratio == null || !Number.isFinite(ratio) || ratio <= 0) return 0;
  const effective = getEffectiveTransactionAmount(tx, dayTradeExclusions, remainderTxIds);
  return Math.max(0, roundMoney2(tx.amount - effective));
}

export interface AccountPostingBalance {
  accountId: string;
  settledBalance: number;
  pendingSettlement: number;
  pendingCount: number;
  totalCalculated: number;
  rawBalance: number;
  balanceDiff: number;
}

export interface PostingSummaryContext {
  stockById?: ReadonlyMap<string, StockTrade>;
  today?: string;
  useSettledBalanceAsNetWorth?: boolean;
  holidaysByMarket?: MarketHolidaysByMarketInput;
}

/**
 * Computes settled balance (postingDate <= today) and pending settlement amount
 * (postingDate > today) for every account using effective cashflows (day-trade matched
 * legs produce 0 cashflow and emit a single T+2 net PnL cashflow; non-daytrade & remainder
 * trades post on T+settleDays).
 */
export function computeAccountPostingBalances(
  accounts: Account[],
  transactions: Transaction[],
  stockTradesOrMap: StockTrade[] | ReadonlyMap<string, StockTrade> = new Map(),
  today: string = getTaipeiToday(),
  accountCurrencyMap?: ReadonlyMap<string, string>,
  holidaysByMarket?: MarketHolidaysByMarketInput
): Map<string, AccountPostingBalance> {
  const resolvedCurrencyMap =
    accountCurrencyMap ??
    new Map(accounts.map((a) => [a.id, normalizeCurrencyCode(a.currency)]));
  const cashflows = buildEffectiveCashflows({
    transactions,
    stockTrades: stockTradesOrMap,
    accountCurrencyMap: resolvedCurrencyMap,
    holidaysByMarket,
  });
  return computeAccountBalancesFromCashflows(accounts, cashflows, today);
}

export function computeAccountPostingBalance(
  account: Account,
  transactions: Transaction[],
  stockTradesOrMap: StockTrade[] | ReadonlyMap<string, StockTrade> = new Map(),
  today: string = getTaipeiToday(),
  accountCurrencyMap?: ReadonlyMap<string, string>,
  holidaysByMarket?: MarketHolidaysByMarketInput
): AccountPostingBalance {
  return (
    computeAccountPostingBalances(
      [account],
      transactions,
      stockTradesOrMap,
      today,
      accountCurrencyMap,
      holidaysByMarket
    ).get(account.id) ?? {
      accountId: account.id,
      settledBalance: 0,
      pendingSettlement: 0,
      pendingCount: 0,
      totalCalculated: 0,
      rawBalance: account.balance,
      balanceDiff: roundMoney2(-account.balance),
    }
  );
}

/**
 * Computes total net worth (sum of account balances, never credit limits) and monthly cashflow totals
 * (including transfers marked countsAsCashflow=true and their fees, excluding credit card repayments by default,
 * opening balance, balance adjustment, day-trade PnL, and day-trade portions).
 */
export function computeFinanceSummary(
  accounts: Account[],
  transactions: Transaction[],
  monthPrefix: string, // e.g. '2026-11'
  dayTradeExclusions?: ReadonlyMap<string, number>,
  remainderTxIds?: ReadonlySet<string>,
  accountTypeMap?: ReadonlyMap<string, AccountType>,
  postingContext?: PostingSummaryContext
) {
  const stockById = postingContext?.stockById;
  const holidaysByMarket = postingContext?.holidaysByMarket;
  const postingBalances = postingContext?.useSettledBalanceAsNetWorth
    ? computeAccountPostingBalances(
        accounts,
        transactions,
        stockById ?? new Map(),
        postingContext.today ?? getTaipeiToday(),
        undefined,
        holidaysByMarket
      )
    : null;

  const netWorth = postingBalances
    ? accounts.reduce(
        (sum, acc) => sum + (postingBalances.get(acc.id)?.settledBalance ?? 0),
        0
      )
    : accounts.reduce((sum, acc) => sum + acc.balance, 0);
  const pendingSettlement = postingBalances
    ? roundMoney2(
        accounts.reduce(
          (sum, acc) => sum + (postingBalances.get(acc.id)?.pendingSettlement ?? 0),
          0
        )
      )
    : 0;
  const resolvedAccountTypeMap =
    accountTypeMap ?? new Map<string, AccountType>(accounts.map((a) => [a.id, a.type]));

  let monthlyIncome = 0;
  let monthlyExpense = 0;

  for (const tx of transactions) {
    const effectiveDate = stockById ? getPostingDate(tx, stockById, holidaysByMarket) : tx.date;
    if (!effectiveDate.startsWith(monthPrefix)) continue;
    if (isBalanceSystemCategory(tx.category)) continue;
    if (tx.type === 'income') {
      const effectiveAmount = getEffectiveTransactionAmount(tx, dayTradeExclusions, remainderTxIds);
      if (effectiveAmount > 0) monthlyIncome += effectiveAmount;
    } else if (tx.type === 'expense') {
      const effectiveAmount = getEffectiveTransactionAmount(tx, dayTradeExclusions, remainderTxIds);
      if (effectiveAmount > 0) monthlyExpense += effectiveAmount;
    } else if (tx.type === 'transfer') {
      if (!resolveTransferCountsAsCashflow(tx, resolvedAccountTypeMap)) continue;
      if (tx.amount > 0) monthlyExpense += tx.amount;
      const destAmount = getTransferDestinationAmount(tx);
      if (destAmount > 0) monthlyIncome += destAmount;
      if (tx.fee && tx.fee > 0) monthlyExpense += tx.fee;
    }
  }

  return {
    netWorth: roundMoney2(netWorth),
    ...(postingBalances ? { pendingSettlement } : {}),
    monthlyIncome: roundMoney2(monthlyIncome),
    monthlyExpense: roundMoney2(monthlyExpense),
    monthlyNet: roundMoney2(monthlyIncome - monthlyExpense),
  };
}

export interface CurrencyFinanceSummary {
  currency: string;
  netWorth: number;
  pendingSettlement?: number;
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
 * without cross-currency summing (including transfers marked countsAsCashflow=true in each account's own currency,
 * excluding credit card repayments by default, opening balance, balance adjustment, day-trade PnL, and day-trade portions).
 */
export function computeFinanceSummaryByCurrency(
  accounts: Account[],
  transactions: Transaction[],
  monthPrefix: string,
  dayTradeExclusions?: ReadonlyMap<string, number>,
  remainderTxIds?: ReadonlySet<string>,
  accountTypeMap?: ReadonlyMap<string, AccountType>,
  postingContext?: PostingSummaryContext
): CurrencyFinanceSummary[] {
  const stockById = postingContext?.stockById;
  const holidaysByMarket = postingContext?.holidaysByMarket;
  const accountCurrencyMap = new Map<string, string>();
  for (const acc of accounts) {
    accountCurrencyMap.set(acc.id, normalizeCurrencyCode(acc.currency));
  }
  const postingBalances = postingContext?.useSettledBalanceAsNetWorth
    ? computeAccountPostingBalances(
        accounts,
        transactions,
        stockById ?? new Map(),
        postingContext.today ?? getTaipeiToday(),
        accountCurrencyMap,
        holidaysByMarket
      )
    : null;
  const resolvedAccountTypeMap =
    accountTypeMap ?? new Map<string, AccountType>(accounts.map((a) => [a.id, a.type]));
  const buckets = new Map<string, CurrencyFinanceSummary>();

  const ensureBucket = (cur: string): CurrencyFinanceSummary => {
    const code = normalizeCurrencyCode(cur);
    let bucket = buckets.get(code);
    if (!bucket) {
      bucket = {
        currency: code,
        netWorth: 0,
        pendingSettlement: 0,
        monthlyIncome: 0,
        monthlyExpense: 0,
        monthlyNet: 0,
      };
      buckets.set(code, bucket);
    }
    return bucket;
  };

  for (const acc of accounts) {
    const code = accountCurrencyMap.get(acc.id) ?? normalizeCurrencyCode(acc.currency);
    const bucket = ensureBucket(code);
    if (postingBalances) {
      const pb = postingBalances.get(acc.id);
      bucket.netWorth += pb?.settledBalance ?? 0;
      bucket.pendingSettlement = (bucket.pendingSettlement ?? 0) + (pb?.pendingSettlement ?? 0);
    } else {
      bucket.netWorth += acc.balance;
    }
  }

  for (const tx of transactions) {
    const effectiveDate = stockById ? getPostingDate(tx, stockById, holidaysByMarket) : tx.date;
    if (!effectiveDate.startsWith(monthPrefix)) continue;
    if (isBalanceSystemCategory(tx.category)) continue;
    if (tx.type === 'transfer') {
      if (!resolveTransferCountsAsCashflow(tx, resolvedAccountTypeMap)) continue;
      const fromCode = resolveTransactionCurrency(tx, accountCurrencyMap);
      const fromBucket = ensureBucket(fromCode);
      if (tx.amount > 0) fromBucket.monthlyExpense += tx.amount;
      if (tx.fee && tx.fee > 0) fromBucket.monthlyExpense += tx.fee;

      const toCode = tx.toAccountId
        ? normalizeCurrencyCode(accountCurrencyMap.get(tx.toAccountId))
        : fromCode;
      const toBucket = ensureBucket(toCode);
      const destAmount = getTransferDestinationAmount(tx);
      if (destAmount > 0) toBucket.monthlyIncome += destAmount;
      continue;
    }

    const code = resolveTransactionCurrency(tx, accountCurrencyMap);
    const bucket = ensureBucket(code);
    if (tx.type === 'income') {
      const effectiveAmount = getEffectiveTransactionAmount(tx, dayTradeExclusions, remainderTxIds);
      if (effectiveAmount > 0) bucket.monthlyIncome += effectiveAmount;
    } else if (tx.type === 'expense') {
      const effectiveAmount = getEffectiveTransactionAmount(tx, dayTradeExclusions, remainderTxIds);
      if (effectiveAmount > 0) bucket.monthlyExpense += effectiveAmount;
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
      ...(postingBalances
        ? { pendingSettlement: roundMoney2(b.pendingSettlement ?? 0) }
        : {}),
      monthlyIncome: roundMoney2(b.monthlyIncome),
      monthlyExpense: roundMoney2(b.monthlyExpense),
      monthlyNet: roundMoney2(b.monthlyIncome - b.monthlyExpense),
    };
  });
}

export interface AccountMonthlyStats {
  monthlyIncome: number;
  monthlyExpense: number;
  monthlyNet: number;
  monthlyTransferIn: number;
  monthlyTransferOut: number;
}

/**
 * Computes monthly income, expense (incl. outgoing transfer amounts/fees when countsAsCashflow=true),
 * net cashflow, and separate transfer-in / transfer-out totals for a single account.
 */
export function computeAccountMonthlyStats(
  accountId: string,
  transactions: Transaction[],
  monthPrefix: string,
  dayTradeExclusions?: ReadonlyMap<string, number>,
  remainderTxIds?: ReadonlySet<string>,
  accountTypeMap?: ReadonlyMap<string, AccountType>,
  stockById?: ReadonlyMap<string, StockTrade>,
  holidaysByMarket?: MarketHolidaysByMarketInput
): AccountMonthlyStats {
  let monthlyIncome = 0;
  let monthlyExpense = 0;
  let monthlyTransferIn = 0;
  let monthlyTransferOut = 0;

  for (const tx of transactions) {
    const effectiveDate = stockById ? getPostingDate(tx, stockById, holidaysByMarket) : tx.date;
    if (!effectiveDate.startsWith(monthPrefix)) continue;

    if (tx.type === 'transfer') {
      const counts = resolveTransferCountsAsCashflow(tx, accountTypeMap);
      if (tx.accountId === accountId) {
        monthlyTransferOut += tx.amount;
        if (counts) {
          if (tx.amount > 0) monthlyExpense += tx.amount;
          if (tx.fee && tx.fee > 0) {
            monthlyExpense += tx.fee;
          }
        }
      }
      if (tx.toAccountId === accountId) {
        const credited = getTransferDestinationAmount(tx);
        monthlyTransferIn += credited;
        if (counts && credited > 0) {
          monthlyIncome += credited;
        }
      }
      continue;
    }

    if (tx.accountId !== accountId) continue;
    if (isBalanceSystemCategory(tx.category)) continue;

    const effectiveAmount = getEffectiveTransactionAmount(
      tx,
      dayTradeExclusions,
      remainderTxIds
    );
    if (effectiveAmount <= 0) continue;

    if (tx.type === 'income') {
      monthlyIncome += effectiveAmount;
    } else if (tx.type === 'expense') {
      monthlyExpense += effectiveAmount;
    }
  }

  return {
    monthlyIncome: roundMoney2(monthlyIncome),
    monthlyExpense: roundMoney2(monthlyExpense),
    monthlyNet: roundMoney2(monthlyIncome - monthlyExpense),
    monthlyTransferIn: roundMoney2(monthlyTransferIn),
    monthlyTransferOut: roundMoney2(monthlyTransferOut),
  };
}

/**
 * Assigns distinct colors to a list of category names deterministically (independent of amounts/ranking).
 * Fixed reserved transfer categories always claim their preset colors first.
 */
function buildDistinctCategoryColorMap(categories: string[]): Map<string, string> {
  const map = new Map<string, string>();
  const usedColors = new Set<string>();
  const sortedNames = categories.slice().sort((a, b) => a.localeCompare(b, 'zh-Hant'));

  for (const fixedName of [TRANSFER_OUT_CATEGORY, TRANSFER_IN_CATEGORY]) {
    if (sortedNames.includes(fixedName)) {
      const fixedColor = DEFAULT_CATEGORY_COLOR_MAP[fixedName] ?? getCategoryChartColor(fixedName);
      map.set(fixedName, fixedColor);
      usedColors.add(fixedColor);
    }
  }

  for (const name of sortedNames) {
    if (map.has(name)) continue;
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
 * Includes transfers with countsAsCashflow=true as '帳戶互轉(轉出)' (expense) / '帳戶互轉(轉入)' (income).
 * Automatically excludes '初始餘額', '餘額校正', '當沖損益', credit card repayments (default), and day-trade portions.
 */
export function computeCategoryBreakdown(
  transactions: Transaction[],
  monthPrefix: string,
  kind: CategoryKind,
  currencyFilter?: string,
  accountCurrencyMap?: Map<string, string>,
  dayTradeExclusions?: ReadonlyMap<string, number>,
  remainderTxIds?: ReadonlySet<string>,
  accountTypeMap?: ReadonlyMap<string, AccountType>,
  scopedAccountId?: string,
  stockById?: ReadonlyMap<string, StockTrade>,
  holidaysByMarket?: MarketHolidaysByMarketInput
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
    const effectiveDate = stockById ? getPostingDate(tx, stockById, holidaysByMarket) : tx.date;
    if (!effectiveDate.startsWith(monthPrefix)) continue;

    if (tx.type === 'transfer' && (kind === 'expense' || kind === 'income')) {
      if (!resolveTransferCountsAsCashflow(tx, accountTypeMap)) continue;
      if (kind === 'expense') {
        if (scopedAccountId && tx.accountId !== scopedAccountId) continue;
        if (!Number.isFinite(tx.amount) || tx.amount <= 0) continue;
        if (targetCurrency && accountCurrencyMap) {
          if (resolveTransactionCurrency(tx, accountCurrencyMap) !== targetCurrency) {
            continue;
          }
        }
        const existing = categoryTotals.get(TRANSFER_OUT_CATEGORY) ?? { amount: 0, count: 0 };
        existing.amount += tx.amount;
        existing.count += 1;
        categoryTotals.set(TRANSFER_OUT_CATEGORY, existing);
        totalAmount += tx.amount;
      } else {
        if (scopedAccountId && tx.toAccountId !== scopedAccountId) continue;
        const destAmount = getTransferDestinationAmount(tx);
        if (!Number.isFinite(destAmount) || destAmount <= 0) continue;
        if (targetCurrency && accountCurrencyMap) {
          const toCode = tx.toAccountId
            ? normalizeCurrencyCode(accountCurrencyMap.get(tx.toAccountId))
            : resolveTransactionCurrency(tx, accountCurrencyMap);
          if (toCode !== targetCurrency) {
            continue;
          }
        }
        const existing = categoryTotals.get(TRANSFER_IN_CATEGORY) ?? { amount: 0, count: 0 };
        existing.amount += destAmount;
        existing.count += 1;
        categoryTotals.set(TRANSFER_IN_CATEGORY, existing);
        totalAmount += destAmount;
      }
      continue;
    }

    if (tx.type !== kind) continue;
    if (scopedAccountId && tx.accountId !== scopedAccountId) continue;
    if (isBalanceSystemCategory(tx.category)) continue;
    if (!Number.isFinite(tx.amount) || tx.amount <= 0) continue;
    if (targetCurrency && accountCurrencyMap) {
      if (resolveTransactionCurrency(tx, accountCurrencyMap) !== targetCurrency) {
        continue;
      }
    }

    const effectiveAmount = getEffectiveTransactionAmount(
      tx,
      dayTradeExclusions,
      remainderTxIds
    );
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
    amount: roundMoney2(info.amount),
    count: info.count,
    percentage: totalAmount > 0 ? (info.amount / totalAmount) * 100 : 0,
    color: colorMap.get(category) ?? getCategoryChartColor(category),
  }));

  return { slices, totalAmount: roundMoney2(totalAmount) };
}

/**
 * Aggregates expense transactions for the selected YYYY-MM month by category.
 * Includes outgoing transfers with countsAsCashflow=true as '帳戶互轉(轉出)'.
 * Automatically excludes 'income', '初始餘額', '餘額校正', '當沖損益', and day-trade portions.
 */
export function computeExpenseBreakdown(
  transactions: Transaction[],
  monthPrefix: string,
  currencyFilter?: string,
  accountCurrencyMap?: Map<string, string>,
  dayTradeExclusions?: ReadonlyMap<string, number>,
  remainderTxIds?: ReadonlySet<string>,
  accountTypeMap?: ReadonlyMap<string, AccountType>,
  scopedAccountId?: string,
  stockById?: ReadonlyMap<string, StockTrade>,
  holidaysByMarket?: MarketHolidaysByMarketInput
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
    dayTradeExclusions,
    remainderTxIds,
    accountTypeMap,
    scopedAccountId,
    stockById,
    holidaysByMarket
  );
  return { slices, totalExpense: totalAmount };
}

/**
 * Aggregates income transactions for the selected YYYY-MM month by category.
 * Includes incoming transfers with countsAsCashflow=true as '帳戶互轉(轉入)'.
 * Automatically excludes 'expense', '初始餘額', '餘額校正', '當沖損益', and day-trade portions.
 */
export function computeIncomeBreakdown(
  transactions: Transaction[],
  monthPrefix: string,
  currencyFilter?: string,
  accountCurrencyMap?: Map<string, string>,
  dayTradeExclusions?: ReadonlyMap<string, number>,
  remainderTxIds?: ReadonlySet<string>,
  accountTypeMap?: ReadonlyMap<string, AccountType>,
  scopedAccountId?: string,
  stockById?: ReadonlyMap<string, StockTrade>,
  holidaysByMarket?: MarketHolidaysByMarketInput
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
    dayTradeExclusions,
    remainderTxIds,
    accountTypeMap,
    scopedAccountId,
    stockById,
    holidaysByMarket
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
 * skipping Saturdays, Sundays, and any provided market holidays.
 */
export function computeSettlementDate(
  tradeDate: string,
  settleDays: number = 2,
  holidays?: HolidayDateListInput
): string {
  return computeSettleDate(tradeDate, normalizeStockSettleDays(settleDays), holidays);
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
    market?: StockMarket;
    currency?: string;
    fxRate?: number;
    settleDateOverride?: string | null;
    settleDateSource?: 'auto' | 'manual';
  },
  accountId: string,
  accountCurrency?: string,
  holidays?: HolidayDateListInput
): Omit<Transaction, 'id' | 'createdAt'> | null {
  if (!accountId) return null;
  const gross = trade.shares * trade.price;
  const fee = trade.fee ?? 0;
  const tax = trade.tax ?? 0;
  const sym = trade.symbol.trim().toUpperCase();
  const label = trade.name?.trim() ? `${sym} ${trade.name.trim()}` : sym;
  const stockTradeField = trade.id ? { stockTradeId: trade.id } : {};
  const settlementDate =
    resolveTradeSettleDate(trade, holidays ? { [trade.market || 'TW']: holidays } : undefined) ||
    computeSettlementDate(trade.date, trade.settleDays ?? 2, holidays);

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
  buyShares: number;
  sellShares: number;
  matchedShares: number;
  buyGross: number;
  buyCost: number;
  buyTotal: number;
  sellGross: number;
  sellCost: number;
  sellTotal: number;
  grossPnL: number;
  dayTradeFee: number;
  netPnL: number;
  excessBuyShares: number;
  excessBuyCost: number;
  excessSellShares: number;
}

function roundShares6(value: number): number {
  const rounded = Math.round(value * 1_000_000) / 1_000_000;
  return Math.abs(rounded) <= 1e-9 ? 0 : rounded;
}

/**
 * Pure preview calculation for a day-trade pair with independent buy & sell shares.
 */
export function computeDayTradePairPreview(params: {
  buyShares: number;
  sellShares: number;
  buyPrice: number;
  buyFee: number;
  buyTax: number;
  sellPrice: number;
  sellFee: number;
  sellTax: number;
}): DayTradePairPreview {
  const buyShares =
    params.buyShares > 0 && Number.isFinite(params.buyShares) ? params.buyShares : 0;
  const sellShares =
    params.sellShares > 0 && Number.isFinite(params.sellShares) ? params.sellShares : 0;
  const buyPrice = params.buyPrice > 0 && Number.isFinite(params.buyPrice) ? params.buyPrice : 0;
  const sellPrice = params.sellPrice > 0 && Number.isFinite(params.sellPrice) ? params.sellPrice : 0;
  const buyFee = params.buyFee >= 0 && Number.isFinite(params.buyFee) ? params.buyFee : 0;
  const buyTax = params.buyTax >= 0 && Number.isFinite(params.buyTax) ? params.buyTax : 0;
  const sellFee = params.sellFee >= 0 && Number.isFinite(params.sellFee) ? params.sellFee : 0;
  const sellTax = params.sellTax >= 0 && Number.isFinite(params.sellTax) ? params.sellTax : 0;

  const buyGross = roundMoney2(buyShares * buyPrice);
  const buyCost = roundMoney2(buyFee + buyTax);
  const buyTotal = roundMoney2(buyGross + buyCost);
  const sellGross = roundMoney2(sellShares * sellPrice);
  const sellCost = roundMoney2(sellFee + sellTax);
  const sellTotal = roundMoney2(Math.max(0, sellGross - sellCost));

  const matchedShares = Math.min(buyShares, sellShares);
  const grossPnL = roundMoney2(matchedShares * (sellPrice - buyPrice));
  const buyFeeRatio = buyShares > 0 ? matchedShares / buyShares : 0;
  const sellFeeRatio = sellShares > 0 ? matchedShares / sellShares : 0;
  const dayTradeFee = roundMoney2(buyCost * buyFeeRatio + sellCost * sellFeeRatio);
  const netPnL = roundMoney2(grossPnL - dayTradeFee);

  const excessBuyShares = roundShares6(Math.max(0, buyShares - sellShares));
  const excessSellShares = roundShares6(Math.max(0, sellShares - buyShares));
  const excessBuyCost =
    excessBuyShares > 0 && buyShares > 0
      ? roundMoney2((buyGross + buyCost) * (excessBuyShares / buyShares))
      : 0;

  return {
    buyShares,
    sellShares,
    matchedShares,
    buyGross,
    buyCost,
    buyTotal,
    sellGross,
    sellCost,
    sellTotal,
    grossPnL,
    dayTradeFee,
    netPnL,
    excessBuyShares,
    excessBuyCost,
    excessSellShares,
  };
}

export interface DayTradePairInventoryValidation {
  valid: boolean;
  availableShares: number;
  message?: string;
}

/**
 * Validates that a day-trade pair does not oversell on its trade date (counting its own
 * buy leg before its sell leg and excluding future trades), and when editing/existing
 * pairs are involved, ensures subsequent trades do not dip below zero inventory.
 */
export function validateDayTradePairInventory(
  existingTrades: StockTrade[],
  input: {
    symbol: string;
    currency?: string;
    date: string;
    buyShares: number;
    sellShares: number;
    excludePairId?: string | null;
  }
): DayTradePairInventoryValidation {
  const sym = input.symbol.trim().toUpperCase();
  const cur = normalizeCurrencyCode(input.currency);
  const withoutPair = input.excludePairId
    ? existingTrades.filter((t) => t.pairId !== input.excludePairId)
    : existingTrades;

  const priorTrades = withoutPair.filter(
    (t) =>
      t.symbol.trim().toUpperCase() === sym &&
      normalizeCurrencyCode(t.currency) === cur &&
      t.date <= input.date
  );

  const priorPortfolio = computeStockPortfolio(priorTrades, {});
  const heldBeforePair =
    priorPortfolio.holdings.find((h) => h.symbol === sym && h.currency === cur)?.shares ?? 0;
  const availableShares = roundShares6(heldBeforePair + input.buyShares);

  if (input.sellShares > input.buyShares + 1e-9 && input.sellShares > availableShares + 1e-9) {
    return {
      valid: false,
      availableShares,
      message: `賣出股數超過可賣庫存:目前可賣 ${availableShares.toLocaleString('zh-TW')} 股`,
    };
  }

  // Also ensure subsequent dates won't drop below zero (e.g., when editing a pair's excess buy downward).
  if (input.excludePairId) {
    const simulatedPairTrades: StockTrade[] = [
      {
        id: '__dt_pair_buy__',
        symbol: sym,
        name: sym,
        date: input.date,
        side: 'buy',
        shares: input.buyShares,
        price: 0,
        fee: 0,
        tax: 0,
        currency: cur,
        session: 'regular',
        tradeTime: '00:00:00',
        createdAt: '0000-01-01T00:00:00.000Z',
      },
      {
        id: '__dt_pair_sell__',
        symbol: sym,
        name: sym,
        date: input.date,
        side: 'sell',
        shares: input.sellShares,
        price: 0,
        fee: 0,
        tax: 0,
        currency: cur,
        session: 'regular',
        tradeTime: '00:00:01',
        createdAt: '0000-01-01T00:00:01.000Z',
      },
    ];
    const targetSymbols = Array.from(
      new Set([
        sym,
        ...existingTrades
          .filter((t) => t.pairId === input.excludePairId)
          .map((t) => t.symbol.trim().toUpperCase()),
      ])
    );
    const chrono = validateStockTradesChronology(
      [...withoutPair, ...simulatedPairTrades],
      targetSymbols
    );
    if (!chrono.valid) {
      return {
        valid: false,
        availableShares,
        message: chrono.message,
      };
    }
  }

  return { valid: true, availableShares };
}

/**
 * Validates that deleting all legs of a day-trade pair will not cause negative
 * inventory for any affected symbol.
 */
export function validateDeleteDayTradePair(
  trades: StockTrade[],
  pairId: string
): StockChronologyValidation {
  const pairMembers = trades.filter((t) => t.pairId === pairId);
  if (pairMembers.length === 0) return { valid: true };
  const targetSymbols = Array.from(new Set(pairMembers.map((t) => t.symbol)));
  const remaining = trades.filter((t) => t.pairId !== pairId);
  return validateStockTradesChronology(remaining, targetSymbols);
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
  settleDateOverride?: string | null;
  settleDateSource?: 'auto' | 'manual';
  buyShares: string | number;
  sellShares: string | number;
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

  const buySharesCheck = validateStockShares(input.buyShares, input.market);
  if (buySharesCheck.valid === false) {
    return { valid: false, message: `買進${buySharesCheck.message}` };
  }

  const buyPriceCheck = validateStockUnitPrice(input.buyPrice, 'buy');
  if (buyPriceCheck.valid === false) {
    return { valid: false, message: `買進${buyPriceCheck.message}` };
  }

  const buyFeeCheck = parseStockFeeAndTax(input.buyFee, 'buy');
  if (buyFeeCheck.valid === false) {
    return { valid: false, message: `買進${buyFeeCheck.message}` };
  }

  const sellSharesCheck = validateStockShares(input.sellShares, input.market);
  if (sellSharesCheck.valid === false) {
    return { valid: false, message: `賣出${sellSharesCheck.message}` };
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
  const cleanOverride =
    input.settleDateSource === 'manual' &&
    typeof input.settleDateOverride === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(input.settleDateOverride.trim())
      ? input.settleDateOverride.trim().slice(0, 10)
      : null;
  const settleDateSource = cleanOverride ? 'manual' : 'auto';

  const shared = {
    symbol: sym,
    name: trimmedName,
    date: input.date,
    settleDays,
    settleDateOverride: cleanOverride,
    settleDateSource,
    market,
    currency,
    fxRate: resolvedFxRate,
    session,
    ...(input.pairId ? { pairId: input.pairId } : {}),
    note: trimmedNote,
  } as const;

  return {
    valid: true,
    ...(input.pairId ? { pairId: input.pairId } : {}),
    buy: {
      ...shared,
      side: 'buy',
      shares: buySharesCheck.shares,
      price: buyPriceCheck.price,
      fee: buyFeeCheck.fee,
      tax: buyFeeCheck.tax,
      ...(buyTime ? { tradeTime: buyTime } : {}),
    },
    sell: {
      ...shared,
      side: 'sell',
      shares: sellSharesCheck.shares,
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

export interface DayTradeLinkedTxPayloads {
  netTx: Omit<Transaction, 'id' | 'createdAt'> | null;
  excessTx: Omit<Transaction, 'id' | 'createdAt'> | null;
  excessLeg: 'buy' | 'sell' | null;
}

/**
 * Builds linked cashflow transactions for a day-trade pair:
 * - Matched M = min(buyShares, sellShares) writes ONE '當沖損益' transaction pointing to
 *   the buy leg (income if net >= 0, expense if net < 0, omitted if net === 0).
 * - Remainder shares (if buyShares !== sellShares) write ONE normal '投資交易' buy/sell
 *   transaction with prorated fee & tax (pointing to the excess side's trade id).
 * Returns null if cross-currency link is missing a valid positive fxRate.
 */
export function createDayTradePairLinkedTransactionPayloads(
  buyTrade: Pick<
    StockTrade,
    'symbol' | 'name' | 'date' | 'shares' | 'price' | 'fee' | 'tax'
  > & {
    id?: string;
    settleDays?: 1 | 2;
    market?: StockMarket;
    currency?: string;
    fxRate?: number;
    settleDateOverride?: string | null;
    settleDateSource?: 'auto' | 'manual';
  },
  sellTrade: Pick<
    StockTrade,
    'symbol' | 'name' | 'date' | 'shares' | 'price' | 'fee' | 'tax'
  > & {
    id?: string;
    settleDays?: 1 | 2;
    market?: StockMarket;
    currency?: string;
    fxRate?: number;
    settleDateOverride?: string | null;
    settleDateSource?: 'auto' | 'manual';
  },
  accountId: string,
  accountCurrency?: string,
  holidays?: HolidayDateListInput
): DayTradeLinkedTxPayloads | null {
  if (!accountId) {
    return { netTx: null, excessTx: null, excessLeg: null };
  }

  const tradeCur = normalizeCurrencyCode(buyTrade.currency);
  const accCur = accountCurrency ? normalizeCurrencyCode(accountCurrency) : tradeCur;
  const isCrossCurrency = tradeCur !== accCur;
  const rawFxRate = buyTrade.fxRate;
  const effectiveFxRate = isCrossCurrency
    ? rawFxRate != null && Number.isFinite(rawFxRate) && rawFxRate > 0
      ? rawFxRate
      : null
    : 1;

  if (effectiveFxRate === null) return null;

  const preview = computeDayTradePairPreview({
    buyShares: buyTrade.shares,
    sellShares: sellTrade.shares,
    buyPrice: buyTrade.price,
    buyFee: buyTrade.fee ?? 0,
    buyTax: buyTrade.tax ?? 0,
    sellPrice: sellTrade.price,
    sellFee: sellTrade.fee ?? 0,
    sellTax: sellTrade.tax ?? 0,
  });

  const sym = buyTrade.symbol.trim().toUpperCase();
  const label =
    buyTrade.name?.trim() && buyTrade.name.trim() !== sym
      ? `${sym} ${buyTrade.name.trim()}`
      : sym;
  const repTrade =
    buyTrade.settleDateOverride && buyTrade.settleDateSource !== 'auto'
      ? buyTrade
      : sellTrade.settleDateOverride && sellTrade.settleDateSource !== 'auto'
      ? sellTrade
      : buyTrade;
  const settlementDate =
    resolveTradeSettleDate(
      { ...repTrade, side: 'buy' },
      holidays ? { [repTrade.market || 'TW']: holidays } : undefined
    ) || computeSettlementDate(buyTrade.date, buyTrade.settleDays ?? 2, holidays);
  const fxNoteSuffix = isCrossCurrency
    ? `，${tradeCur} 匯率 ${effectiveFxRate} 兌 ${accCur}`
    : '';

  let netTx: Omit<Transaction, 'id' | 'createdAt'> | null = null;
  if (preview.matchedShares > 0) {
    const netAmount = roundMoney2(Math.abs(preview.netPnL) * effectiveFxRate);
    if (netAmount > 0) {
      netTx = {
        date: settlementDate,
        type: preview.netPnL >= 0 ? 'income' : 'expense',
        amount: netAmount,
        fee: 0,
        accountId,
        ...(buyTrade.id ? { stockTradeId: buyTrade.id } : {}),
        category: DAY_TRADE_PNL_CATEGORY,
        note: `${label} 當沖淨損益 ${preview.matchedShares} 股 · 買 ${buyTrade.shares} 賣 ${sellTrade.shares}${fxNoteSuffix}`,
      };
    }
  }

  let excessTx: Omit<Transaction, 'id' | 'createdAt'> | null = null;
  let excessLeg: 'buy' | 'sell' | null = null;

  if (preview.excessBuyShares > 0 && buyTrade.shares > 0) {
    const ratio = preview.excessBuyShares / buyTrade.shares;
    const remFee = roundMoney2((buyTrade.fee ?? 0) * ratio);
    const remTax = roundMoney2((buyTrade.tax ?? 0) * ratio);
    const remGross = preview.excessBuyShares * buyTrade.price;
    const remTotalCost = ((buyTrade.fee ?? 0) + (buyTrade.tax ?? 0)) * ratio;
    const remAmount = roundMoney2((remGross + remTotalCost) * effectiveFxRate);
    if (remAmount > 0) {
      const costNote = remTax > 0 ? `含手續費 ${remFee}、稅 ${remTax}` : `含手續費 ${remFee}`;
      excessLeg = 'buy';
      excessTx = {
        date: settlementDate,
        type: 'expense',
        amount: remAmount,
        fee: 0,
        accountId,
        ...(buyTrade.id ? { stockTradeId: buyTrade.id } : {}),
        category: STOCK_TRADE_CATEGORY,
        note: `${label} 買入 ${preview.excessBuyShares} 股 @ ${buyTrade.price}（${costNote}${fxNoteSuffix}，當沖剩餘持股）`,
      };
    }
  } else if (preview.excessSellShares > 0 && sellTrade.shares > 0) {
    const ratio = preview.excessSellShares / sellTrade.shares;
    const remFee = roundMoney2((sellTrade.fee ?? 0) * ratio);
    const remTax = roundMoney2((sellTrade.tax ?? 0) * ratio);
    const remGross = preview.excessSellShares * sellTrade.price;
    const remTotalCost = ((sellTrade.fee ?? 0) + (sellTrade.tax ?? 0)) * ratio;
    const remAmount = roundMoney2((remGross - remTotalCost) * effectiveFxRate);
    if (remAmount > 0) {
      excessLeg = 'sell';
      excessTx = {
        date: settlementDate,
        type: 'income',
        amount: remAmount,
        fee: 0,
        accountId,
        ...(sellTrade.id ? { stockTradeId: sellTrade.id } : {}),
        category: STOCK_TRADE_CATEGORY,
        note: `${label} 賣出 ${preview.excessSellShares} 股 @ ${sellTrade.price}（扣手續費 ${remFee}、稅 ${remTax}${fxNoteSuffix}，當沖剩餘賣出）`,
      };
    }
  }

  return { netTx, excessTx, excessLeg };
}

/**
 * Local atomic helper: validates and adds both legs of a day-trade pair plus optional
 * linked transactions (e.g. net PnL and/or excess remainder) together.
 */
export function addDayTradePairWithLinkedLocal(
  state: StockLinkedLocalState,
  buyTrade: StockTrade,
  sellTrade: StockTrade,
  netLinkedTx: Transaction | null,
  excessLinkedTx: Transaction | null = null
): StockLinkedLocalState {
  if (!buyTrade.pairId || buyTrade.pairId !== sellTrade.pairId) {
    throw new Error('當沖兩筆交易必須使用相同的 pairId');
  }
  if (buyTrade.side !== 'buy' || sellTrade.side !== 'sell') {
    throw new Error('當沖組合必須包含一筆買進與一筆賣出');
  }
  if (buyTrade.shares <= 0 || sellTrade.shares <= 0) {
    throw new Error('當沖買進與賣出股數都必須大於 0');
  }
  const invCheck = validateDayTradePairInventory(state.stockTrades, {
    symbol: buyTrade.symbol,
    currency: buyTrade.currency,
    date: buyTrade.date,
    buyShares: buyTrade.shares,
    sellShares: sellTrade.shares,
  });
  if (!invCheck.valid) {
    throw new Error(invCheck.message ?? '賣出股數超過可賣庫存');
  }

  const linkedTxs = [netLinkedTx, excessLinkedTx].filter(
    (tx): tx is Transaction => Boolean(tx)
  );
  if (netLinkedTx && netLinkedTx.stockTradeId !== buyTrade.id) {
    throw new Error('當沖淨損益交易必須連動該組的買進交易');
  }
  if (
    excessLinkedTx &&
    excessLinkedTx.stockTradeId !== buyTrade.id &&
    excessLinkedTx.stockTradeId !== sellTrade.id
  ) {
    throw new Error('當沖剩餘交易必須連動該組的買進或賣出交易');
  }
  return {
    accounts:
      linkedTxs.length > 0
        ? applyTransactionsBatchToAccounts(state.accounts, linkedTxs, 1)
        : state.accounts,
    transactions:
      linkedTxs.length > 0
        ? [...linkedTxs, ...state.transactions]
        : state.transactions,
    stockTrades: [buyTrade, sellTrade, ...state.stockTrades],
  };
}

/**
 * Local atomic helper: updates both legs of a day-trade pair and replaces ALL linked
 * transactions for that pair in one pure transition (preventing orphaned single-leg txs).
 */
export function updateDayTradePairWithLinkedLocal(
  state: StockLinkedLocalState,
  updatedBuy: StockTrade,
  updatedSell: StockTrade,
  linkedAccountId?: string,
  newNetLinkedTx?: Transaction | null,
  newExcessLinkedTx?: Transaction | null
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
  if (updatedBuy.shares <= 0 || updatedSell.shares <= 0) {
    throw new Error('當沖買進與賣出股數都必須大於 0');
  }
  const invCheck = validateDayTradePairInventory(state.stockTrades, {
    symbol: updatedBuy.symbol,
    currency: updatedBuy.currency,
    date: updatedBuy.date,
    buyShares: updatedBuy.shares,
    sellShares: updatedSell.shares,
    excludePairId: pairId,
  });
  if (!invCheck.valid) {
    throw new Error(invCheck.message ?? '賣出股數超過可賣庫存');
  }

  const pairTradeIds = new Set([existingPair.buy.id, existingPair.sell.id]);
  const oldLinkedTxs = state.transactions.filter(
    (t) => t.stockTradeId && pairTradeIds.has(t.stockTradeId)
  );
  const remainingTxs = state.transactions.filter(
    (t) => !t.stockTradeId || !pairTradeIds.has(t.stockTradeId)
  );
  let nextAccounts =
    oldLinkedTxs.length > 0
      ? applyTransactionsBatchToAccounts(state.accounts, oldLinkedTxs, -1)
      : state.accounts;

  const replacementTxs: Transaction[] = [];
  if (linkedAccountId) {
    const newList = [newNetLinkedTx, newExcessLinkedTx].filter(
      (tx): tx is Transaction => Boolean(tx)
    );
    if (newList.length > 0) {
      replacementTxs.push(...newList);
    } else if (newNetLinkedTx === undefined && newExcessLinkedTx === undefined) {
      const destAccount = nextAccounts.find((a) => a.id === linkedAccountId);
      const built = createDayTradePairLinkedTransactionPayloads(
        updatedBuy,
        updatedSell,
        linkedAccountId,
        destAccount?.currency
      );
      const nowIso = new Date().toISOString();
      if (built?.netTx) {
        replacementTxs.push({
          ...built.netTx,
          id: `${updatedBuy.id}_dt_net`,
          stockTradeId: updatedBuy.id,
          createdAt: nowIso,
        });
      }
      if (built?.excessTx) {
        const targetId = built.excessLeg === 'sell' ? updatedSell.id : updatedBuy.id;
        replacementTxs.push({
          ...built.excessTx,
          id: `${targetId}_dt_excess`,
          stockTradeId: targetId,
          createdAt: nowIso,
        });
      }
    }
  }

  if (replacementTxs.length > 0) {
    nextAccounts = applyTransactionsBatchToAccounts(nextAccounts, replacementTxs, 1);
  }

  return {
    accounts: nextAccounts,
    transactions: [...replacementTxs, ...remainingTxs],
    stockTrades: state.stockTrades.map((t) => {
      if (t.id === updatedBuy.id) return updatedBuy;
      if (t.id === updatedSell.id) return updatedSell;
      return t;
    }),
  };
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

/**
 * Sentinel value representing "全部月份" in stock trade history month filter.
 * Empty string aligns natively with MonthPickerField's allowEmpty contract.
 */
export const ALL_STOCK_MONTHS = '';

/**
 * Returns unique YYYY-MM months present in stock trades plus `currentMonth`,
 * sorted newest to oldest (descending).
 */
export function buildStockTradeAvailableMonths(
  trades: StockTrade[],
  currentMonth: string
): string[] {
  const monthSet = new Set<string>();
  if (/^\d{4}-\d{2}$/.test(currentMonth)) {
    monthSet.add(currentMonth);
  }
  for (const t of trades) {
    const ym = t.date?.slice(0, 7);
    if (ym && /^\d{4}-\d{2}$/.test(ym)) {
      monthSet.add(ym);
    }
  }
  return Array.from(monthSet).sort((a, b) => b.localeCompare(a));
}

/**
 * Steps to the previous (-1, older) or next (1, newer) month inside descending `availableMonths`.
 * Handles intermediate months not present in `availableMonths` gracefully.
 */
export function stepStockTradeMonth(
  currentSelection: string,
  availableMonths: string[],
  delta: -1 | 1
): string {
  if (!currentSelection || availableMonths.length === 0) return currentSelection;
  if (delta === -1) {
    const older = availableMonths.find((m) => m < currentSelection);
    return older ?? currentSelection;
  }
  for (let i = availableMonths.length - 1; i >= 0; i -= 1) {
    if (availableMonths[i] > currentSelection) {
      return availableMonths[i];
    }
  }
  return currentSelection;
}

/**
 * Filters stock trades first by month (`''` = all months), then by search keyword
 * (matching symbol, name, or note case-insensitively), sorted newest-first using
 * the existing chronological comparator.
 */
export function filterStockTradesByMonthAndSearch(
  trades: StockTrade[],
  monthFilter: string,
  search = ''
): StockTrade[] {
  const activeMonth = monthFilter.trim();
  const q = search.trim().toLowerCase();
  return trades
    .filter((t) => {
      if (activeMonth && !t.date.startsWith(activeMonth)) return false;
      if (!q) return true;
      return (
        t.symbol.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        (t.note ?? '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => compareStockTradesChronologically(b, a));
}

export interface StockTradeCurrencyPeriodStats {
  currency: string;
  count: number;
  buyTotal: number;
  sellTotal: number;
  dividendTotal: number;
}

export interface StockTradePeriodStats {
  count: number;
  byCurrency: StockTradeCurrencyPeriodStats[];
}

/**
 * Computes trade count and settlement/dividend totals grouped strictly by currency
 * for the provided list of stock trades.
 */
export function computeStockTradePeriodStats(
  trades: StockTrade[]
): StockTradePeriodStats {
  const map = new Map<string, StockTradeCurrencyPeriodStats>();

  for (const t of trades) {
    const cur = normalizeCurrencyCode(t.currency);
    let bucket = map.get(cur);
    if (!bucket) {
      bucket = {
        currency: cur,
        count: 0,
        buyTotal: 0,
        sellTotal: 0,
        dividendTotal: 0,
      };
      map.set(cur, bucket);
    }

    const gross = t.shares * t.price;
    const fee = t.fee ?? 0;
    const tax = t.tax ?? 0;
    bucket.count += 1;

    if (t.side === 'buy') {
      bucket.buyTotal += gross + fee + tax;
    } else if (t.side === 'sell') {
      bucket.sellTotal += gross - fee - tax;
    } else {
      bucket.dividendTotal += gross - fee - tax;
    }
  }

  const orderedCurrencies = getCurrencyLabelOrder(Array.from(map.keys()));
  const byCurrency = orderedCurrencies.map((cur) => {
    const b = map.get(cur)!;
    return {
      currency: cur,
      count: b.count,
      buyTotal: roundMoney2(b.buyTotal),
      sellTotal: roundMoney2(b.sellTotal),
      dividendTotal: roundMoney2(b.dividendTotal),
    };
  });

  return {
    count: trades.length,
    byCurrency,
  };
}

export interface LinkedStockDateInfo {
  tradeDate: string;
  postingDate: string;
  isDefaultSettleDays: boolean;
  tradeSettleText: string | null;
}

export interface MergedDayTradeRawLeg {
  id: string;
  date: string; // 成交日
  side: 'buy' | 'sell';
  symbol: string;
  name: string;
  shares: number;
  price: number;
  fee: number;
  tax: number;
  amount: number;
  currency: string;
  note?: string;
  noteText: string;
  isPendingSettlement: false;
  dateInfo: null;
  canEdit: false;
  canDelete: false;
  readOnly: true;
}

export type TransactionDisplayRow =
  | {
      kind: 'transaction';
      id: string;
      date: string; // 顯示日期（非當沖股票交易為成交日；當沖損益／股利／一般交易為入帳日）
      postingDate: string; // 入帳日（交割日）—用於月份篩選、排序與待交割判斷
      sortCreatedAt: string;
      type: TransactionType;
      category: string;
      tx: Transaction;
      displayAmount: number;
      excludedDayTradeAmount: number;
      isDayTradeRemainder: boolean;
      remainderShares?: number;
      originalShares?: number;
      isPendingSettlement: boolean;
      stockDateInfo: LinkedStockDateInfo | null;
      canEdit: true;
      canDelete: true;
    }
  | {
      kind: 'merged-daytrade';
      id: string;
      date: string; // 交割日
      postingDate: string; // 交割日
      sortCreatedAt: string;
      type: 'income' | 'expense';
      category: string;
      symbol: string;
      name: string;
      matchedShares: number;
      signedNetPnL: number;
      amount: number;
      currency: string;
      accountId: string | null;
      accountName?: string;
      accountIds: string[];
      accountLabels: string[];
      displayTitle: string;
      tradeSettleText: string | null;
      isDefaultSettleDays: boolean;
      isPendingSettlement: boolean;
      rawLegs: MergedDayTradeRawLeg[];
      canEdit: false;
      canDelete: false;
    };

/**
 * Computes posting-date & settlement label metadata for a stock-linked transaction.
 * Does not mutate any transaction data; missing settleDays defaults to T+2.
 */
export function getLinkedStockDateInfo(
  tx: Pick<Transaction, 'date' | 'stockTradeId'> & { category?: string },
  stockById: ReadonlyMap<string, StockTrade>,
  holidaysByMarket?: MarketHolidaysByMarketInput
): LinkedStockDateInfo | null {
  if (!tx.stockTradeId) return null;
  const trade = stockById.get(tx.stockTradeId);
  if (!trade || trade.side === 'dividend' || !trade.date) return null;

  const isDefaultSettleDays = trade.settleDays == null;
  const postingDate = getPostingDate(tx, stockById, holidaysByMarket);
  const isDayTradePnl = tx.category === DAY_TRADE_PNL_CATEGORY;
  return {
    tradeDate: trade.date,
    postingDate,
    isDefaultSettleDays,
    tradeSettleText:
      trade.date !== postingDate
        ? isDayTradePnl
          ? `成交 ${trade.date} · 交割 ${postingDate}`
          : `交割 ${postingDate}`
        : null,
  };
}

/**
 * Builds display-only transaction rows for FinanceView and AccountDetailView.
 * - Uses posting date (入帳日) for month attribution and sorting.
 * - Merged day-trade net PnL row: date & postingDate = 交割日, sub-note = `成交 X · 交割 Y`, `待交割` while postingDate > today.
 * - Expanded day-trade buy/sell legs: date = 成交日, NO `待交割`, sub-note = `當沖成交・不產生現金流`.
 * - Non-daytrade & remainder stock transactions: date = 成交日, postingDate = 交割日, `待交割` + `交割 X` while postingDate > today.
 */
export function buildTransactionDisplayRows(params: {
  transactions: Transaction[];
  stockTrades: StockTrade[];
  dayTradeExclusions?: ReadonlyMap<string, number>;
  dayTradeRemainderTxIds?: ReadonlySet<string>;
  accountCurrencyMap?: ReadonlyMap<string, string>;
  accountNameMap?: ReadonlyMap<string, string>;
  today?: string;
  holidaysByMarket?: MarketHolidaysByMarketInput;
}): TransactionDisplayRow[] {
  const {
    transactions,
    stockTrades,
    accountCurrencyMap,
    accountNameMap,
    holidaysByMarket,
  } = params;
  const today = params.today ?? getTaipeiToday();

  const exclusions =
    params.dayTradeExclusions ?? computeDayTradeExclusions(stockTrades);
  const remainderTxIds =
    params.dayTradeRemainderTxIds ??
    buildDayTradeRemainderTxIds(transactions, stockTrades);

  const stockById = buildStockTradeMap(stockTrades);
  const stockBuckets = new Map<
    string,
    { date: string; symbol: string; name: string; currency: string; buys: StockTrade[]; sells: StockTrade[] }
  >();

  for (const st of stockTrades) {
    if (st.side !== 'buy' && st.side !== 'sell') continue;
    if (!st.date || !st.symbol) continue;
    const sym = st.symbol.trim().toUpperCase();
    const cur = normalizeCurrencyCode(st.currency);
    const key = `${st.date}\u0000${sym}\u0000${cur}`;
    const bucket = stockBuckets.get(key) ?? {
      date: st.date,
      symbol: sym,
      name: st.name?.trim() || sym,
      currency: cur,
      buys: [],
      sells: [],
    };
    if (st.name?.trim() && bucket.name === bucket.symbol) {
      bucket.name = st.name.trim();
    }
    if (st.side === 'buy') bucket.buys.push(st);
    else bucket.sells.push(st);
    stockBuckets.set(key, bucket);
  }

  const candidateGroups = new Map<string, Transaction[]>();
  const normalRows: TransactionDisplayRow[] = [];

  const getTxDisplayDate = (
    tx: Transaction,
    trade: StockTrade | undefined,
    postingDate: string
  ): string => {
    if (
      trade &&
      trade.side !== 'dividend' &&
      trade.date &&
      tx.category !== DAY_TRADE_PNL_CATEGORY
    ) {
      return trade.date;
    }
    return postingDate;
  };

  for (const tx of transactions) {
    const postingDate = getPostingDate(tx, stockById, holidaysByMarket);
    const stockDateInfo = getLinkedStockDateInfo(tx, stockById, holidaysByMarket);
    const trade = tx.stockTradeId ? stockById.get(tx.stockTradeId) : undefined;

    if (remainderTxIds.has(tx.id)) {
      normalRows.push({
        kind: 'transaction',
        id: tx.id,
        date: getTxDisplayDate(tx, trade, postingDate),
        postingDate,
        sortCreatedAt: tx.createdAt || '',
        type: tx.type,
        category: tx.category,
        tx,
        displayAmount: tx.amount,
        excludedDayTradeAmount: 0,
        isDayTradeRemainder: true,
        isPendingSettlement: postingDate > today,
        stockDateInfo,
        canEdit: true,
        canDelete: true,
      });
      continue;
    }

    const ratio = trade ? exclusions.get(trade.id) ?? 0 : 0;

    if (
      trade &&
      (trade.side === 'buy' || trade.side === 'sell') &&
      ratio > 0 &&
      trade.date &&
      trade.symbol
    ) {
      const sym = trade.symbol.trim().toUpperCase();
      const cur = normalizeCurrencyCode(trade.currency);
      const key = `${trade.date}\u0000${sym}\u0000${cur}`;
      const list = candidateGroups.get(key) ?? [];
      list.push(tx);
      candidateGroups.set(key, list);
      continue;
    }

    normalRows.push({
      kind: 'transaction',
      id: tx.id,
      date: getTxDisplayDate(tx, trade, postingDate),
      postingDate,
      sortCreatedAt: tx.createdAt || '',
      type: tx.type,
      category: tx.category,
      tx,
      displayAmount: tx.amount,
      excludedDayTradeAmount: 0,
      isDayTradeRemainder: false,
      isPendingSettlement: postingDate > today,
      stockDateInfo,
      canEdit: true,
      canDelete: true,
    });
  }

  const mergedAndExcessRows: TransactionDisplayRow[] = [];

  for (const [key, groupTxs] of candidateGroups.entries()) {
    const bucket = stockBuckets.get(key);
    const hasBuyLinked = groupTxs.some(
      (tx) =>
        tx.category !== DAY_TRADE_PNL_CATEGORY &&
        stockById.get(tx.stockTradeId ?? '')?.side === 'buy'
    );
    const hasSellLinked = groupTxs.some(
      (tx) =>
        tx.category !== DAY_TRADE_PNL_CATEGORY &&
        stockById.get(tx.stockTradeId ?? '')?.side === 'sell'
    );
    const hasDayTradePnlTx = groupTxs.some(
      (tx) => tx.category === DAY_TRADE_PNL_CATEGORY
    );

    const canMerge =
      Boolean(bucket) &&
      (bucket?.buys.length ?? 0) > 0 &&
      (bucket?.sells.length ?? 0) > 0 &&
      (hasDayTradePnlTx || (hasBuyLinked && hasSellLinked));

    if (!canMerge || !bucket) {
      for (const tx of groupTxs) {
        const trade = tx.stockTradeId ? stockById.get(tx.stockTradeId) : undefined;
        const postingDate = getPostingDate(tx, stockById, holidaysByMarket);
        normalRows.push({
          kind: 'transaction',
          id: tx.id,
          date: getTxDisplayDate(tx, trade, postingDate),
          postingDate,
          sortCreatedAt: tx.createdAt || '',
          type: tx.type,
          category: tx.category,
          tx,
          displayAmount: tx.amount,
          excludedDayTradeAmount: getDayTradeExcludedAmount(
            tx,
            exclusions,
            remainderTxIds
          ),
          isDayTradeRemainder: false,
          isPendingSettlement: postingDate > today,
          stockDateInfo: getLinkedStockDateInfo(tx, stockById, holidaysByMarket),
          canEdit: true,
          canDelete: true,
        });
      }
      continue;
    }

    let totalBuyShares = 0;
    let totalBuyGross = 0;
    let totalBuyCost = 0;
    for (const b of bucket.buys) {
      totalBuyShares += b.shares;
      totalBuyGross += b.shares * b.price;
      totalBuyCost += (b.fee ?? 0) + (b.tax ?? 0);
    }

    let totalSellShares = 0;
    let totalSellGross = 0;
    let totalSellCost = 0;
    for (const s of bucket.sells) {
      totalSellShares += s.shares;
      totalSellGross += s.shares * s.price;
      totalSellCost += (s.fee ?? 0) + (s.tax ?? 0);
    }

    const matchedShares = Math.min(totalBuyShares, totalSellShares);
    if (matchedShares <= 0 || totalBuyShares <= 0 || totalSellShares <= 0) {
      for (const tx of groupTxs) {
        const trade = tx.stockTradeId ? stockById.get(tx.stockTradeId) : undefined;
        const postingDate = getPostingDate(tx, stockById, holidaysByMarket);
        normalRows.push({
          kind: 'transaction',
          id: tx.id,
          date: getTxDisplayDate(tx, trade, postingDate),
          postingDate,
          sortCreatedAt: tx.createdAt || '',
          type: tx.type,
          category: tx.category,
          tx,
          displayAmount: tx.amount,
          excludedDayTradeAmount: 0,
          isDayTradeRemainder: false,
          isPendingSettlement: postingDate > today,
          stockDateInfo: getLinkedStockDateInfo(tx, stockById, holidaysByMarket),
          canEdit: true,
          canDelete: true,
        });
      }
      continue;
    }

    const avgBuyPrice = totalBuyGross / totalBuyShares;
    const avgSellPrice = totalSellGross / totalSellShares;
    const matchedFees =
      totalBuyCost * (matchedShares / totalBuyShares) +
      totalSellCost * (matchedShares / totalSellShares);

    const repTx = groupTxs[0];
    const displayCurrency = accountCurrencyMap
      ? normalizeCurrencyCode(
          repTx.accountId
            ? accountCurrencyMap.get(repTx.accountId)
            : bucket.currency
        )
      : bucket.currency;

    let effectiveFxRate = 1;
    if (bucket.currency !== displayCurrency) {
      const candidateFx = [...bucket.buys, ...bucket.sells].find(
        (t) => t.fxRate != null && Number.isFinite(t.fxRate) && t.fxRate > 0
      )?.fxRate;
      if (candidateFx) effectiveFxRate = candidateFx;
    }

    const rawNetPnL =
      matchedShares * (avgSellPrice - avgBuyPrice) - matchedFees;
    const signedNetPnL = roundMoney2(rawNetPnL * effectiveFxRate);
    const isIncome = signedNetPnL >= 0;

    const labelPrefix =
      bucket.name && bucket.name !== bucket.symbol
        ? `${bucket.symbol} ${bucket.name}`
        : bucket.symbol;
    const displayTitle = `${labelPrefix} 當沖淨損益 · 配對 ${matchedShares} 股`;

    const allGroupTrades = [...bucket.buys, ...bucket.sells].sort(
      compareStockTradesChronologically
    );
    const sortedSells = bucket.sells
      .slice()
      .sort(compareStockTradesChronologically);
    const sellLeg = sortedSells[sortedSells.length - 1] ?? allGroupTrades[0];
    const overrideLeg =
      allGroupTrades.find((t) => Boolean(t.settleDateOverride) && t.settleDateSource !== 'auto') ??
      sellLeg;
    const sellPostingDate =
      resolveTradeSettleDate(overrideLeg, holidaysByMarket) ||
      addBusinessDays(sellLeg.date, resolveStockSettleDays(sellLeg));
    const tradeSettleText = `成交 ${bucket.date} · 交割 ${sellPostingDate}`;
    const isDefaultSettleDays = allGroupTrades.some(
      (t) => t.settleDays == null
    );
    const isPendingSettlement = sellPostingDate > today;

    const rawLegs: MergedDayTradeRawLeg[] = [];
    if (hasBuyLinked || hasSellLinked) {
      const sortedLegTxs = groupTxs
        .filter((tx) => tx.category !== DAY_TRADE_PNL_CATEGORY)
        .slice()
        .sort((a, b) => {
          const stA = stockById.get(a.stockTradeId ?? '');
          const stB = stockById.get(b.stockTradeId ?? '');
          if (stA && stB) {
            const cmp = compareStockTradesChronologically(stA, stB);
            if (cmp !== 0) return cmp;
          }
          return (a.createdAt || '').localeCompare(b.createdAt || '');
        });

      for (const tx of sortedLegTxs) {
        const st = stockById.get(tx.stockTradeId ?? '');
        if (!st || (st.side !== 'buy' && st.side !== 'sell')) continue;
        const legCur = accountCurrencyMap
          ? normalizeCurrencyCode(
              tx.accountId ? accountCurrencyMap.get(tx.accountId) : st.currency
            )
          : normalizeCurrencyCode(st.currency);
        rawLegs.push({
          id: tx.id,
          date: st.date,
          side: st.side,
          symbol: st.symbol.trim().toUpperCase(),
          name: st.name?.trim() || st.symbol.trim().toUpperCase(),
          shares: st.shares,
          price: st.price,
          fee: st.fee ?? 0,
          tax: st.tax ?? 0,
          amount: tx.amount,
          currency: legCur,
          note: tx.note,
          noteText: '當沖成交・不產生現金流',
          isPendingSettlement: false,
          dateInfo: null,
          canEdit: false,
          canDelete: false,
          readOnly: true,
        });
      }
    } else {
      for (const st of allGroupTrades) {
        if (st.side !== 'buy' && st.side !== 'sell') continue;
        const gross = st.shares * st.price;
        const cost = (st.fee ?? 0) + (st.tax ?? 0);
        const rawLegAmt = st.side === 'buy' ? gross + cost : Math.max(0, gross - cost);
        const legAmount = roundMoney2(rawLegAmt * effectiveFxRate);
        rawLegs.push({
          id: st.id,
          date: st.date,
          side: st.side,
          symbol: st.symbol.trim().toUpperCase(),
          name: st.name?.trim() || st.symbol.trim().toUpperCase(),
          shares: st.shares,
          price: st.price,
          fee: st.fee ?? 0,
          tax: st.tax ?? 0,
          amount: legAmount,
          currency: displayCurrency,
          note: st.note || undefined,
          noteText: '當沖成交・不產生現金流',
          isPendingSettlement: false,
          dateInfo: null,
          canEdit: false,
          canDelete: false,
          readOnly: true,
        });
      }
    }

    const accountIdSet = new Set<string>();
    const accountLabels: string[] = [];
    const seenLabel = new Set<string>();
    for (const tx of groupTxs) {
      if (tx.accountId) accountIdSet.add(tx.accountId);
      const active = tx.accountId ? accountNameMap?.get(tx.accountId) : undefined;
      const label = active
        ? active
        : tx.accountName
        ? `${tx.accountName}(已刪除)`
        : '已刪除帳戶';
      if (!seenLabel.has(label)) {
        seenLabel.add(label);
        accountLabels.push(label);
      }
    }

    const sortCreatedAt = groupTxs.reduce(
      (max, tx) =>
        (tx.createdAt || '') > max ? tx.createdAt || '' : max,
      ''
    );

    mergedAndExcessRows.push({
      kind: 'merged-daytrade',
      id: `merged-dt:${bucket.date}:${bucket.symbol}:${bucket.currency}`,
      date: sellPostingDate,
      postingDate: sellPostingDate,
      sortCreatedAt,
      type: isIncome ? 'income' : 'expense',
      category: DAY_TRADE_PNL_CATEGORY,
      symbol: bucket.symbol,
      name: bucket.name,
      matchedShares,
      signedNetPnL,
      amount: Math.abs(signedNetPnL),
      currency: displayCurrency,
      accountId: repTx.accountId,
      accountName: repTx.accountName,
      accountIds: Array.from(accountIdSet),
      accountLabels,
      displayTitle,
      tradeSettleText,
      isDefaultSettleDays,
      isPendingSettlement,
      rawLegs,
      canEdit: false,
      canDelete: false,
    });

    // Emit separate independent normal row(s) for any unmatched excess shares on legacy full-leg transactions.
    for (const tx of groupTxs) {
      if (tx.category === DAY_TRADE_PNL_CATEGORY) continue;
      const trade = tx.stockTradeId ? stockById.get(tx.stockTradeId) : undefined;
      if (!trade) continue;
      const tradeRatio = exclusions.get(trade.id) ?? 0;
      if (tradeRatio >= 1 - 1e-9) continue;

      const remainingAmount = getEffectiveTransactionAmount(
        tx,
        exclusions,
        remainderTxIds
      );
      if (remainingAmount <= 0) continue;

      const remShares = roundShares6(trade.shares * (1 - tradeRatio));
      const excludedAmount = Math.max(0, roundMoney2(tx.amount - remainingAmount));
      const postingDate = getPostingDate(tx, stockById, holidaysByMarket);

      mergedAndExcessRows.push({
        kind: 'transaction',
        id: `${tx.id}__remainder`,
        date: getTxDisplayDate(tx, trade, postingDate),
        postingDate,
        sortCreatedAt: tx.createdAt || '',
        type: tx.type,
        category: tx.category,
        tx,
        displayAmount: remainingAmount,
        excludedDayTradeAmount: excludedAmount,
        isDayTradeRemainder: true,
        remainderShares: remShares > 0 ? remShares : undefined,
        originalShares: trade.shares,
        isPendingSettlement: postingDate > today,
        stockDateInfo: getLinkedStockDateInfo(tx, stockById, holidaysByMarket),
        canEdit: true,
        canDelete: true,
      });
    }
  }

  return [...normalRows, ...mergedAndExcessRows].sort((a, b) => {
    if (a.postingDate !== b.postingDate) return b.postingDate.localeCompare(a.postingDate);
    return b.sortCreatedAt.localeCompare(a.sortCreatedAt);
  });
}



