import type {
  Account,
  AccountType,
  CategoryKind,
  DailyReflection,
  DayTradeReflection,
  FinanceCategory,
  HolidayMarket,
  LifeOSData,
  MarketHoliday,
  SettleDateSource,
  StockSetting,
  StockSide,
  StockTrade,
  TimeBlock,
  TimeBlockCategory,
  TimeBlockKind,
  Transaction,
  TransactionType,
} from '../types/lifeos';
import { isReservedCategory } from './financeMath';
import { slotToTime } from './timeSlots';

function csvEscape(value: string | number | boolean | undefined | null): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates a complete JSON backup payload containing all LifeOS modules.
 */
export function buildJsonBackup(data: LifeOSData, exportedAt = new Date().toISOString()): string {
  const accountNameMap = new Map(data.accounts.map((acc) => [acc.id, acc.name]));
  const enrichedTransactions = data.transactions.map((tx) => {
    const resolvedAccountName =
      (tx.accountId ? accountNameMap.get(tx.accountId) : undefined) ?? tx.accountName;
    const resolvedToAccountName =
      tx.type === 'transfer'
        ? (tx.toAccountId ? accountNameMap.get(tx.toAccountId) : undefined) ?? tx.toAccountName
        : undefined;

    return {
      ...tx,
      ...(resolvedAccountName ? { accountName: resolvedAccountName } : {}),
      ...(resolvedToAccountName ? { toAccountName: resolvedToAccountName } : {}),
    };
  });

  return JSON.stringify(
    {
      version: '1.0',
      app: 'True North',
      exportedAt,
      data: {
        accounts: data.accounts,
        transactions: enrichedTransactions,
        categories: data.categories ?? [],
        schedules: data.timeBlocks,
        stocks: data.stockTrades,
        stockPrices: data.stockPrices,
        stockSettings: data.stockSettings ?? [],
        marketHolidays: data.marketHolidays ?? [],
        reflections: Object.values(data.reflections),
        dayTradeReflections: Object.values(data.dayTradeReflections ?? {}),
      },
    },
    null,
    2
  );
}

export interface ParsedJsonBackup {
  version: string;
  exportedAt?: string;
  accounts: Account[];
  transactions: Transaction[];
  categories: FinanceCategory[];
  timeBlocks: TimeBlock[];
  stockTrades: StockTrade[];
  stockPrices: Record<string, number>;
  stockSettings: StockSetting[];
  marketHolidays: MarketHoliday[];
  reflections: DailyReflection[];
  dayTradeReflections: DayTradeReflection[];
}

const VALID_ACCOUNT_TYPES = new Set<AccountType>([
  '現金',
  '銀行活存',
  '信用卡',
  '投資證券',
  '電子票證',
]);
const VALID_TX_TYPES = new Set<TransactionType>(['expense', 'income', 'transfer']);
const VALID_STOCK_SIDES = new Set<StockSide>(['buy', 'sell', 'dividend']);
const VALID_BLOCK_KINDS = new Set<TimeBlockKind>(['plan', 'log']);
const VALID_MOODS = new Set<DailyReflection['mood']>(['極佳', '平穩', '疲憊', '焦慮']);

/**
 * Parses and validates a JSON backup file produced by buildJsonBackup (or raw LifeOSData).
 */
export function parseJsonBackup(rawText: string): ParsedJsonBackup {
  let root: unknown;
  try {
    root = JSON.parse(rawText);
  } catch {
    throw new Error('JSON 格式無效，請確認檔案為完整的 True North 備份檔。');
  }

  if (!root || typeof root !== 'object' || Array.isArray(root)) {
    throw new Error('備份檔結構錯誤：根節點必須為 JSON 物件。');
  }

  const rootObj = root as Record<string, unknown>;
  const payload =
    rootObj.data && typeof rootObj.data === 'object' && !Array.isArray(rootObj.data)
      ? (rootObj.data as Record<string, unknown>)
      : rootObj;

  const hasRecognizedKey = [
    'accounts',
    'transactions',
    'categories',
    'schedules',
    'timeBlocks',
    'inboxTasks',
    'stocks',
    'stockTrades',
    'stockPrices',
    'stockSettings',
    'marketHolidays',
    'reflections',
    'dayTradeReflections',
  ].some((key) => key in payload);

  if (!hasRecognizedKey) {
    throw new Error('檔案中找不到可識別的 True North 備份資料欄位。');
  }

  const nowIso = new Date().toISOString();

  const rawAccounts = Array.isArray(payload.accounts) ? payload.accounts : [];
  const accounts: Account[] = rawAccounts
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const rawTypeStr = String(item.type ?? '銀行活存');
      const normalizedTypeStr = rawTypeStr === '電子支付' ? '電子票證' : rawTypeStr;
      const rawType = normalizedTypeStr as AccountType;
      const type = VALID_ACCOUNT_TYPES.has(rawType) ? rawType : '銀行活存';
      const parsedCreditLimit =
        item.creditLimit != null && item.creditLimit !== ''
          ? Number(item.creditLimit)
          : undefined;
      return {
        id: String(item.id || `imp-acc-${idx}`),
        name: String(item.name ?? '').trim() || `未命名帳戶 ${idx + 1}`,
        type,
        balance: Number(item.balance ?? 0) || 0,
        ...(type === '信用卡' &&
        parsedCreditLimit !== undefined &&
        Number.isFinite(parsedCreditLimit) &&
        parsedCreditLimit >= 0
          ? { creditLimit: parsedCreditLimit }
          : {}),
        currency: String(item.currency || 'TWD').trim().toUpperCase() || 'TWD',
        note: String(item.note ?? ''),
      };
    });

  const accountTypeMap = new Map<string, AccountType>(
    accounts.map((acc) => [acc.id, acc.type])
  );

  const rawTransactions = Array.isArray(payload.transactions) ? payload.transactions : [];
  const transactions: Transaction[] = rawTransactions
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const rawType = String(item.type ?? 'expense') as TransactionType;
      const type: TransactionType = VALID_TX_TYPES.has(rawType) ? rawType : 'expense';
      const amount = Math.abs(Number(item.amount ?? 0));
      const rawAccId = item.accountId;
      const accountId =
        rawAccId === null || rawAccId === undefined || String(rawAccId).trim() === ''
          ? null
          : String(rawAccId);
      const accountName = item.accountName ? String(item.accountName) : undefined;
      const rawToAccId = item.toAccountId;
      const toAccountId =
        type === 'transfer'
          ? rawToAccId === null || rawToAccId === undefined || String(rawToAccId).trim() === ''
            ? null
            : String(rawToAccId)
          : undefined;
      const toAccountName =
        type === 'transfer' && item.toAccountName ? String(item.toAccountName) : undefined;

      const rawToAmount =
        type === 'transfer' && item.toAmount != null && item.toAmount !== ''
          ? Number(item.toAmount)
          : undefined;
      const rawFxRate =
        item.fxRate != null && item.fxRate !== ''
          ? Number(item.fxRate)
          : undefined;
      const rawCountsAsCashflow =
        typeof item.countsAsCashflow === 'boolean'
          ? item.countsAsCashflow
          : typeof item.counts_as_cashflow === 'boolean'
            ? item.counts_as_cashflow
            : undefined;
      const countsAsCashflow =
        type === 'transfer'
          ? rawCountsAsCashflow !== undefined
            ? rawCountsAsCashflow
            : !(toAccountId && accountTypeMap.get(toAccountId) === '信用卡')
          : true;

      return {
        id: String(item.id || `imp-tx-${idx}`),
        date: String(item.date ?? '').slice(0, 10),
        type,
        amount: Number.isFinite(amount) ? amount : 0,
        ...(rawToAmount !== undefined && Number.isFinite(rawToAmount) && rawToAmount > 0
          ? { toAmount: rawToAmount }
          : {}),
        ...(rawFxRate !== undefined && Number.isFinite(rawFxRate) && rawFxRate > 0
          ? { fxRate: rawFxRate }
          : {}),
        fee: Math.max(0, Number(item.fee ?? 0) || 0),
        accountId,
        ...(accountName ? { accountName } : {}),
        ...(toAccountId !== undefined ? { toAccountId } : {}),
        ...(toAccountName ? { toAccountName } : {}),
        ...(item.stockTradeId ? { stockTradeId: String(item.stockTradeId) } : {}),
        category: String(item.category ?? '').trim() || '其他',
        note: String(item.note ?? ''),
        ...(type === 'transfer' || rawCountsAsCashflow !== undefined
          ? { countsAsCashflow }
          : {}),
        createdAt: String(item.createdAt || nowIso),
        _hasAccountRef: accountId !== null || Boolean(accountName) || 'accountId' in item,
      };
    })
    .filter((tx) => /^\d{4}-\d{2}-\d{2}$/.test(tx.date) && tx.amount > 0 && tx._hasAccountRef)
    .map(({ _hasAccountRef: _ignored, ...tx }) => tx);

  const rawSchedules = Array.isArray(payload.schedules)
    ? payload.schedules
    : Array.isArray(payload.timeBlocks)
    ? payload.timeBlocks
    : [];
  const timeBlocks: TimeBlock[] = rawSchedules
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const rawKind = String(item.kind ?? 'plan') as TimeBlockKind;
      const rawCat = String(item.category ?? '').trim();
      const startSlot = Math.max(0, Math.min(47, Math.round(Number(item.startSlot ?? 18))));
      const endSlot = Math.max(
        startSlot + 1,
        Math.min(48, Math.round(Number(item.endSlot ?? startSlot + 1)))
      );
      return {
        id: String(item.id || `imp-tb-${idx}`),
        date: String(item.date ?? '').slice(0, 10),
        kind: VALID_BLOCK_KINDS.has(rawKind) ? rawKind : 'plan',
        title: String(item.title ?? '').trim() || '未命名行程',
        description: String(item.description ?? ''),
        category: (rawCat || '深度工作') as TimeBlockCategory,
        startSlot,
        endSlot,
        createdAt: String(item.createdAt || nowIso),
      };
    })
    .filter((blk) => /^\d{4}-\d{2}-\d{2}$/.test(blk.date));

  const rawStocks = Array.isArray(payload.stocks)
    ? payload.stocks
    : Array.isArray(payload.stockTrades)
    ? payload.stockTrades
    : [];
  const stockTrades: StockTrade[] = rawStocks
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const rawSide = String(item.side ?? 'buy') as StockSide;
      const shares = Number(item.shares ?? 0);
      const price = Number(item.price ?? 0);
      const rawMarket = String(item.market ?? 'TW').trim().toUpperCase();
      const market: StockTrade['market'] =
        rawMarket === 'US' || rawMarket === 'JP' || rawMarket === 'OTHER'
          ? rawMarket
          : 'TW';
      const currency = String(item.currency ?? 'TWD').trim().toUpperCase() || 'TWD';
      const rawFx = Number(item.fxRate ?? item.fx_rate ?? 1);
      const fxRate = Number.isFinite(rawFx) && rawFx > 0 ? rawFx : 1;
      const rawSession = String(item.session ?? 'regular').trim().toLowerCase();
      const session: StockTrade['session'] = rawSession === 'night' ? 'night' : 'regular';
      const rawTradeTime =
        typeof (item.tradeTime ?? item.trade_time) === 'string' &&
        String(item.tradeTime ?? item.trade_time).trim()
          ? String(item.tradeTime ?? item.trade_time).trim().slice(0, 5)
          : undefined;
      const rawPairId = item.pairId ?? item.pair_id;
      const pairId =
        typeof rawPairId === 'string' && rawPairId.trim()
          ? rawPairId.trim()
          : undefined;
      const rawSettleOverride = item.settleDateOverride ?? item.settle_date_override;
      const settleDateOverride =
        typeof rawSettleOverride === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawSettleOverride.trim().slice(0, 10))
          ? rawSettleOverride.trim().slice(0, 10)
          : undefined;
      const rawSettleSource = String(item.settleDateSource ?? item.settle_date_source ?? 'auto').trim().toLowerCase();
      const settleDateSource: SettleDateSource | undefined =
        rawSettleSource === 'manual' && settleDateOverride ? 'manual' : undefined;
      return {
        id: String(item.id || `imp-st-${idx}`),
        symbol: String(item.symbol ?? '').trim().toUpperCase(),
        name: String(item.name ?? '').trim() || String(item.symbol ?? '').trim().toUpperCase(),
        date: String(item.date ?? '').slice(0, 10),
        side: VALID_STOCK_SIDES.has(rawSide) ? rawSide : 'buy',
        shares: Number.isFinite(shares) ? shares : 0,
        price: Number.isFinite(price) ? price : 0,
        fee: Math.max(0, Number(item.fee ?? 0) || 0),
        tax: Math.max(0, Number(item.tax ?? 0) || 0),
        settleDays: Number(item.settleDays ?? item.settle_days) === 1 ? (1 as const) : (2 as const),
        market,
        currency,
        fxRate,
        ...(rawTradeTime ? { tradeTime: rawTradeTime } : {}),
        session,
        ...(pairId ? { pairId } : {}),
        ...(settleDateOverride ? { settleDateOverride } : {}),
        ...(settleDateSource ? { settleDateSource } : {}),
        note: String(item.note ?? ''),
        createdAt: String(item.createdAt || nowIso),
      };
    })
    .filter(
      (st) =>
        st.symbol &&
        /^\d{4}-\d{2}-\d{2}$/.test(st.date) &&
        st.shares > 0 &&
        st.price > 0
    );

  const stockPrices: Record<string, number> = {};
  if (
    payload.stockPrices &&
    typeof payload.stockPrices === 'object' &&
    !Array.isArray(payload.stockPrices)
  ) {
    for (const [sym, val] of Object.entries(payload.stockPrices as Record<string, unknown>)) {
      const num = Number(val);
      const cleanSym = sym.trim().toUpperCase();
      if (cleanSym && Number.isFinite(num) && num >= 0) {
        stockPrices[cleanSym] = num;
      }
    }
  }

  const rawReflectionsList = Array.isArray(payload.reflections)
    ? payload.reflections
    : payload.reflections && typeof payload.reflections === 'object'
    ? Object.values(payload.reflections as Record<string, unknown>)
    : [];
  const reflections: DailyReflection[] = rawReflectionsList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const rawMood = String(item.mood ?? '平穩') as DailyReflection['mood'];
      const focusScore = Math.max(1, Math.min(5, Math.round(Number(item.focusScore ?? 4) || 4)));
      return {
        date: String(item.date ?? '').slice(0, 10),
        mood: VALID_MOODS.has(rawMood) ? rawMood : '平穩',
        focusScore,
        highlights: String(item.highlights ?? ''),
        timeReview: String(item.timeReview ?? ''),
        tomorrowMit: String(item.tomorrowMit ?? ''),
        updatedAt: String(item.updatedAt || nowIso),
      };
    })
    .filter((ref) => /^\d{4}-\d{2}-\d{2}$/.test(ref.date));

  const rawCategories = Array.isArray(payload.categories) ? payload.categories : [];
  const seenCategoryKeys = new Set<string>();
  const categories: FinanceCategory[] = [];
  rawCategories.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const rawKind = String(rec.kind ?? '');
    if (rawKind !== 'expense' && rawKind !== 'income' && rawKind !== 'timeblock') return;
    const kind: CategoryKind = rawKind;
    const name = String(rec.name ?? '').trim();
    if (!name || name.length > 12 || (kind !== 'timeblock' && isReservedCategory(name))) return;
    const dedupKey = `${kind}:${name}`;
    if (seenCategoryKeys.has(dedupKey)) return;
    seenCategoryKeys.add(dedupKey);
    const sortOrderRaw = Number(rec.sortOrder ?? rec.sort_order ?? idx);
    categories.push({
      id: String(rec.id || `imp-cat-${idx}`),
      kind,
      name,
      sortOrder: Number.isFinite(sortOrderRaw) ? Math.round(sortOrderRaw) : idx,
      createdAt: String(rec.createdAt ?? rec.created_at ?? nowIso),
    });
  });

  const rawStockSettings = Array.isArray(payload.stockSettings)
    ? payload.stockSettings
    : [];
  const stockSettingsMap = new Map<string, StockSetting>();
  for (const item of rawStockSettings) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const cleanSym = String(rec.symbol ?? '').trim().toUpperCase();
    if (!cleanSym) continue;
    stockSettingsMap.set(cleanSym, {
      symbol: cleanSym,
      isLongTerm: Boolean(rec.isLongTerm ?? rec.is_long_term),
    });
  }
  const stockSettings = Array.from(stockSettingsMap.values());

  const rawDayTradeReflectionsList = Array.isArray(payload.dayTradeReflections)
    ? payload.dayTradeReflections
    : payload.dayTradeReflections && typeof payload.dayTradeReflections === 'object'
    ? Object.values(payload.dayTradeReflections as Record<string, unknown>)
    : [];
  const dayTradeReflectionsMap = new Map<string, DayTradeReflection>();
  for (const item of rawDayTradeReflectionsList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const date = String(rec.date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const rawMood = String(rec.mood ?? '平穩') as DayTradeReflection['mood'];
    const rawScore = Number(rec.disciplineScore ?? rec.discipline_score ?? 3);
    const disciplineScore = Math.max(
      1,
      Math.min(5, Math.round(Number.isFinite(rawScore) ? rawScore : 3))
    );
    const rawNotes = rec.symbolNotes ?? rec.symbol_notes;
    const symbolNotes: Record<string, string> = {};
    if (rawNotes && typeof rawNotes === 'object' && !Array.isArray(rawNotes)) {
      for (const [sym, val] of Object.entries(rawNotes as Record<string, unknown>)) {
        const cleanSym = String(sym).trim().toUpperCase();
        const cleanVal = typeof val === 'string' ? val.trim() : String(val ?? '').trim();
        if (cleanSym && cleanVal) {
          symbolNotes[cleanSym] = cleanVal;
        }
      }
    }
    dayTradeReflectionsMap.set(date, {
      date,
      mood: VALID_MOODS.has(rawMood) ? rawMood : '平穩',
      disciplineScore,
      why: String(rec.why ?? ''),
      symbolNotes,
      review: String(rec.review ?? ''),
      improvement: String(rec.improvement ?? ''),
      updatedAt: String(rec.updatedAt ?? rec.updated_at ?? nowIso),
    });
  }
  const dayTradeReflections = Array.from(dayTradeReflectionsMap.values());

  const rawHolidays = Array.isArray(payload.marketHolidays) ? payload.marketHolidays : [];
  const holidayDedup = new Map<string, MarketHoliday>();
  rawHolidays.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const rawMarket = String(rec.market ?? '').trim().toUpperCase();
    if (rawMarket !== 'TW' && rawMarket !== 'US' && rawMarket !== 'JP') return;
    const market: HolidayMarket = rawMarket;
    const holidayDate = String(rec.holidayDate ?? rec.holiday_date ?? '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(holidayDate)) return;
    const key = `${market}:${holidayDate}`;
    if (holidayDedup.has(key)) return;
    holidayDedup.set(key, {
      id: String(rec.id || `imp-hol-${idx}`),
      market,
      holidayDate,
      name: String(rec.name ?? '').trim() || '休市日',
      source: rec.source === 'auto' ? 'auto' : 'manual',
      createdAt: String(rec.createdAt ?? rec.created_at ?? nowIso),
    });
  });
  const marketHolidays = Array.from(holidayDedup.values()).sort((a, b) =>
    a.holidayDate.localeCompare(b.holidayDate)
  );

  return {
    version: String(rootObj.version || '1.0'),
    exportedAt: typeof rootObj.exportedAt === 'string' ? rootObj.exportedAt : undefined,
    accounts,
    transactions,
    categories,
    timeBlocks,
    stockTrades,
    stockPrices,
    stockSettings,
    marketHolidays,
    reflections,
    dayTradeReflections,
  };
}

/**
 * Generates a UTF-8 BOM CSV spreadsheet export combining accounts, transactions,
 * schedules, stock trades, and reflections in cleanly sectioned CSV tables.
 */
export function buildCsvBackup(data: LifeOSData): string {
  const lines: string[] = [];

  const accountNameMap = new Map(data.accounts.map((acc) => [acc.id, acc.name]));

  lines.push('[記帳與轉帳明細 Transactions]');
  lines.push('日期,類型,分類,金額,手續費,來源帳戶,來源帳戶ID,目標帳戶,目標帳戶ID,備註');
  for (const tx of data.transactions) {
    const typeLabel =
      tx.type === 'expense' ? '支出' : tx.type === 'income' ? '收入' : '帳戶互轉';
    const sourceName = tx.accountId
      ? accountNameMap.get(tx.accountId) ?? tx.accountName ?? '已刪除帳戶'
      : `${tx.accountName || '未知帳戶'}(已刪除)`;
    const destName =
      tx.type === 'transfer'
        ? tx.toAccountId
          ? accountNameMap.get(tx.toAccountId) ?? tx.toAccountName ?? '已刪除帳戶'
          : `${tx.toAccountName || '未知帳戶'}(已刪除)`
        : '';

    lines.push(
      [
        tx.date,
        typeLabel,
        tx.category,
        tx.amount,
        tx.fee ?? 0,
        sourceName,
        tx.accountId ?? '',
        destName,
        tx.toAccountId ?? '',
        tx.note ?? '',
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  lines.push('');
  lines.push('[資金帳戶 Accounts]');
  lines.push('帳戶ID,名稱,類型,目前餘額,信用額度,幣別,備註');
  for (const acc of data.accounts) {
    lines.push(
      [
        acc.id,
        acc.name,
        acc.type,
        acc.balance,
        acc.creditLimit ?? '',
        acc.currency,
        acc.note ?? '',
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  lines.push('');
  lines.push('[30分鐘時間軸 Schedules]');
  lines.push('日期,狀態,開始時間,結束時間,分類,標題,備註');
  for (const blk of data.timeBlocks) {
    lines.push(
      [
        blk.date,
        blk.kind === 'plan' ? '計畫中' : '已完成紀錄',
        slotToTime(blk.startSlot),
        slotToTime(blk.endSlot),
        blk.category,
        blk.title,
        blk.description ?? '',
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  lines.push('');
  lines.push('[股票買賣紀錄 Stocks]');
  lines.push('日期,買賣別,代號,名稱,股數,單價,手續費,交易稅,備註,當沖配對ID');
  for (const st of data.stockTrades) {
    lines.push(
      [
        st.date,
        st.side === 'buy' ? '買入' : st.side === 'sell' ? '賣出' : '現金股利',
        st.symbol,
        st.name,
        st.shares,
        st.price,
        st.fee,
        st.tax,
        st.note ?? '',
        st.pairId ?? '',
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  lines.push('');
  lines.push('[每日省思 Reflections]');
  lines.push('日期,心情,專注評分,成就感三件事,落差檢討,明日最重要任務');
  for (const ref of Object.values(data.reflections)) {
    lines.push(
      [
        ref.date,
        ref.mood,
        ref.focusScore,
        ref.highlights,
        ref.timeReview,
        ref.tomorrowMit,
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  lines.push('');
  lines.push('[當沖反思 DayTradeReflections]');
  lines.push('日期,狀態,執行紀律,操作原因,各股理由,結果檢討,下次改進');
  for (const ref of Object.values(data.dayTradeReflections ?? {})) {
    lines.push(
      [
        ref.date,
        ref.mood,
        ref.disciplineScore,
        ref.why,
        JSON.stringify(ref.symbolNotes ?? {}),
        ref.review,
        ref.improvement,
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  // Prefix UTF-8 BOM (\uFEFF) so Excel on Windows/Mac opens Traditional Chinese cleanly
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function triggerDownloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatUserAccountLabel(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex > 0) {
    return trimmed.slice(0, atIndex);
  }
  return trimmed;
}


