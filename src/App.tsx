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
  DailyReflection,
  InboxTask,
  LifeOSData,
  ModuleTab,
  StockTrade,
  TimeBlock,
  TimeBlockCategory,
  TimeBlockKind,
  Transaction,
} from './types/lifeos';
import {
  applyTransactionsBatchToAccounts,
  applyTransactionToAccounts,
  createBalanceAdjustmentPayload,
  createInitialBalancePayload,
  createLinkedStockTransactionPayload,
} from './utils/financeMath';
import type { ParsedJsonBackup } from './utils/exportBackup';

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
        setSyncError(err instanceof Error ? err.message : '雲端同步失敗');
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
            setSyncError(err instanceof Error ? err.message : '讀取雲端資料失敗');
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
      setSyncError(err instanceof Error ? err.message : '雲端同步發生錯誤');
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
      setSyncError(err instanceof Error ? err.message : '匯入範例資料失敗');
    }
  };

  const handleImportJsonBackup = async (backup: ParsedJsonBackup) => {
    const useCloud = isCloudEnabled && Boolean(sessionUser);
    setSyncState(useCloud ? 'syncing' : 'local');
    setSyncError(null);
    try {
      const imported = await storageService.importJsonBackup(
        sessionUser?.id ?? null,
        backup
      );
      setData({ ...imported, theme: loadTheme() });
      setSyncState(useCloud ? 'synced' : 'local');
    } catch (err) {
      setSyncState('error');
      const msg = err instanceof Error ? err.message : '匯入備份失敗';
      setSyncError(msg);
      throw err;
    }
  };

  // --- Timeboxing Handlers ---
  const handleAddInboxTask = (
    task: Omit<InboxTask, 'id' | 'createdAt' | 'completed'>
  ) => {
    runCloudWrite(async () => {
      const saved = await storageService.createInboxTask(
        task,
        sessionUser?.id ?? null
      );
      setData((prev) => ({
        ...prev,
        inboxTasks: [saved, ...prev.inboxTasks],
      }));
    });
  };

  const handleToggleInboxTask = (id: string) => {
    const target = data.inboxTasks.find((t) => t.id === id);
    if (!target) return;
    const nextCompleted = !target.completed;

    setData((prev) => ({
      ...prev,
      inboxTasks: prev.inboxTasks.map((t) =>
        t.id === id ? { ...t, completed: nextCompleted } : t
      ),
    }));

    runCloudWrite(async () => {
      await storageService.updateInboxTask(
        id,
        { completed: nextCompleted },
        sessionUser?.id ?? null
      );
    });
  };

  const handleDeleteInboxTask = (id: string) => {
    setData((prev) => ({
      ...prev,
      inboxTasks: prev.inboxTasks.filter((t) => t.id !== id),
    }));

    runCloudWrite(async () => {
      await storageService.deleteInboxTask(id, sessionUser?.id ?? null);
    });
  };

  const handleSaveTimeBlock = (payload: {
    id?: string;
    date: string;
    kind: TimeBlockKind;
    title: string;
    description: string;
    category: TimeBlockCategory;
    startSlot: number;
    endSlot: number;
    sourceInboxId?: string;
  }) => {
    runCloudWrite(async () => {
      const saved: TimeBlock = await storageService.upsertSchedule(
        payload,
        sessionUser?.id ?? null
      );
      setData((prev) => {
        const exists = prev.timeBlocks.some((b) => b.id === saved.id);
        const nextBlocks = exists
          ? prev.timeBlocks.map((b) => (b.id === saved.id ? saved : b))
          : [...prev.timeBlocks, saved];

        const nextInbox = payload.sourceInboxId
          ? prev.inboxTasks.map((t) =>
              t.id === payload.sourceInboxId
                ? { ...t, scheduledDate: payload.date }
                : t
            )
          : prev.inboxTasks;

        return {
          ...prev,
          timeBlocks: nextBlocks,
          inboxTasks: nextInbox,
        };
      });

      if (payload.sourceInboxId && sessionUser) {
        await storageService.updateInboxTask(
          payload.sourceInboxId,
          { scheduledDate: payload.date },
          sessionUser.id
        );
      }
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

  const handleDeleteAccount = (id: string) => {
    setData((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== id),
    }));

    runCloudWrite(async () => {
      await storageService.deleteAccount(id, sessionUser?.id ?? null);
    });
  };

  const handleAddTransaction = (
    tx: Omit<Transaction, 'id' | 'createdAt'>
  ) => {
    runCloudWrite(async () => {
      const useCloud = isCloudEnabled && Boolean(sessionUser);
      const userId = sessionUser?.id ?? null;
      const saved = await storageService.createTransaction(tx, userId);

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
      const msg = err instanceof Error ? err.message : '批次匯入雲端同步發生錯誤';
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

    if (!useCloud || !userId) {
      const oldTx = data.transactions.find((t) => t.id === id);
      const updatedLocal: Transaction = {
        ...tx,
        id,
        fee: tx.type === 'transfer' ? tx.fee ?? 0 : 0,
        toAccountId: tx.type === 'transfer' ? tx.toAccountId : undefined,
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
      const updated = await storageService.updateTransaction(id, tx, userId);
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

  // --- Stock Handlers ---
  const handleAddStockTrade = (
    trade: Omit<StockTrade, 'id' | 'createdAt'>,
    linkedAccountId?: string
  ) => {
    runCloudWrite(async () => {
      const useCloud = isCloudEnabled && Boolean(sessionUser);
      const userId = sessionUser?.id ?? null;
      const saved = await storageService.createStockTrade(trade, userId);

      const linkedPayload = linkedAccountId
        ? createLinkedStockTransactionPayload(saved, linkedAccountId)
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
        setData((prev) => ({
          ...prev,
          accounts: savedLinkedTx
            ? applyTransactionToAccounts(prev.accounts, savedLinkedTx, 1)
            : prev.accounts,
          transactions: savedLinkedTx
            ? [savedLinkedTx, ...prev.transactions]
            : prev.transactions,
          stockTrades: [saved, ...prev.stockTrades],
          stockPrices: {
            ...prev.stockPrices,
            [saved.symbol]:
              saved.side === 'dividend'
                ? prev.stockPrices[saved.symbol]
                : prev.stockPrices[saved.symbol] ?? saved.price,
          },
        }));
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
      const updated = await storageService.updateStockTrade(
        id,
        { ...trade, createdAt: existing?.createdAt },
        userId
      );

      const linkedPayload = linkedAccountId
        ? createLinkedStockTransactionPayload(updated, linkedAccountId)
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
          stockTrades: prev.stockTrades.map((t) => (t.id === id ? updated : t)),
        }));
      } else {
        setData((prev) => ({
          ...prev,
          accounts: savedLinkedTx
            ? applyTransactionToAccounts(prev.accounts, savedLinkedTx, 1)
            : prev.accounts,
          transactions: savedLinkedTx
            ? [savedLinkedTx, ...prev.transactions]
            : prev.transactions,
          stockTrades: prev.stockTrades.map((t) => (t.id === id ? updated : t)),
        }));
      }
    });
  };

  const handleDeleteStockTrade = (id: string) => {
    setData((prev) => ({
      ...prev,
      stockTrades: prev.stockTrades.filter((t) => t.id !== id),
    }));

    runCloudWrite(async () => {
      await storageService.deleteStockTrade(id, sessionUser?.id ?? null);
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

  // Auth Gate when Supabase is configured and user is not logged in
  if (isCloudEnabled && !authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-zinc-950 dark:text-zinc-400">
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
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex bg-slate-50 text-slate-900 dark:bg-zinc-950 dark:text-zinc-100">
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
          <div className="flex-1 flex items-center justify-center p-12 text-sm text-slate-500 dark:text-zinc-400">
            正在從 Supabase 雲端載入個人資料...
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            {activeTab === 'timeboxing' && (
              <TimeboxingView
                selectedDate={selectedDate}
                onChangeDate={setSelectedDate}
                inboxTasks={data.inboxTasks}
                timeBlocks={data.timeBlocks}
                onAddInboxTask={handleAddInboxTask}
                onToggleInboxTask={handleToggleInboxTask}
                onDeleteInboxTask={handleDeleteInboxTask}
                onSaveTimeBlock={handleSaveTimeBlock}
                onDeleteTimeBlock={handleDeleteTimeBlock}
                onOpenAppleCalendar={() => setAppleModalOpen(true)}
              />
            )}

            {activeTab === 'finance' && (
              <FinanceView
                accounts={data.accounts}
                transactions={data.transactions}
                onSaveAccount={handleSaveAccount}
                onDeleteAccount={handleDeleteAccount}
                onAddTransaction={handleAddTransaction}
                onUpdateTransaction={handleUpdateTransaction}
                onBatchAddTransactions={handleBatchAddTransactions}
                onBatchUpdateCategory={handleBatchUpdateTransactionsCategory}
                onBatchDeleteTransactions={handleBatchDeleteTransactions}
                onDeleteTransaction={handleDeleteTransaction}
              />
            )}

            {activeTab === 'stocks' && (
              <StocksView
                trades={data.stockTrades}
                stockPrices={data.stockPrices}
                accounts={data.accounts}
                onAddTrade={handleAddStockTrade}
                onUpdateTrade={handleUpdateStockTrade}
                onDeleteTrade={handleDeleteStockTrade}
                onUpdatePrice={handleUpdateStockPrice}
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
