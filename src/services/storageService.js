import { createClient } from '@supabase/supabase-js';
import {
  createDefaultCategories,
  createDefaultTimeBlockCategories,
  createInitialBalancePayload,
  ensureDefaultCategories,
  ensureDefaultTimeBlockCategories,
  getFallbackCategoryName,
} from '../utils/financeMath';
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
    categories: createDefaultCategories(makeUuid),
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
    stockSettings: [],
    marketHolidays: [],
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
    dayTradeReflections: {},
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
          type: acc.type === '電子支付' ? '電子票證' : acc.type,
          balance: Number(acc.balance ?? acc.currentBalance ?? acc.initialBalance ?? 0),
          ...(acc.type === '信用卡' &&
          acc.creditLimit != null &&
          acc.creditLimit !== '' &&
          Number.isFinite(Number(acc.creditLimit))
            ? { creditLimit: Number(acc.creditLimit) }
            : {}),
          currency: acc.currency || 'TWD',
          note: acc.note ?? '',
        }))
      : seed.accounts;
    const migratedStockSettings = Array.isArray(parsed.stockSettings)
      ? parsed.stockSettings
          .filter((item) => item && typeof item === 'object' && item.symbol)
          .map((item) => ({
            symbol: String(item.symbol).trim().toUpperCase(),
            isLongTerm: Boolean(item.isLongTerm),
          }))
      : [];
    const migratedDayTradeReflections = migrateDayTradeReflectionsMap(parsed.dayTradeReflections);
    const { inboxTasks: _ignoredInbox, ...cleanParsed } = parsed;
    const cleanTimeBlocks = Array.isArray(cleanParsed.timeBlocks)
      ? cleanParsed.timeBlocks.map(({ sourceInboxId: _ignoredSource, ...blk }) => blk)
      : seed.timeBlocks;
    const migratedMarketHolidays = Array.isArray(cleanParsed.marketHolidays)
      ? cleanParsed.marketHolidays
          .filter((item) => item && typeof item === 'object' && item.holidayDate)
          .map((item) => ({
            id: String(item.id || makeUuid()),
            market:
              item.market === 'US' || item.market === 'JP' ? item.market : 'TW',
            holidayDate: String(item.holidayDate).slice(0, 10),
            name: String(item.name ?? ''),
            source: item.source === 'auto' ? 'auto' : 'manual',
            createdAt: String(item.createdAt || new Date().toISOString()),
          }))
      : [];
    return {
      ...seed,
      ...cleanParsed,
      timeBlocks: cleanTimeBlocks,
      accounts: migratedAccounts,
      categories: ensureDefaultTimeBlockCategories(cleanParsed.categories, makeUuid),
      theme: loadTheme(),
      reflections: cleanParsed.reflections ?? seed.reflections,
      dayTradeReflections: migratedDayTradeReflections,
      stockPrices: cleanParsed.stockPrices ?? seed.stockPrices,
      stockSettings: migratedStockSettings,
      marketHolidays: migratedMarketHolidays,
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
    console.error('儲存 True North 本地資料失敗:', err);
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

function mapTransactionRow(row) {
  const toAmountRaw = row.to_amount;
  const fxRateRaw = row.fx_rate;
  return {
    id: row.id,
    date: row.date,
    type: row.type,
    amount: Number(row.amount),
    ...(row.type === 'transfer' && toAmountRaw != null && Number.isFinite(Number(toAmountRaw))
      ? { toAmount: Number(toAmountRaw) }
      : {}),
    ...(fxRateRaw != null && Number.isFinite(Number(fxRateRaw))
      ? { fxRate: Number(fxRateRaw) }
      : {}),
    fee: Number(row.fee ?? 0),
    accountId: row.account_id ?? null,
    accountName: row.account_name || undefined,
    toAccountId:
      row.type === 'transfer'
        ? row.to_account_id ?? null
        : row.to_account_id ?? undefined,
    toAccountName: row.to_account_name || undefined,
    stockTradeId: row.stock_trade_id ?? undefined,
    category: row.category,
    note: row.note ?? '',
    ...(typeof row.counts_as_cashflow === 'boolean'
      ? { countsAsCashflow: row.counts_as_cashflow }
      : {}),
    createdAt: row.created_at,
  };
}

function mapStockRow(row) {
  const rawMarket = String(row.market ?? 'TW').trim().toUpperCase();
  const market =
    rawMarket === 'US' || rawMarket === 'JP' || rawMarket === 'OTHER'
      ? rawMarket
      : 'TW';
  const rawCurrency = String(row.currency ?? 'TWD').trim().toUpperCase() || 'TWD';
  const rawFxRate = Number(row.fx_rate);
  const fxRate = Number.isFinite(rawFxRate) && rawFxRate > 0 ? rawFxRate : 1;
  const rawSession = String(row.session ?? 'regular').trim().toLowerCase();
  const session = rawSession === 'night' ? 'night' : 'regular';
  const rawTime =
    typeof row.trade_time === 'string' && row.trade_time.trim()
      ? row.trade_time.trim().slice(0, 5)
      : undefined;

  const rawSettleOverride =
    typeof row.settle_date_override === 'string' && row.settle_date_override.trim()
      ? row.settle_date_override.trim().slice(0, 10)
      : null;
  const rawSettleSource =
    row.settle_date_source === 'manual' ? 'manual' : 'auto';

  return {
    id: row.id,
    symbol: row.symbol,
    name: row.name,
    date: row.date,
    side: row.side,
    shares: Number(row.shares),
    price: Number(row.price),
    fee: Number(row.fee ?? 0),
    tax: Number(row.tax ?? 0),
    settleDays: Number(row.settle_days) === 1 ? 1 : 2,
    market,
    currency: rawCurrency,
    fxRate,
    ...(rawTime ? { tradeTime: rawTime } : {}),
    session,
    ...(row.pair_id ? { pairId: row.pair_id } : {}),
    ...(rawSettleOverride ? { settleDateOverride: rawSettleOverride } : {}),
    settleDateSource: rawSettleOverride && row.settle_date_source === 'manual' ? 'manual' : rawSettleSource,
    note: row.note ?? '',
    createdAt: row.created_at,
  };
}

function mapHolidayRow(row) {
  const rawMarket = String(row.market ?? 'TW').trim().toUpperCase();
  const market = rawMarket === 'US' || rawMarket === 'JP' ? rawMarket : 'TW';
  return {
    id: row.id,
    market,
    holidayDate: String(row.holiday_date).slice(0, 10),
    name: row.name ?? '',
    source: row.source === 'auto' ? 'auto' : 'manual',
    createdAt: row.created_at ?? new Date().toISOString(),
  };
}

function mapCategoryRow(row) {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: row.created_at,
  };
}

const VALID_DAYTRADE_MOODS = new Set(['極佳', '平穩', '疲憊', '焦慮']);

function normalizeDayTradeSymbolNotes(notes) {
  if (!notes || typeof notes !== 'object' || Array.isArray(notes)) return {};
  const result = {};
  for (const [key, val] of Object.entries(notes)) {
    const cleanKey = String(key).trim().toUpperCase();
    const cleanVal = typeof val === 'string' ? val.trim() : String(val ?? '').trim();
    if (cleanKey && cleanVal) {
      result[cleanKey] = cleanVal;
    }
  }
  return result;
}

function normalizeDayTradeReflectionInput(entry) {
  const date = String(entry?.date ?? '').slice(0, 10);
  const rawMood = String(entry?.mood ?? '平穩');
  const rawScore = Number(entry?.disciplineScore ?? entry?.discipline_score ?? 3);
  const disciplineScore = Math.max(
    1,
    Math.min(5, Math.round(Number.isFinite(rawScore) ? rawScore : 3))
  );
  return {
    date,
    mood: VALID_DAYTRADE_MOODS.has(rawMood) ? rawMood : '平穩',
    disciplineScore,
    why: String(entry?.why ?? ''),
    symbolNotes: normalizeDayTradeSymbolNotes(entry?.symbolNotes ?? entry?.symbol_notes),
    review: String(entry?.review ?? ''),
    improvement: String(entry?.improvement ?? ''),
    updatedAt: String(entry?.updatedAt ?? entry?.updated_at ?? new Date().toISOString()),
  };
}

function migrateDayTradeReflectionsMap(raw) {
  const map = {};
  if (!raw || typeof raw !== 'object') return map;
  const entries = Array.isArray(raw) ? raw : Object.values(raw);
  for (const item of entries) {
    if (!item || typeof item !== 'object') continue;
    const normalized = normalizeDayTradeReflectionInput(item);
    if (/^\d{4}-\d{2}-\d{2}$/.test(normalized.date)) {
      map[normalized.date] = normalized;
    }
  }
  return map;
}

function mapDayTradeReflectionRow(row) {
  return {
    date: row.date,
    mood: VALID_DAYTRADE_MOODS.has(row.mood) ? row.mood : '平穩',
    disciplineScore: Math.max(1, Math.min(5, Math.round(Number(row.discipline_score ?? 3)))),
    why: row.why ?? '',
    symbolNotes: normalizeDayTradeSymbolNotes(row.symbol_notes),
    review: row.review ?? '',
    improvement: row.improvement ?? '',
    updatedAt: row.updated_at,
  };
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
      categoriesRes,
      schedulesRes,
      stocksRes,
      pricesRes,
      settingsRes,
      holidaysRes,
      reflectionsRes,
      dayTradeReflectionsRes,
    ] = await Promise.all([
      supabase.from('accounts').select('*').order('created_at', { ascending: true }),
      supabase.from('transactions').select('*').order('date', { ascending: false }),
      supabase
        .from('categories')
        .select('*')
        .order('kind', { ascending: true })
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase.from('schedules').select('*').order('date', { ascending: true }).order('start_slot', { ascending: true }),
      supabase.from('stocks').select('*').order('date', { ascending: false }),
      supabase.from('stock_prices').select('*'),
      supabase.from('stock_settings').select('*'),
      supabase.from('market_holidays').select('*').order('holiday_date', { ascending: true }),
      supabase.from('reflections').select('*').order('date', { ascending: false }),
      supabase.from('daytrade_reflections').select('*').order('date', { ascending: false }),
    ]);

    const firstError =
      accountsRes.error ||
      txRes.error ||
      categoriesRes.error ||
      schedulesRes.error ||
      stocksRes.error ||
      pricesRes.error ||
      settingsRes.error ||
      holidaysRes.error ||
      reflectionsRes.error ||
      dayTradeReflectionsRes.error;
    if (firstError) throw firstError;

    let categories =
      (categoriesRes.data ?? []).length > 0
        ? (categoriesRes.data ?? []).map(mapCategoryRow)
        : await this.ensureCloudDefaultCategories(userId);
    if (!categories.some((c) => c.kind === 'timeblock')) {
      const tbDefaults = await this.ensureCloudDefaultTimeBlockCategories(userId);
      const existingKeys = new Set(categories.map((c) => `${c.kind}:${c.name}`));
      categories = [
        ...categories,
        ...tbDefaults.filter((c) => !existingKeys.has(`${c.kind}:${c.name}`)),
      ];
    }

    const stockPrices = {};
    for (const row of pricesRes.data ?? []) {
      stockPrices[row.symbol] = Number(row.current_price);
    }

    const stockSettings = (settingsRes.data ?? []).map((row) => ({
      symbol: String(row.symbol).trim().toUpperCase(),
      isLongTerm: Boolean(row.is_long_term),
    }));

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

    const dayTradeReflections = {};
    for (const row of dayTradeReflectionsRes.data ?? []) {
      const mapped = mapDayTradeReflectionRow(row);
      dayTradeReflections[mapped.date] = mapped;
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
        type: row.type === '電子支付' ? '電子票證' : row.type,
        balance: Number(row.balance ?? row.current_balance ?? 0),
        ...(row.credit_limit != null && Number.isFinite(Number(row.credit_limit))
          ? { creditLimit: Number(row.credit_limit) }
          : {}),
        currency: row.currency || 'TWD',
        note: row.note ?? '',
      })),
      transactions: (txRes.data ?? []).map(mapTransactionRow),
      categories,
      timeBlocks: (schedulesRes.data ?? []).map((row) => ({
        id: row.id,
        date: row.date,
        kind: row.status,
        title: row.title,
        description: row.description ?? '',
        category: row.category || '深度工作',
        startSlot: Number(row.start_slot),
        endSlot: Number(row.end_slot),
        createdAt: row.created_at,
      })),
      stockTrades: (stocksRes.data ?? []).map(mapStockRow),
      stockPrices,
      stockSettings,
      marketHolidays: (holidaysRes.data ?? []).map(mapHolidayRow),
      reflections,
      dayTradeReflections,
    };
  },

  // --- Categories ---
  /**
   * @param {string} userId
   * @returns {Promise<import('../types/lifeos').FinanceCategory[]>}
   */
  async ensureCloudDefaultCategories(userId) {
    if (!supabase || !userId) return createDefaultCategories(makeUuid);
    const defaults = createDefaultCategories(makeUuid);
    const rows = defaults.map((c) => ({
      id: c.id,
      user_id: userId,
      kind: c.kind,
      name: c.name,
      sort_order: c.sortOrder,
    }));
    const { data, error } = await supabase
      .from('categories')
      .upsert(rows, { onConflict: 'user_id,kind,name', ignoreDuplicates: true })
      .select();
    if (error) throw error;
    if (Array.isArray(data) && data.length > 0) {
      return data.map(mapCategoryRow);
    }
    const { data: fetched, error: fetchErr } = await supabase
      .from('categories')
      .select('*')
      .eq('user_id', userId)
      .order('kind', { ascending: true })
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (fetchErr) throw fetchErr;
    return (fetched ?? []).map(mapCategoryRow);
  },

  /**
   * @param {string} userId
   * @returns {Promise<import('../types/lifeos').FinanceCategory[]>}
   */
  async ensureCloudDefaultTimeBlockCategories(userId) {
    if (!supabase || !userId) return createDefaultTimeBlockCategories(makeUuid);
    const defaults = createDefaultTimeBlockCategories(makeUuid);
    const rows = defaults.map((c) => ({
      id: c.id,
      user_id: userId,
      kind: c.kind,
      name: c.name,
      sort_order: c.sortOrder,
    }));
    const { data, error } = await supabase
      .from('categories')
      .upsert(rows, { onConflict: 'user_id,kind,name', ignoreDuplicates: true })
      .select();
    if (error) throw error;
    if (Array.isArray(data) && data.length > 0) {
      return data.map(mapCategoryRow);
    }
    const { data: fetched, error: fetchErr } = await supabase
      .from('categories')
      .select('*')
      .eq('user_id', userId)
      .eq('kind', 'timeblock')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (fetchErr) throw fetchErr;
    return (fetched ?? []).map(mapCategoryRow);
  },

  /**
   * @param {'expense' | 'income' | 'timeblock'} kind
   * @param {string} name
   * @param {number} sortOrder
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').FinanceCategory>}
   */
  async createCategory(kind, name, sortOrder, userId = null) {
    const id = makeUuid();
    const nowIso = new Date().toISOString();
    if (!supabase || !userId) {
      return { id, kind, name, sortOrder, createdAt: nowIso };
    }
    const { data, error } = await supabase
      .from('categories')
      .insert({
        id,
        user_id: userId,
        kind,
        name,
        sort_order: sortOrder,
      })
      .select()
      .single();
    if (error) throw error;
    return mapCategoryRow(data);
  },

  /**
   * @param {string} id
   * @param {'expense' | 'income' | 'timeblock'} kind
   * @param {string} oldName
   * @param {string} newName
   * @param {string | null} [userId]
   */
  async renameCategory(id, kind, oldName, newName, userId = null) {
    if (!supabase || !userId) return;
    const { error: catErr } = await supabase
      .from('categories')
      .update({ name: newName })
      .eq('id', id)
      .eq('user_id', userId);
    if (catErr) throw catErr;

    if (oldName !== newName) {
      if (kind === 'timeblock') {
        const { error: schedErr } = await supabase
          .from('schedules')
          .update({ category: newName })
          .eq('user_id', userId)
          .eq('category', oldName);
        if (schedErr) throw schedErr;
      } else {
        const { error: txErr } = await supabase
          .from('transactions')
          .update({ category: newName })
          .eq('user_id', userId)
          .eq('type', kind)
          .eq('category', oldName);
        if (txErr) throw txErr;
      }
    }
  },

  /**
   * @param {string} id
   * @param {'expense' | 'income' | 'timeblock'} kind
   * @param {string} oldName
   * @param {'keep' | 'reassign'} mode
   * @param {string | null} [userId]
   */
  async deleteCategory(id, kind, oldName, mode = 'keep', userId = null) {
    if (!supabase || !userId) return;
    if (kind !== 'timeblock' && mode === 'reassign') {
      const fallbackName = getFallbackCategoryName(kind);
      const { error: txErr } = await supabase
        .from('transactions')
        .update({ category: fallbackName })
        .eq('user_id', userId)
        .eq('type', kind)
        .eq('category', oldName);
      if (txErr) throw txErr;
    }
    const { error: delErr } = await supabase
      .from('categories')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);
    if (delErr) throw delErr;
  },

  /**
   * @param {Array<{ id: string; sortOrder: number }>} updates
   * @param {string | null} [userId]
   */
  async reorderCategories(updates, userId = null) {
    if (!supabase || !userId || !updates.length) return;
    const results = await Promise.all(
      updates.map((u) =>
        supabase
          .from('categories')
          .update({ sort_order: u.sortOrder })
          .eq('id', u.id)
          .eq('user_id', userId)
      )
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) throw failed.error;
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

  // --- Accounts ---
  /**
   * 新增帳戶時一律以餘額 0 建檔（初始餘額改由「初始餘額」交易透過 DB trigger 計入）；
   * 編輯既有帳戶時僅更新名稱、類型、幣別與備註，絕不直接寫入 balance。
   * @param {any} account
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').Account>}
   */
  async upsertAccount(account, userId = null) {
    const isEditing = Boolean(account.id);
    const id = account.id || makeUuid();
    const fallbackBalance = isEditing ? Number(account.balance ?? 0) : 0;
    const creditLimit =
      account.type === '信用卡' &&
      account.creditLimit != null &&
      account.creditLimit !== '' &&
      Number.isFinite(Number(account.creditLimit))
        ? Number(account.creditLimit)
        : undefined;

    if (!supabase || !userId) {
      return {
        id,
        name: account.name,
        type: account.type,
        balance: fallbackBalance,
        ...(creditLimit !== undefined ? { creditLimit } : {}),
        currency: account.currency || 'TWD',
        note: account.note ?? '',
      };
    }

    if (isEditing) {
      const { data, error } = await supabase
        .from('accounts')
        .update({
          name: account.name,
          type: account.type,
          credit_limit: creditLimit ?? null,
          currency: account.currency || 'TWD',
          note: account.note || '',
        })
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();

      if (error) throw error;
      return {
        id: data.id,
        name: data.name,
        type: data.type,
        balance: Number(data.balance ?? data.current_balance ?? fallbackBalance),
        ...(data.credit_limit != null && Number.isFinite(Number(data.credit_limit))
          ? { creditLimit: Number(data.credit_limit) }
          : {}),
        currency: data.currency || 'TWD',
        note: data.note ?? '',
      };
    }

    const baseRow = {
      id,
      user_id: userId,
      name: account.name,
      type: account.type,
      credit_limit: creditLimit ?? null,
      currency: account.currency || 'TWD',
      note: account.note || '',
    };

    const primaryCol = detectedBalanceColumn;
    const fallbackCol = primaryCol === 'balance' ? 'current_balance' : 'balance';

    let { data, error } = await supabase
      .from('accounts')
      .insert({
        ...baseRow,
        [primaryCol]: 0,
      })
      .select()
      .single();

    if (error && isMissingColumnError(error, primaryCol)) {
      const retry = await supabase
        .from('accounts')
        .insert({
          ...baseRow,
          [fallbackCol]: 0,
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
      type: data.type === '電子支付' ? '電子票證' : data.type,
      balance: Number(data.balance ?? data.current_balance ?? 0),
      ...(data.credit_limit != null && Number.isFinite(Number(data.credit_limit))
        ? { creditLimit: Number(data.credit_limit) }
        : {}),
      currency: data.currency || 'TWD',
      note: data.note ?? '',
    };
  },

  /**
   * 從資料庫重新讀取帳戶清單，取得 DB trigger 原子更新後的最新餘額
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').Account[]>}
   */
  async fetchAccounts(userId = null) {
    if (!supabase || !userId) return [];
    const { data, error } = await supabase
      .from('accounts')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) throw error;

    const rawAccounts = data ?? [];
    if (rawAccounts.length > 0) {
      if ('balance' in rawAccounts[0]) {
        detectedBalanceColumn = 'balance';
      } else if ('current_balance' in rawAccounts[0]) {
        detectedBalanceColumn = 'current_balance';
      }
    }

    return rawAccounts.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.type === '電子支付' ? '電子票證' : row.type,
      balance: Number(row.balance ?? row.current_balance ?? 0),
      ...(row.credit_limit != null && Number.isFinite(Number(row.credit_limit))
        ? { creditLimit: Number(row.credit_limit) }
        : {}),
      currency: row.currency || 'TWD',
      note: row.note ?? '',
    }));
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

  /**
   * 依模式刪除帳戶：
   * - purge：刪除所有關聯交易（由 DB trigger 還原對方帳戶餘額）後刪除帳戶
   * - keep：將帳戶名稱寫入關聯交易快照並保留交易明細，再刪除帳戶（外鍵自動設為 NULL）
   * 雲端模式完成後重新讀取 accounts 與 transactions。
   * @param {string} id
   * @param {'purge' | 'keep'} mode
   * @param {string | null} [userId]
   * @returns {Promise<{ accounts: import('../types/lifeos').Account[]; transactions: import('../types/lifeos').Transaction[] } | null>}
   */
  async deleteAccountWithMode(id, mode, userId = null) {
    if (mode !== 'purge' && mode !== 'keep') {
      throw new Error(`無效的帳戶刪除模式：${mode}`);
    }
    if (!supabase || !userId) return null;

    const { error } = await supabase.rpc('delete_account_with_mode', {
      p_account_id: id,
      p_mode: mode,
    });
    if (error) throw error;

    const [accounts, txRes] = await Promise.all([
      this.fetchAccounts(userId),
      supabase.from('transactions').select('*').order('date', { ascending: false }),
    ]);
    if (txRes.error) throw txRes.error;

    return {
      accounts,
      transactions: (txRes.data ?? []).map(mapTransactionRow),
    };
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
        to_amount:
          tx.type === 'transfer' && tx.toAmount != null && Number.isFinite(Number(tx.toAmount))
            ? Number(tx.toAmount)
            : null,
        fx_rate:
          tx.fxRate != null && Number.isFinite(Number(tx.fxRate)) && Number(tx.fxRate) > 0
            ? Number(tx.fxRate)
            : 1,
        fee: tx.fee ?? 0,
        account_id: tx.accountId ?? null,
        account_name: tx.accountName || null,
        to_account_id: tx.type === 'transfer' ? tx.toAccountId ?? null : null,
        to_account_name: tx.type === 'transfer' ? tx.toAccountName || null : null,
        stock_trade_id: tx.stockTradeId || null,
        category: tx.category,
        date: tx.date,
        note: tx.note || '',
        counts_as_cashflow:
          typeof tx.countsAsCashflow === 'boolean' ? tx.countsAsCashflow : true,
      })
      .select()
      .single();
    if (error) throw error;
    return mapTransactionRow(data);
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
      to_amount:
        tx.type === 'transfer' && tx.toAmount != null && Number.isFinite(Number(tx.toAmount))
          ? Number(tx.toAmount)
          : null,
      fx_rate:
        tx.fxRate != null && Number.isFinite(Number(tx.fxRate)) && Number(tx.fxRate) > 0
          ? Number(tx.fxRate)
          : 1,
      fee: tx.fee ?? 0,
      account_id: tx.accountId ?? null,
      account_name: tx.accountName || null,
      to_account_id: tx.type === 'transfer' ? tx.toAccountId ?? null : null,
      to_account_name: tx.type === 'transfer' ? tx.toAccountName || null : null,
      stock_trade_id: tx.stockTradeId || null,
      category: tx.category,
      date: tx.date,
      note: tx.note || '',
      counts_as_cashflow:
        typeof tx.countsAsCashflow === 'boolean' ? tx.countsAsCashflow : true,
    }));

    const { data, error } = await supabase
      .from('transactions')
      .insert(rows)
      .select();
    if (error) throw error;

    return (data ?? []).map(mapTransactionRow);
  },

  /**
   * 更新單筆交易紀錄（雲端模式下由 DB trigger 自動撤銷舊值並套用新值至 accounts.balance；
   * 若關聯帳戶已被刪除且保留紀錄，DB trigger 會略過餘額異動）
   * @param {string} id
   * @param {any} tx
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').Transaction>}
   */
  async updateTransaction(id, tx, userId = null) {
    if (!supabase || !userId) {
      return {
        ...tx,
        id,
        fee: tx.type === 'transfer' ? Number(tx.fee ?? 0) : 0,
        toAccountId: tx.type === 'transfer' ? tx.toAccountId ?? null : undefined,
        createdAt: tx.createdAt || new Date().toISOString(),
      };
    }

    const updateFields = {
      date: tx.date,
      type: tx.type,
      amount: tx.amount,
      to_amount:
        tx.type === 'transfer' && tx.toAmount != null && Number.isFinite(Number(tx.toAmount))
          ? Number(tx.toAmount)
          : null,
      fx_rate:
        tx.fxRate != null && Number.isFinite(Number(tx.fxRate)) && Number(tx.fxRate) > 0
          ? Number(tx.fxRate)
          : 1,
      fee: tx.type === 'transfer' ? tx.fee ?? 0 : 0,
      account_id: tx.accountId ?? null,
      to_account_id: tx.type === 'transfer' ? tx.toAccountId ?? null : null,
      category: tx.category,
      note: tx.note || '',
    };
    if (tx.accountName !== undefined) {
      updateFields.account_name = tx.accountName || null;
    }
    if (tx.toAccountName !== undefined) {
      updateFields.to_account_name =
        tx.type === 'transfer' ? tx.toAccountName || null : null;
    }
    if (tx.stockTradeId !== undefined) {
      updateFields.stock_trade_id = tx.stockTradeId || null;
    }
    if (tx.countsAsCashflow !== undefined) {
      updateFields.counts_as_cashflow = Boolean(tx.countsAsCashflow);
    }

    const { data, error } = await supabase
      .from('transactions')
      .update(updateFields)
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .single();

    if (error) throw error;
    return mapTransactionRow(data);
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
    const settleDateOverride =
      trade.settleDateSource === 'manual' && trade.settleDateOverride
        ? String(trade.settleDateOverride).slice(0, 10)
        : null;
    const settleDateSource =
      trade.settleDateSource === 'manual' && settleDateOverride ? 'manual' : 'auto';
    if (!supabase || !userId) {
      return {
        ...trade,
        id,
        settleDateOverride,
        settleDateSource,
        createdAt: new Date().toISOString(),
      };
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
        settle_days: Number(trade.settleDays) === 1 ? 1 : 2,
        market: trade.market || 'TW',
        currency: String(trade.currency || 'TWD').trim().toUpperCase() || 'TWD',
        fx_rate:
          trade.fxRate != null && Number.isFinite(Number(trade.fxRate)) && Number(trade.fxRate) > 0
            ? Number(trade.fxRate)
            : 1,
        trade_time: trade.tradeTime ? String(trade.tradeTime).trim() : null,
        session: trade.session === 'night' ? 'night' : 'regular',
        pair_id: trade.pairId || null,
        settle_date_override: settleDateOverride,
        settle_date_source: settleDateSource,
        note: trade.note || '',
      })
      .select()
      .single();
    if (error) throw error;
    return mapStockRow(data);
  },

  /**
   * 更新單筆股票買賣／股利紀錄
   * @param {string} id
   * @param {any} trade
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').StockTrade>}
   */
  async updateStockTrade(id, trade, userId = null) {
    const settleDateOverride =
      trade.settleDateSource === 'manual' && trade.settleDateOverride
        ? String(trade.settleDateOverride).slice(0, 10)
        : null;
    const settleDateSource =
      trade.settleDateSource === 'manual' && settleDateOverride ? 'manual' : 'auto';
    if (!supabase || !userId) {
      return {
        ...trade,
        id,
        settleDateOverride,
        settleDateSource,
        createdAt: trade.createdAt || new Date().toISOString(),
      };
    }

    const { data, error } = await supabase
      .from('stocks')
      .update({
        symbol: trade.symbol,
        name: trade.name,
        side: trade.side,
        date: trade.date,
        shares: trade.shares,
        price: trade.price,
        fee: trade.fee ?? 0,
        tax: trade.tax ?? 0,
        settle_days: Number(trade.settleDays) === 1 ? 1 : 2,
        market: trade.market || 'TW',
        currency: String(trade.currency || 'TWD').trim().toUpperCase() || 'TWD',
        fx_rate:
          trade.fxRate != null && Number.isFinite(Number(trade.fxRate)) && Number(trade.fxRate) > 0
            ? Number(trade.fxRate)
            : 1,
        trade_time: trade.tradeTime ? String(trade.tradeTime).trim() : null,
        session: trade.session === 'night' ? 'night' : 'regular',
        pair_id: trade.pairId || null,
        settle_date_override: settleDateOverride,
        settle_date_source: settleDateSource,
        note: trade.note || '',
      })
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .single();

    if (error) throw error;
    return mapStockRow(data);
  },

  /**
   * 原子建立一組當沖交易（買進與賣出共用 pair_id）及選填的兩筆連動資金交易
   * @param {any} buyTrade
   * @param {any} sellTrade
   * @param {any | null} [netLinkedTx]
   * @param {any | null} [excessLinkedTx]
   * @param {'buy' | 'sell' | null} [excessLeg]
   * @param {string | null} [userId]
   * @returns {Promise<{ pairId: string, buy: import('../types/lifeos').StockTrade, sell: import('../types/lifeos').StockTrade, netTx: import('../types/lifeos').Transaction | null, excessTx: import('../types/lifeos').Transaction | null }>}
   */
  async createDayTradePair(
    buyTrade,
    sellTrade,
    netLinkedTx = null,
    excessLinkedTx = null,
    excessLeg = null,
    userId = null
  ) {
    const pairId = buyTrade.pairId || sellTrade.pairId || makeUuid();
    const buyId = makeUuid();
    const sellId = makeUuid();
    const nowIso = new Date().toISOString();

    const toDbStockPayload = (trade, id, forcedSide) => ({
      id,
      symbol: String(trade.symbol || '').trim().toUpperCase(),
      name: String(trade.name || '').trim() || String(trade.symbol || '').trim().toUpperCase(),
      side: forcedSide,
      date: trade.date,
      shares: Number(trade.shares),
      price: Number(trade.price),
      fee: Number(trade.fee ?? 0),
      tax: Number(trade.tax ?? 0),
      settle_days: Number(trade.settleDays) === 1 ? 1 : 2,
      market: trade.market || 'TW',
      currency: String(trade.currency || 'TWD').trim().toUpperCase() || 'TWD',
      fx_rate:
        trade.fxRate != null && Number.isFinite(Number(trade.fxRate)) && Number(trade.fxRate) > 0
          ? Number(trade.fxRate)
          : 1,
      trade_time: trade.tradeTime ? String(trade.tradeTime).trim() : null,
      session: trade.session === 'night' ? 'night' : 'regular',
      pair_id: pairId,
      settle_date_override:
        trade.settleDateSource === 'manual' && trade.settleDateOverride
          ? String(trade.settleDateOverride).slice(0, 10)
          : null,
      settle_date_source:
        trade.settleDateSource === 'manual' && trade.settleDateOverride ? 'manual' : 'auto',
      note: trade.note || '',
    });

    const toDbTxPayload = (tx, id, stockTradeId, fallbackCategory) =>
      tx
        ? {
            id,
            type: tx.type,
            amount: Number(tx.amount),
            fee: 0,
            account_id: tx.accountId,
            account_name: tx.accountName || null,
            stock_trade_id: stockTradeId,
            category: tx.category || fallbackCategory,
            date: tx.date,
            note: tx.note || '',
          }
        : null;

    if (!supabase || !userId) {
      const savedBuy = {
        ...buyTrade,
        id: buyId,
        side: 'buy',
        pairId,
        createdAt: nowIso,
      };
      const savedSell = {
        ...sellTrade,
        id: sellId,
        side: 'sell',
        pairId,
        createdAt: nowIso,
      };
      const savedNetTx = netLinkedTx
        ? {
            ...netLinkedTx,
            id: makeUuid(),
            stockTradeId: buyId,
            createdAt: nowIso,
          }
        : null;
      const excessTargetId = excessLeg === 'sell' ? sellId : buyId;
      const savedExcessTx = excessLinkedTx
        ? {
            ...excessLinkedTx,
            id: makeUuid(),
            stockTradeId: excessTargetId,
            createdAt: nowIso,
          }
        : null;
      return {
        pairId,
        buy: savedBuy,
        sell: savedSell,
        netTx: savedNetTx,
        excessTx: savedExcessTx,
      };
    }

    const excessTargetId = excessLeg === 'sell' ? sellId : buyId;
    const { data, error } = await supabase.rpc('create_day_trade_pair', {
      p_buy: toDbStockPayload(buyTrade, buyId, 'buy'),
      p_sell: toDbStockPayload(sellTrade, sellId, 'sell'),
      p_net_tx: toDbTxPayload(netLinkedTx, makeUuid(), buyId, '當沖損益'),
      p_excess_tx: toDbTxPayload(excessLinkedTx, makeUuid(), excessTargetId, '投資交易'),
      p_excess_leg: excessLinkedTx ? (excessLeg === 'sell' ? 'sell' : 'buy') : null,
    });
    if (error) throw error;
    return {
      pairId: data.pair_id,
      buy: mapStockRow(data.buy),
      sell: mapStockRow(data.sell),
      netTx: data.net_tx ? mapTransactionRow(data.net_tx) : null,
      excessTx: data.excess_tx ? mapTransactionRow(data.excess_tx) : null,
    };
  },

  /**
   * 原子更新一組當沖交易（買進與賣出）並重建其連動資金交易（淨損益＋選填剩餘股數）
   * @param {string} pairId
   * @param {any} buyTrade
   * @param {any} sellTrade
   * @param {any | null} [netLinkedTx]
   * @param {any | null} [excessLinkedTx]
   * @param {'buy' | 'sell' | null} [excessLeg]
   * @param {string | null} [userId]
   * @returns {Promise<{ pairId: string, buy: import('../types/lifeos').StockTrade, sell: import('../types/lifeos').StockTrade, netTx: import('../types/lifeos').Transaction | null, excessTx: import('../types/lifeos').Transaction | null }>}
   */
  async updateDayTradePair(
    pairId,
    buyTrade,
    sellTrade,
    netLinkedTx = null,
    excessLinkedTx = null,
    excessLeg = null,
    userId = null
  ) {
    const nowIso = new Date().toISOString();

    const toDbStockPayload = (trade, forcedSide) => ({
      symbol: String(trade.symbol || '').trim().toUpperCase(),
      name: String(trade.name || '').trim() || String(trade.symbol || '').trim().toUpperCase(),
      side: forcedSide,
      date: trade.date,
      shares: Number(trade.shares),
      price: Number(trade.price),
      fee: Number(trade.fee ?? 0),
      tax: Number(trade.tax ?? 0),
      settle_days: Number(trade.settleDays) === 1 ? 1 : 2,
      market: trade.market || 'TW',
      currency: String(trade.currency || 'TWD').trim().toUpperCase() || 'TWD',
      fx_rate:
        trade.fxRate != null && Number.isFinite(Number(trade.fxRate)) && Number(trade.fxRate) > 0
          ? Number(trade.fxRate)
          : 1,
      trade_time: trade.tradeTime ? String(trade.tradeTime).trim() : null,
      session: trade.session === 'night' ? 'night' : 'regular',
      pair_id: pairId,
      settle_date_override:
        trade.settleDateSource === 'manual' && trade.settleDateOverride
          ? String(trade.settleDateOverride).slice(0, 10)
          : null,
      settle_date_source:
        trade.settleDateSource === 'manual' && trade.settleDateOverride ? 'manual' : 'auto',
      note: trade.note || '',
    });

    const toDbTxPayload = (tx, fallbackCategory) =>
      tx
        ? {
            id: tx.id || makeUuid(),
            type: tx.type,
            amount: Number(tx.amount),
            fee: 0,
            account_id: tx.accountId,
            account_name: tx.accountName || null,
            category: tx.category || fallbackCategory,
            date: tx.date,
            note: tx.note || '',
          }
        : null;

    if (!supabase || !userId) {
      const excessTargetId = excessLeg === 'sell' ? sellTrade.id : buyTrade.id;
      return {
        pairId,
        buy: {
          ...buyTrade,
          side: 'buy',
          pairId,
          createdAt: buyTrade.createdAt || nowIso,
        },
        sell: {
          ...sellTrade,
          side: 'sell',
          pairId,
          createdAt: sellTrade.createdAt || nowIso,
        },
        netTx: netLinkedTx
          ? {
              ...netLinkedTx,
              id: netLinkedTx.id || makeUuid(),
              stockTradeId: buyTrade.id,
              createdAt: netLinkedTx.createdAt || nowIso,
            }
          : null,
        excessTx: excessLinkedTx
          ? {
              ...excessLinkedTx,
              id: excessLinkedTx.id || makeUuid(),
              stockTradeId: excessTargetId,
              createdAt: excessLinkedTx.createdAt || nowIso,
            }
          : null,
      };
    }

    const { data, error } = await supabase.rpc('update_day_trade_pair', {
      p_pair_id: pairId,
      p_buy: toDbStockPayload(buyTrade, 'buy'),
      p_sell: toDbStockPayload(sellTrade, 'sell'),
      p_net_tx: toDbTxPayload(netLinkedTx, '當沖損益'),
      p_excess_tx: toDbTxPayload(excessLinkedTx, '投資交易'),
      p_excess_leg: excessLinkedTx ? (excessLeg === 'sell' ? 'sell' : 'buy') : null,
    });
    if (error) throw error;
    return {
      pairId: data.pair_id,
      buy: mapStockRow(data.buy),
      sell: mapStockRow(data.sell),
      netTx: data.net_tx ? mapTransactionRow(data.net_tx) : null,
      excessTx: data.excess_tx ? mapTransactionRow(data.excess_tx) : null,
    };
  },

  /**
   * 原子刪除一組當沖交易及兩筆連動資金交易
   * @param {string} pairId
   * @param {string | null} [userId]
   */
  async deleteDayTradePair(pairId, userId = null) {
    if (!supabase || !userId) return;
    const { error } = await supabase.rpc('delete_day_trade_pair', {
      p_pair_id: pairId,
    });
    if (error) throw error;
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

  /**
   * 讀取股票設定（長期持股標記）
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').StockSetting[]>}
   */
  async fetchStockSettings(userId = null) {
    if (!supabase || !userId) {
      return loadLocalData().stockSettings ?? [];
    }
    const { data, error } = await supabase.from('stock_settings').select('*');
    if (error) throw error;
    return (data ?? []).map((row) => ({
      symbol: String(row.symbol).trim().toUpperCase(),
      isLongTerm: Boolean(row.is_long_term),
    }));
  },

  /**
   * 寫入或更新單一股票設定（以 symbol 為單位 upsert）
   * @param {string} symbol
   * @param {boolean} isLongTerm
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').StockSetting>}
   */
  async upsertStockSetting(symbol, isLongTerm, userId = null) {
    const cleanSymbol = String(symbol ?? '').trim().toUpperCase();
    const flag = Boolean(isLongTerm);
    if (!cleanSymbol) {
      throw new Error('股票代號不可為空白');
    }
    if (!supabase || !userId) {
      const current = loadLocalData();
      const list = Array.isArray(current.stockSettings) ? current.stockSettings : [];
      const exists = list.some(
        (s) => String(s.symbol).trim().toUpperCase() === cleanSymbol
      );
      const nextSettings = exists
        ? list.map((s) =>
            String(s.symbol).trim().toUpperCase() === cleanSymbol
              ? { symbol: cleanSymbol, isLongTerm: flag }
              : s
          )
        : [...list, { symbol: cleanSymbol, isLongTerm: flag }];
      saveLocalData({ ...current, stockSettings: nextSettings });
      return { symbol: cleanSymbol, isLongTerm: flag };
    }
    const { data, error } = await supabase
      .from('stock_settings')
      .upsert(
        {
          user_id: userId,
          symbol: cleanSymbol,
          is_long_term: flag,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,symbol' }
      )
      .select()
      .single();
    if (error) throw error;
    return {
      symbol: String(data.symbol).trim().toUpperCase(),
      isLongTerm: Boolean(data.is_long_term),
    };
  },

  // --- Market Holidays ---
  /**
   * 讀取使用者休市日清單
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').MarketHoliday[]>}
   */
  async fetchMarketHolidays(userId = null) {
    if (!supabase || !userId) {
      return loadLocalData().marketHolidays ?? [];
    }
    const { data, error } = await supabase
      .from('market_holidays')
      .select('*')
      .order('holiday_date', { ascending: true });
    if (error) throw error;
    return (data ?? []).map(mapHolidayRow);
  },

  /**
   * 手動新增休市日（source = 'manual'，自動更新時不會被覆寫）
   * @param {{ market: 'TW' | 'US' | 'JP', holidayDate: string, name: string }} input
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').MarketHoliday>}
   */
  async addManualHoliday(input, userId = null) {
    const market = String(input?.market ?? '').trim().toUpperCase();
    if (market !== 'TW' && market !== 'US' && market !== 'JP') {
      throw new Error('市場必須為 TW、US 或 JP');
    }
    const holidayDate = String(input?.holidayDate ?? '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(holidayDate)) {
      throw new Error('請選擇有效的休市日期');
    }
    const name = String(input?.name ?? '').trim();
    if (!name) {
      throw new Error('請輸入休市名稱');
    }

    if (!supabase || !userId) {
      const current = loadLocalData();
      const existingList = Array.isArray(current.marketHolidays) ? current.marketHolidays : [];
      if (existingList.some((h) => h.market === market && h.holidayDate === holidayDate)) {
        throw new Error(`${market} 在 ${holidayDate} 已有休市日設定`);
      }
      const created = {
        id: makeUuid(),
        market,
        holidayDate,
        name,
        source: 'manual',
        createdAt: new Date().toISOString(),
      };
      const nextList = [...existingList, created].sort((a, b) =>
        a.holidayDate.localeCompare(b.holidayDate)
      );
      saveLocalData({ ...current, marketHolidays: nextList });
      return created;
    }

    const { data, error } = await supabase
      .from('market_holidays')
      .insert({
        id: makeUuid(),
        user_id: userId,
        market,
        holiday_date: holidayDate,
        name,
        source: 'manual',
      })
      .select()
      .single();
    if (error) {
      if (error.code === '23505') {
        throw new Error(`${market} 在 ${holidayDate} 已有休市日設定`);
      }
      throw error;
    }
    return mapHolidayRow(data);
  },

  /**
   * 刪除單筆休市日
   * @param {string} id
   * @param {string | null} [userId]
   */
  async deleteMarketHoliday(id, userId = null) {
    if (!id) return;
    if (!supabase || !userId) {
      const current = loadLocalData();
      const existingList = Array.isArray(current.marketHolidays) ? current.marketHolidays : [];
      saveLocalData({
        ...current,
        marketHolidays: existingList.filter((h) => h.id !== id),
      });
      return;
    }
    const { error } = await supabase
      .from('market_holidays')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw error;
  },

  /**
   * 呼叫伺服器端 /api/holidays 抓取並寫入官方休市日（僅雲端登入模式可使用）
   * @param {'TW' | 'US' | 'JP'} market
   * @param {number} year
   * @param {string | null} [userId]
   * @returns {Promise<{ market: string, year: number, cached: boolean, updatedAt: string, count: number, holidays: import('../types/lifeos').MarketHoliday[] }>}
   */
  async syncOfficialHolidays(market, year, userId = null) {
    if (!supabase || !userId) {
      throw new Error('無法取得官方休市日，請手動新增或稍後再試');
    }
    const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (sessionErr || !accessToken) {
      throw new Error('無法取得官方休市日，請手動新增或稍後再試');
    }

    let response;
    try {
      response = await fetch('/api/holidays', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ market, year }),
      });
    } catch {
      throw new Error('無法取得官方休市日，請手動新增或稍後再試');
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok || !payload?.ok) {
      throw new Error(
        payload?.error || '無法取得官方休市日，請手動新增或稍後再試'
      );
    }

    const allHolidays = await this.fetchMarketHolidays(userId);
    return {
      market: payload.market,
      year: payload.year,
      cached: Boolean(payload.cached),
      updatedAt: String(payload.updatedAt || new Date().toISOString()),
      count: Number(payload.count ?? 0),
      holidays: allHolidays,
    };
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

  // --- Day Trade Reflections ---
  /**
   * 讀取當沖反思紀錄（以日期為鍵的字典）
   * @param {string | null} [userId]
   * @returns {Promise<Record<string, import('../types/lifeos').DayTradeReflection>>}
   */
  async fetchDayTradeReflections(userId = null) {
    if (!supabase || !userId) {
      return loadLocalData().dayTradeReflections ?? {};
    }
    const { data, error } = await supabase
      .from('daytrade_reflections')
      .select('*')
      .order('date', { ascending: false });
    if (error) throw error;
    const map = {};
    for (const row of data ?? []) {
      const mapped = mapDayTradeReflectionRow(row);
      map[mapped.date] = mapped;
    }
    return map;
  },

  /**
   * 新增或更新單日當沖反思（以 user_id + date 為唯一鍵）
   * @param {import('../types/lifeos').DayTradeReflection} reflection
   * @param {string | null} [userId]
   * @returns {Promise<import('../types/lifeos').DayTradeReflection>}
   */
  async upsertDayTradeReflection(reflection, userId = null) {
    const normalized = normalizeDayTradeReflectionInput({
      ...reflection,
      updatedAt: new Date().toISOString(),
    });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized.date)) {
      throw new Error('當沖反思日期格式無效');
    }
    if (!supabase || !userId) {
      const current = loadLocalData();
      const nextMap = {
        ...(current.dayTradeReflections ?? {}),
        [normalized.date]: normalized,
      };
      saveLocalData({ ...current, dayTradeReflections: nextMap });
      return normalized;
    }
    const { data, error } = await supabase
      .from('daytrade_reflections')
      .upsert(
        {
          user_id: userId,
          date: normalized.date,
          mood: normalized.mood,
          discipline_score: normalized.disciplineScore,
          why: normalized.why,
          symbol_notes: normalized.symbolNotes,
          review: normalized.review,
          improvement: normalized.improvement,
          updated_at: normalized.updatedAt,
        },
        { onConflict: 'user_id,date' }
      )
      .select()
      .single();
    if (error) throw error;
    return mapDayTradeReflectionRow(data);
  },

  /**
   * 刪除指定日期的當沖反思
   * @param {string} date
   * @param {string | null} [userId]
   */
  async deleteDayTradeReflection(date, userId = null) {
    const cleanDate = String(date ?? '').slice(0, 10);
    if (!cleanDate) return;
    if (!supabase || !userId) {
      const current = loadLocalData();
      const nextMap = { ...(current.dayTradeReflections ?? {}) };
      delete nextMap[cleanDate];
      saveLocalData({ ...current, dayTradeReflections: nextMap });
      return;
    }
    const { error } = await supabase
      .from('daytrade_reflections')
      .delete()
      .eq('user_id', userId)
      .eq('date', cleanDate);
    if (error) throw error;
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

    const today = getTaipeiToday();
    const txDeltaByAccId = new Map();
    for (const tx of seed.transactions) {
      if (tx.type === 'income') {
        txDeltaByAccId.set(tx.accountId, (txDeltaByAccId.get(tx.accountId) ?? 0) + tx.amount);
      } else if (tx.type === 'expense') {
        txDeltaByAccId.set(tx.accountId, (txDeltaByAccId.get(tx.accountId) ?? 0) - tx.amount);
      } else if (tx.type === 'transfer') {
        const fee = tx.fee ?? 0;
        txDeltaByAccId.set(tx.accountId, (txDeltaByAccId.get(tx.accountId) ?? 0) - (tx.amount + fee));
        if (tx.toAccountId) {
          txDeltaByAccId.set(tx.toAccountId, (txDeltaByAccId.get(tx.toAccountId) ?? 0) + tx.amount);
        }
      }
    }

    for (const acc of seed.accounts) {
      const saved = await this.upsertAccount(
        { ...acc, id: undefined, balance: 0 },
        userId
      );
      accIdMap.set(acc.id, saved.id);
      const openingBalance = acc.balance - (txDeltaByAccId.get(acc.id) ?? 0);
      const initialTx = createInitialBalancePayload(saved.id, openingBalance, today);
      if (initialTx) {
        await this.createTransaction(initialTx, userId);
      }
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

  /**
   * 依外鍵順序清除目前使用者的所有雲端資料（保留 calendar_feeds 私人訂閱金鑰）：
   * transactions（先刪，由 trigger 自動還原帳戶餘額）-> schedules -> stocks -> stock_prices -> reflections -> accounts
   * @param {string} userId
   */
  async clearAllUserData(userId) {
    if (!supabase || !userId) return;
    const orderedTables = [
      'transactions',
      'categories',
      'schedules',
      'stocks',
      'stock_prices',
      'stock_settings',
      'market_holidays',
      'reflections',
      'daytrade_reflections',
      'accounts',
    ];
    for (const table of orderedTables) {
      const { error } = await supabase.from(table).delete().eq('user_id', userId);
      if (error) throw error;
    }
  },

  /**
   * 匯入 JSON 備份：可選擇先依外鍵順序清除現有資料，再逐表寫入
   * （accounts -> stocks -> transactions -> categories -> schedules -> stock_prices -> stock_settings -> reflections）
   * 並重新從雲端載入資料以取得 trigger 計算後的最新餘額。
   * @param {string | null} userId
   * @param {import('../utils/exportBackup').ParsedJsonBackup} backup
   * @param {{ clearExisting?: boolean }} [options]
   * @returns {Promise<import('../types/lifeos').LifeOSData>}
   */
  async importJsonBackup(userId, backup, options = {}) {
    if (!supabase || !userId) {
      const reflectionsMap = {};
      for (const ref of backup.reflections ?? []) {
        reflectionsMap[ref.date] = ref;
      }
      const dayTradeReflectionsMap = migrateDayTradeReflectionsMap(backup.dayTradeReflections);
      const nextData = {
        theme: loadTheme(),
        accounts: backup.accounts ?? [],
        transactions: backup.transactions ?? [],
        categories: ensureDefaultTimeBlockCategories(backup.categories, makeUuid),
        timeBlocks: backup.timeBlocks ?? [],
        stockTrades: backup.stockTrades ?? [],
        stockPrices: backup.stockPrices ?? {},
        stockSettings: backup.stockSettings ?? [],
        marketHolidays: backup.marketHolidays ?? [],
        reflections: reflectionsMap,
        dayTradeReflections: dayTradeReflectionsMap,
      };
      saveLocalData(nextData);
      return nextData;
    }

    if (options.clearExisting) {
      await this.clearAllUserData(userId);
    }

    const CHUNK_SIZE = 500;
    const insertInChunks = async (table, rows) => {
      for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        const slice = rows.slice(i, i + CHUNK_SIZE);
        const { error } = await supabase.from(table).insert(slice);
        if (error) throw error;
      }
    };
    const upsertInChunks = async (table, rows, onConflict) => {
      for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        const slice = rows.slice(i, i + CHUNK_SIZE);
        const { error } = await supabase.from(table).upsert(slice, { onConflict });
        if (error) throw error;
      }
    };

    const today = getTaipeiToday();
    const accIdMap = new Map();
    const txDeltaByAccId = new Map();

    for (const tx of backup.transactions ?? []) {
      if (tx.type === 'income' && tx.accountId) {
        txDeltaByAccId.set(tx.accountId, (txDeltaByAccId.get(tx.accountId) ?? 0) + tx.amount);
      } else if (tx.type === 'expense' && tx.accountId) {
        txDeltaByAccId.set(tx.accountId, (txDeltaByAccId.get(tx.accountId) ?? 0) - tx.amount);
      } else if (tx.type === 'transfer') {
        const fee = tx.fee ?? 0;
        if (tx.accountId) {
          txDeltaByAccId.set(tx.accountId, (txDeltaByAccId.get(tx.accountId) ?? 0) - (tx.amount + fee));
        }
        if (tx.toAccountId) {
          const destAmount =
            tx.toAmount != null && Number.isFinite(Number(tx.toAmount))
              ? Number(tx.toAmount)
              : tx.amount;
          txDeltaByAccId.set(tx.toAccountId, (txDeltaByAccId.get(tx.toAccountId) ?? 0) + destAmount);
        }
      }
    }

    // 1. accounts (建檔時 balance 一律寫 0，交由 transactions trigger 計入初始差額與交易)
    const accountRows = [];
    const openingTxRows = [];
    const balanceCol = detectedBalanceColumn || 'balance';

    for (const acc of backup.accounts ?? []) {
      const newAccId = makeUuid();
      accIdMap.set(acc.id, newAccId);
      accountRows.push({
        id: newAccId,
        user_id: userId,
        name: acc.name,
        type: acc.type,
        [balanceCol]: 0,
        credit_limit:
          acc.type === '信用卡' &&
          acc.creditLimit != null &&
          Number.isFinite(Number(acc.creditLimit))
            ? Number(acc.creditLimit)
            : null,
        currency: acc.currency || 'TWD',
        note: acc.note || '',
      });

      const openingBalance = Math.round((acc.balance - (txDeltaByAccId.get(acc.id) ?? 0)) * 100) / 100;
      const initialPayload = createInitialBalancePayload(newAccId, openingBalance, today);
      if (initialPayload) {
        openingTxRows.push({
          id: makeUuid(),
          user_id: userId,
          type: initialPayload.type,
          amount: initialPayload.amount,
          fee: initialPayload.fee ?? 0,
          account_id: newAccId,
          to_account_id: null,
          stock_trade_id: null,
          category: initialPayload.category,
          date: initialPayload.date,
          note: initialPayload.note || '',
        });
      }
    }
    if (accountRows.length > 0) {
      await insertInChunks('accounts', accountRows);
    }

    // 2. stocks (先建立以供 transactions.stock_trade_id 外鍵對應；並重新對應 pair_id 保留當沖分組)
    const stockIdMap = new Map();
    const pairIdMap = new Map();
    const stockRows = (backup.stockTrades ?? []).map((st) => {
      const newStockId = makeUuid();
      stockIdMap.set(st.id, newStockId);
      let mappedPairId = null;
      if (st.pairId) {
        if (!pairIdMap.has(st.pairId)) {
          pairIdMap.set(st.pairId, makeUuid());
        }
        mappedPairId = pairIdMap.get(st.pairId);
      }
      return {
        id: newStockId,
        user_id: userId,
        symbol: st.symbol,
        name: st.name,
        side: st.side,
        date: st.date,
        shares: st.shares,
        price: st.price,
        fee: st.fee ?? 0,
        tax: st.tax ?? 0,
        settle_days: Number(st.settleDays) === 1 ? 1 : 2,
        market: st.market || 'TW',
        currency: String(st.currency || 'TWD').trim().toUpperCase() || 'TWD',
        fx_rate:
          st.fxRate != null && Number.isFinite(Number(st.fxRate)) && Number(st.fxRate) > 0
            ? Number(st.fxRate)
            : 1,
        trade_time: st.tradeTime ? String(st.tradeTime).trim() : null,
        session: st.session === 'night' ? 'night' : 'regular',
        pair_id: mappedPairId,
        settle_date_override:
          st.settleDateSource === 'manual' && st.settleDateOverride
            ? String(st.settleDateOverride).slice(0, 10)
            : null,
        settle_date_source:
          st.settleDateSource === 'manual' && st.settleDateOverride ? 'manual' : 'auto',
        note: st.note || '',
      };
    });
    if (stockRows.length > 0) {
      await insertInChunks('stocks', stockRows);
    }

    // 3. transactions (先寫入開戶初始差額，再寫入備份交易明細；支援已刪除帳戶的 account_id=null 快照)
    const txRows = [...openingTxRows];
    for (const tx of backup.transactions ?? []) {
      const mappedAccId = tx.accountId ? accIdMap.get(tx.accountId) ?? null : null;
      const mappedToId =
        tx.type === 'transfer' && tx.toAccountId
          ? accIdMap.get(tx.toAccountId) ?? null
          : null;
      if (!mappedAccId && !tx.accountName && tx.accountId !== null) continue;
      const mappedStockTradeId = tx.stockTradeId ? stockIdMap.get(tx.stockTradeId) || null : null;
      txRows.push({
        id: makeUuid(),
        user_id: userId,
        type: tx.type,
        amount: tx.amount,
        to_amount:
          tx.type === 'transfer' && tx.toAmount != null && Number.isFinite(Number(tx.toAmount))
            ? Number(tx.toAmount)
            : null,
        fx_rate:
          tx.fxRate != null && Number.isFinite(Number(tx.fxRate)) && Number(tx.fxRate) > 0
            ? Number(tx.fxRate)
            : 1,
        fee: tx.type === 'transfer' ? tx.fee ?? 0 : 0,
        account_id: mappedAccId,
        account_name: tx.accountName || null,
        to_account_id: tx.type === 'transfer' ? mappedToId : null,
        to_account_name: tx.type === 'transfer' ? tx.toAccountName || null : null,
        stock_trade_id: mappedStockTradeId,
        category: tx.category,
        date: tx.date,
        note: tx.note || '',
        counts_as_cashflow:
          typeof tx.countsAsCashflow === 'boolean' ? tx.countsAsCashflow : true,
      });
    }
    if (txRows.length > 0) {
      await insertInChunks('transactions', txRows);
    }

    // 4. schedules
    const scheduleRows = (backup.timeBlocks ?? []).map((blk) => ({
      id: makeUuid(),
      user_id: userId,
      date: blk.date,
      title: blk.title,
      description: blk.description || '',
      category: blk.category || '深度工作',
      start_slot: blk.startSlot,
      end_slot: blk.endSlot,
      start_time: slotToTime(blk.startSlot),
      end_time: slotToTime(blk.endSlot),
      status: blk.kind,
    }));
    if (scheduleRows.length > 0) {
      await insertInChunks('schedules', scheduleRows);
    }

    // 5. stock_prices
    const nowIso = new Date().toISOString();
    const stockPriceRows = Object.entries(backup.stockPrices ?? {}).map(([symbol, currentPrice]) => ({
      user_id: userId,
      symbol,
      current_price: Number(currentPrice),
      updated_at: nowIso,
    }));
    if (stockPriceRows.length > 0) {
      await upsertInChunks('stock_prices', stockPriceRows, 'user_id,symbol');
    }

    // 7. reflections
    const reflectionRows = (backup.reflections ?? []).map((ref) => ({
      user_id: userId,
      date: ref.date,
      mood: ref.mood,
      focus_score: ref.focusScore,
      highlights: ref.highlights ?? '',
      time_review: ref.timeReview ?? '',
      tomorrow_mit: ref.tomorrowMit ?? '',
      updated_at: nowIso,
    }));
    if (reflectionRows.length > 0) {
      await upsertInChunks('reflections', reflectionRows, 'user_id,date');
    }

    // 8. categories
    const categoryRows = (backup.categories ?? []).map((cat, idx) => ({
      id: makeUuid(),
      user_id: userId,
      kind: cat.kind,
      name: cat.name,
      sort_order: Number.isFinite(Number(cat.sortOrder)) ? cat.sortOrder : idx,
      created_at: cat.createdAt || nowIso,
    }));
    if (categoryRows.length > 0) {
      await upsertInChunks('categories', categoryRows, 'user_id,kind,name');
    }

    // 9. stock_settings
    const stockSettingRows = (backup.stockSettings ?? []).map((setting) => ({
      user_id: userId,
      symbol: String(setting.symbol).trim().toUpperCase(),
      is_long_term: Boolean(setting.isLongTerm),
      updated_at: nowIso,
    }));
    if (stockSettingRows.length > 0) {
      await upsertInChunks('stock_settings', stockSettingRows, 'user_id,symbol');
    }

    // 10. daytrade_reflections
    const dayTradeReflectionRows = (backup.dayTradeReflections ?? []).map((ref) => {
      const normalized = normalizeDayTradeReflectionInput(ref);
      return {
        user_id: userId,
        date: normalized.date,
        mood: normalized.mood,
        discipline_score: normalized.disciplineScore,
        why: normalized.why,
        symbol_notes: normalized.symbolNotes,
        review: normalized.review,
        improvement: normalized.improvement,
        updated_at: normalized.updatedAt || nowIso,
      };
    });
    if (dayTradeReflectionRows.length > 0) {
      await upsertInChunks('daytrade_reflections', dayTradeReflectionRows, 'user_id,date');
    }

    // 11. market_holidays
    const holidayRows = (backup.marketHolidays ?? []).map((h) => ({
      id: makeUuid(),
      user_id: userId,
      market: h.market,
      holiday_date: h.holidayDate,
      name: h.name || '',
      source: h.source === 'auto' ? 'auto' : 'manual',
      created_at: h.createdAt || nowIso,
    }));
    if (holidayRows.length > 0) {
      await upsertInChunks('market_holidays', holidayRows, 'user_id,market,holiday_date');
    }

    return this.loadAll(userId);
  },

  // --- Apple Calendar Private Feed Tokens ---
  /**
   * 取得或建立目前使用者的 Apple 日曆私人訂閱 Token
   * @param {string | null} [userId]
   * @returns {Promise<string | null>}
   */
  async getOrCreateCalendarFeedToken(userId = null) {
    if (!supabase || !userId) return null;

    const { data: existing, error: selectError } = await supabase
      .from('calendar_feeds')
      .select('token')
      .eq('user_id', userId)
      .maybeSingle();

    if (selectError) throw selectError;
    if (existing?.token) return existing.token;

    const { data: inserted, error: insertError } = await supabase
      .from('calendar_feeds')
      .insert({ user_id: userId })
      .select('token')
      .single();

    if (insertError) {
      if (insertError.code === '23505') {
        const { data: retryData, error: retryError } = await supabase
          .from('calendar_feeds')
          .select('token')
          .eq('user_id', userId)
          .single();
        if (retryError) throw retryError;
        return retryData.token;
      }
      throw insertError;
    }

    return inserted.token;
  },

  /**
   * 重新產生並取代目前使用者的 Apple 日曆私人訂閱 Token（舊連結立即失效）
   * @param {string | null} [userId]
   * @returns {Promise<string | null>}
   */
  async regenerateCalendarFeedToken(userId = null) {
    if (!supabase || !userId) return null;

    const bytes = new Uint8Array(24);
    globalThis.crypto.getRandomValues(bytes);
    const nextToken = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

    const { data, error } = await supabase
      .from('calendar_feeds')
      .upsert(
        {
          user_id: userId,
          token: nextToken,
          created_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )
      .select('token')
      .single();

    if (error) throw error;
    return data.token;
  },

  resetLocalDemo() {
    const seed = createSeedData();
    saveLocalData(seed);
    return seed;
  },
};
