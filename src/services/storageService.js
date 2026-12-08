import { createClient } from '@supabase/supabase-js';
import { slotToTime } from '../utils/timeSlots';

const STORAGE_KEY = 'lifeos_v1_data';
const THEME_KEY = 'lifeos_theme';

const SUPABASE_URL =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_SUPABASE_URL
    : '';
const SUPABASE_ANON_KEY =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_SUPABASE_ANON_KEY
    : '';

export function isSupabaseConfigured() {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      !SUPABASE_URL.includes('YOUR_PROJECT_ID') &&
      !SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY')
  );
}

export const supabase = isSupabaseConfigured()
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

/**
 * 取得台灣時區 (Asia/Taipei) 的今日 YYYY-MM-DD 字串
 */
export function getTaipeiToday() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

/**
 * 產生離線展示模式的預設資料
 * @returns {import('../types/lifeos').LifeOSData}
 */
export function createSeedData() {
  const today = getTaipeiToday();
  const currentMonth = today.slice(0, 7);
  const d01 = `${currentMonth}-01`;
  const d05 = `${currentMonth}-05`;
  const d12 = `${currentMonth}-12`;

  return {
    theme: loadTheme(),
    inboxTasks: [
      {
        id: 'inbox-1',
        title: '撰寫 Q4 產品路線圖簡報',
        category: '深度工作',
        estimatedSlots: 3,
        priority: '高',
        completed: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'inbox-2',
        title: '整理本月信用卡對帳單',
        category: '生活雜務',
        estimatedSlots: 1,
        priority: '中',
        completed: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'inbox-3',
        title: '閱讀《深度工作力》第 4 章',
        category: '學習成長',
        estimatedSlots: 2,
        priority: '中',
        completed: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'inbox-4',
        title: '重訓與核心伸展 60 分鐘',
        category: '健康運動',
        estimatedSlots: 2,
        priority: '高',
        completed: false,
        createdAt: new Date().toISOString(),
      },
    ],
    timeBlocks: [
      {
        id: 'tb-plan-1',
        date: today,
        kind: 'plan',
        title: '晨間閱讀與今日時間箱校準',
        description: '確認今日三大優先任務與會議時段',
        category: '學習成長',
        startSlot: 16,
        endSlot: 18,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tb-plan-2',
        date: today,
        kind: 'plan',
        title: '核心系統架構設計與開發',
        description: '專注 90 分鐘關閉即時通訊通知',
        category: '深度工作',
        startSlot: 18,
        endSlot: 21,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tb-plan-3',
        date: today,
        kind: 'plan',
        title: '團隊設計同步會議',
        description: '確認本週發版排程',
        category: '會議溝通',
        startSlot: 22,
        endSlot: 24,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tb-plan-4',
        date: today,
        kind: 'plan',
        title: '有氧慢跑與拉筋',
        description: '維持心率 Zone 2',
        category: '健康運動',
        startSlot: 36,
        endSlot: 38,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tb-log-1',
        date: today,
        kind: 'log',
        title: '晨間咖啡與今日任務盤點',
        description: '實際提早 30 分鐘完成規劃',
        category: '學習成長',
        startSlot: 16,
        endSlot: 17,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tb-log-2',
        date: today,
        kind: 'log',
        title: '核心系統架構設計與開發',
        description: '完成資料流切分，比預期多花 30 分鐘處理邊界條件',
        category: '深度工作',
        startSlot: 17,
        endSlot: 21,
        createdAt: new Date().toISOString(),
      },
    ],
    accounts: [
      {
        id: 'acc-cash',
        name: '隨身現金錢包',
        type: '現金',
        balance: 6180,
        currency: 'TWD',
        note: '日常零用與吃喝現金',
      },
      {
        id: 'acc-cathay',
        name: '國泰世華活存',
        type: '銀行活存',
        balance: 231985,
        currency: 'TWD',
        note: '薪轉與主要生活費帳戶',
      },
      {
        id: 'acc-richart',
        name: '台新 Richart 儲蓄',
        type: '銀行活存',
        balance: 345000,
        currency: 'TWD',
        note: '緊急預備金與投資備用',
      },
      {
        id: 'acc-card',
        name: '玉山 UBear 信用卡',
        type: '信用卡',
        balance: -10220,
        currency: 'TWD',
        note: '本期未繳帳款',
      },
    ],
    transactions: [
      {
        id: 'tx-1',
        date: d05,
        type: 'income',
        amount: 72000,
        accountId: 'acc-cathay',
        category: '薪資收入',
        note: '本月薪資入帳',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tx-2',
        date: d12,
        type: 'transfer',
        amount: 25000,
        fee: 15,
        accountId: 'acc-cathay',
        toAccountId: 'acc-richart',
        category: '帳戶互轉',
        note: '每月定期撥入儲蓄帳戶',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tx-3',
        date: today,
        type: 'expense',
        amount: 135,
        accountId: 'acc-cash',
        category: '喝',
        note: '手沖冰美式咖啡',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tx-7',
        date: today,
        type: 'expense',
        amount: 185,
        accountId: 'acc-cash',
        category: '吃',
        note: '早餐貝果與雞胸沙拉',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tx-4',
        date: today,
        type: 'expense',
        amount: 1290,
        accountId: 'acc-card',
        category: '軟體訂閱',
        note: '雲端生產力工具月費',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tx-5',
        date: d05,
        type: 'expense',
        amount: 1480,
        accountId: 'acc-card',
        category: '交通',
        note: '高鐵與捷運通勤月票',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tx-6',
        date: d12,
        type: 'expense',
        amount: 3250,
        accountId: 'acc-card',
        category: '購物',
        note: '全聯與日常用品採買',
        createdAt: new Date().toISOString(),
      },
    ],
    stockTrades: [
      {
        id: 'st-1',
        symbol: '2330',
        name: '台積電',
        date: d01,
        side: 'buy',
        shares: 200,
        price: 980,
        fee: 279,
        tax: 0,
        note: '零股定期佈局',
        createdAt: '2026-01-01T09:30:00Z',
      },
      {
        id: 'st-2',
        symbol: '0050',
        name: '元大台灣50',
        date: d05,
        side: 'buy',
        shares: 1000,
        price: 186.5,
        fee: 265,
        tax: 0,
        note: '核心指數 ETF 長期持有',
        createdAt: '2026-01-05T10:00:00Z',
      },
      {
        id: 'st-3',
        symbol: '2330',
        name: '台積電',
        date: d12,
        side: 'buy',
        shares: 100,
        price: 1020,
        fee: 145,
        tax: 0,
        note: '回檔加碼',
        createdAt: '2026-01-12T11:15:00Z',
      },
    ],
    stockPrices: {
      '2330': 1065,
      '0050': 194.2,
    },
    reflections: {
      [today]: {
        date: today,
        mood: '極佳',
        focusScore: 4,
        highlights:
          '1. 早上 08:30 就提前進入深度工作狀態\n2. 順利釐清系統模組資料流\n3. 控制住咖啡因攝取量並保持水分補充',
        timeReview:
          '上午專注時段比原計畫早啟動 30 分鐘，這讓 10:30 前的產出品質非常高；下午需注意會議結束後的過渡切換時間。',
        tomorrowMit: '完成 Q4 產品路線圖簡報初稿並寄出審閱',
        updatedAt: new Date().toISOString(),
      },
    },
  };
}

/**
 * @returns {import('../types/lifeos').ThemeMode}
 */
export function loadTheme() {
  return 'light';
}

/**
 * @param {import('../types/lifeos').ThemeMode} _theme
 */
export function saveTheme(_theme) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(THEME_KEY, 'light');
}

/**
 * @returns {import('../types/lifeos').LifeOSData}
 */
export function loadLocalData() {
  if (typeof window === 'undefined') return createSeedData();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedData();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    const seed = createSeedData();
    const migratedAccounts = Array.isArray(parsed.accounts)
      ? parsed.accounts.map((acc) => ({
          id: acc.id,
          name: acc.name,
          type: acc.type,
          balance: Number(acc.balance ?? acc.currentBalance ?? acc.initialBalance ?? 0),
          currency: acc.currency || 'TWD',
          note: acc.note ?? '',
        }))
      : seed.accounts;
    return {
      ...seed,
      ...parsed,
      accounts: migratedAccounts,
      theme: loadTheme(),
      reflections: parsed.reflections ?? seed.reflections,
      stockPrices: parsed.stockPrices ?? seed.stockPrices,
    };
  } catch {
    return createSeedData();
  }
}

export function saveLocalData(data) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    console.error('儲存 LifeOS 本地資料失敗:', err);
  }
}

function makeUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

let detectedBalanceColumn = 'balance';

function isMissingColumnError(error, colName) {
  const msg = String(error?.message || error?.details || '');
  return msg.includes(colName);
}

// ---------------------------------------------------------------------------
// Supabase Auth & CRUD Service
// ---------------------------------------------------------------------------
export const storageService = {
  isCloudEnabled: isSupabaseConfigured,

  async getSession() {
    if (!supabase) return null;
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    return data.session;
  },

  /**
   * @param {(session: any) => void} callback
   */
  onAuthStateChange(callback) {
    if (!supabase) {
      return { data: { subscription: { unsubscribe() {} } } };
    }
    return supabase.auth.onAuthStateChange((_event, session) => {
      callback(session);
    });
  },

  /**
   * @param {string} email
   * @param {string} password
   */
  async signInWithEmail(email, password) {
    if (!supabase) throw new Error('尚未設定 Supabase 環境變數');
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    return data;
  },

  /**
   * @param {string} email
   * @param {string} password
   */
  async signUpWithEmail(email, password) {
    if (!supabase) throw new Error('尚未設定 Supabase 環境變數');
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
    });
    if (error) throw error;
    return data;
  },

  async signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  },

  /**
   * 從 Supabase 雲端載入所有模組資料（若未設定環境變數則自動讀取 LocalStorage）
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').LifeOSData>}
   */
  async loadAll(userId = null) {
    if (!supabase || !userId) {
      return loadLocalData();
    }

    const [
      accountsRes,
      txRes,
      schedulesRes,
      inboxRes,
      stocksRes,
      pricesRes,
      reflectionsRes,
    ] = await Promise.all([
      supabase.from('accounts').select('*').order('created_at', { ascending: true }),
      supabase.from('transactions').select('*').order('date', { ascending: false }),
      supabase.from('schedules').select('*').order('date', { ascending: true }).order('start_slot', { ascending: true }),
      supabase.from('inbox_tasks').select('*').order('created_at', { ascending: false }),
      supabase.from('stocks').select('*').order('date', { ascending: false }),
      supabase.from('stock_prices').select('*'),
      supabase.from('reflections').select('*').order('date', { ascending: false }),
    ]);

    const firstError =
      accountsRes.error ||
      txRes.error ||
      schedulesRes.error ||
      inboxRes.error ||
      stocksRes.error ||
      pricesRes.error ||
      reflectionsRes.error;
    if (firstError) throw firstError;

    const stockPrices = {};
    for (const row of pricesRes.data ?? []) {
      stockPrices[row.symbol] = Number(row.current_price);
    }

    const reflections = {};
    for (const row of reflectionsRes.data ?? []) {
      reflections[row.date] = {
        date: row.date,
        mood: row.mood,
        focusScore: Number(row.focus_score),
        highlights: row.highlights ?? '',
        timeReview: row.time_review ?? '',
        tomorrowMit: row.tomorrow_mit ?? '',
        updatedAt: row.updated_at,
      };
    }

    const rawAccounts = accountsRes.data ?? [];
    if (rawAccounts.length > 0) {
      if ('balance' in rawAccounts[0]) {
        detectedBalanceColumn = 'balance';
      } else if ('current_balance' in rawAccounts[0]) {
        detectedBalanceColumn = 'current_balance';
      }
    }

    return {
      theme: loadTheme(),
      accounts: rawAccounts.map((row) => ({
        id: row.id,
        name: row.name,
        type: row.type,
        balance: Number(row.balance ?? row.current_balance ?? 0),
        currency: row.currency || 'TWD',
        note: row.note ?? '',
      })),
      transactions: (txRes.data ?? []).map((row) => ({
        id: row.id,
        date: row.date,
        type: row.type,
        amount: Number(row.amount),
        fee: Number(row.fee ?? 0),
        accountId: row.account_id,
        toAccountId: row.to_account_id ?? undefined,
        category: row.category,
        note: row.note ?? '',
        createdAt: row.created_at,
      })),
      timeBlocks: (schedulesRes.data ?? []).map((row) => ({
        id: row.id,
        date: row.date,
        kind: row.status,
        title: row.title,
        description: row.description ?? '',
        category: row.category || '深度工作',
        startSlot: Number(row.start_slot),
        endSlot: Number(row.end_slot),
        sourceInboxId: row.source_inbox_id ?? undefined,
        createdAt: row.created_at,
      })),
      inboxTasks: (inboxRes.data ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        category: row.category || '深度工作',
        estimatedSlots: Number(row.estimated_slots),
        priority: row.priority || '中',
        scheduledDate: row.scheduled_date ?? undefined,
        completed: Boolean(row.completed),
        createdAt: row.created_at,
      })),
      stockTrades: (stocksRes.data ?? []).map((row) => ({
        id: row.id,
        symbol: row.symbol,
        name: row.name,
        date: row.date,
        side: row.side,
        shares: Number(row.shares),
        price: Number(row.price),
        fee: Number(row.fee ?? 0),
        tax: Number(row.tax ?? 0),
        note: row.note ?? '',
        createdAt: row.created_at,
      })),
      stockPrices,
      reflections,
    };
  },

  // --- Schedules (30-min Timeboxing) ---
  /**
   * @param {any} block
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').TimeBlock>}
   */
  async upsertSchedule(block, userId = null) {
    const id = block.id || makeUuid();
    if (!supabase || !userId) {
      return { ...block, id, createdAt: block.createdAt || new Date().toISOString() };
    }
    const row = {
      id,
      user_id: userId,
      date: block.date,
      title: block.title,
      description: block.description || '',
      category: block.category,
      start_slot: block.startSlot,
      end_slot: block.endSlot,
      start_time: slotToTime(block.startSlot),
      end_time: slotToTime(block.endSlot),
      status: block.kind,
      source_inbox_id: block.sourceInboxId || null,
    };
    const { data, error } = await supabase
      .from('schedules')
      .upsert(row)
      .select()
      .single();
    if (error) throw error;
    return {
      id: data.id,
      date: data.date,
      kind: data.status,
      title: data.title,
      description: data.description ?? '',
      category: data.category,
      startSlot: Number(data.start_slot),
      endSlot: Number(data.end_slot),
      sourceInboxId: data.source_inbox_id ?? undefined,
      createdAt: data.created_at,
    };
  },

  /**
   * @param {string} id
   * @param {string | null} [userId]
   */
  async deleteSchedule(id, userId = null) {
    if (!supabase || !userId) return;
    const { error } = await supabase.from('schedules').delete().eq('id', id);
    if (error) throw error;
  },

  // --- Inbox Tasks ---
  /**
   * @param {any} task
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').InboxTask>}
   */
  async createInboxTask(task, userId = null) {
    const id = makeUuid();
    if (!supabase || !userId) {
      return {
        ...task,
        id,
        completed: false,
        createdAt: new Date().toISOString(),
      };
    }
    const { data, error } = await supabase
      .from('inbox_tasks')
      .insert({
        id,
        user_id: userId,
        title: task.title,
        category: task.category,
        estimated_slots: task.estimatedSlots,
        priority: task.priority,
        completed: false,
      })
      .select()
      .single();
    if (error) throw error;
    return {
      id: data.id,
      title: data.title,
      category: data.category,
      estimatedSlots: Number(data.estimated_slots),
      priority: data.priority,
      completed: Boolean(data.completed),
      createdAt: data.created_at,
    };
  },

  /**
   * @param {string} id
   * @param {any} patch
   * @param {string | null} [userId]
   */
  async updateInboxTask(id, patch, userId = null) {
    if (!supabase || !userId) return;
    const updateObj = {};
    if (patch.completed !== undefined) updateObj.completed = patch.completed;
    if (patch.scheduledDate !== undefined) updateObj.scheduled_date = patch.scheduledDate;
    const { error } = await supabase.from('inbox_tasks').update(updateObj).eq('id', id);
    if (error) throw error;
  },

  /**
   * @param {string} id
   * @param {string | null} [userId]
   */
  async deleteInboxTask(id, userId = null) {
    if (!supabase || !userId) return;
    const { error } = await supabase.from('inbox_tasks').delete().eq('id', id);
    if (error) throw error;
  },

  // --- Accounts ---
  /**
   * @param {any} account
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').Account>}
   */
  async upsertAccount(account, userId = null) {
    const id = account.id || makeUuid();
    const numericBalance = Number(account.balance ?? 0);
    if (!supabase || !userId) {
      return {
        id,
        name: account.name,
        type: account.type,
        balance: numericBalance,
        currency: account.currency || 'TWD',
        note: account.note ?? '',
      };
    }

    const baseRow = {
      id,
      user_id: userId,
      name: account.name,
      type: account.type,
      currency: account.currency || 'TWD',
      note: account.note || '',
    };

    const primaryCol = detectedBalanceColumn;
    const fallbackCol = primaryCol === 'balance' ? 'current_balance' : 'balance';

    let { data, error } = await supabase
      .from('accounts')
      .upsert({
        ...baseRow,
        [primaryCol]: numericBalance,
      })
      .select()
      .single();

    if (error && isMissingColumnError(error, primaryCol)) {
      const retry = await supabase
        .from('accounts')
        .upsert({
          ...baseRow,
          [fallbackCol]: numericBalance,
        })
        .select()
        .single();
      if (!retry.error) {
        detectedBalanceColumn = fallbackCol;
      }
      data = retry.data;
      error = retry.error;
    }

    if (error) throw error;
    return {
      id: data.id,
      name: data.name,
      type: data.type,
      balance: Number(data.balance ?? data.current_balance ?? numericBalance),
      currency: data.currency || 'TWD',
      note: data.note ?? '',
    };
  },

  /**
   * @param {import('../types/lifeos').Account[]} accounts
   * @param {string | null} [userId]
   */
  async syncAccountBalances(accounts, userId = null) {
    if (!supabase || !userId || accounts.length === 0) return;

    const primaryCol = detectedBalanceColumn;
    const fallbackCol = primaryCol === 'balance' ? 'current_balance' : 'balance';

    const runUpdates = (colName) =>
      Promise.all(
        accounts.map((acc) =>
          supabase
            .from('accounts')
            .update({ [colName]: acc.balance })
            .eq('id', acc.id)
        )
      );

    const results = await runUpdates(primaryCol);
    const missingCol = results.find(
      (res) => res.error && isMissingColumnError(res.error, primaryCol)
    );
    if (missingCol) {
      const retryResults = await runUpdates(fallbackCol);
      const retryErr = retryResults.find((res) => res.error)?.error;
      if (retryErr) throw retryErr;
      detectedBalanceColumn = fallbackCol;
      return;
    }

    const firstErr = results.find((res) => res.error)?.error;
    if (firstErr) throw firstErr;
  },

  /**
   * @param {string} id
   * @param {string | null} [userId]
   */
  async deleteAccount(id, userId = null) {
    if (!supabase || !userId) return;
    const { error } = await supabase.from('accounts').delete().eq('id', id);
    if (error) throw error;
  },

  // --- Transactions ---
  /**
   * @param {any} tx
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').Transaction>}
   */
  async createTransaction(tx, userId = null) {
    const id = makeUuid();
    if (!supabase || !userId) {
      return { ...tx, id, createdAt: new Date().toISOString() };
    }
    const { data, error } = await supabase
      .from('transactions')
      .insert({
        id,
        user_id: userId,
        type: tx.type,
        amount: tx.amount,
        fee: tx.fee ?? 0,
        account_id: tx.accountId,
        to_account_id: tx.toAccountId || null,
        category: tx.category,
        date: tx.date,
        note: tx.note || '',
      })
      .select()
      .single();
    if (error) throw error;
    return {
      id: data.id,
      date: data.date,
      type: data.type,
      amount: Number(data.amount),
      fee: Number(data.fee ?? 0),
      accountId: data.account_id,
      toAccountId: data.to_account_id ?? undefined,
      category: data.category,
      note: data.note ?? '',
      createdAt: data.created_at,
    };
  },

  /**
   * 批次寫入匯入的交易紀錄（供試算表匯入精靈使用）
   * @param {any[]} txList
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').Transaction[]>}
   */
  async createTransactionsBatch(txList, userId = null) {
    if (!txList.length) return [];
    const nowIso = new Date().toISOString();
    if (!supabase || !userId) {
      return txList.map((tx) => ({
        ...tx,
        id: makeUuid(),
        createdAt: nowIso,
      }));
    }

    const rows = txList.map((tx) => ({
      id: makeUuid(),
      user_id: userId,
      type: tx.type,
      amount: tx.amount,
      fee: tx.fee ?? 0,
      account_id: tx.accountId,
      to_account_id: tx.toAccountId || null,
      category: tx.category,
      date: tx.date,
      note: tx.note || '',
    }));

    const { data, error } = await supabase
      .from('transactions')
      .insert(rows)
      .select();
    if (error) throw error;

    return (data ?? []).map((row) => ({
      id: row.id,
      date: row.date,
      type: row.type,
      amount: Number(row.amount),
      fee: Number(row.fee ?? 0),
      accountId: row.account_id,
      toAccountId: row.to_account_id ?? undefined,
      category: row.category,
      note: row.note ?? '',
      createdAt: row.created_at,
    }));
  },

  /**
   * @param {string} id
   * @param {string | null} [userId]
   */
  async deleteTransaction(id, userId = null) {
    if (!supabase || !userId) return;
    const { error } = await supabase.from('transactions').delete().eq('id', id);
    if (error) throw error;
  },

  /**
   * 批次更新多筆交易的分類（不影響帳戶餘額）
   * @param {string[]} ids
   * @param {string} newCategory
   * @param {string | null} [userId]
   */
  async updateTransactionsCategory(ids, newCategory, userId = null) {
    if (!supabase || !userId || !ids.length) return;
    const { error } = await supabase
      .from('transactions')
      .update({ category: newCategory })
      .in('id', ids);
    if (error) throw error;
  },

  /**
   * 批次刪除多筆交易紀錄
   * @param {string[]} ids
   * @param {string | null} [userId]
   */
  async deleteTransactionsBatch(ids, userId = null) {
    if (!supabase || !userId || !ids.length) return;
    const { error } = await supabase
      .from('transactions')
      .delete()
      .in('id', ids);
    if (error) throw error;
  },

  // --- Stocks ---
  /**
   * @param {any} trade
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').StockTrade>}
   */
  async createStockTrade(trade, userId = null) {
    const id = makeUuid();
    if (!supabase || !userId) {
      return { ...trade, id, createdAt: new Date().toISOString() };
    }
    const { data, error } = await supabase
      .from('stocks')
      .insert({
        id,
        user_id: userId,
        symbol: trade.symbol,
        name: trade.name,
        side: trade.side,
        date: trade.date,
        shares: trade.shares,
        price: trade.price,
        fee: trade.fee ?? 0,
        tax: trade.tax ?? 0,
        note: trade.note || '',
      })
      .select()
      .single();
    if (error) throw error;
    return {
      id: data.id,
      symbol: data.symbol,
      name: data.name,
      date: data.date,
      side: data.side,
      shares: Number(data.shares),
      price: Number(data.price),
      fee: Number(data.fee ?? 0),
      tax: Number(data.tax ?? 0),
      note: data.note ?? '',
      createdAt: data.created_at,
    };
  },

  /**
   * @param {string} id
   * @param {string | null} [userId]
   */
  async deleteStockTrade(id, userId = null) {
    if (!supabase || !userId) return;
    const { error } = await supabase.from('stocks').delete().eq('id', id);
    if (error) throw error;
  },

  /**
   * @param {string} symbol
   * @param {number} currentPrice
   * @param {string | null} [userId]
   */
  async upsertStockPrice(symbol, currentPrice, userId = null) {
    if (!supabase || !userId) return;
    const { error } = await supabase.from('stock_prices').upsert({
      user_id: userId,
      symbol,
      current_price: currentPrice,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  },

  // --- Reflections ---
  /**
   * @param {import('../types/lifeos').DailyReflection} reflection
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').DailyReflection>}
   */
  async upsertReflection(reflection, userId = null) {
    if (!supabase || !userId) return reflection;
    const { data, error } = await supabase
      .from('reflections')
      .upsert({
        user_id: userId,
        date: reflection.date,
        mood: reflection.mood,
        focus_score: reflection.focusScore,
        highlights: reflection.highlights,
        time_review: reflection.timeReview,
        tomorrow_mit: reflection.tomorrowMit,
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();
    if (error) throw error;
    return {
      date: data.date,
      mood: data.mood,
      focusScore: Number(data.focus_score),
      highlights: data.highlights ?? '',
      timeReview: data.time_review ?? '',
      tomorrowMit: data.tomorrow_mit ?? '',
      updatedAt: data.updated_at,
    };
  },

  /**
   * 首次登入 Supabase 雲端帳號時，可選一鍵匯入初始範例資料
   * @param {string} userId
   * @returns {Promise<import('../types/lifeos').LifeOSData>}
   */
  async seedCloudDemo(userId) {
    if (!supabase || !userId) return loadLocalData();
    const seed = createSeedData();
    const accIdMap = new Map();

    for (const acc of seed.accounts) {
      const saved = await this.upsertAccount(
        { ...acc, id: undefined },
        userId
      );
      accIdMap.set(acc.id, saved.id);
    }

    for (const tx of seed.transactions) {
      await this.createTransaction(
        {
          ...tx,
          accountId: accIdMap.get(tx.accountId) || tx.accountId,
          toAccountId: tx.toAccountId
            ? accIdMap.get(tx.toAccountId) || tx.toAccountId
            : undefined,
        },
        userId
      );
    }

    for (const task of seed.inboxTasks) {
      await this.createInboxTask(task, userId);
    }

    for (const blk of seed.timeBlocks) {
      await this.upsertSchedule({ ...blk, id: undefined }, userId);
    }

    for (const st of seed.stockTrades) {
      await this.createStockTrade(st, userId);
    }

    for (const [sym, price] of Object.entries(seed.stockPrices)) {
      await this.upsertStockPrice(sym, price, userId);
    }

    for (const ref of Object.values(seed.reflections)) {
      await this.upsertReflection(ref, userId);
    }

    return this.loadAll(userId);
  },

  resetLocalDemo() {
    const seed = createSeedData();
    saveLocalData(seed);
    return seed;
  },
};
