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
  createSeedData,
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
} from './utils/financeMath';

export default function App() {
  const isCloudEnabled = isSupabaseConfigured();

  const [sessionUser, setSessionUser] = useState<{
    id: string;
    email?: string;
  } | null>(null);
  const [authChecked, setAuthChecked] = useState(!isCloudEnabled);
  const [showAuthModal, setShowAuthModal] = useState(false);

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
      const existingAcc = account.id
        ? data.accounts.find((a) => a.id === account.id)
        : undefined;
      const adjustmentPayload = existingAcc
        ? createBalanceAdjustmentPayload(
            existingAcc.id,
            existingAcc.balance,
            account.balance,
            getTaipeiToday()
          )
        : null;

      const saved = await storageService.upsertAccount(
        account,
        sessionUser?.id ?? null
      );

      const savedAdjustment = adjustmentPayload
        ? await storageService.createTransaction(
            adjustmentPayload,
            sessionUser?.id ?? null
          )
        : null;

      setData((prev) => ({
        ...prev,
        accounts: prev.accounts.some((a) => a.id === saved.id)
          ? prev.accounts.map((a) => (a.id === saved.id ? saved : a))
          : [...prev.accounts, saved],
        transactions: savedAdjustment
          ? [savedAdjustment, ...prev.transactions]
          : prev.transactions,
      }));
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
      const saved = await storageService.createTransaction(
        tx,
        sessionUser?.id ?? null
      );
      const nextAccounts = applyTransactionToAccounts(data.accounts, saved, 1);

      setData((prev) => ({
        ...prev,
        accounts: applyTransactionToAccounts(prev.accounts, saved, 1),
        transactions: [saved, ...prev.transactions],
      }));

      if (sessionUser) {
        await storageService.syncAccountBalances(
          nextAccounts,
          sessionUser.id
        );
      }
    });
  };

  const handleBatchAddTransactions = async (
    txList: Array<Omit<Transaction, 'id' | 'createdAt'>>
  ) => {
    const useCloud = isCloudEnabled && Boolean(sessionUser);
    setSyncState(useCloud ? 'syncing' : 'local');
    setSyncError(null);
    try {
      const savedRows = await storageService.createTransactionsBatch(
        txList,
        sessionUser?.id ?? null
      );
      const nextAccounts = applyTransactionsBatchToAccounts(
        data.accounts,
        savedRows,
        1
      );

      setData((prev) => ({
        ...prev,
        accounts: applyTransactionsBatchToAccounts(prev.accounts, savedRows, 1),
        transactions: [...savedRows, ...prev.transactions],
      }));

      if (sessionUser) {
        await storageService.syncAccountBalances(
          nextAccounts,
          sessionUser.id
        );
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
    const targetTx = data.transactions.find((t) => t.id === id);
    const nextTransactions = data.transactions.filter((t) => t.id !== id);
    const nextAccounts = targetTx
      ? applyTransactionToAccounts(data.accounts, targetTx, -1)
      : data.accounts;

    setData((prev) => ({
      ...prev,
      accounts: targetTx
        ? applyTransactionToAccounts(prev.accounts, targetTx, -1)
        : prev.accounts,
      transactions: nextTransactions,
    }));

    runCloudWrite(async () => {
      await storageService.deleteTransaction(id, sessionUser?.id ?? null);
      if (sessionUser && targetTx) {
        await storageService.syncAccountBalances(
          nextAccounts,
          sessionUser.id
        );
      }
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
    const targetTxs = data.transactions.filter((t) => idSet.has(t.id));
    const nextTransactions = data.transactions.filter((t) => !idSet.has(t.id));
    const nextAccounts =
      targetTxs.length > 0
        ? applyTransactionsBatchToAccounts(data.accounts, targetTxs, -1)
        : data.accounts;

    setData((prev) => ({
      ...prev,
      accounts:
        targetTxs.length > 0
          ? applyTransactionsBatchToAccounts(prev.accounts, targetTxs, -1)
          : prev.accounts,
      transactions: prev.transactions.filter((t) => !idSet.has(t.id)),
    }));

    runCloudWrite(async () => {
      await storageService.deleteTransactionsBatch(
        ids,
        sessionUser?.id ?? null
      );
      if (sessionUser && targetTxs.length > 0) {
        await storageService.syncAccountBalances(
          nextAccounts,
          sessionUser.id
        );
      }
    });
  };

  // --- Stock Handlers ---
  const handleAddStockTrade = (
    trade: Omit<StockTrade, 'id' | 'createdAt'>
  ) => {
    runCloudWrite(async () => {
      const saved = await storageService.createStockTrade(
        trade,
        sessionUser?.id ?? null
      );
      setData((prev) => ({
        ...prev,
        stockTrades: [saved, ...prev.stockTrades],
        stockPrices: {
          ...prev.stockPrices,
          [saved.symbol]: prev.stockPrices[saved.symbol] ?? saved.price,
        },
      }));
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

  if (isCloudEnabled && !sessionUser) {
    return (
      <AuthGate
        isCloudConfigured={true}
        onEnterLocalDemo={() => {
          setData(createSeedData());
        }}
        onAuthSuccess={() => {}}
      />
    );
  }

  if (showAuthModal) {
    return (
      <AuthGate
        isCloudConfigured={isCloudEnabled}
        onEnterLocalDemo={() => setShowAuthModal(false)}
        onAuthSuccess={() => setShowAuthModal(false)}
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
          syncState={syncState}
          userEmail={sessionUser?.email}
          isCloudEnabled={isCloudEnabled}
          isEmptyCloudAccount={isEmptyCloudAccount}
          onSeedCloudDemo={handleSeedCloudDemo}
          onSignOut={() => storageService.signOut()}
          onOpenAuthScreen={
            !isCloudEnabled ? () => setShowAuthModal(true) : undefined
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
                onAddTrade={handleAddStockTrade}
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
