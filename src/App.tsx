/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import { AppleCalendarModal } from './components/AppleCalendarModal';
import { AuthGate } from './components/AuthGate';
import { CloudUtilityBar, type SyncState } from './components/CloudUtilityBar';
import { FinanceView } from './components/FinanceView';
import { ReflectionView } from './components/ReflectionView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { StocksView } from './components/StocksView';
import { TimeboxingView } from './components/TimeboxingView';
import {
  getTaipeiToday,
  isSupabaseConfigured,
  loadLocalData,
  loadTheme,
  saveLocalData,
  saveTheme,
  storageService,
} from './services/storageService';
import type {
  Account,
  CategoryKind,
  CopiedTimeBlock,
  DailyReflection,
  DayTradeReflection,
  FinanceCategory,
  HolidayMarket,
  LifeOSData,
  ModuleTab,
  StockTrade,
  TimeBlock,
  TimeBlockCategory,
  TimeBlockKind,
  Transaction,
} from './types/lifeos';
import {
  addDayTradePairWithLinkedLocal,
  addStockTradeWithLinkedLocal,
  applyTransactionsBatchToAccounts,
  applyTransactionToAccounts,
  createBalanceAdjustmentPayload,
  createDayTradePairLinkedTransactionPayloads,
  createInitialBalancePayload,
  createLinkedStockTransactionPayload,
  deleteAccountWithModeLocal,
  deleteCategoryWithModeLocal,
  deleteDayTradePairWithLinkedLocal,
  deleteStockTradeWithLinkedLocal,
  deleteTimeBlockCategoryLocal,
  ensureDefaultTimeBlockCategories,
  findDayTradePair,
  getSortedCategoriesByKind,
  isDeletedAccountTransaction,
  renameCategoryWithTimeBlocksLocal,
  renameCategoryWithTransactionsLocal,
  reorderCategoryLocal,
  updateDayTradePairWithLinkedLocal,
  updateStockTradeWithLinkedLocal,
  validateCategoryName,
} from './utils/financeMath';
import type { ParsedJsonBackup } from './utils/exportBackup';
import { getErrorMessage } from './utils/errorMessage';
import { buildHolidayDateMap, getHolidaysForMarket } from './utils/postingDate';

export default function App() {
  const isCloudEnabled = isSupabaseConfigured();

  const [sessionUser, setSessionUser] = useState<{
    id: string;
    email?: string;
  } | null>(null);
  const [authChecked, setAuthChecked] = useState(!isCloudEnabled);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [localDemoMode, setLocalDemoMode] = useState(false);

  const [data, setData] = useState<LifeOSData>(() => loadLocalData());
  const [loadingCloudData, setLoadingCloudData] = useState(isCloudEnabled);
  const [syncState, setSyncState] = useState<SyncState>(
    isCloudEnabled ? 'synced' : 'local'
  );
  const [syncError, setSyncError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ModuleTab>('timeboxing');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTaipeiToday());
  const [appleModalOpen, setAppleModalOpen] = useState(false);
  const [copiedTimeBlock, setCopiedTimeBlock] = useState<CopiedTimeBlock | null>(null);

  // Lock light theme on <html>
  useEffect(() => {
    document.documentElement.classList.remove('dark');
    saveTheme('light');
  }, []);

  // Listen to Supabase Auth session when configured
  useEffect(() => {
    if (!isCloudEnabled) {
      setAuthChecked(true);
      setLoadingCloudData(false);
      return;
    }

    let mounted = true;

    const loadSessionAndData = async () => {
      try {
        const session = await storageService.getSession();
        if (!mounted) return;

        if (session?.user) {
          setSessionUser({ id: session.user.id, email: session.user.email });
          setSyncState('syncing');
          const cloudData = await storageService.loadAll(session.user.id);
          if (!mounted) return;
          setData({ ...cloudData, theme: loadTheme() });
          setSyncState('synced');
        } else {
          setSessionUser(null);
        }
      } catch (err) {
        if (!mounted) return;
        setSyncState('error');
        setSyncError(getErrorMessage(err, '雲端同步失敗'));
      } finally {
        if (mounted) {
          setAuthChecked(true);
          setLoadingCloudData(false);
        }
      }
    };

    loadSessionAndData();

    const { data: authListener } = storageService.onAuthStateChange(
      async (session: { user?: { id: string; email?: string } } | null) => {
        if (!mounted) return;
        if (session?.user) {
          setSessionUser({ id: session.user.id, email: session.user.email });
          setLocalDemoMode(false);
          setShowAuthModal(false);
          setLoadingCloudData(true);
          try {
            setSyncState('syncing');
            const cloudData = await storageService.loadAll(session.user.id);
            if (!mounted) return;
            setData({ ...cloudData, theme: loadTheme() });
            setSyncState('synced');
          } catch (err) {
            if (!mounted) return;
            setSyncState('error');
            setSyncError(getErrorMessage(err, '讀取雲端資料失敗'));
          } finally {
            if (mounted) setLoadingCloudData(false);
          }
        } else {
          setSessionUser(null);
        }
      }
    );

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [isCloudEnabled]);

  // Persist to LocalStorage in offline mode
  useEffect(() => {
    if (!isCloudEnabled || !sessionUser) {
      saveLocalData(data);
    }
  }, [data, isCloudEnabled, sessionUser]);

  const runCloudWrite = async (fn: () => Promise<void>) => {
    const useCloud = isCloudEnabled && Boolean(sessionUser);
    if (useCloud) {
      setSyncState('syncing');
    } else {
      setSyncState('local');
    }
    setSyncError(null);
    try {
      await fn();
      setSyncState(useCloud ? 'synced' : 'local');
    } catch (err) {
      setSyncState('error');
      setSyncError(getErrorMessage(err, '雲端同步發生錯誤'));
    }
  };

  const isEmptyCloudAccount = useMemo(() => {
    return (
      data.accounts.length === 0 &&
      data.transactions.length === 0 &&
      data.timeBlocks.length === 0 &&
      data.stockTrades.length === 0
    );
  }, [data]);

  const holidaysByMarket = useMemo(
    () => buildHolidayDateMap(data.marketHolidays ?? []),
    [data.marketHolidays]
  );


  const handleResetDemo = () => {
    if (isCloudEnabled && sessionUser) return;
    const fresh = storageService.resetLocalDemo();
    setData(fresh);
  };

  const handleSeedCloudDemo = async () => {
    if (!sessionUser) return;
    setSyncState('syncing');
    try {
      const seeded = await storageService.seedCloudDemo(sessionUser.id);
      setData({ ...seeded, theme: loadTheme() });
      setSyncState('synced');
    } catch (err) {
      setSyncState('error');
      setSyncError(getErrorMessage(err, '匯入範例資料失敗'));
    }
  };

  const handleImportJsonBackup = async (
    backup: ParsedJsonBackup,
    options?: { clearExisting?: boolean }
  ) => {
    const useCloud = isCloudEnabled && Boolean(sessionUser);
    setSyncState(useCloud ? 'syncing' : 'local');
    setSyncError(null);
    try {
      const imported = await storageService.importJsonBackup(
        sessionUser?.id ?? null,
        backup,
        options
      );
      setData({ ...imported, theme: loadTheme() });
      setSyncState(useCloud ? 'synced' : 'local');
    } catch (err) {
      setSyncState('error');
      const msg = getErrorMessage(err, '匯入備份失敗');
      setSyncError(msg);
      throw err;
    }
  };

  // --- Timeboxing Handlers ---
  const handleSaveTimeBlock = (payload: {
    id?: string;
    date: string;
    kind: TimeBlockKind;
    title: string;
    description: string;
    category: TimeBlockCategory;
    startSlot: number;
    endSlot: number;
  }) => {
    return runCloudWrite(async () => {
      const saved: TimeBlock = await storageService.upsertSchedule(
        payload,
        sessionUser?.id ?? null
      );
      setData((prev) => {
        const exists = prev.timeBlocks.some((b) => b.id === saved.id);
        const nextBlocks = exists
          ? prev.timeBlocks.map((b) => (b.id === saved.id ? saved : b))
          : [...prev.timeBlocks, saved];

        return {
          ...prev,
          timeBlocks: nextBlocks,
        };
      });
    });
  };

  const handleDeleteTimeBlock = (id: string) => {
    setData((prev) => ({
      ...prev,
      timeBlocks: prev.timeBlocks.filter((b) => b.id !== id),
    }));

    runCloudWrite(async () => {
      await storageService.deleteSchedule(id, sessionUser?.id ?? null);
    });
  };

  // --- Finance Handlers ---
  const handleSaveAccount = (
    account: Omit<Account, 'id'> & { id?: string }
  ) => {
    runCloudWrite(async () => {
      const today = getTaipeiToday();
      const useCloud = isCloudEnabled && Boolean(sessionUser);
      const userId = sessionUser?.id ?? null;
      const existingAcc = account.id
        ? data.accounts.find((a) => a.id === account.id)
        : undefined;

      if (existingAcc) {
        const adjustmentPayload = createBalanceAdjustmentPayload(
          existingAcc.id,
          existingAcc.balance,
          account.balance,
          today
        );

        const saved = await storageService.upsertAccount(
          { ...account, balance: existingAcc.balance },
          userId
        );

        const savedAdjustment = adjustmentPayload
          ? await storageService.createTransaction(adjustmentPayload, userId)
          : null;

        if (useCloud && userId) {
          const freshAccounts = await storageService.fetchAccounts(userId);
          setData((prev) => ({
            ...prev,
            accounts: freshAccounts,
            transactions: savedAdjustment
              ? [savedAdjustment, ...prev.transactions]
              : prev.transactions,
          }));
        } else {
          setData((prev) => {
            const nextAccounts = prev.accounts.map((a) =>
              a.id === saved.id ? { ...saved, balance: a.balance } : a
            );
            return {
              ...prev,
              accounts: savedAdjustment
                ? applyTransactionToAccounts(nextAccounts, savedAdjustment, 1)
                : nextAccounts,
              transactions: savedAdjustment
                ? [savedAdjustment, ...prev.transactions]
                : prev.transactions,
            };
          });
        }
        return;
      }

      const savedNew = await storageService.upsertAccount(
        { ...account, id: undefined, balance: 0 },
        userId
      );
      const initialPayload = createInitialBalancePayload(
        savedNew.id,
        account.balance,
        today
      );
      const savedInitialTx = initialPayload
        ? await storageService.createTransaction(initialPayload, userId)
        : null;

      if (useCloud && userId) {
        const freshAccounts = await storageService.fetchAccounts(userId);
        setData((prev) => ({
          ...prev,
          accounts: freshAccounts,
          transactions: savedInitialTx
            ? [savedInitialTx, ...prev.transactions]
            : prev.transactions,
        }));
      } else {
        setData((prev) => {
          const nextAccounts = [...prev.accounts, { ...savedNew, balance: 0 }];
          return {
            ...prev,
            accounts: savedInitialTx
              ? applyTransactionToAccounts(nextAccounts, savedInitialTx, 1)
              : nextAccounts,
            transactions: savedInitialTx
              ? [savedInitialTx, ...prev.transactions]
              : prev.transactions,
          };
        });
      }
    });
  };

  const enrichTxAccountNames = (
    tx: Omit<Transaction, 'id' | 'createdAt'>,
    accountsList: Account[] = data.accounts
  ): Omit<Transaction, 'id' | 'createdAt'> => {
    const accMap = new Map(accountsList.map((a) => [a.id, a.name]));
    return {
      ...tx,
      accountName:
        (tx.accountId ? accMap.get(tx.accountId) : undefined) ?? tx.accountName,
      toAccountName:
        tx.type === 'transfer'
          ? (tx.toAccountId ? accMap.get(tx.toAccountId) : undefined) ?? tx.toAccountName
          : undefined,
    };
  };

  const handleDeleteAccount = async (id: string, mode: 'purge' | 'keep') => {
    const useCloud = isCloudEnabled && Boolean(sessionUser);
    const userId = sessionUser?.id ?? null;

    if (!useCloud || !userId) {
      setData((prev) => ({
        ...prev,
        ...deleteAccountWithModeLocal(prev.accounts, prev.transactions, id, mode),
      }));
      return;
    }

    await runCloudWrite(async () => {
      const result = await storageService.deleteAccountWithMode(id, mode, userId);
      if (result) {
        setData((prev) => ({
          ...prev,
          accounts: result.accounts,
          transactions: result.transactions,
        }));
      }
    });
  };

  const handleAddTransaction = (
    tx: Omit<Transaction, 'id' | 'createdAt'>
  ) => {
    runCloudWrite(async () => {
      const useCloud = isCloudEnabled && Boolean(sessionUser);
      const userId = sessionUser?.id ?? null;
      const enriched = enrichTxAccountNames(tx);
      const saved = await storageService.createTransaction(enriched, userId);

      if (useCloud && userId) {
        const freshAccounts = await storageService.fetchAccounts(userId);
        setData((prev) => ({
          ...prev,
          accounts: freshAccounts,
          transactions: [saved, ...prev.transactions],
        }));
      } else {
        setData((prev) => ({
          ...prev,
          accounts: applyTransactionToAccounts(prev.accounts, saved, 1),
          transactions: [saved, ...prev.transactions],
        }));
      }
    });
  };

  const handleBatchAddTransactions = async (
    txList: Array<Omit<Transaction, 'id' | 'createdAt'>>
  ) => {
    const useCloud = isCloudEnabled && Boolean(sessionUser);
    const userId = sessionUser?.id ?? null;
    setSyncState(useCloud ? 'syncing' : 'local');
    setSyncError(null);
    try {
      const savedRows = await storageService.createTransactionsBatch(
        txList,
        userId
      );

      if (useCloud && userId) {
        const freshAccounts = await storageService.fetchAccounts(userId);
        setData((prev) => ({
          ...prev,
          accounts: freshAccounts,
          transactions: [...savedRows, ...prev.transactions],
        }));
      } else {
        setData((prev) => ({
          ...prev,
          accounts: applyTransactionsBatchToAccounts(prev.accounts, savedRows, 1),
          transactions: [...savedRows, ...prev.transactions],
        }));
      }
      setSyncState(useCloud ? 'synced' : 'local');
    } catch (err) {
      setSyncState('error');
      const msg = getErrorMessage(err, '批次匯入雲端同步發生錯誤');
      setSyncError(msg);
      throw err;
    }
  };

  const handleDeleteTransaction = (id: string) => {
    const useCloud = isCloudEnabled && Boolean(sessionUser);
    const userId = sessionUser?.id ?? null;

    if (!useCloud || !userId) {
      const targetTx = data.transactions.find((t) => t.id === id);
      setData((prev) => ({
        ...prev,
        accounts: targetTx
          ? applyTransactionToAccounts(prev.accounts, targetTx, -1)
          : prev.accounts,
        transactions: prev.transactions.filter((t) => t.id !== id),
      }));
      return;
    }

    runCloudWrite(async () => {
      await storageService.deleteTransaction(id, userId);
      const freshAccounts = await storageService.fetchAccounts(userId);
      setData((prev) => ({
        ...prev,
        accounts: freshAccounts,
        transactions: prev.transactions.filter((t) => t.id !== id),
      }));
    });
  };

  const handleUpdateTransaction = (
    id: string,
    tx: Omit<Transaction, 'id' | 'createdAt'>
  ) => {
    const useCloud = isCloudEnabled && Boolean(sessionUser);
    const userId = sessionUser?.id ?? null;
    const oldTx = data.transactions.find((t) => t.id === id);
    const isDeletedAccountTx = oldTx ? isDeletedAccountTransaction(oldTx) : false;
    const enrichedTx = isDeletedAccountTx && oldTx
      ? {
          ...tx,
          accountId: oldTx.accountId,
          accountName: oldTx.accountName,
          toAccountId: oldTx.type === 'transfer' ? oldTx.toAccountId : undefined,
          toAccountName: oldTx.type === 'transfer' ? oldTx.toAccountName : undefined,
        }
      : enrichTxAccountNames(tx);

    if (!useCloud || !userId) {
      const updatedLocal: Transaction = {
        ...enrichedTx,
        id,
        fee: enrichedTx.type === 'transfer' ? enrichedTx.fee ?? 0 : 0,
        toAccountId:
          enrichedTx.type === 'transfer' ? enrichedTx.toAccountId ?? null : undefined,
        createdAt: oldTx?.createdAt || new Date().toISOString(),
      };
      setData((prev) => {
        const afterUndo = oldTx
          ? applyTransactionToAccounts(prev.accounts, oldTx, -1)
          : prev.accounts;
        const afterApply = applyTransactionToAccounts(afterUndo, updatedLocal, 1);
        return {
          ...prev,
          accounts: afterApply,
          transactions: prev.transactions.map((t) => (t.id === id ? updatedLocal : t)),
        };
      });
      return;
    }

    runCloudWrite(async () => {
      const updated = await storageService.updateTransaction(id, enrichedTx, userId);
      const freshAccounts = await storageService.fetchAccounts(userId);
      setData((prev) => ({
        ...prev,
        accounts: freshAccounts,
        transactions: prev.transactions.map((t) => (t.id === id ? updated : t)),
      }));
    });
  };

  const handleBatchUpdateTransactionsCategory = (
    ids: string[],
    newCategory: string
  ) => {
    if (ids.length === 0 || !newCategory) return;
    const idSet = new Set(ids);
    setData((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) =>
        idSet.has(t.id) ? { ...t, category: newCategory } : t
      ),
    }));

    runCloudWrite(async () => {
      await storageService.updateTransactionsCategory(
        ids,
        newCategory,
        sessionUser?.id ?? null
      );
    });
  };

  const handleBatchDeleteTransactions = (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const useCloud = isCloudEnabled && Boolean(sessionUser);
    const userId = sessionUser?.id ?? null;

    if (!useCloud || !userId) {
      const targetTxs = data.transactions.filter((t) => idSet.has(t.id));
      setData((prev) => ({
        ...prev,
        accounts:
          targetTxs.length > 0
            ? applyTransactionsBatchToAccounts(prev.accounts, targetTxs, -1)
            : prev.accounts,
        transactions: prev.transactions.filter((t) => !idSet.has(t.id)),
      }));
      return;
    }

    runCloudWrite(async () => {
      await storageService.deleteTransactionsBatch(ids, userId);
      const freshAccounts = await storageService.fetchAccounts(userId);
      setData((prev) => ({
        ...prev,
        accounts: freshAccounts,
        transactions: prev.transactions.filter((t) => !idSet.has(t.id)),
      }));
    });
  };

  // --- Category Handlers ---
  const handleAddCategory = async (
    kind: CategoryKind,
    rawName: string
  ): Promise<FinanceCategory> => {
    const currentCategories = ensureDefaultTimeBlockCategories(data.categories);
    const check = validateCategoryName(kind, rawName, currentCategories);
    if (check.valid === false) {
      throw new Error(check.message ?? '分類名稱格式不正確');
    }
    const validName = check.name ?? rawName.trim();

    const sameKind = getSortedCategoriesByKind(currentCategories, kind);
    const nextSortOrder =
      sameKind.length > 0
        ? Math.max(...sameKind.map((c) => c.sortOrder)) + 1
        : 0;

    const useCloud = isCloudEnabled && Boolean(sessionUser);
    setSyncState(useCloud ? 'syncing' : 'local');
    setSyncError(null);

    try {
      const saved = await storageService.createCategory(
        kind,
        validName,
        nextSortOrder,
        sessionUser?.id ?? null
      );
      setData((prev) => ({
        ...prev,
        categories: [...ensureDefaultTimeBlockCategories(prev.categories), saved],
      }));
      setSyncState(useCloud ? 'synced' : 'local');
      return saved;
    } catch (err) {
      setSyncState('error');
      const msg = getErrorMessage(err, '新增分類失敗');
      setSyncError(msg);
      throw err;
    }
  };

  const handleRenameCategory = async (
    categoryId: string,
    nextRawName: string
  ): Promise<void> => {
    const currentCategories = ensureDefaultTimeBlockCategories(data.categories);
    const target = currentCategories.find((c) => c.id === categoryId);
    if (!target) return;

    const useCloud = isCloudEnabled && Boolean(sessionUser);

    if (target.kind === 'timeblock') {
      const preview = renameCategoryWithTimeBlocksLocal(
        currentCategories,
        data.timeBlocks,
        categoryId,
        nextRawName
      );
      if (preview.oldName === preview.newName) return;

      setSyncState(useCloud ? 'syncing' : 'local');
      setSyncError(null);

      try {
        await storageService.renameCategory(
          categoryId,
          'timeblock',
          preview.oldName,
          preview.newName,
          sessionUser?.id ?? null
        );
        setData((prev) => {
          const result = renameCategoryWithTimeBlocksLocal(
            ensureDefaultTimeBlockCategories(prev.categories),
            prev.timeBlocks,
            categoryId,
            nextRawName
          );
          return {
            ...prev,
            categories: result.categories,
            timeBlocks: result.timeBlocks,
          };
        });
        setSyncState(useCloud ? 'synced' : 'local');
      } catch (err) {
        setSyncState('error');
        const msg = getErrorMessage(err, '重新命名標籤失敗');
        setSyncError(msg);
        throw err;
      }
      return;
    }

    const preview = renameCategoryWithTransactionsLocal(
      currentCategories,
      data.transactions,
      categoryId,
      nextRawName
    );
    if (preview.oldName === preview.newName) return;

    setSyncState(useCloud ? 'syncing' : 'local');
    setSyncError(null);

    try {
      await storageService.renameCategory(
        categoryId,
        target.kind,
        preview.oldName,
        preview.newName,
        sessionUser?.id ?? null
      );
      setData((prev) => {
        const result = renameCategoryWithTransactionsLocal(
          ensureDefaultTimeBlockCategories(prev.categories),
          prev.transactions,
          categoryId,
          nextRawName
        );
        return {
          ...prev,
          categories: result.categories,
          transactions: result.transactions,
        };
      });
      setSyncState(useCloud ? 'synced' : 'local');
    } catch (err) {
      setSyncState('error');
      const msg = getErrorMessage(err, '重新命名分類失敗');
      setSyncError(msg);
      throw err;
    }
  };

  const handleDeleteCategory = async (
    categoryId: string,
    mode: 'keep' | 'reassign'
  ): Promise<void> => {
    const currentCategories = ensureDefaultTimeBlockCategories(data.categories);
    const target = currentCategories.find((c) => c.id === categoryId);
    const useCloud = isCloudEnabled && Boolean(sessionUser);

    if (target?.kind === 'timeblock') {
      const preview = deleteTimeBlockCategoryLocal(
        currentCategories,
        data.timeBlocks,
        categoryId
      );

      setSyncState(useCloud ? 'syncing' : 'local');
      setSyncError(null);

      try {
        await storageService.deleteCategory(
          categoryId,
          'timeblock',
          preview.deletedCategory.name,
          'keep',
          sessionUser?.id ?? null
        );
        setData((prev) => {
          const result = deleteTimeBlockCategoryLocal(
            ensureDefaultTimeBlockCategories(prev.categories),
            prev.timeBlocks,
            categoryId
          );
          return {
            ...prev,
            categories: result.categories,
            timeBlocks: result.timeBlocks,
          };
        });
        setSyncState(useCloud ? 'synced' : 'local');
      } catch (err) {
        setSyncState('error');
        const msg = getErrorMessage(err, '刪除標籤失敗');
        setSyncError(msg);
        throw err;
      }
      return;
    }

    const preview = deleteCategoryWithModeLocal(
      currentCategories,
      data.transactions,
      categoryId,
      mode
    );

    setSyncState(useCloud ? 'syncing' : 'local');
    setSyncError(null);

    try {
      await storageService.deleteCategory(
        categoryId,
        preview.deletedCategory.kind,
        preview.deletedCategory.name,
        mode,
        sessionUser?.id ?? null
      );
      setData((prev) => {
        const result = deleteCategoryWithModeLocal(
          ensureDefaultTimeBlockCategories(prev.categories),
          prev.transactions,
          categoryId,
          mode
        );
        return {
          ...prev,
          categories: result.categories,
          transactions: result.transactions,
        };
      });
      setSyncState(useCloud ? 'synced' : 'local');
    } catch (err) {
      setSyncState('error');
      const msg = getErrorMessage(err, '刪除分類失敗');
      setSyncError(msg);
      throw err;
    }
  };

  const handleReorderCategory = (
    categoryId: string,
    direction: 'up' | 'down'
  ) => {
    const currentCategories = ensureDefaultTimeBlockCategories(data.categories);
    const { categories: nextCategories, updatedSortOrders } = reorderCategoryLocal(
      currentCategories,
      categoryId,
      direction
    );
    if (updatedSortOrders.length === 0) return;

    setData((prev) => ({
      ...prev,
      categories: nextCategories,
    }));

    runCloudWrite(async () => {
      await storageService.reorderCategories(
        updatedSortOrders,
        sessionUser?.id ?? null
      );
    });
  };

  // --- Stock Handlers ---
  const handleAddStockTrade = (
    trade: Omit<StockTrade, 'id' | 'createdAt'>,
    linkedAccountId?: string
  ) => {
    runCloudWrite(async () => {
      const useCloud = isCloudEnabled && Boolean(sessionUser);
      const userId = sessionUser?.id ?? null;
      const saved = await storageService.createStockTrade(trade, userId);

      const linkedAccount = linkedAccountId
        ? data.accounts.find((a) => a.id === linkedAccountId)
        : undefined;
      const rawLinkedPayload = linkedAccountId
        ? createLinkedStockTransactionPayload(
            saved,
            linkedAccountId,
            linkedAccount?.currency,
            getHolidaysForMarket(holidaysByMarket, saved.market)
          )
        : null;
      const linkedPayload = rawLinkedPayload
        ? enrichTxAccountNames(rawLinkedPayload)
        : null;
      const savedLinkedTx = linkedPayload
        ? await storageService.createTransaction(linkedPayload, userId)
        : null;

      if (useCloud && userId && savedLinkedTx) {
        const freshAccounts = await storageService.fetchAccounts(userId);
        setData((prev) => ({
          ...prev,
          accounts: freshAccounts,
          transactions: [savedLinkedTx, ...prev.transactions],
          stockTrades: [saved, ...prev.stockTrades],
          stockPrices: {
            ...prev.stockPrices,
            [saved.symbol]:
              saved.side === 'dividend'
                ? prev.stockPrices[saved.symbol]
                : prev.stockPrices[saved.symbol] ?? saved.price,
          },
        }));
      } else {
        setData((prev) => {
          const nextLinked = addStockTradeWithLinkedLocal(prev, saved, savedLinkedTx);
          return {
            ...prev,
            ...nextLinked,
            stockPrices: {
              ...prev.stockPrices,
              [saved.symbol]:
                saved.side === 'dividend'
                  ? prev.stockPrices[saved.symbol]
                  : prev.stockPrices[saved.symbol] ?? saved.price,
            },
          };
        });
      }
    });
  };

  const handleUpdateStockTrade = (
    id: string,
    trade: Omit<StockTrade, 'id' | 'createdAt'>,
    linkedAccountId?: string
  ) => {
    runCloudWrite(async () => {
      const useCloud = isCloudEnabled && Boolean(sessionUser);
      const userId = sessionUser?.id ?? null;
      const existing = data.stockTrades.find((t) => t.id === id);
      const existingLinkedTx = data.transactions.find((t) => t.stockTradeId === id);

      const updated = await storageService.updateStockTrade(
        id,
        { ...trade, createdAt: existing?.createdAt },
        userId
      );

      if (useCloud && userId) {
        let nextLinkedTx: Transaction | null = null;
        let removedLinkedId: string | null = null;
        const linkedAccount = linkedAccountId
          ? data.accounts.find((a) => a.id === linkedAccountId)
          : undefined;

        const stockMarketHolidays = getHolidaysForMarket(holidaysByMarket, updated.market);
        if (existingLinkedTx && linkedAccountId) {
          const rawPayload = createLinkedStockTransactionPayload(
            updated,
            linkedAccountId,
            linkedAccount?.currency,
            stockMarketHolidays
          );
          const linkedPayload = rawPayload ? enrichTxAccountNames(rawPayload) : null;
          if (linkedPayload) {
            nextLinkedTx = await storageService.updateTransaction(
              existingLinkedTx.id,
              { ...linkedPayload, stockTradeId: id },
              userId
            );
          } else {
            await storageService.deleteTransaction(existingLinkedTx.id, userId);
            removedLinkedId = existingLinkedTx.id;
          }
        } else if (existingLinkedTx && !linkedAccountId) {
          await storageService.deleteTransaction(existingLinkedTx.id, userId);
          removedLinkedId = existingLinkedTx.id;
        } else if (!existingLinkedTx && linkedAccountId) {
          const rawPayload = createLinkedStockTransactionPayload(
            updated,
            linkedAccountId,
            linkedAccount?.currency,
            stockMarketHolidays
          );
          const linkedPayload = rawPayload ? enrichTxAccountNames(rawPayload) : null;
          if (linkedPayload) {
            nextLinkedTx = await storageService.createTransaction(linkedPayload, userId);
          }
        }

        const didTouchTx = Boolean(nextLinkedTx || removedLinkedId);
        const freshAccounts = didTouchTx
          ? await storageService.fetchAccounts(userId)
          : data.accounts;

        setData((prev) => {
          let nextTransactions = prev.transactions;
          if (existingLinkedTx && nextLinkedTx) {
            nextTransactions = prev.transactions.map((t) =>
              t.id === existingLinkedTx.id ? nextLinkedTx! : t
            );
          } else if (removedLinkedId) {
            nextTransactions = prev.transactions.filter((t) => t.id !== removedLinkedId);
          } else if (nextLinkedTx) {
            nextTransactions = [nextLinkedTx, ...prev.transactions];
          }
          return {
            ...prev,
            accounts: didTouchTx ? freshAccounts : prev.accounts,
            transactions: nextTransactions,
            stockTrades: prev.stockTrades.map((t) => (t.id === id ? updated : t)),
          };
        });
      } else {
        let newLinkedTx: Transaction | null = null;
        if (!existingLinkedTx && linkedAccountId) {
          const linkedAccount = data.accounts.find((a) => a.id === linkedAccountId);
          const linkedPayload = createLinkedStockTransactionPayload(
            updated,
            linkedAccountId,
            linkedAccount?.currency,
            getHolidaysForMarket(holidaysByMarket, updated.market)
          );
          if (linkedPayload) {
            newLinkedTx = await storageService.createTransaction(linkedPayload, null);
          }
        }
        setData((prev) => ({
          ...prev,
          ...updateStockTradeWithLinkedLocal(prev, updated, linkedAccountId, newLinkedTx),
        }));
      }
    });
  };

  const handleDeleteStockTrade = (id: string) => {
    const useCloud = isCloudEnabled && Boolean(sessionUser);
    const userId = sessionUser?.id ?? null;

    if (!useCloud || !userId) {
      setData((prev) => ({
        ...prev,
        ...deleteStockTradeWithLinkedLocal(prev, id),
      }));
      return;
    }

    runCloudWrite(async () => {
      await storageService.deleteStockTrade(id, userId);
      const freshAccounts = await storageService.fetchAccounts(userId);
      setData((prev) => ({
        ...prev,
        accounts: freshAccounts,
        transactions: prev.transactions.filter((t) => t.stockTradeId !== id),
        stockTrades: prev.stockTrades.filter((t) => t.id !== id),
      }));
    });
  };

  const handleAddDayTradePair = (
    pair: {
      pairId?: string;
      buy: Omit<StockTrade, 'id' | 'createdAt'>;
      sell: Omit<StockTrade, 'id' | 'createdAt'>;
    },
    linkedAccountId?: string
  ) => {
    runCloudWrite(async () => {
      const useCloud = isCloudEnabled && Boolean(sessionUser);
      const userId = sessionUser?.id ?? null;
      const linkedAccount = linkedAccountId
        ? data.accounts.find((a) => a.id === linkedAccountId)
        : undefined;

      const builtLinked = linkedAccountId
        ? createDayTradePairLinkedTransactionPayloads(
            pair.buy,
            pair.sell,
            linkedAccountId,
            linkedAccount?.currency,
            getHolidaysForMarket(holidaysByMarket, pair.buy.market)
          )
        : { netTx: null, excessTx: null, excessLeg: null };

      if (linkedAccountId && !builtLinked) {
        throw new Error('當沖連動資金交易金額計算失敗，請確認單價、手續費與匯率');
      }

      const netTxPayload = builtLinked?.netTx
        ? enrichTxAccountNames(builtLinked.netTx)
        : null;
      const excessTxPayload = builtLinked?.excessTx
        ? enrichTxAccountNames(builtLinked.excessTx)
        : null;

      const saved = await storageService.createDayTradePair(
        pair.buy,
        pair.sell,
        netTxPayload,
        excessTxPayload,
        builtLinked?.excessLeg ?? null,
        userId
      );

      const createdTxs = [saved.netTx, saved.excessTx].filter(
        (tx): tx is Transaction => Boolean(tx)
      );

      if (useCloud && userId && createdTxs.length > 0) {
        const freshAccounts = await storageService.fetchAccounts(userId);
        setData((prev) => ({
          ...prev,
          accounts: freshAccounts,
          transactions: [...createdTxs, ...prev.transactions],
          stockTrades: [saved.buy, saved.sell, ...prev.stockTrades],
          stockPrices: {
            ...prev.stockPrices,
            [saved.buy.symbol]: prev.stockPrices[saved.buy.symbol] ?? saved.sell.price,
          },
        }));
      } else {
        setData((prev) => {
          const nextLinked = addDayTradePairWithLinkedLocal(
            prev,
            saved.buy,
            saved.sell,
            saved.netTx,
            saved.excessTx
          );
          return {
            ...prev,
            ...nextLinked,
            stockPrices: {
              ...prev.stockPrices,
              [saved.buy.symbol]: prev.stockPrices[saved.buy.symbol] ?? saved.sell.price,
            },
          };
        });
      }
    });
  };

  const handleUpdateDayTradePair = (
    pairId: string,
    pair: {
      buy: Omit<StockTrade, 'id' | 'createdAt'>;
      sell: Omit<StockTrade, 'id' | 'createdAt'>;
    },
    linkedAccountId?: string
  ) => {
    runCloudWrite(async () => {
      const useCloud = isCloudEnabled && Boolean(sessionUser);
      const userId = sessionUser?.id ?? null;
      const existingPair = findDayTradePair(data.stockTrades, pairId);
      if (!existingPair) {
        throw new Error('找不到完整的當沖交易組合，無法更新');
      }

      const linkedAccount = linkedAccountId
        ? data.accounts.find((a) => a.id === linkedAccountId)
        : undefined;
      const builtLinked = linkedAccountId
        ? createDayTradePairLinkedTransactionPayloads(
            { ...pair.buy, id: existingPair.buy.id },
            { ...pair.sell, id: existingPair.sell.id },
            linkedAccountId,
            linkedAccount?.currency,
            getHolidaysForMarket(holidaysByMarket, pair.buy.market)
          )
        : { netTx: null, excessTx: null, excessLeg: null };

      if (linkedAccountId && !builtLinked) {
        throw new Error('當沖連動資金交易金額計算失敗，請確認單價、手續費與匯率');
      }

      const netTxPayload = builtLinked?.netTx
        ? enrichTxAccountNames(builtLinked.netTx)
        : null;
      const excessTxPayload = builtLinked?.excessTx
        ? enrichTxAccountNames(builtLinked.excessTx)
        : null;

      const updated = await storageService.updateDayTradePair(
        pairId,
        {
          ...pair.buy,
          id: existingPair.buy.id,
          pairId,
          createdAt: existingPair.buy.createdAt,
        },
        {
          ...pair.sell,
          id: existingPair.sell.id,
          pairId,
          createdAt: existingPair.sell.createdAt,
        },
        netTxPayload,
        excessTxPayload,
        builtLinked?.excessLeg ?? null,
        userId
      );

      if (useCloud && userId) {
        const pairIds = new Set([existingPair.buy.id, existingPair.sell.id]);
        const didTouchTx = Boolean(
          updated.netTx ||
            updated.excessTx ||
            data.transactions.some((t) => t.stockTradeId && pairIds.has(t.stockTradeId))
        );
        const freshAccounts = didTouchTx
          ? await storageService.fetchAccounts(userId)
          : data.accounts;
        const createdTxs = [updated.netTx, updated.excessTx].filter(
          (tx): tx is Transaction => Boolean(tx)
        );
        setData((prev) => {
          const remainingTx = prev.transactions.filter(
            (t) => !t.stockTradeId || !pairIds.has(t.stockTradeId)
          );
          return {
            ...prev,
            accounts: didTouchTx ? freshAccounts : prev.accounts,
            transactions: [...createdTxs, ...remainingTx],
            stockTrades: prev.stockTrades.map((t) => {
              if (t.id === updated.buy.id) return updated.buy;
              if (t.id === updated.sell.id) return updated.sell;
              return t;
            }),
          };
        });
      } else {
        setData((prev) => ({
          ...prev,
          ...updateDayTradePairWithLinkedLocal(
            prev,
            updated.buy,
            updated.sell,
            linkedAccountId,
            updated.netTx,
            updated.excessTx
          ),
        }));
      }
    });
  };

  const handleDeleteDayTradePair = (pairId: string) => {
    const useCloud = isCloudEnabled && Boolean(sessionUser);
    const userId = sessionUser?.id ?? null;

    if (!useCloud || !userId) {
      setData((prev) => ({
        ...prev,
        ...deleteDayTradePairWithLinkedLocal(prev, pairId),
      }));
      return;
    }

    runCloudWrite(async () => {
      await storageService.deleteDayTradePair(pairId, userId);
      const freshAccounts = await storageService.fetchAccounts(userId);
      setData((prev) => {
        const pairIds = new Set(
          prev.stockTrades.filter((t) => t.pairId === pairId).map((t) => t.id)
        );
        return {
          ...prev,
          accounts: freshAccounts,
          transactions: prev.transactions.filter(
            (t) => !t.stockTradeId || !pairIds.has(t.stockTradeId)
          ),
          stockTrades: prev.stockTrades.filter((t) => t.pairId !== pairId),
        };
      });
    });
  };

  const handleUpdateStockPrice = (symbol: string, price: number) => {
    setData((prev) => ({
      ...prev,
      stockPrices: { ...prev.stockPrices, [symbol]: price },
    }));

    runCloudWrite(async () => {
      await storageService.upsertStockPrice(
        symbol,
        price,
        sessionUser?.id ?? null
      );
    });
  };

  const handleToggleStockLongTerm = (symbol: string, isLongTerm: boolean) => {
    const cleanSymbol = symbol.trim().toUpperCase();
    if (!cleanSymbol) return;

    setData((prev) => {
      const currentSettings = prev.stockSettings ?? [];
      const exists = currentSettings.some(
        (s) => s.symbol.trim().toUpperCase() === cleanSymbol
      );
      const nextSettings = exists
        ? currentSettings.map((s) =>
            s.symbol.trim().toUpperCase() === cleanSymbol
              ? { symbol: cleanSymbol, isLongTerm }
              : s
          )
        : [...currentSettings, { symbol: cleanSymbol, isLongTerm }];
      return {
        ...prev,
        stockSettings: nextSettings,
      };
    });

    runCloudWrite(async () => {
      await storageService.upsertStockSetting(
        cleanSymbol,
        isLongTerm,
        sessionUser?.id ?? null
      );
    });
  };

  // --- Reflection Handler ---
  const handleSaveReflection = (reflection: DailyReflection) => {
    setData((prev) => ({
      ...prev,
      reflections: {
        ...prev.reflections,
        [reflection.date]: reflection,
      },
    }));

    runCloudWrite(async () => {
      await storageService.upsertReflection(
        reflection,
        sessionUser?.id ?? null
      );
    });
  };

  // --- Day Trade Reflection Handlers ---
  const handleSaveDayTradeReflection = (reflection: DayTradeReflection) => {
    setData((prev) => ({
      ...prev,
      dayTradeReflections: {
        ...(prev.dayTradeReflections ?? {}),
        [reflection.date]: reflection,
      },
    }));

    runCloudWrite(async () => {
      await storageService.upsertDayTradeReflection(
        reflection,
        sessionUser?.id ?? null
      );
    });
  };

  const handleDeleteDayTradeReflection = (date: string) => {
    setData((prev) => {
      const nextMap = { ...(prev.dayTradeReflections ?? {}) };
      delete nextMap[date];
      return {
        ...prev,
        dayTradeReflections: nextMap,
      };
    });

    runCloudWrite(async () => {
      await storageService.deleteDayTradeReflection(
        date,
        sessionUser?.id ?? null
      );
    });
  };

  // --- Market Holiday Handlers ---
  const handleSyncOfficialHolidays = async (
    market: HolidayMarket,
    year: number
  ) => {
    const result = await storageService.syncOfficialHolidays(
      market,
      year,
      sessionUser?.id ?? null
    );
    setData((prev) => ({
      ...prev,
      marketHolidays: result.holidays,
    }));
    return {
      updatedAt: result.updatedAt,
      count: result.count,
      cached: result.cached,
    };
  };

  const handleAddManualHoliday = async (input: {
    market: HolidayMarket;
    holidayDate: string;
    name: string;
  }) => {
    const created = await storageService.addManualHoliday(
      input,
      sessionUser?.id ?? null
    );
    setData((prev) => {
      const next = [...(prev.marketHolidays ?? []), created].sort((a, b) =>
        a.holidayDate.localeCompare(b.holidayDate)
      );
      return {
        ...prev,
        marketHolidays: next,
      };
    });
  };

  const handleDeleteMarketHoliday = async (id: string) => {
    await storageService.deleteMarketHoliday(id, sessionUser?.id ?? null);
    setData((prev) => ({
      ...prev,
      marketHolidays: (prev.marketHolidays ?? []).filter((h) => h.id !== id),
    }));
  };

  // Auth Gate when Supabase is configured and user is not logged in
  if (isCloudEnabled && !authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-app-bg text-sm text-slate-900 dark:bg-zinc-950 dark:text-zinc-400">
        正在驗證 Supabase 登入狀態...
      </div>
    );
  }

  const handleEnterLocalDemo = () => {
    setData(loadLocalData());
    setLocalDemoMode(true);
    setShowAuthModal(false);
    setLoadingCloudData(false);
    setSyncError(null);
    setSyncState('local');
  };

  if (isCloudEnabled && !sessionUser && !localDemoMode) {
    return (
      <AuthGate
        isCloudConfigured={true}
        onEnterLocalDemo={handleEnterLocalDemo}
        onAuthSuccess={() => setLocalDemoMode(false)}
      />
    );
  }

  if (showAuthModal) {
    return (
      <AuthGate
        isCloudConfigured={isCloudEnabled}
        onEnterLocalDemo={handleEnterLocalDemo}
        onAuthSuccess={() => {
          setShowAuthModal(false);
          setLocalDemoMode(false);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex bg-app-bg text-slate-900 dark:bg-zinc-950 dark:text-zinc-100">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onResetDemo={handleResetDemo}
      />

      <main className="flex-1 flex flex-col min-w-0 min-h-screen lg:min-h-0 lg:h-screen lg:overflow-hidden">
        <CloudUtilityBar
          data={data}
          syncState={syncState}
          userEmail={sessionUser?.email}
          isCloudEnabled={isCloudEnabled}
          isEmptyCloudAccount={isEmptyCloudAccount}
          onSeedCloudDemo={handleSeedCloudDemo}
          onImportJsonBackup={handleImportJsonBackup}
          onSignOut={() => {
            setLocalDemoMode(false);
            storageService.signOut();
          }}
          onOpenAuthScreen={
            !sessionUser ? () => setShowAuthModal(true) : undefined
          }
        />

        {syncError && (
          <div
            role="alert"
            className="border-b border-rose-200 bg-rose-50 px-6 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            雲端同步錯誤：{syncError}
          </div>
        )}

        {loadingCloudData ? (
          <div className="flex-1 flex items-center justify-center p-12 text-sm text-slate-900 dark:text-zinc-400">
            正在從 Supabase 雲端載入個人資料...
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            {activeTab === 'timeboxing' && (
              <TimeboxingView
                selectedDate={selectedDate}
                onChangeDate={setSelectedDate}
                timeBlocks={data.timeBlocks}
                categories={data.categories ?? []}
                copiedBlock={copiedTimeBlock}
                onCopyTimeBlock={setCopiedTimeBlock}
                onSaveTimeBlock={handleSaveTimeBlock}
                onDeleteTimeBlock={handleDeleteTimeBlock}
                onAddCategory={handleAddCategory}
                onRenameCategory={handleRenameCategory}
                onDeleteCategory={handleDeleteCategory}
                onReorderCategory={handleReorderCategory}
                onOpenAppleCalendar={() => setAppleModalOpen(true)}
              />
            )}

            {activeTab === 'finance' && (
              <FinanceView
                accounts={data.accounts}
                transactions={data.transactions}
                stockTrades={data.stockTrades}
                marketHolidays={data.marketHolidays ?? []}
                categories={data.categories ?? []}
                onSaveAccount={handleSaveAccount}
                onDeleteAccount={handleDeleteAccount}
                onAddTransaction={handleAddTransaction}
                onUpdateTransaction={handleUpdateTransaction}
                onBatchAddTransactions={handleBatchAddTransactions}
                onBatchUpdateCategory={handleBatchUpdateTransactionsCategory}
                onBatchDeleteTransactions={handleBatchDeleteTransactions}
                onDeleteTransaction={handleDeleteTransaction}
                onAddCategory={handleAddCategory}
                onRenameCategory={handleRenameCategory}
                onDeleteCategory={handleDeleteCategory}
                onReorderCategory={handleReorderCategory}
              />
            )}

            {activeTab === 'stocks' && (
              <StocksView
                trades={data.stockTrades}
                stockPrices={data.stockPrices}
                stockSettings={data.stockSettings ?? []}
                dayTradeReflections={data.dayTradeReflections ?? {}}
                accounts={data.accounts}
                transactions={data.transactions}
                marketHolidays={data.marketHolidays ?? []}
                onAddTrade={handleAddStockTrade}
                onUpdateTrade={handleUpdateStockTrade}
                onDeleteTrade={handleDeleteStockTrade}
                onAddDayTradePair={handleAddDayTradePair}
                onUpdateDayTradePair={handleUpdateDayTradePair}
                onDeleteDayTradePair={handleDeleteDayTradePair}
                onUpdatePrice={handleUpdateStockPrice}
                onToggleLongTerm={handleToggleStockLongTerm}
                onSaveDayTradeReflection={handleSaveDayTradeReflection}
                onDeleteDayTradeReflection={handleDeleteDayTradeReflection}
              />
            )}

            {activeTab === 'reflection' && (
              <ReflectionView
                selectedDate={selectedDate}
                onChangeDate={setSelectedDate}
                timeBlocks={data.timeBlocks}
                reflections={data.reflections}
                onSaveReflection={handleSaveReflection}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                marketHolidays={data.marketHolidays ?? []}
                isCloudLoggedIn={Boolean(isCloudEnabled && sessionUser)}
                onSyncHolidays={handleSyncOfficialHolidays}
                onAddManualHoliday={handleAddManualHoliday}
                onDeleteHoliday={handleDeleteMarketHoliday}
              />
            )}
          </div>
        )}
      </main>

      <AppleCalendarModal
        isOpen={appleModalOpen}
        timeBlocks={data.timeBlocks}
        userId={sessionUser?.id ?? null}
        onClose={() => setAppleModalOpen(false)}
      />
    </div>
  );
}
