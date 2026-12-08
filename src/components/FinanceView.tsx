import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import type {
  Account,
  AccountType,
  Transaction,
  TransactionType,
} from '../types/lifeos';
import {
  BALANCE_ADJUSTMENT_CATEGORY,
  buildAvailableMonths,
  clampFinanceMonth,
  computeExpenseBreakdown,
  computeFinanceSummary,
  createBalanceAdjustmentPayload,
  formatCurrency,
  formatMonthLabel,
  isDeletedAccountTransaction,
  MIN_FINANCE_MONTH,
} from '../utils/financeMath';
import { getTaipeiToday } from '../services/storageService';
import { ExpenseDonutCard } from './ExpenseDonutCard';
import { StatementImportModal } from './StatementImportModal';

const ACCOUNT_TYPES: AccountType[] = [
  '現金',
  '銀行活存',
  '信用卡',
  '投資證券',
  '電子支付',
];

const EXPENSE_CATEGORIES = [
  '吃',
  '喝',
  '交通',
  '購物',
  '居住',
  '娛樂',
  '投資交易',
  '投資手續費',
  '軟體訂閱',
  '醫療健康',
  '其他',
];

const INCOME_CATEGORIES = [
  '薪資收入',
  '獎金紅利',
  '股息配息',
  '投資交易',
  '接案收入',
  '退款回饋',
  '其他收入',
];

interface FinanceViewProps {
  accounts: Account[];
  transactions: Transaction[];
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
}

export function FinanceView({
  accounts,
  transactions,
  onSaveAccount,
  onDeleteAccount,
  onAddTransaction,
  onUpdateTransaction,
  onBatchAddTransactions,
  onBatchUpdateCategory,
  onBatchDeleteTransactions,
  onDeleteTransaction,
}: FinanceViewProps) {
  const today = getTaipeiToday();
  const currentMonth = today.slice(0, 7);

  const maxMonth = useMemo(() => {
    let latest = currentMonth;
    for (const tx of transactions) {
      const ym = tx.date?.slice(0, 7);
      if (ym && /^\d{4}-\d{2}$/.test(ym) && ym > latest) {
        latest = ym;
      }
    }
    return latest < MIN_FINANCE_MONTH ? MIN_FINANCE_MONTH : latest;
  }, [currentMonth, transactions]);

  const availableMonths = useMemo(
    () => buildAvailableMonths(maxMonth, MIN_FINANCE_MONTH),
    [maxMonth]
  );

  const [monthFilter, setMonthFilter] = useState(() =>
    clampFinanceMonth(currentMonth, maxMonth, MIN_FINANCE_MONTH)
  );
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Account Modal
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('銀行活存');
  const [accBalance, setAccBalance] = useState('0');
  const [accNote, setAccNote] = useState('');
  const [accError, setAccError] = useState('');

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
  const [txCategory, setTxCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [txNote, setTxNote] = useState('');
  const [txError, setTxError] = useState('');

  // Delete Account Modal
  const [deletingAccount, setDeletingAccount] = useState<Account | null>(null);
  const [deleteMode, setDeleteMode] = useState<'purge' | 'keep' | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState('');

  // Import Wizard Modal
  const [importModalOpen, setImportModalOpen] = useState(false);

  const summary = useMemo(
    () => computeFinanceSummary(accounts, transactions, monthFilter),
    [accounts, transactions, monthFilter]
  );

  const expenseBreakdown = useMemo(
    () => computeExpenseBreakdown(transactions, monthFilter),
    [transactions, monthFilter]
  );

  // Preview adjustment transaction inside Account Modal when editing current balance
  const previewAdjustment = useMemo(() => {
    if (!editingAccount) return null;
    const parsedBal = Number(accBalance);
    if (Number.isNaN(parsedBal) || !Number.isFinite(parsedBal)) return null;
    return createBalanceAdjustmentPayload(
      editingAccount.id,
      editingAccount.balance,
      parsedBal,
      today
    );
  }, [accBalance, editingAccount, today]);

  const accountNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of accounts) map.set(acc.id, acc.name);
    return map;
  }, [accounts]);

  const deletingRelatedCount = useMemo(() => {
    if (!deletingAccount) return 0;
    return transactions.filter(
      (tx) =>
        tx.accountId === deletingAccount.id || tx.toAccountId === deletingAccount.id
    ).length;
  }, [deletingAccount, transactions]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions
      .filter((tx) => {
        if (monthFilter && !tx.date.startsWith(monthFilter)) return false;
        if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
        if (categoryFilter && (tx.type !== 'expense' || tx.category !== categoryFilter)) {
          return false;
        }
        if (accountFilter === '__deleted__') {
          if (!isDeletedAccountTransaction(tx)) return false;
        } else if (
          accountFilter !== 'all' &&
          tx.accountId !== accountFilter &&
          tx.toAccountId !== accountFilter
        ) {
          return false;
        }
        if (q) {
          const sourceLabel = tx.accountId
            ? accountNameMap.get(tx.accountId) ?? tx.accountName ?? ''
            : `${tx.accountName ?? ''}(已刪除)`;
          const destLabel = tx.toAccountId
            ? accountNameMap.get(tx.toAccountId) ?? tx.toAccountName ?? ''
            : tx.type === 'transfer'
            ? `${tx.toAccountName ?? ''}(已刪除)`
            : '';
          const hay = `${tx.category} ${tx.note ?? ''} ${sourceLabel} ${destLabel}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [
    transactions,
    monthFilter,
    typeFilter,
    categoryFilter,
    accountFilter,
    searchQuery,
    accountNameMap,
  ]);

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
    setAccBalance('0');
    setAccNote('');
    setAccError('');
    setAccountModalOpen(true);
  };

  const openEditAccountModal = (acc: Account) => {
    setEditingAccount(acc);
    setAccName(acc.name);
    setAccType(acc.type);
    setAccBalance(String(acc.balance));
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
    const bal = Number(accBalance);
    if (Number.isNaN(bal) || !Number.isFinite(bal)) {
      setAccError('目前金額必須為有效數字');
      return;
    }

    onSaveAccount({
      id: editingAccount?.id,
      name: trimmed,
      type: accType,
      balance: bal,
      currency: 'TWD',
      note: accNote.trim(),
    });
    setAccountModalOpen(false);
  };

  const openNewTxModal = (presetType: TransactionType = 'expense') => {
    setEditingTx(null);
    setTxType(presetType);
    setTxDate(today);
    setTxAmount('');
    setTxFee('0');
    setTxAccountId(accounts[0]?.id ?? '');
    setTxToAccountId(accounts[1]?.id ?? accounts[0]?.id ?? '');
    setTxCategory(
      presetType === 'income'
        ? INCOME_CATEGORIES[0]
        : presetType === 'transfer'
        ? '帳戶互轉'
        : EXPENSE_CATEGORIES[0]
    );
    setTxNote('');
    setTxError('');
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
    setTxCategory(tx.category);
    setTxNote(tx.note ?? '');
    setTxError('');
    setTxModalOpen(true);
  };

  const handleTxTypeChange = (nextType: TransactionType) => {
    if (isEditingDeletedAccountTx) return;
    setTxType(nextType);
    setTxError('');
    if (nextType === 'income') setTxCategory(INCOME_CATEGORIES[0]);
    else if (nextType === 'expense') setTxCategory(EXPENSE_CATEGORIES[0]);
    else setTxCategory('帳戶互轉');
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

    const payload: Omit<Transaction, 'id' | 'createdAt'> =
      isEditingDeletedAccountTx && editingTx
        ? {
            date: txDate,
            type: editingTx.type,
            amount,
            fee: editingTx.type === 'transfer' ? editingTx.fee ?? 0 : 0,
            accountId: editingTx.accountId,
            accountName: editingTx.accountName,
            toAccountId:
              editingTx.type === 'transfer' ? editingTx.toAccountId : undefined,
            toAccountName:
              editingTx.type === 'transfer' ? editingTx.toAccountName : undefined,
            ...(editingTx.stockTradeId
              ? { stockTradeId: editingTx.stockTradeId }
              : {}),
            category: editingTx.type === 'transfer' ? '帳戶互轉' : txCategory,
            note: txNote.trim(),
          }
        : {
            date: txDate,
            type: txType,
            amount,
            fee: txType === 'transfer' ? fee : 0,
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
            category: txType === 'transfer' ? '帳戶互轉' : txCategory,
            note: txNote.trim(),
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
          <select
            id="finance-month-filter"
            value={monthFilter}
            onChange={(e) => {
              setMonthFilter(
                clampFinanceMonth(e.target.value, maxMonth, MIN_FINANCE_MONTH)
              );
              setCategoryFilter(null);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-mono tabular-nums text-slate-900"
          >
            {availableMonths.map((ym) => (
              <option key={ym} value={ym}>
                {formatMonthLabel(ym)}
              </option>
            ))}
          </select>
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
            onClick={() => setImportModalOpen(true)}
            disabled={accounts.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            匯入帳單 (CSV / Excel)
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

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 bg-white">
        <div className="px-6 py-3.5 border-r border-b lg:border-b-0 border-slate-200">
          <div className="text-xs text-slate-500">
            總淨資產（截至今日最新餘額）
          </div>
          <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {formatCurrency(summary.netWorth)}
          </div>
        </div>
        <div className="px-6 py-3.5 border-b lg:border-b-0 lg:border-r border-slate-200">
          <div className="text-xs text-slate-500">
            {formatMonthLabel(monthFilter)} · 總收入
          </div>
          <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-emerald-600">
            {formatCurrency(summary.monthlyIncome, true)}
          </div>
        </div>
        <div className="px-6 py-3.5 border-r border-slate-200">
          <div className="text-xs text-slate-500">
            {formatMonthLabel(monthFilter)} · 總支出（含手續費）
          </div>
          <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-rose-600">
            -{formatCurrency(summary.monthlyExpense)}
          </div>
        </div>
        <div className="px-6 py-3.5">
          <div className="text-xs text-slate-500">
            {formatMonthLabel(monthFilter)} · 淨收支結餘
          </div>
          <div
            className={`mt-0.5 text-xl font-semibold font-mono tabular-nums ${
              summary.monthlyNet >= 0 ? 'text-emerald-600' : 'text-rose-600'
            }`}
          >
            {formatCurrency(summary.monthlyNet, true)}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 pb-24 lg:pb-8">
        {/* Expense Breakdown Donut Chart */}
        <ExpenseDonutCard
          monthFilter={monthFilter}
          slices={expenseBreakdown.slices}
          totalExpense={expenseBreakdown.totalExpense}
          transactions={transactions}
          accountNameMap={accountNameMap}
          expenseCategories={EXPENSE_CATEGORIES}
          selectedCategory={categoryFilter}
          onSelectCategory={(cat) => {
            setCategoryFilter(cat);
            if (cat) setTypeFilter('expense');
          }}
          onBatchUpdateCategory={onBatchUpdateCategory}
          onBatchDeleteTransactions={onBatchDeleteTransactions}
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
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4"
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
                        onClick={() => openEditAccountModal(acc)}
                        aria-label={`編輯帳戶：${acc.name}`}
                        className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openDeleteAccountModal(acc)}
                        aria-label={`刪除帳戶：${acc.name}`}
                        className="p-1.5 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div
                      className={`text-xl font-semibold font-mono tabular-nums ${
                        acc.balance >= 0 ? 'text-slate-900' : 'text-rose-600'
                      }`}
                    >
                      {formatCurrency(acc.balance)}
                    </div>
                    {acc.note && (
                      <div className="mt-1 text-xs text-slate-400 truncate">
                        {acc.note}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Transactions Table Section */}
        <section aria-label="收支與轉帳明細" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                {formatMonthLabel(monthFilter)} 交易明細紀錄
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-800">
                · 共 {filteredTransactions.length} 筆
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    { id: 'all', label: '全部' },
                    { id: 'expense', label: '支出' },
                    { id: 'income', label: '收入' },
                    { id: 'transfer', label: '帳戶互轉' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTypeFilter(t.id);
                      if (t.id !== 'expense') setCategoryFilter(null);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      typeFilter === t.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="依帳戶篩選"
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              >
                <option value="all">所有帳戶</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
                <option value="__deleted__">已刪除帳戶</option>
              </select>

              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="搜尋交易備註或分類"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜尋備註或分類..."
                  className="rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            {filteredTransactions.length === 0 ? (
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
                  {filteredTransactions.map((tx) => {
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

                    return (
                      <tr key={tx.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                          {tx.date}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold whitespace-nowrap">
                          {tx.type === 'income' && (
                            <span className="text-emerald-600">
                              {isAdjustment ? '校正 · 收入' : '收入'}
                            </span>
                          )}
                          {tx.type === 'expense' && (
                            <span className="text-rose-600">
                              {isAdjustment ? '校正 · 支出' : '支出'}
                            </span>
                          )}
                          {tx.type === 'transfer' && (
                            <span className="text-blue-600">帳戶互轉</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {tx.category}
                          </div>
                          {tx.note && (
                            <div className="text-xs text-slate-500">
                              {tx.note}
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
                                  （手續費 {formatCurrency(tx.fee)}）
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
                            ? isAdjustment
                              ? `+${tx.amount}`
                              : formatCurrency(tx.amount, true)
                            : tx.type === 'expense'
                            ? isAdjustment
                              ? `-${tx.amount}`
                              : `-${formatCurrency(tx.amount)}`
                            : formatCurrency(tx.amount)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditTxModal(tx)}
                              aria-label={`編輯 ${tx.date} ${tx.category} 交易`}
                              className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteTransaction(tx.id)}
                              aria-label={`刪除 ${tx.date} ${tx.category} 交易`}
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
                  htmlFor="acc-balance"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  目前金額（TWD）
                </label>
                <input
                  id="acc-balance"
                  type="number"
                  step="1"
                  value={accBalance}
                  onChange={(e) => setAccBalance(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
                />
                {accType === '信用卡' && (
                  <p className="mt-1 text-xs text-slate-500">
                    提示：信用卡帳戶可設定負數金額（代表目前尚未繳清的卡費餘額）。
                  </p>
                )}
              </div>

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
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      deletingAccount.balance >= 0
                        ? 'text-slate-900'
                        : 'text-rose-600'
                    }`}
                  >
                    {formatCurrency(deletingAccount.balance)}
                  </span>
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
                  <input
                    id="tx-date"
                    type="date"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tx-amount"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    金額（TWD）
                  </label>
                  <input
                    id="tx-amount"
                    type="number"
                    min="1"
                    step="1"
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
                    autoFocus
                  />
                </div>
              </div>

              {txType === 'transfer' ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="tx-from"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      轉出帳戶（A）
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
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="tx-to"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      轉入帳戶（B）
                    </label>
                    <select
                      id="tx-to"
                      disabled={isEditingDeletedAccountTx}
                      value={txToAccountId}
                      onChange={(e) => setTxToAccountId(e.target.value)}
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
                          {a.name}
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
                      step="1"
                      disabled={isEditingDeletedAccountTx}
                      value={txFee}
                      onChange={(e) => setTxFee(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                    />
                  </div>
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
                          {a.name}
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
                      onChange={(e) => setTxCategory(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      {(() => {
                        const baseList =
                          txType === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
                        const options =
                          txCategory && !baseList.includes(txCategory)
                            ? [txCategory, ...baseList]
                            : baseList;
                        return options.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ));
                      })()}
                    </select>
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

      {/* Statement CSV / Excel Import Wizard */}
      <StatementImportModal
        isOpen={importModalOpen}
        accounts={accounts}
        expenseCategories={EXPENSE_CATEGORIES}
        onClose={() => setImportModalOpen(false)}
        onBatchImport={handleBatchImport}
      />
    </div>
  );
}
