import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Pencil,
  Plus,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  Account,
  AccountType,
  CategoryKind,
  FinanceCategory,
  MarketHoliday,
  StockTrade,
  Transaction,
  TransactionType,
} from '../types/lifeos';
import {
  ADD_CATEGORY_OPTION_VALUE,
  BALANCE_ADJUSTMENT_CATEGORY,
  buildAvailableMonths,
  buildCategoryDropdownOptions,
  buildDayTradeRemainderTxIds,
  buildTransactionDisplayRows,
  clampFinanceMonth,
  computeAccountPostingBalances,
  computeDayTradeExclusions,
  computeExpenseBreakdown,
  computeFinanceSummaryByCurrency,
  computeIncomeBreakdown,
  createBalanceAdjustmentPayload,
  DAY_TRADE_PNL_CATEGORY,
  DEFAULT_CURRENCY,
  ensureDefaultCategories,
  formatMoney,
  formatMonthLabel,
  getCurrencyLabelOrder,
  getFallbackCategoryName,
  getSortedCategoriesByKind,
  getTransferCashflowStatusLabel,
  isBalanceSystemCategory,
  isDeletedAccountTransaction,
  isProtectedFallbackCategory,
  isValidCurrencyCode,
  MIN_FINANCE_MONTH,
  normalizeCurrencyCode,
  PRESET_CURRENCIES,
  resolveTransactionCurrency,
  resolveTransferCountsAsCashflow,
  roundMoney2,
} from '../utils/financeMath';
import {
  buildHolidayDateMap,
  buildStockTradeMap,
  getPostingDate,
  getTaipeiToday,
} from '../utils/postingDate';
import { AccountDetailView } from './AccountDetailView';
import { ExpenseDonutCard } from './ExpenseDonutCard';
import { StatementImportModal } from './StatementImportModal';
import { DatePickerField } from './ui/DatePickerField';
import { MonthPickerField } from './ui/MonthPickerField';

const ACCOUNT_TYPES: AccountType[] = [
  '現金',
  '銀行活存',
  '信用卡',
  '投資證券',
  '電子票證',
];

const OTHER_CURRENCY_VALUE = '__OTHER__';

interface FinanceViewProps {
  accounts: Account[];
  transactions: Transaction[];
  stockTrades?: StockTrade[];
  marketHolidays?: MarketHoliday[];
  categories: FinanceCategory[];
  todayOverride?: string;
  onSaveAccount: (account: Omit<Account, 'id'> & { id?: string }) => void;
  onDeleteAccount: (id: string, mode: 'purge' | 'keep') => void | Promise<void>;
  onAddTransaction: (tx: Omit<Transaction, 'id' | 'createdAt'>) => void;
  onUpdateTransaction: (
    id: string,
    tx: Omit<Transaction, 'id' | 'createdAt'>
  ) => void;
  onBatchAddTransactions: (
    txList: Array<Omit<Transaction, 'id' | 'createdAt'>>
  ) => Promise<void>;
  onBatchUpdateCategory: (ids: string[], newCategory: string) => void;
  onBatchDeleteTransactions: (ids: string[]) => void;
  onDeleteTransaction: (id: string) => void;
  onAddCategory: (
    kind: CategoryKind,
    name: string
  ) => Promise<FinanceCategory>;
  onRenameCategory: (id: string, newName: string) => Promise<void>;
  onDeleteCategory: (id: string, mode: 'keep' | 'reassign') => Promise<void>;
  onReorderCategory: (id: string, direction: 'up' | 'down') => void;
}

export function FinanceView({
  accounts,
  transactions,
  stockTrades = [],
  marketHolidays = [],
  categories,
  todayOverride,
  onSaveAccount,
  onDeleteAccount,
  onAddTransaction,
  onUpdateTransaction,
  onBatchAddTransactions,
  onBatchUpdateCategory,
  onBatchDeleteTransactions,
  onDeleteTransaction,
  onAddCategory,
  onRenameCategory,
  onDeleteCategory,
  onReorderCategory,
}: FinanceViewProps) {
  const today = todayOverride ?? getTaipeiToday();
  const currentMonth = today.slice(0, 7);

  const stockById = useMemo(() => buildStockTradeMap(stockTrades), [stockTrades]);
  const holidaysByMarket = useMemo(
    () => buildHolidayDateMap(marketHolidays),
    [marketHolidays]
  );

  const maxMonth = useMemo(() => {
    let latest = currentMonth;
    for (const tx of transactions) {
      const ym = getPostingDate(tx, stockById, holidaysByMarket).slice(0, 7);
      if (ym && /^\d{4}-\d{2}$/.test(ym) && ym > latest) {
        latest = ym;
      }
    }
    return latest < MIN_FINANCE_MONTH ? MIN_FINANCE_MONTH : latest;
  }, [currentMonth, transactions, stockById, holidaysByMarket]);

  const availableMonths = useMemo(
    () => buildAvailableMonths(maxMonth, MIN_FINANCE_MONTH),
    [maxMonth]
  );

  const [monthFilter, setMonthFilter] = useState(() =>
    clampFinanceMonth(currentMonth, maxMonth, MIN_FINANCE_MONTH)
  );
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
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

  // Account Modal
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('銀行活存');
  const [accCurrencyPreset, setAccCurrencyPreset] = useState<string>(DEFAULT_CURRENCY);
  const [accCustomCurrency, setAccCustomCurrency] = useState('');
  const [accBalance, setAccBalance] = useState('0');
  const [accCreditLimit, setAccCreditLimit] = useState('');
  const [accNote, setAccNote] = useState('');
  const [accError, setAccError] = useState('');

  const normalizedCategories = useMemo(
    () => ensureDefaultCategories(categories),
    [categories]
  );

  const expenseCategoryItems = useMemo(
    () => getSortedCategoriesByKind(normalizedCategories, 'expense'),
    [normalizedCategories]
  );

  const incomeCategoryItems = useMemo(
    () => getSortedCategoriesByKind(normalizedCategories, 'income'),
    [normalizedCategories]
  );

  const expenseCategories = useMemo(
    () => expenseCategoryItems.map((c) => c.name),
    [expenseCategoryItems]
  );

  const incomeCategories = useMemo(
    () => incomeCategoryItems.map((c) => c.name),
    [incomeCategoryItems]
  );

  // Transaction Modal
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [txDate, setTxDate] = useState(today);
  const [txAmount, setTxAmount] = useState('');
  const [txFee, setTxFee] = useState('0');
  const [txAccountId, setTxAccountId] = useState(accounts[0]?.id ?? '');
  const [txToAccountId, setTxToAccountId] = useState(
    accounts[1]?.id ?? accounts[0]?.id ?? ''
  );
  const [txFxRate, setTxFxRate] = useState('');
  const [txCountsAsCashflow, setTxCountsAsCashflow] = useState(true);
  const [txCountsAsCashflowManual, setTxCountsAsCashflowManual] = useState(false);
  const [txCategory, setTxCategory] = useState(
    expenseCategories[0] ?? '其他'
  );
  const [txNote, setTxNote] = useState('');
  const [txError, setTxError] = useState('');
  const [chartCurrency, setChartCurrency] = useState<string>(DEFAULT_CURRENCY);

  // Inline Add Category inside Transaction Modal
  const [inlineAddCatOpen, setInlineAddCatOpen] = useState(false);
  const [inlineAddCatName, setInlineAddCatName] = useState('');
  const [inlineAddCatError, setInlineAddCatError] = useState('');
  const [inlineAddCatSaving, setInlineAddCatSaving] = useState(false);

  // Category Manager Modal
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [catManagerTab, setCatManagerTab] = useState<CategoryKind>('expense');
  const [newCatName, setNewCatName] = useState('');
  const [catManagerError, setCatManagerError] = useState('');
  const [catManagerBusy, setCatManagerBusy] = useState(false);
  const [renamingCatId, setRenamingCatId] = useState<string | null>(null);
  const [renameCatValue, setRenameCatValue] = useState('');
  const [renameCatError, setRenameCatError] = useState('');
  const [deletingCatId, setDeletingCatId] = useState<string | null>(null);
  const [deleteCatMode, setDeleteCatMode] = useState<'keep' | 'reassign'>('keep');
  const [deleteCatError, setDeleteCatError] = useState('');

  // Delete Account Modal
  const [deletingAccount, setDeletingAccount] = useState<Account | null>(null);
  const [deleteMode, setDeleteMode] = useState<'purge' | 'keep' | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState('');

  // Import Wizard Modal
  const [importModalOpen, setImportModalOpen] = useState(false);

  const accountCurrencyMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of accounts) {
      map.set(acc.id, normalizeCurrencyCode(acc.currency));
    }
    return map;
  }, [accounts]);

  const accountTypeMap = useMemo(() => {
    const map = new Map<string, AccountType>();
    for (const acc of accounts) {
      map.set(acc.id, acc.type);
    }
    return map;
  }, [accounts]);

  const postingBalances = useMemo(
    () =>
      computeAccountPostingBalances(
        accounts,
        transactions,
        stockTrades,
        today,
        accountCurrencyMap,
        holidaysByMarket
      ),
    [accounts, transactions, stockTrades, today, accountCurrencyMap, holidaysByMarket]
  );

  useEffect(() => {
    if (!import.meta.env?.DEV) return;
    for (const pb of postingBalances.values()) {
      if (Math.abs(pb.balanceDiff) > 0.01) {
        console.debug(
          '[postingDate] Account balance diff vs DB balance:',
          pb.accountId,
          pb.balanceDiff
        );
      }
    }
  }, [postingBalances]);

  const dayTradeExclusions = useMemo(
    () => computeDayTradeExclusions(stockTrades),
    [stockTrades]
  );

  const dayTradeRemainderTxIds = useMemo(
    () => buildDayTradeRemainderTxIds(transactions, stockTrades),
    [transactions, stockTrades]
  );

  const selectedAccount = useMemo(
    () =>
      selectedAccountId
        ? accounts.find((a) => a.id === selectedAccountId) ?? null
        : null,
    [accounts, selectedAccountId]
  );

  const summariesByCurrency = useMemo(
    () =>
      computeFinanceSummaryByCurrency(
        accounts,
        transactions,
        monthFilter,
        dayTradeExclusions,
        dayTradeRemainderTxIds,
        accountTypeMap,
        { stockById, today, useSettledBalanceAsNetWorth: true, holidaysByMarket }
      ),
    [
      accounts,
      transactions,
      monthFilter,
      dayTradeExclusions,
      dayTradeRemainderTxIds,
      accountTypeMap,
      stockById,
      today,
      holidaysByMarket,
    ]
  );

  const chartCurrencies = useMemo(() => {
    const codes: string[] = [];
    for (const acc of accounts) {
      codes.push(normalizeCurrencyCode(acc.currency));
    }
    for (const tx of transactions) {
      if (getPostingDate(tx, stockById, holidaysByMarket).startsWith(monthFilter)) {
        codes.push(resolveTransactionCurrency(tx, accountCurrencyMap));
        if (tx.type === 'transfer' && tx.toAccountId) {
          codes.push(normalizeCurrencyCode(accountCurrencyMap.get(tx.toAccountId)));
        }
      }
    }
    if (codes.length === 0) return [DEFAULT_CURRENCY];
    return getCurrencyLabelOrder(codes);
  }, [accounts, transactions, monthFilter, accountCurrencyMap, stockById, holidaysByMarket]);

  const activeChartCurrency = chartCurrencies.includes(chartCurrency)
    ? chartCurrency
    : chartCurrencies.includes(DEFAULT_CURRENCY)
    ? DEFAULT_CURRENCY
    : chartCurrencies[0] ?? DEFAULT_CURRENCY;

  const expenseBreakdown = useMemo(
    () =>
      computeExpenseBreakdown(
        transactions,
        monthFilter,
        activeChartCurrency,
        accountCurrencyMap,
        dayTradeExclusions,
        dayTradeRemainderTxIds,
        accountTypeMap,
        undefined,
        stockById,
        holidaysByMarket
      ),
    [
      transactions,
      monthFilter,
      activeChartCurrency,
      accountCurrencyMap,
      dayTradeExclusions,
      dayTradeRemainderTxIds,
      accountTypeMap,
      stockById,
      holidaysByMarket,
    ]
  );

  const incomeBreakdown = useMemo(
    () =>
      computeIncomeBreakdown(
        transactions,
        monthFilter,
        activeChartCurrency,
        accountCurrencyMap,
        dayTradeExclusions,
        dayTradeRemainderTxIds,
        accountTypeMap,
        undefined,
        stockById,
        holidaysByMarket
      ),
    [
      transactions,
      monthFilter,
      activeChartCurrency,
      accountCurrencyMap,
      dayTradeExclusions,
      dayTradeRemainderTxIds,
      accountTypeMap,
      stockById,
      holidaysByMarket,
    ]
  );

  // Preview adjustment transaction inside Account Modal when editing current settled balance
  const previewAdjustment = useMemo(() => {
    if (!editingAccount) return null;
    const parsedInput = Number(accBalance);
    if (Number.isNaN(parsedInput) || !Number.isFinite(parsedInput)) return null;
    const targetSettled = accType === '信用卡' ? -parsedInput || 0 : parsedInput;
    const currentSettled =
      postingBalances.get(editingAccount.id)?.settledBalance ?? 0;
    return createBalanceAdjustmentPayload(
      editingAccount.id,
      currentSettled,
      targetSettled,
      today
    );
  }, [accBalance, accType, editingAccount, postingBalances, today]);

  const accountNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of accounts) map.set(acc.id, acc.name);
    return map;
  }, [accounts]);

  const txSourceCurrency = useMemo(
    () =>
      txAccountId
        ? normalizeCurrencyCode(accountCurrencyMap.get(txAccountId))
        : DEFAULT_CURRENCY,
    [txAccountId, accountCurrencyMap]
  );
  const txDestCurrency = useMemo(
    () =>
      txToAccountId
        ? normalizeCurrencyCode(accountCurrencyMap.get(txToAccountId))
        : txSourceCurrency,
    [txToAccountId, accountCurrencyMap, txSourceCurrency]
  );
  const isCrossCurrencyTransfer =
    txType === 'transfer' &&
    Boolean(txAccountId && txToAccountId && txAccountId !== txToAccountId) &&
    txSourceCurrency !== txDestCurrency;
  const parsedTxFxRate = Number(txFxRate);
  const previewTransferToAmount =
    isCrossCurrencyTransfer &&
    Number(txAmount) > 0 &&
    Number.isFinite(parsedTxFxRate) &&
    parsedTxFxRate > 0
      ? roundMoney2(Number(txAmount) * parsedTxFxRate)
      : null;

  const deletingRelatedCount = useMemo(() => {
    if (!deletingAccount) return 0;
    return transactions.filter(
      (tx) =>
        tx.accountId === deletingAccount.id || tx.toAccountId === deletingAccount.id
    ).length;
  }, [deletingAccount, transactions]);

  const allDisplayRows = useMemo(
    () =>
      buildTransactionDisplayRows({
        transactions,
        stockTrades,
        dayTradeExclusions,
        dayTradeRemainderTxIds,
        accountCurrencyMap,
        accountNameMap,
        today,
        holidaysByMarket,
      }),
    [
      transactions,
      stockTrades,
      dayTradeExclusions,
      dayTradeRemainderTxIds,
      accountCurrencyMap,
      accountNameMap,
      today,
      holidaysByMarket,
    ]
  );

  const filteredDisplayRows = useMemo(() => {
    return allDisplayRows.filter((row) => {
      if (monthFilter && !row.postingDate.startsWith(monthFilter)) return false;
      if (typeFilter !== 'all' && row.type !== typeFilter) return false;
      if (categoryFilter && row.category !== categoryFilter) {
        return false;
      }
      return true;
    });
  }, [allDisplayRows, monthFilter, typeFilter, categoryFilter]);

  const currentMonthIdx = availableMonths.indexOf(monthFilter);
  const canGoPrevMonth =
    currentMonthIdx >= 0 && currentMonthIdx < availableMonths.length - 1;
  const canGoNextMonth = currentMonthIdx > 0;

  const handleStepMonth = (delta: -1 | 1) => {
    if (currentMonthIdx < 0) return;
    // availableMonths is descending: +1 index = older month (-1 calendar month), -1 index = newer month
    const nextIdx = delta === -1 ? currentMonthIdx + 1 : currentMonthIdx - 1;
    if (nextIdx >= 0 && nextIdx < availableMonths.length) {
      setMonthFilter(availableMonths[nextIdx]);
      setCategoryFilter(null);
    }
  };

  const openNewAccountModal = () => {
    setEditingAccount(null);
    setAccName('');
    setAccType('銀行活存');
    setAccCurrencyPreset(DEFAULT_CURRENCY);
    setAccCustomCurrency('');
    setAccBalance('0');
    setAccCreditLimit('');
    setAccNote('');
    setAccError('');
    setAccountModalOpen(true);
  };

  const openEditAccountModal = (acc: Account) => {
    const existingCur = normalizeCurrencyCode(acc.currency);
    const isPreset = (PRESET_CURRENCIES as readonly string[]).includes(existingCur);
    const settled = postingBalances.get(acc.id)?.settledBalance ?? 0;
    setEditingAccount(acc);
    setAccName(acc.name);
    setAccType(acc.type);
    setAccCurrencyPreset(isPreset ? existingCur : OTHER_CURRENCY_VALUE);
    setAccCustomCurrency(isPreset ? '' : existingCur);
    setAccBalance(
      acc.type === '信用卡'
        ? settled === 0
          ? '0'
          : String(-settled)
        : String(settled)
    );
    setAccCreditLimit(
      acc.creditLimit != null && Number.isFinite(acc.creditLimit)
        ? String(acc.creditLimit)
        : ''
    );
    setAccNote(acc.note ?? '');
    setAccError('');
    setAccountModalOpen(true);
  };

  const handleAccountSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = accName.trim();
    if (!trimmed) {
      setAccError('請輸入帳戶名稱');
      return;
    }

    const rawCurrency =
      accCurrencyPreset === OTHER_CURRENCY_VALUE
        ? accCustomCurrency.trim().toUpperCase()
        : accCurrencyPreset;
    if (!isValidCurrencyCode(rawCurrency)) {
      setAccError('請輸入有效的三碼英文幣別代碼（例如 SGD、GBP）');
      return;
    }

    const parsedInput = Number(accBalance);
    if (Number.isNaN(parsedInput) || !Number.isFinite(parsedInput)) {
      setAccError(
        accType === '信用卡'
          ? '目前已刷未繳金額必須為有效數字'
          : '目前金額必須為有效數字'
      );
      return;
    }
    if (accType === '信用卡' && parsedInput < 0) {
      setAccError('目前已刷未繳金額請輸入 0 或正數');
      return;
    }

    let parsedCreditLimit: number | undefined;
    if (accType === '信用卡' && accCreditLimit.trim() !== '') {
      const limitNum = Number(accCreditLimit);
      if (Number.isNaN(limitNum) || !Number.isFinite(limitNum) || limitNum < 0) {
        setAccError('信用額度必須為大於或等於 0 的有效數字');
        return;
      }
      parsedCreditLimit = limitNum;
    }

    const targetSettled = accType === '信用卡' ? -parsedInput || 0 : parsedInput;
    const currentSettled = editingAccount
      ? postingBalances.get(editingAccount.id)?.settledBalance ?? 0
      : 0;
    const bal = editingAccount
      ? roundMoney2(editingAccount.balance + (targetSettled - currentSettled))
      : targetSettled;

    onSaveAccount({
      id: editingAccount?.id,
      name: trimmed,
      type: accType,
      balance: bal,
      ...(accType === '信用卡' ? { creditLimit: parsedCreditLimit } : {}),
      currency: rawCurrency,
      note: accNote.trim(),
    });
    setAccountModalOpen(false);
  };

  const openNewTxModal = (presetType: TransactionType = 'expense') => {
    const defaultToAccountId = accounts[1]?.id ?? accounts[0]?.id ?? '';
    const defaultToIsCreditCard =
      defaultToAccountId && accountTypeMap.get(defaultToAccountId) === '信用卡';
    setEditingTx(null);
    setTxType(presetType);
    setTxDate(today);
    setTxAmount('');
    setTxFee('0');
    setTxAccountId(accounts[0]?.id ?? '');
    setTxToAccountId(defaultToAccountId);
    setTxFxRate('');
    setTxCountsAsCashflow(!defaultToIsCreditCard);
    setTxCountsAsCashflowManual(false);
    setTxCategory(
      presetType === 'income'
        ? incomeCategories[0] ?? '其他收入'
        : presetType === 'transfer'
        ? '帳戶互轉'
        : expenseCategories[0] ?? '其他'
    );
    setTxNote('');
    setTxError('');
    setInlineAddCatOpen(false);
    setInlineAddCatName('');
    setInlineAddCatError('');
    setTxModalOpen(true);
  };

  const openDeleteAccountModal = (acc: Account) => {
    setDeletingAccount(acc);
    setDeleteMode(null);
    setDeleteConfirmName('');
    setDeleteAccountError('');
    setIsDeletingAccount(false);
  };

  const handleConfirmDeleteAccount = async () => {
    if (!deletingAccount || !deleteMode) return;
    if (deleteMode === 'purge' && deleteConfirmName.trim() !== deletingAccount.name) {
      return;
    }
    setIsDeletingAccount(true);
    setDeleteAccountError('');
    try {
      await onDeleteAccount(deletingAccount.id, deleteMode);
      setDeletingAccount(null);
      setDeleteMode(null);
      setDeleteConfirmName('');
    } catch (err) {
      setDeleteAccountError(
        err instanceof Error ? err.message : '刪除帳戶失敗，請稍後再試'
      );
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const isEditingDeletedAccountTx = Boolean(
    editingTx && isDeletedAccountTransaction(editingTx)
  );

  const openEditTxModal = (tx: Transaction) => {
    const isDeletedTx = isDeletedAccountTransaction(tx);
    setEditingTx(tx);
    setTxType(tx.type);
    setTxDate(tx.date);
    setTxAmount(String(tx.amount));
    setTxFee(String(tx.fee ?? 0));
    setTxAccountId(
      tx.accountId ?? (isDeletedTx ? '' : accounts[0]?.id ?? '')
    );
    setTxToAccountId(
      tx.type === 'transfer'
        ? tx.toAccountId ??
            (isDeletedTx
              ? ''
              : accounts.find((a) => a.id !== tx.accountId)?.id ??
                accounts[0]?.id ??
                '')
        : accounts.find((a) => a.id !== tx.accountId)?.id ?? accounts[0]?.id ?? ''
    );
    if (tx.fxRate != null && Number.isFinite(tx.fxRate) && tx.fxRate > 0) {
      setTxFxRate(String(tx.fxRate));
    } else if (
      tx.type === 'transfer' &&
      tx.toAmount != null &&
      tx.amount > 0 &&
      tx.toAmount !== tx.amount
    ) {
      setTxFxRate(String(roundMoney2(tx.toAmount / tx.amount)));
    } else {
      setTxFxRate('');
    }
    setTxCategory(tx.category);
    setTxCountsAsCashflow(
      tx.type === 'transfer'
        ? resolveTransferCountsAsCashflow(tx, accountTypeMap)
        : true
    );
    setTxCountsAsCashflowManual(tx.type === 'transfer');
    setTxNote(tx.note ?? '');
    setTxError('');
    setInlineAddCatOpen(false);
    setInlineAddCatName('');
    setInlineAddCatError('');
    setTxModalOpen(true);
  };

  const handleTxTypeChange = (nextType: TransactionType) => {
    if (isEditingDeletedAccountTx) return;
    setTxType(nextType);
    setTxError('');
    setInlineAddCatOpen(false);
    setInlineAddCatName('');
    setInlineAddCatError('');
    if (nextType === 'income') setTxCategory(incomeCategories[0] ?? '其他收入');
    else if (nextType === 'expense') setTxCategory(expenseCategories[0] ?? '其他');
    else {
      setTxCategory('帳戶互轉');
      if (!editingTx && !txCountsAsCashflowManual) {
        setTxCountsAsCashflow(accountTypeMap.get(txToAccountId) !== '信用卡');
      }
    }
  };

  const handleConfirmInlineAddCategory = async () => {
    if (txType === 'transfer') return;
    setInlineAddCatSaving(true);
    setInlineAddCatError('');
    try {
      const created = await onAddCategory(txType, inlineAddCatName);
      setTxCategory(created.name);
      setInlineAddCatOpen(false);
      setInlineAddCatName('');
    } catch (err) {
      setInlineAddCatError(
        err instanceof Error ? err.message : '新增分類失敗'
      );
    } finally {
      setInlineAddCatSaving(false);
    }
  };

  const openCategoryManagerModal = () => {
    setCatManagerTab('expense');
    setNewCatName('');
    setCatManagerError('');
    setRenamingCatId(null);
    setRenameCatValue('');
    setRenameCatError('');
    setDeletingCatId(null);
    setDeleteCatMode('keep');
    setDeleteCatError('');
    setCatManagerOpen(true);
  };

  const countTransactionsForCategory = (kind: CategoryKind, name: string) =>
    transactions.filter((tx) => tx.type === kind && tx.category === name).length;

  const handleManagerAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    setCatManagerBusy(true);
    setCatManagerError('');
    try {
      await onAddCategory(catManagerTab, newCatName);
      setNewCatName('');
    } catch (err) {
      setCatManagerError(
        err instanceof Error ? err.message : '新增分類失敗'
      );
    } finally {
      setCatManagerBusy(false);
    }
  };

  const handleConfirmRenameCategory = async (categoryId: string) => {
    setCatManagerBusy(true);
    setRenameCatError('');
    try {
      await onRenameCategory(categoryId, renameCatValue);
      setRenamingCatId(null);
      setRenameCatValue('');
    } catch (err) {
      setRenameCatError(
        err instanceof Error ? err.message : '重新命名失敗'
      );
    } finally {
      setCatManagerBusy(false);
    }
  };

  const handleConfirmDeleteCategory = async (categoryId: string) => {
    setCatManagerBusy(true);
    setDeleteCatError('');
    try {
      await onDeleteCategory(categoryId, deleteCatMode);
      setDeletingCatId(null);
      setDeleteCatMode('keep');
    } catch (err) {
      setDeleteCatError(
        err instanceof Error ? err.message : '刪除分類失敗'
      );
    } finally {
      setCatManagerBusy(false);
    }
  };

  const handleTxSubmit = (e: FormEvent) => {
    e.preventDefault();
    const amount = Number(txAmount);
    const fee = Number(txFee || '0');
    if (!isEditingDeletedAccountTx && !txAccountId) {
      setTxError('請先建立至少一個資金帳戶');
      return;
    }
    if (Number.isNaN(amount) || amount <= 0) {
      setTxError('金額必須大於 0');
      return;
    }
    if (Number.isNaN(fee) || fee < 0) {
      setTxError('手續費不可小於 0');
      return;
    }
    if (!isEditingDeletedAccountTx && txType === 'transfer') {
      if (!txToAccountId || txToAccountId === txAccountId) {
        setTxError('轉出與轉入帳戶不可相同');
        return;
      }
    }

    let computedToAmount: number | undefined;
    let computedFxRate: number | undefined;
    if (!isEditingDeletedAccountTx && txType === 'transfer' && isCrossCurrencyTransfer) {
      const fx = Number(txFxRate);
      if (!txFxRate.trim() || Number.isNaN(fx) || !Number.isFinite(fx) || fx <= 0) {
        setTxError(`跨幣別轉帳必須填寫大於 0 的匯率（1 ${txSourceCurrency} 兌 ${txDestCurrency}）`);
        return;
      }
      computedFxRate = fx;
      computedToAmount = roundMoney2(amount * fx);
    }

    const payload: Omit<Transaction, 'id' | 'createdAt'> =
      isEditingDeletedAccountTx && editingTx
        ? {
            date: txDate,
            type: editingTx.type,
            amount,
            fee: editingTx.type === 'transfer' ? editingTx.fee ?? 0 : 0,
            ...(editingTx.type === 'transfer' && editingTx.fxRate != null
              ? {
                  fxRate: editingTx.fxRate,
                  toAmount: roundMoney2(amount * editingTx.fxRate),
                }
              : editingTx.type === 'transfer' && editingTx.toAmount != null
              ? { toAmount: editingTx.toAmount }
              : {}),
            accountId: editingTx.accountId,
            accountName: editingTx.accountName,
            toAccountId:
              editingTx.type === 'transfer' ? editingTx.toAccountId : undefined,
            toAccountName:
              editingTx.type === 'transfer' ? editingTx.toAccountName : undefined,
            ...(editingTx.stockTradeId
              ? { stockTradeId: editingTx.stockTradeId }
              : {}),
            category:
              editingTx.type === 'transfer'
                ? '帳戶互轉'
                : isBalanceSystemCategory(editingTx.category)
                ? editingTx.category
                : txCategory,
            note: txNote.trim(),
            ...(editingTx.type === 'transfer'
              ? { countsAsCashflow: txCountsAsCashflow }
              : {}),
          }
        : {
            date: txDate,
            type: txType,
            amount,
            fee: txType === 'transfer' ? fee : 0,
            ...(txType === 'transfer' && isCrossCurrencyTransfer
              ? { toAmount: computedToAmount, fxRate: computedFxRate }
              : {}),
            accountId: txAccountId,
            accountName: accountNameMap.get(txAccountId),
            toAccountId: txType === 'transfer' ? txToAccountId : undefined,
            toAccountName:
              txType === 'transfer'
                ? accountNameMap.get(txToAccountId)
                : undefined,
            ...(editingTx?.stockTradeId
              ? { stockTradeId: editingTx.stockTradeId }
              : {}),
            category:
              txType === 'transfer'
                ? '帳戶互轉'
                : editingTx && isBalanceSystemCategory(editingTx.category)
                ? editingTx.category
                : txCategory,
            note: txNote.trim(),
            ...(txType === 'transfer'
              ? { countsAsCashflow: txCountsAsCashflow }
              : {}),
          };

    if (editingTx) {
      onUpdateTransaction(editingTx.id, payload);
    } else {
      onAddTransaction(payload);
    }
    setTxModalOpen(false);
  };

  const handleBatchImport = async (
    _accountId: string,
    importedTxList: Array<Omit<Transaction, 'id' | 'createdAt'>>
  ) => {
    await onBatchAddTransactions(importedTxList);
    // 若匯入明細包含選定月份以外的資料，自動切換至最新匯入月份方便立刻檢視成果
    const latestImportedMonth = importedTxList
      .map((t) => t.date.slice(0, 7))
      .sort()
      .pop();
    if (
      latestImportedMonth &&
      latestImportedMonth >= MIN_FINANCE_MONTH &&
      !importedTxList.some((t) => t.date.startsWith(monthFilter))
    ) {
      setMonthFilter(clampFinanceMonth(latestImportedMonth, maxMonth, MIN_FINANCE_MONTH));
    }
  };

  return (
    <div className="flex flex-col h-full">
      {selectedAccount ? (
        <AccountDetailView
          account={selectedAccount}
          allAccounts={accounts}
          transactions={transactions}
          stockTrades={stockTrades}
          holidaysByMarket={holidaysByMarket}
          expenseCategories={expenseCategories}
          incomeCategories={incomeCategories}
          dayTradeExclusions={dayTradeExclusions}
          dayTradeRemainderTxIds={dayTradeRemainderTxIds}
          monthFilter={monthFilter}
          availableMonths={availableMonths}
          maxMonth={maxMonth}
          currentMonth={currentMonth}
          todayOverride={today}
          onBack={() => setSelectedAccountId(null)}
          onChangeMonth={(nextMonth) => {
            setMonthFilter(nextMonth);
            setCategoryFilter(null);
          }}
          onEditTransaction={openEditTxModal}
          onDeleteTransaction={onDeleteTransaction}
          onBatchUpdateCategory={onBatchUpdateCategory}
          onBatchDeleteTransactions={onBatchDeleteTransactions}
        />
      ) : (
        <>
          {/* Top Bar */}
          <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-3.5">
            <h1 className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              多帳戶記帳與資產管理
            </h1>

        {/* Historical Year-Month Picker (2025-06 ~ latest) */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <label
            htmlFor="finance-month-filter"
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
            id="finance-month-filter"
            ariaLabel="歷史統計月份"
            value={monthFilter}
            min={MIN_FINANCE_MONTH}
            max={maxMonth}
            onChange={(nextMonth) => {
              setMonthFilter(
                clampFinanceMonth(nextMonth, maxMonth, MIN_FINANCE_MONTH)
              );
              setCategoryFilter(null);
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
              onClick={() => {
                setMonthFilter(currentMonth);
                setCategoryFilter(null);
              }}
              className="ml-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-blue-600 hover:bg-blue-50 whitespace-nowrap"
            >
              回到本月
            </button>
          )}
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openCategoryManagerModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Tags className="h-4 w-4" aria-hidden="true" />
            管理分類
          </button>

          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            disabled={accounts.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            匯入帳單
          </button>

          <button
            type="button"
            onClick={() => openNewTxModal('expense')}
            disabled={accounts.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-btn px-4 py-2 text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            新增交易紀錄
          </button>
        </div>
      </header>

      {/* Summary Strip (Grouped Strictly by Currency) */}
      <div className="divide-y divide-slate-200 border-b border-slate-200 bg-white">
        {summariesByCurrency.map((group) => (
          <div
            key={group.currency}
            className="grid grid-cols-2 lg:grid-cols-4"
          >
            <div className="px-6 py-3.5 border-r border-b lg:border-b-0 border-slate-200">
              <div className="text-xs text-slate-500">
                {group.currency} 總淨資產（截至今日最新餘額）
              </div>
              <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-900">
                {formatMoney(group.netWorth, group.currency)}
              </div>
              {(group.pendingSettlement ?? 0) !== 0 && (
                <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500">
                  另有待交割{' '}
                  <span
                    className={
                      (group.pendingSettlement ?? 0) >= 0
                        ? 'text-emerald-600'
                        : 'text-rose-600'
                    }
                  >
                    {formatMoney(group.pendingSettlement ?? 0, group.currency, true)}
                  </span>
                </div>
              )}
            </div>
            <div className="px-6 py-3.5 border-b lg:border-b-0 lg:border-r border-slate-200">
              <div className="text-xs text-slate-500">
                {formatMonthLabel(monthFilter)} · {group.currency} 總收入（含帳戶互轉，不含信用卡還款與當沖）
              </div>
              <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-emerald-600">
                {formatMoney(group.monthlyIncome, group.currency, true)}
              </div>
            </div>
            <div className="px-6 py-3.5 border-r border-slate-200">
              <div className="text-xs text-slate-500">
                {formatMonthLabel(monthFilter)} · {group.currency} 總支出（含帳戶互轉與手續費，不含信用卡還款與當沖）
              </div>
              <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-rose-600">
                -{formatMoney(group.monthlyExpense, group.currency)}
              </div>
            </div>
            <div className="px-6 py-3.5">
              <div className="text-xs text-slate-500">
                {formatMonthLabel(monthFilter)} · {group.currency} 淨收支結餘
              </div>
              <div
                className={`mt-0.5 text-xl font-semibold font-mono tabular-nums ${
                  group.monthlyNet >= 0 ? 'text-emerald-600' : 'text-rose-600'
                }`}
              >
                {formatMoney(group.monthlyNet, group.currency, true)}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 pb-24 lg:pb-8">
        {/* Donut Chart Currency Tabs */}
        {chartCurrencies.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">
              圓餅圖統計幣別（依幣別獨立顯示，不跨幣別加總）
            </span>
            <div
              role="tablist"
              aria-label="切換圓餅圖幣別"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1"
            >
              {chartCurrencies.map((code) => (
                <button
                  key={code}
                  type="button"
                  role="tab"
                  aria-selected={activeChartCurrency === code}
                  onClick={() => {
                    setChartCurrency(code);
                    setCategoryFilter(null);
                  }}
                  className={`px-3 py-1 rounded-md text-xs font-mono font-medium transition-colors whitespace-nowrap ${
                    activeChartCurrency === code
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Expense Breakdown Donut Chart */}
        <ExpenseDonutCard
          kind="expense"
          currency={activeChartCurrency}
          monthFilter={monthFilter}
          slices={expenseBreakdown.slices}
          totalAmount={expenseBreakdown.totalExpense}
          transactions={transactions}
          stockById={stockById}
          holidaysByMarket={holidaysByMarket}
          todayOverride={today}
          accountNameMap={accountNameMap}
          accountCurrencyMap={accountCurrencyMap}
          accountTypeMap={accountTypeMap}
          dayTradeExclusions={dayTradeExclusions}
          dayTradeRemainderTxIds={dayTradeRemainderTxIds}
          categories={expenseCategories}
          selectedCategory={typeFilter === 'income' ? null : categoryFilter}
          onSelectCategory={(cat) => {
            setCategoryFilter(cat);
            setTypeFilter(cat ? 'expense' : 'all');
          }}
          onBatchUpdateCategory={onBatchUpdateCategory}
          onBatchDeleteTransactions={onBatchDeleteTransactions}
          onEditTransaction={openEditTxModal}
          onDeleteTransaction={onDeleteTransaction}
        />

        {/* Income Breakdown Donut Chart */}
        <ExpenseDonutCard
          kind="income"
          currency={activeChartCurrency}
          monthFilter={monthFilter}
          slices={incomeBreakdown.slices}
          totalAmount={incomeBreakdown.totalIncome}
          transactions={transactions}
          stockById={stockById}
          holidaysByMarket={holidaysByMarket}
          todayOverride={today}
          accountNameMap={accountNameMap}
          accountCurrencyMap={accountCurrencyMap}
          accountTypeMap={accountTypeMap}
          dayTradeExclusions={dayTradeExclusions}
          dayTradeRemainderTxIds={dayTradeRemainderTxIds}
          categories={incomeCategories}
          selectedCategory={typeFilter === 'expense' ? null : categoryFilter}
          onSelectCategory={(cat) => {
            setCategoryFilter(cat);
            setTypeFilter(cat ? 'income' : 'all');
          }}
          onBatchUpdateCategory={onBatchUpdateCategory}
          onBatchDeleteTransactions={onBatchDeleteTransactions}
          onEditTransaction={openEditTxModal}
          onDeleteTransaction={onDeleteTransaction}
        />

        {/* Accounts Grid Section */}
        <section aria-label="資金帳戶總覽" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                資金帳戶管理
              </h2>
              <p className="text-xs text-slate-800">
                直接設定與維護各帳戶目前餘額；編輯金額時將自動計算差額並記錄「餘額校正」明細
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openNewTxModal('transfer')}
                disabled={accounts.length < 2}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                帳戶互轉
              </button>
              <button
                type="button"
                onClick={openNewAccountModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                新增帳戶
              </button>
            </div>
          </div>

          {accounts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-700/40 p-8 text-center">
              <p className="text-sm text-slate-900 mb-3">
                尚未建立任何資金帳戶
              </p>
              <button
                type="button"
                onClick={openNewAccountModal}
                className="px-4 py-2 rounded-lg bg-btn text-xs font-medium text-white hover:bg-btn-hover transition-colors"
              >
                建立第一個帳戶
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {accounts.map((acc) => {
                const pb = postingBalances.get(acc.id);
                const settledBalance = pb?.settledBalance ?? 0;
                const pendingSettlement = pb?.pendingSettlement ?? 0;

                return (
                <div
                  key={acc.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedAccountId(acc.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedAccountId(acc.id);
                    }
                  }}
                  aria-label={`查看帳戶明細：${acc.name}`}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 cursor-pointer transition-colors hover:border-slate-300 hover:bg-slate-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500">
                        {acc.type} · {acc.currency}
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                        {acc.name}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditAccountModal(acc);
                        }}
                        aria-label={`編輯帳戶：${acc.name}`}
                        className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDeleteAccountModal(acc);
                        }}
                        aria-label={`刪除帳戶：${acc.name}`}
                        className="p-1.5 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {acc.type === '信用卡' ? (
                    <div className="mt-4 space-y-1.5">
                      <div>
                        <div className="text-xs text-slate-500">已刷未繳金額</div>
                        <div
                          className={`text-xl font-semibold font-mono tabular-nums ${
                            settledBalance < 0 ? 'text-rose-600' : 'text-slate-900'
                          }`}
                        >
                          {formatMoney(
                            settledBalance === 0 ? 0 : -settledBalance,
                            acc.currency
                          )}
                        </div>
                        {pendingSettlement !== 0 && (
                          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
                            待入帳{' '}
                            <span
                              className={
                                pendingSettlement >= 0
                                  ? 'text-emerald-600'
                                  : 'text-rose-600'
                              }
                            >
                              {formatMoney(pendingSettlement, acc.currency, true)}
                            </span>
                          </div>
                        )}
                      </div>
                      {acc.creditLimit != null && Number.isFinite(acc.creditLimit) && (
                        <div className="flex items-center justify-between text-xs text-slate-600">
                          <span>可用額度</span>
                          <span className="font-mono tabular-nums font-medium text-slate-900">
                            {formatMoney(acc.creditLimit + settledBalance, acc.currency)}
                          </span>
                        </div>
                      )}
                      {acc.note && (
                        <div className="pt-0.5 text-xs text-slate-400 truncate">
                          {acc.note}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-4">
                      <div
                        className={`text-xl font-semibold font-mono tabular-nums ${
                          settledBalance >= 0 ? 'text-slate-900' : 'text-rose-600'
                        }`}
                      >
                        {formatMoney(settledBalance, acc.currency)}
                      </div>
                      {pendingSettlement !== 0 && (
                        <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
                          待交割{' '}
                          <span
                            className={
                              pendingSettlement >= 0
                                ? 'text-emerald-600'
                                : 'text-rose-600'
                            }
                          >
                            {formatMoney(pendingSettlement, acc.currency, true)}
                          </span>
                        </div>
                      )}
                      {acc.note && (
                        <div className="mt-1 text-xs text-slate-400 truncate">
                          {acc.note}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Transactions Table Section */}
        <section aria-label="收支與轉帳明細" className="space-y-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            {filteredDisplayRows.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {formatMonthLabel(monthFilter)} 在此篩選條件下尚無交易紀錄。
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-2.5 whitespace-nowrap">日期</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">類型</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">分類與備註</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">資金帳戶流向</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">金額</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredDisplayRows.map((row) => {
                    if (row.kind === 'merged-daytrade') {
                      const isExpanded = expandedDayTradeIds.has(row.id);
                      const isPositiveOrZero = row.signedNetPnL >= 0;
                      const mergedAccountLabel =
                        row.accountLabels.length > 0
                          ? row.accountLabels.join(' / ')
                          : '已刪除帳戶';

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
                              {mergedAccountLabel}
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
                                  {mergedAccountLabel}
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
                    const activeSourceName = tx.accountId
                      ? accountNameMap.get(tx.accountId)
                      : undefined;
                    const sourceDeleted = !activeSourceName;
                    const sourceLabel = activeSourceName
                      ? activeSourceName
                      : tx.accountName
                      ? `${tx.accountName}(已刪除)`
                      : '已刪除帳戶';

                    const activeDestName = tx.toAccountId
                      ? accountNameMap.get(tx.toAccountId)
                      : undefined;
                    const destDeleted = tx.type === 'transfer' && !activeDestName;
                    const destLabel =
                      tx.type === 'transfer'
                        ? activeDestName
                          ? activeDestName
                          : tx.toAccountName
                          ? `${tx.toAccountName}(已刪除)`
                          : '已刪除帳戶'
                        : '';

                    const isAdjustment =
                      tx.category === BALANCE_ADJUSTMENT_CATEGORY;
                    const isDayTradePnL =
                      tx.category === DAY_TRADE_PNL_CATEGORY;
                    const fromCurrency = resolveTransactionCurrency(tx, accountCurrencyMap);
                    const toCurrency = tx.toAccountId
                      ? normalizeCurrencyCode(accountCurrencyMap.get(tx.toAccountId))
                      : fromCurrency;
                    const showCrossTransfer =
                      tx.type === 'transfer' &&
                      tx.toAmount != null &&
                      Number.isFinite(tx.toAmount) &&
                      (fromCurrency !== toCurrency || tx.toAmount !== tx.amount);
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
                          {tx.type === 'transfer' && (
                            <span className="text-blue-600">帳戶互轉</span>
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
                                  含當沖 {formatMoney(row.excludedDayTradeAmount, fromCurrency)}，未計入統計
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
                            <div className="text-xs text-slate-500">
                              {tx.note}
                            </div>
                          )}
                          {row.stockDateInfo?.tradeSettleText && (
                            <div className="text-[11px] font-mono text-slate-400">
                              {row.stockDateInfo.tradeSettleText}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          {tx.type === 'transfer' ? (
                            <span>
                              <span
                                className={
                                  sourceDeleted ? 'text-slate-400' : 'text-slate-600'
                                }
                              >
                                {sourceLabel}
                              </span>
                              <span className="text-slate-400 mx-1">→</span>
                              <span
                                className={
                                  destDeleted ? 'text-slate-400' : 'text-slate-600'
                                }
                              >
                                {destLabel}
                              </span>
                              {tx.fee && tx.fee > 0 ? (
                                <span className="ml-1.5 font-mono text-slate-400">
                                  （手續費 {formatMoney(tx.fee, fromCurrency)}）
                                </span>
                              ) : null}
                            </span>
                          ) : (
                            <span
                              className={
                                sourceDeleted ? 'text-slate-400' : 'text-slate-600'
                              }
                            >
                              {sourceLabel}
                            </span>
                          )}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                            tx.type === 'income'
                              ? 'text-emerald-600'
                              : tx.type === 'expense'
                              ? 'text-rose-600'
                              : 'text-slate-900'
                          }`}
                        >
                          {tx.type === 'income'
                            ? formatMoney(row.displayAmount, fromCurrency, true)
                            : tx.type === 'expense'
                            ? `-${formatMoney(row.displayAmount, fromCurrency)}`
                            : showCrossTransfer
                            ? (
                              <div className="space-y-0.5">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {transferStatusLabel && (
                                    <span className="text-[11px] font-normal font-sans text-slate-500">
                                      {transferStatusLabel}
                                    </span>
                                  )}
                                  <span>
                                    {formatMoney(tx.amount, fromCurrency)} →{' '}
                                    {formatMoney(tx.toAmount!, toCurrency)}
                                  </span>
                                </div>
                                {tx.fxRate != null && tx.fxRate > 0 && (
                                  <div className="text-[11px] font-normal text-slate-500">
                                    匯率 1:{tx.fxRate}
                                  </div>
                                )}
                              </div>
                            )
                            : (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {transferStatusLabel && (
                                  <span className="text-[11px] font-normal font-sans text-slate-500">
                                    {transferStatusLabel}
                                  </span>
                                )}
                                <span>{formatMoney(tx.amount, fromCurrency)}</span>
                              </div>
                            )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditTxModal(tx)}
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
        </>
      )}

      {/* Account Add/Edit Modal */}
      {accountModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="acc-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2
                id="acc-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                {editingAccount ? '編輯資金帳戶' : '新增資金帳戶'}
              </h2>
              <button
                type="button"
                onClick={() => setAccountModalOpen(false)}
                aria-label="關閉帳戶視窗"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleAccountSubmit} className="mt-4 space-y-3.5">
              <div>
                <label
                  htmlFor="acc-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  帳戶名稱
                </label>
                <input
                  id="acc-name"
                  type="text"
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="例如：永豐大戶活存"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="acc-type"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    帳戶類型
                  </label>
                  <select
                    id="acc-type"
                    value={accType}
                    onChange={(e) => setAccType(e.target.value as AccountType)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {ACCOUNT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="acc-currency"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    幣別
                  </label>
                  <select
                    id="acc-currency"
                    value={accCurrencyPreset}
                    onChange={(e) => setAccCurrencyPreset(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
                  >
                    {PRESET_CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                    <option value={OTHER_CURRENCY_VALUE}>其他（手動輸入）</option>
                  </select>
                </div>
              </div>

              {accCurrencyPreset === OTHER_CURRENCY_VALUE && (
                <div>
                  <label
                    htmlFor="acc-currency-custom"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    自訂幣別代碼（三碼英文）
                  </label>
                  <input
                    id="acc-currency-custom"
                    type="text"
                    maxLength={3}
                    value={accCustomCurrency}
                    onChange={(e) =>
                      setAccCustomCurrency(e.target.value.toUpperCase())
                    }
                    placeholder="例如：SGD、GBP"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono uppercase text-slate-900"
                  />
                </div>
              )}

              {accType === '信用卡' ? (
                <>
                  <div>
                    <label
                      htmlFor="acc-credit-limit"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      信用額度（選填）
                    </label>
                    <input
                      id="acc-credit-limit"
                      type="number"
                      min="0"
                      step="any"
                      value={accCreditLimit}
                      onChange={(e) => setAccCreditLimit(e.target.value)}
                      placeholder="例如：100000"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
                    />
                    <p className="mt-1 text-xs text-slate-500">
                      僅供顯示可用額度參考，不計入總淨資產或收入。
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="acc-balance"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      目前已刷未繳金額
                    </label>
                    <input
                      id="acc-balance"
                      type="number"
                      min="0"
                      step="any"
                      value={accBalance}
                      onChange={(e) => setAccBalance(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
                    />
                    <p className="mt-1 text-xs text-slate-500">
                      預設為 0；請輸入正數，系統將自動以負債餘額儲存（扣減總淨資產）。
                    </p>
                  </div>
                </>
              ) : (
                <div>
                  <label
                    htmlFor="acc-balance"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    目前金額
                  </label>
                  <input
                    id="acc-balance"
                    type="number"
                    step="any"
                    value={accBalance}
                    onChange={(e) => setAccBalance(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
                  />
                </div>
              )}

              {editingAccount && previewAdjustment && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600 space-y-1">
                  <div className="flex items-center justify-between">
                    <span>餘額變動將自動新增「餘額校正」紀錄</span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        previewAdjustment.type === 'income'
                          ? 'text-emerald-600'
                          : 'text-rose-600'
                      }`}
                    >
                      {previewAdjustment.type === 'income'
                        ? `+${previewAdjustment.amount}`
                        : `-${previewAdjustment.amount}`}
                    </span>
                  </div>
                  <div className="text-slate-500">
                    類型：{previewAdjustment.type === 'income' ? '收入' : '支出'} ·
                    備註：「{previewAdjustment.note}」
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="acc-note"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  備註（選填）
                </label>
                <input
                  id="acc-note"
                  type="text"
                  value={accNote}
                  onChange={(e) => setAccNote(e.target.value)}
                  placeholder="用途說明"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>

              {accError && (
                <p role="alert" className="text-xs font-medium text-rose-600">
                  {accError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAccountModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-btn text-xs font-medium text-white hover:bg-btn-hover transition-colors"
                >
                  儲存帳戶
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Account Modal */}
      {deletingAccount && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-acc-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2
                id="delete-acc-modal-title"
                className="flex items-center gap-2 text-base font-semibold text-slate-900"
              >
                <AlertTriangle className="h-4 w-4 text-rose-600" aria-hidden="true" />
                刪除資金帳戶
              </h2>
              <button
                type="button"
                onClick={() => setDeletingAccount(null)}
                aria-label="關閉刪除帳戶視窗"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">帳戶名稱</span>
                  <span className="font-semibold text-slate-900">
                    {deletingAccount.name}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">目前餘額</span>
                  {(() => {
                    const settledBal =
                      postingBalances.get(deletingAccount.id)?.settledBalance ?? 0;
                    return (
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          settledBal >= 0 ? 'text-slate-900' : 'text-rose-600'
                        }`}
                      >
                        {formatMoney(settledBal, deletingAccount.currency)}
                      </span>
                    );
                  })()}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">關聯交易筆數</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {deletingRelatedCount} 筆
                  </span>
                </div>
              </div>

              <fieldset className="space-y-2.5">
                <legend className="text-xs font-medium text-slate-700 mb-1">
                  請選擇刪除處理方式（必選）
                </legend>

                <label
                  className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                    deleteMode === 'purge'
                      ? 'border-rose-500 bg-rose-50/50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="delete-account-mode"
                    value="purge"
                    checked={deleteMode === 'purge'}
                    onChange={() => {
                      setDeleteMode('purge');
                      setDeleteConfirmName('');
                      setDeleteAccountError('');
                    }}
                    className="mt-0.5 text-rose-600"
                  />
                  <div className="text-xs space-y-0.5">
                    <div className="font-semibold text-slate-900">
                      刪除全部紀錄
                    </div>
                    <p className="text-slate-500 leading-relaxed">
                      此帳戶的所有收支都會取消；與它有關的轉帳也會取消，對方帳戶餘額會還原
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                    deleteMode === 'keep'
                      ? 'border-blue-600 bg-blue-50/40'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="delete-account-mode"
                    value="keep"
                    checked={deleteMode === 'keep'}
                    onChange={() => {
                      setDeleteMode('keep');
                      setDeleteConfirmName('');
                      setDeleteAccountError('');
                    }}
                    className="mt-0.5 text-blue-600"
                  />
                  <div className="text-xs space-y-0.5">
                    <div className="font-semibold text-slate-900">
                      保留收支紀錄
                    </div>
                    <p className="text-slate-500 leading-relaxed">
                      帳戶會刪除，但收支明細會保留，並標示原帳戶名稱；此帳戶的餘額會從淨資產扣除
                    </p>
                  </div>
                </label>
              </fieldset>

              {deleteMode === 'purge' && (
                <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 space-y-2">
                  <label
                    htmlFor="delete-account-confirm-name"
                    className="block text-xs font-medium text-rose-800"
                  >
                    此操作無法復原。請輸入帳戶名稱「
                    <span className="font-semibold">{deletingAccount.name}</span>
                    」以確認刪除全部紀錄：
                  </label>
                  <input
                    id="delete-account-confirm-name"
                    type="text"
                    value={deleteConfirmName}
                    onChange={(e) => setDeleteConfirmName(e.target.value)}
                    placeholder={deletingAccount.name}
                    className="w-full rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-rose-500 focus:outline-none"
                  />
                </div>
              )}

              {deleteAccountError && (
                <p role="alert" className="text-xs font-medium text-rose-600">
                  {deleteAccountError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDeletingAccount(null)}
                  disabled={isDeletingAccount}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteAccount}
                  disabled={
                    !deleteMode ||
                    isDeletingAccount ||
                    (deleteMode === 'purge' &&
                      deleteConfirmName.trim() !== deletingAccount.name)
                  }
                  className="px-4 py-2 rounded-lg bg-rose-600 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-40"
                >
                  {isDeletingAccount ? '刪除中...' : '確認刪除'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Transaction Add/Edit Modal */}
      {txModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tx-modal-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2
                id="tx-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                {editingTx ? '編輯交易紀錄' : '新增交易 / 帳戶互轉'}
              </h2>
              <button
                type="button"
                onClick={() => setTxModalOpen(false)}
                aria-label="關閉交易視窗"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleTxSubmit} className="mt-4 space-y-4">
              {isEditingDeletedAccountTx && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  此交易關聯的帳戶已刪除，帳戶欄位已鎖定且無法變更；修改金額、日期、分類或備註不會異動任何現有帳戶餘額。
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    { id: 'expense', label: '支出' },
                    { id: 'income', label: '收入' },
                    { id: 'transfer', label: '帳戶互轉' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    disabled={isEditingDeletedAccountTx}
                    onClick={() => handleTxTypeChange(mode.id)}
                    className={`py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed ${
                      txType === mode.id
                        ? 'bg-btn text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="tx-date"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    日期
                  </label>
                  <DatePickerField
                    id="tx-date"
                    ariaLabel="日期"
                    value={txDate}
                    onChange={setTxDate}
                    className="w-full py-2"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tx-amount"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    {txType === 'transfer' ? `金額（${txSourceCurrency}）` : '金額'}
                  </label>
                  <input
                    id="tx-amount"
                    type="number"
                    min="0"
                    step="any"
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
                    autoFocus
                  />
                </div>
              </div>

              {txType === 'transfer' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="tx-from"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        轉出帳戶
                      </label>
                      <select
                        id="tx-from"
                        disabled={isEditingDeletedAccountTx}
                        value={txAccountId}
                        onChange={(e) => setTxAccountId(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                      >
                        {!accounts.some((a) => a.id === txAccountId) && (
                          <option value={txAccountId}>
                            {editingTx?.accountName
                              ? `${editingTx.accountName}(已刪除)`
                              : '已刪除帳戶'}
                          </option>
                        )}
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}（{normalizeCurrencyCode(a.currency)}）
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="tx-to"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        轉入帳戶
                      </label>
                      <select
                        id="tx-to"
                        disabled={isEditingDeletedAccountTx}
                        value={txToAccountId}
                        onChange={(e) => {
                          const nextToId = e.target.value;
                          setTxToAccountId(nextToId);
                          if (!txCountsAsCashflowManual) {
                            setTxCountsAsCashflow(
                              accountTypeMap.get(nextToId) !== '信用卡'
                            );
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                      >
                        {!accounts.some((a) => a.id === txToAccountId) && (
                          <option value={txToAccountId}>
                            {editingTx?.toAccountName
                              ? `${editingTx.toAccountName}(已刪除)`
                              : '已刪除帳戶'}
                          </option>
                        )}
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}（{normalizeCurrencyCode(a.currency)}）
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="tx-fee"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        轉帳手續費（由 A 扣除）
                      </label>
                      <input
                        id="tx-fee"
                        type="number"
                        min="0"
                        step="any"
                        disabled={isEditingDeletedAccountTx}
                        value={txFee}
                        onChange={(e) => setTxFee(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 space-y-1">
                    <label
                      htmlFor="tx-counts-as-cashflow"
                      className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer select-none"
                    >
                      <input
                        id="tx-counts-as-cashflow"
                        type="checkbox"
                        checked={txCountsAsCashflow}
                        onChange={(e) => {
                          setTxCountsAsCashflow(e.target.checked);
                          setTxCountsAsCashflowManual(true);
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500 cursor-pointer"
                      />
                      <span>計入收支統計</span>
                    </label>
                    {accountTypeMap.get(txToAccountId) === '信用卡' && (
                      <p className="text-[11px] text-slate-500 pl-6">
                        信用卡還款：消費已於刷卡時計入支出，此筆預設不重複計入
                      </p>
                    )}
                  </div>

                  {isCrossCurrencyTransfer && !isEditingDeletedAccountTx && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 space-y-2">
                      <div>
                        <label
                          htmlFor="tx-fx-rate"
                          className="block text-xs font-medium text-blue-900 mb-1"
                        >
                          匯率（1 {txSourceCurrency} ＝ ？ {txDestCurrency}）
                        </label>
                        <input
                          id="tx-fx-rate"
                          type="number"
                          min="0"
                          step="any"
                          value={txFxRate}
                          onChange={(e) => setTxFxRate(e.target.value)}
                          placeholder={`例如 ${txSourceCurrency === 'USD' && txDestCurrency === 'TWD' ? '32.5' : '1.0'}`}
                          className="w-full rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-sm font-mono text-slate-900"
                        />
                      </div>
                      <p className="text-xs text-blue-800 font-mono tabular-nums">
                        {previewTransferToAmount != null
                          ? `轉出 ${formatMoney(Number(txAmount), txSourceCurrency)} → 轉入 ${formatMoney(previewTransferToAmount, txDestCurrency)}`
                          : `跨幣別轉帳需填寫匯率才能儲存`}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="tx-account"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      交易帳戶
                    </label>
                    <select
                      id="tx-account"
                      disabled={isEditingDeletedAccountTx}
                      value={txAccountId}
                      onChange={(e) => setTxAccountId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                    >
                      {!accounts.some((a) => a.id === txAccountId) && (
                        <option value={txAccountId}>
                          {editingTx?.accountName
                            ? `${editingTx.accountName}(已刪除)`
                            : '已刪除帳戶'}
                        </option>
                      )}
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}（{normalizeCurrencyCode(a.currency)}）
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="tx-cat"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      收支分類
                    </label>
                    <select
                      id="tx-cat"
                      value={txCategory}
                      onChange={(e) => {
                        if (e.target.value === ADD_CATEGORY_OPTION_VALUE) {
                          setInlineAddCatOpen(true);
                          setInlineAddCatName('');
                          setInlineAddCatError('');
                          return;
                        }
                        setTxCategory(e.target.value);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      {(() => {
                        const baseList =
                          txType === 'income'
                            ? incomeCategories
                            : expenseCategories;
                        const options = buildCategoryDropdownOptions(
                          baseList,
                          txCategory
                        );
                        return (
                          <>
                            {options.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                            <option value={ADD_CATEGORY_OPTION_VALUE}>
                              ＋ 新增分類…
                            </option>
                          </>
                        );
                      })()}
                    </select>

                    {inlineAddCatOpen && (
                      <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            aria-label="新分類名稱"
                            value={inlineAddCatName}
                            onChange={(e) => setInlineAddCatName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleConfirmInlineAddCategory();
                              }
                            }}
                            placeholder="輸入分類名稱（1-12字）"
                            maxLength={12}
                            disabled={inlineAddCatSaving}
                            className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                            autoFocus
                          />
                          <button
                            type="button"
                            disabled={inlineAddCatSaving}
                            onClick={() => void handleConfirmInlineAddCategory()}
                            className="px-2.5 py-1.5 rounded-lg bg-btn text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-50 whitespace-nowrap"
                          >
                            {inlineAddCatSaving ? '新增中' : '確認'}
                          </button>
                          <button
                            type="button"
                            disabled={inlineAddCatSaving}
                            onClick={() => {
                              setInlineAddCatOpen(false);
                              setInlineAddCatName('');
                              setInlineAddCatError('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            取消
                          </button>
                        </div>
                        {inlineAddCatError && (
                          <p role="alert" className="text-xs font-medium text-rose-600">
                            {inlineAddCatError}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="tx-note"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  備註說明
                </label>
                <input
                  id="tx-note"
                  type="text"
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                  placeholder="例如：跨行轉帳、午餐便當..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>

              {txError && (
                <p role="alert" className="text-xs font-medium text-rose-600">
                  {txError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTxModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-btn text-xs font-medium text-white hover:bg-btn-hover transition-colors"
                >
                  {editingTx ? '儲存變更' : '確認入帳'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Categories Modal */}
      {catManagerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cat-manager-title"
        >
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2
                  id="cat-manager-title"
                  className="text-base font-semibold text-slate-900"
                >
                  管理收支分類
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  自訂支出與收入分類名稱與排序；改名時將同步更新既有交易紀錄
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCatManagerOpen(false)}
                aria-label="關閉管理分類視窗"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-6 pb-3 space-y-4 border-b border-slate-200">
              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    { id: 'expense', label: `支出分類（${expenseCategoryItems.length}）` },
                    { id: 'income', label: `收入分類（${incomeCategoryItems.length}）` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setCatManagerTab(tab.id);
                      setCatManagerError('');
                      setRenamingCatId(null);
                      setDeletingCatId(null);
                      setRenameCatError('');
                      setDeleteCatError('');
                    }}
                    className={`py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      catManagerTab === tab.id
                        ? 'bg-btn text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleManagerAddCategory} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label="新增分類名稱"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder={`輸入新${catManagerTab === 'expense' ? '支出' : '收入'}分類名稱（1–12 字）`}
                    maxLength={12}
                    disabled={catManagerBusy}
                    className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={catManagerBusy}
                    className="inline-flex items-center gap-1 rounded-lg bg-btn px-4 py-2 text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-50 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    新增
                  </button>
                </div>
                {catManagerError && (
                  <p role="alert" className="text-xs font-medium text-rose-600">
                    {catManagerError}
                  </p>
                )}
              </form>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-2">
              {(catManagerTab === 'expense'
                ? expenseCategoryItems
                : incomeCategoryItems
              ).map((cat, idx, list) => {
                const isProtected = isProtectedFallbackCategory(cat.kind, cat.name);
                const txCount = countTransactionsForCategory(cat.kind, cat.name);
                const isRenaming = renamingCatId === cat.id;
                const isDeleting = deletingCatId === cat.id;

                return (
                  <div
                    key={cat.id}
                    className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-mono tabular-nums text-slate-400 w-5 text-right shrink-0">
                          {idx + 1}.
                        </span>
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {cat.name}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          · {txCount} 筆
                        </span>
                        {isProtected && (
                          <span className="text-[11px] text-slate-400 whitespace-nowrap">
                            （預設保留）
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0 || catManagerBusy}
                          onClick={() => onReorderCategory(cat.id, 'up')}
                          aria-label={`上移分類：${cat.name}`}
                          className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === list.length - 1 || catManagerBusy}
                          onClick={() => onReorderCategory(cat.id, 'down')}
                          aria-label={`下移分類：${cat.name}`}
                          className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={catManagerBusy}
                          onClick={() => {
                            setDeletingCatId(null);
                            setDeleteCatError('');
                            setRenamingCatId(isRenaming ? null : cat.id);
                            setRenameCatValue(cat.name);
                            setRenameCatError('');
                          }}
                          aria-label={`重新命名分類：${cat.name}`}
                          className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={isProtected || catManagerBusy}
                          title={isProtected ? '預設保留分類不可刪除' : '刪除分類'}
                          onClick={() => {
                            setRenamingCatId(null);
                            setRenameCatError('');
                            setDeletingCatId(isDeleting ? null : cat.id);
                            setDeleteCatMode('keep');
                            setDeleteCatError('');
                          }}
                          aria-label={`刪除分類：${cat.name}`}
                          className="p-1.5 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {isRenaming && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                        <p className="text-xs text-slate-600">
                          {txCount > 0
                            ? `此分類目前有 ${txCount} 筆既有交易，改名後將一併更新為新名稱。`
                            : '此分類目前尚無既有交易。'}
                        </p>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            aria-label="輸入新分類名稱"
                            value={renameCatValue}
                            onChange={(e) => setRenameCatValue(e.target.value)}
                            maxLength={12}
                            disabled={catManagerBusy}
                            className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                            autoFocus
                          />
                          <button
                            type="button"
                            disabled={catManagerBusy}
                            onClick={() => void handleConfirmRenameCategory(cat.id)}
                            className="px-3 py-1.5 rounded-lg bg-btn text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-50 whitespace-nowrap"
                          >
                            確認改名
                          </button>
                          <button
                            type="button"
                            disabled={catManagerBusy}
                            onClick={() => {
                              setRenamingCatId(null);
                              setRenameCatError('');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            取消
                          </button>
                        </div>
                        {renameCatError && (
                          <p role="alert" className="text-xs font-medium text-rose-600">
                            {renameCatError}
                          </p>
                        )}
                      </div>
                    )}

                    {isDeleting && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3 space-y-2.5">
                        <div className="text-xs font-medium text-slate-900">
                          確認刪除「{cat.name}」？（目前共 {txCount} 筆交易使用此分類）
                        </div>

                        <div className="space-y-1.5 text-xs text-slate-700">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="radio"
                              name={`delete-cat-mode-${cat.id}`}
                              value="keep"
                              checked={deleteCatMode === 'keep'}
                              onChange={() => setDeleteCatMode('keep')}
                            />
                            <span>舊交易保留原分類名稱（「{cat.name}」）</span>
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="radio"
                              name={`delete-cat-mode-${cat.id}`}
                              value="reassign"
                              checked={deleteCatMode === 'reassign'}
                              onChange={() => setDeleteCatMode('reassign')}
                            />
                            <span>
                              舊交易改歸到「{getFallbackCategoryName(cat.kind)}」
                            </span>
                          </label>
                        </div>

                        {deleteCatError && (
                          <p role="alert" className="text-xs font-medium text-rose-600">
                            {deleteCatError}
                          </p>
                        )}

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={catManagerBusy}
                            onClick={() => {
                              setDeletingCatId(null);
                              setDeleteCatError('');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={catManagerBusy}
                            onClick={() => void handleConfirmDeleteCategory(cat.id)}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            {catManagerBusy ? '刪除中...' : '確認刪除'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3">
              <span className="text-[11px] text-slate-500">
                系統保留分類（初始餘額、餘額校正、投資交易、當沖損益）不列入此清單。
              </span>
              <button
                type="button"
                onClick={() => setCatManagerOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                完成
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Statement CSV / Excel / Markdown Import Wizard */}
      <StatementImportModal
        isOpen={importModalOpen}
        accounts={accounts}
        transactions={transactions}
        expenseCategories={expenseCategories}
        incomeCategories={incomeCategories}
        onAddCategory={onAddCategory}
        onClose={() => setImportModalOpen(false)}
        onBatchImport={handleBatchImport}
      />
    </div>
  );
}
