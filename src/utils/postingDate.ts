import type {
  Account,
  HolidayMarket,
  MarketHoliday,
  StockMarket,
  StockTrade,
  Transaction,
} from '../types/lifeos';

export type HolidayDateListInput =
  | ReadonlyArray<string | Pick<MarketHoliday, 'holidayDate'>>
  | ReadonlySet<string>
  | null
  | undefined;

export type MarketHolidaysByMarketInput =
  | ReadonlyMap<StockMarket | HolidayMarket, HolidayDateListInput>
  | Readonly<Partial<Record<StockMarket | HolidayMarket, HolidayDateListInput>>>
  | ReadonlyArray<MarketHoliday>
  | null
  | undefined;

const DEFAULT_CURRENCY_CODE = 'TWD';
const DAY_TRADE_PNL_CATEGORY_NAME = '當沖損益';

function roundMoney2Internal(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function normalizeCurrencyInternal(raw?: string | null): string {
  const cleaned = (raw ?? '').trim().toUpperCase();
  return cleaned || DEFAULT_CURRENCY_CODE;
}

/**
 * 取得台灣時區 (Asia/Taipei) 的今日 YYYY-MM-DD 字串。
 */
export function getTaipeiToday(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

function parseUtcDateInternal(
  dateStr: string
): Date | null {
  const clean = (dateStr ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return dt;
}

function formatUtcDateInternal(dt: Date): string {
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeHolidayDateSet(
  holidays?: HolidayDateListInput
): Set<string> {
  const set = new Set<string>();
  if (!holidays) return set;
  if (holidays instanceof Set) {
    for (const d of holidays) {
      const clean = String(d ?? '').trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) set.add(clean);
    }
    return set;
  }
  for (const item of holidays as ReadonlyArray<string | Pick<MarketHoliday, 'holidayDate'>>) {
    const raw = typeof item === 'string' ? item : item?.holidayDate;
    const clean = String(raw ?? '').trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) set.add(clean);
  }
  return set;
}

export function buildHolidayDateMap(
  marketHolidays: ReadonlyArray<MarketHoliday> = []
): Map<HolidayMarket, Set<string>> {
  const map = new Map<HolidayMarket, Set<string>>([
    ['TW', new Set<string>()],
    ['US', new Set<string>()],
    ['JP', new Set<string>()],
  ]);
  for (const h of marketHolidays) {
    if (!h || !h.holidayDate) continue;
    if (h.market !== 'TW' && h.market !== 'US' && h.market !== 'JP') continue;
    const clean = String(h.holidayDate).trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) continue;
    map.get(h.market)!.add(clean);
  }
  return map;
}

export function getHolidaysForMarket(
  holidaysByMarket?: MarketHolidaysByMarketInput,
  market?: StockMarket | null
): Set<string> {
  if (!holidaysByMarket) return new Set<string>();
  const resolvedMarket = (market || 'TW') as StockMarket;
  if (Array.isArray(holidaysByMarket)) {
    const set = new Set<string>();
    for (const h of holidaysByMarket) {
      if (h && h.market === resolvedMarket && h.holidayDate) {
        const clean = String(h.holidayDate).trim().slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) set.add(clean);
      }
    }
    return set;
  }
  if (holidaysByMarket instanceof Map) {
    return normalizeHolidayDateSet(holidaysByMarket.get(resolvedMarket));
  }
  return normalizeHolidayDateSet(
    (holidaysByMarket as Partial<Record<StockMarket, HolidayDateListInput>>)[resolvedMarket]
  );
}

export function isMarketHoliday(
  dateStr: string,
  holidays?: HolidayDateListInput
): boolean {
  const clean = String(dateStr ?? '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  return normalizeHolidayDateSet(holidays).has(clean);
}

/**
 * 計算交割日：跳過週六、週日與指定市場的休市日。
 * 若交易日本身就是休市日，視為從下一個營業日（T0）開始起算 T+N。
 */
export function computeSettleDate(
  tradeDate: string,
  settleDays: number,
  holidays?: HolidayDateListInput
): string {
  const dt = parseUtcDateInternal(tradeDate);
  if (!dt) return tradeDate;

  const holidaySet = normalizeHolidayDateSet(holidays);
  const isNonBusinessDay = (d: Date) => {
    const weekday = d.getUTCDay();
    if (weekday === 0 || weekday === 6) return true;
    return holidaySet.has(formatUtcDateInternal(d));
  };

  // 若交易日本身在休市日清單內，先往後找下一個營業日作為起算日
  const cleanTradeDate = formatUtcDateInternal(dt);
  if (holidaySet.has(cleanTradeDate)) {
    do {
      dt.setUTCDate(dt.getUTCDate() + 1);
    } while (isNonBusinessDay(dt));
  }

  let remaining = Number.isFinite(settleDays)
    ? Math.max(0, Math.floor(settleDays))
    : 0;
  while (remaining > 0) {
    dt.setUTCDate(dt.getUTCDate() + 1);
    if (!isNonBusinessDay(dt)) {
      remaining -= 1;
    }
  }

  return formatUtcDateInternal(dt);
}

/**
 * 從指定 YYYY-MM-DD 日期往後推 n 個營業日。
 * 注意：僅跳過週六與週日，不處理國定假日（完整市場休市日請改用 computeSettleDate）。
 */
export function addBusinessDays(dateStr: string, n: number): string {
  return computeSettleDate(dateStr, n);
}

export function resolveStockSettleDays(
  trade?: Pick<StockTrade, 'settleDays'> | null
): 1 | 2 {
  const rawSettle = trade?.settleDays;
  if (rawSettle != null && Number.isFinite(Number(rawSettle))) {
    return Number(rawSettle) === 1 ? 1 : 2;
  }
  return 2;
}

export function buildStockTradeMap(
  stockTrades: StockTrade[]
): Map<string, StockTrade> {
  const map = new Map<string, StockTrade>();
  for (const st of stockTrades) {
    if (st.id) map.set(st.id, st);
  }
  return map;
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
    const cur = normalizeCurrencyInternal(t.currency);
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
 * Identifies linked '投資交易' transactions that already represent ONLY the remainder
 * shares of an asymmetric day-trade pair (not legacy full-leg transactions), so they are
 * not double-excluded when computing cashflow statistics and effective cashflows.
 */
export function buildDayTradeRemainderTxIds(
  transactions: Transaction[],
  stockTrades: StockTrade[]
): Set<string> {
  const remainderIds = new Set<string>();
  if (transactions.length === 0 || stockTrades.length === 0) return remainderIds;

  const stockById = new Map<string, StockTrade>();
  const pairsByPairId = new Map<string, { buy?: StockTrade; sell?: StockTrade }>();
  for (const st of stockTrades) {
    stockById.set(st.id, st);
    if (!st.pairId) continue;
    const entry = pairsByPairId.get(st.pairId) ?? {};
    if (st.side === 'buy') entry.buy = st;
    else if (st.side === 'sell') entry.sell = st;
    pairsByPairId.set(st.pairId, entry);
  }

  const pairBuyIdsWithNetTx = new Set<string>();
  for (const tx of transactions) {
    if (tx.category === DAY_TRADE_PNL_CATEGORY_NAME && tx.stockTradeId) {
      pairBuyIdsWithNetTx.add(tx.stockTradeId);
    }
  }

  for (const tx of transactions) {
    if (!tx.stockTradeId || tx.category === DAY_TRADE_PNL_CATEGORY_NAME) continue;
    const trade = stockById.get(tx.stockTradeId);
    if (!trade?.pairId) continue;
    const pair = pairsByPairId.get(trade.pairId);
    if (!pair?.buy || !pair?.sell) continue;
    if (Math.abs(pair.buy.shares - pair.sell.shares) <= 1e-9) continue;

    if (pairBuyIdsWithNetTx.has(pair.buy.id)) {
      remainderIds.add(tx.id);
      continue;
    }

    const fx =
      trade.fxRate != null && Number.isFinite(trade.fxRate) && trade.fxRate > 0
        ? trade.fxRate
        : 1;
    if (trade.side === 'buy' && pair.buy.shares > pair.sell.shares) {
      const remShares = pair.buy.shares - pair.sell.shares;
      const ratio = remShares / pair.buy.shares;
      const fullCost =
        pair.buy.shares * pair.buy.price + (pair.buy.fee ?? 0) + (pair.buy.tax ?? 0);
      const expectedRem = roundMoney2Internal(fullCost * ratio * fx);
      if (Math.abs(tx.amount - expectedRem) <= 1) {
        remainderIds.add(tx.id);
      }
    } else if (trade.side === 'sell' && pair.sell.shares > pair.buy.shares) {
      const remShares = pair.sell.shares - pair.buy.shares;
      const ratio = remShares / pair.sell.shares;
      const fullProceeds =
        pair.sell.shares * pair.sell.price - (pair.sell.fee ?? 0) - (pair.sell.tax ?? 0);
      const expectedRem = roundMoney2Internal(fullProceeds * ratio * fx);
      if (Math.abs(tx.amount - expectedRem) <= 1) {
        remainderIds.add(tx.id);
      }
    }
  }

  return remainderIds;
}

/**
 * 計算單筆股票交易的實際交割日：
 * 1. 若有手動指定交割日 (settleDateOverride) 且未設定為 'auto'，優先回傳手動交割日。
 * 2. 現金股利 (dividend) 沿用發放日 (trade.date)。
 * 3. 其餘依市場別套用 computeSettleDate(成交日, settleDays ?? 2, 該市場休市日)。
 */
export function resolveTradeSettleDate(
  trade?: Pick<
    StockTrade,
    'date' | 'side' | 'settleDays' | 'market' | 'settleDateOverride' | 'settleDateSource'
  > | null,
  holidaysByMarket?: MarketHolidaysByMarketInput
): string {
  if (!trade || !trade.date) return '';
  if (trade.side === 'dividend') return trade.date;

  const cleanOverride =
    typeof trade.settleDateOverride === 'string'
      ? trade.settleDateOverride.trim().slice(0, 10)
      : '';
  if (
    cleanOverride &&
    /^\d{4}-\d{2}-\d{2}$/.test(cleanOverride) &&
    trade.settleDateSource !== 'auto'
  ) {
    return cleanOverride;
  }

  const days = resolveStockSettleDays(trade);
  const marketHolidays = getHolidaysForMarket(holidaysByMarket, trade.market);
  return computeSettleDate(trade.date, days, marketHolidays);
}

/**
 * 計算單筆交易的入帳日（交割日）：
 * - 若交易有 stockTradeId 且對應股票存在（買進／賣出）：優先採用手動指定交割日，否則依市場休市日推算 computeSettleDate。
 * - 現金股利（dividend）沿用股票發放日（trade.date）。
 * - 其他非股票交易：入帳日 = 交易本身的 date。
 */
export function getPostingDate(
  tx: Pick<Transaction, 'date' | 'stockTradeId'>,
  stockById: ReadonlyMap<string, StockTrade>,
  holidaysByMarket?: MarketHolidaysByMarketInput
): string {
  if (!tx.stockTradeId) return tx.date;
  const trade = stockById.get(tx.stockTradeId);
  if (!trade || !trade.date) return tx.date;
  return resolveTradeSettleDate(trade, holidaysByMarket) || tx.date;
}

export interface EffectiveCashflow {
  id: string;
  accountId: string | null | undefined;
  type: 'income' | 'expense';
  amount: number;
  delta: number;
  postingDate: string;
  tradeDate: string;
  category: string;
  isVirtualDayTradeNet: boolean;
  isStockLinked: boolean;
  sourceTxId?: string;
}

/**
 * 依入帳規則建立所有實際影響帳戶餘額的現金流：
 * 1. 先以 computeDayTradeExclusions 找出每組當沖配對股數 M 與淨損益 NET。
 * 2. 當沖配對部分（excludedRatio）的買賣連動交易不產生現金流，不計入餘額。
 * 3. 每組當沖只產生一筆「當沖淨損益」現金流（若資料庫尚未單獨存成當沖損益交易，則產生虛擬現金流；NET === 0 時不產生），
 *    入帳日 = addBusinessDays(成交日, settleDays ?? 2)。
 * 4. 非當沖連動交易（剩餘股數、跨日買賣）保留原金額／剩餘比例，入帳日 = addBusinessDays(成交日, settleDays ?? 2)；股利入帳日 = 發放日。
 * 5. 一般（非股票）交易入帳日 = 交易本身的 date。
 */
export function buildEffectiveCashflows(params: {
  transactions: Transaction[];
  stockTrades: StockTrade[] | ReadonlyMap<string, StockTrade>;
  accountCurrencyMap?: ReadonlyMap<string, string>;
  dayTradeExclusions?: ReadonlyMap<string, number>;
  remainderTxIds?: ReadonlySet<string>;
  holidaysByMarket?: MarketHolidaysByMarketInput;
}): EffectiveCashflow[] {
  const { transactions, accountCurrencyMap, holidaysByMarket } = params;
  const tradesList: StockTrade[] = Array.isArray(params.stockTrades)
    ? params.stockTrades
    : Array.from(params.stockTrades.values());
  const stockById: ReadonlyMap<string, StockTrade> = Array.isArray(
    params.stockTrades
  )
    ? buildStockTradeMap(params.stockTrades)
    : params.stockTrades;

  const exclusions =
    params.dayTradeExclusions ?? computeDayTradeExclusions(tradesList);
  const remainderTxIds =
    params.remainderTxIds ??
    buildDayTradeRemainderTxIds(transactions, tradesList);

  const stockBuckets = new Map<
    string,
    {
      date: string;
      symbol: string;
      currency: string;
      buys: StockTrade[];
      sells: StockTrade[];
    }
  >();

  for (const st of tradesList) {
    if (st.side !== 'buy' && st.side !== 'sell') continue;
    if (!st.date || !st.symbol) continue;
    const sym = st.symbol.trim().toUpperCase();
    const cur = normalizeCurrencyInternal(st.currency);
    const key = `${st.date}\u0000${sym}\u0000${cur}`;
    const bucket = stockBuckets.get(key) ?? {
      date: st.date,
      symbol: sym,
      currency: cur,
      buys: [],
      sells: [],
    };
    if (st.side === 'buy') bucket.buys.push(st);
    else bucket.sells.push(st);
    stockBuckets.set(key, bucket);
  }

  const cashflows: EffectiveCashflow[] = [];
  const candidateGroups = new Map<string, Transaction[]>();

  const pushDirectTxCashflow = (tx: Transaction) => {
    if (tx.type === 'transfer') {
      const fee = tx.fee ?? 0;
      const outAmt = roundMoney2Internal(tx.amount + fee);
      if (outAmt > 0) {
        cashflows.push({
          id: `${tx.id}:out`,
          accountId: tx.accountId,
          type: 'expense',
          amount: outAmt,
          delta: -outAmt,
          postingDate: tx.date,
          tradeDate: tx.date,
          category: tx.category,
          isVirtualDayTradeNet: false,
          isStockLinked: false,
          sourceTxId: tx.id,
        });
      }
      const destAmt = roundMoney2Internal(
        tx.toAmount != null && Number.isFinite(tx.toAmount)
          ? tx.toAmount
          : tx.amount
      );
      if (destAmt > 0 && tx.toAccountId) {
        cashflows.push({
          id: `${tx.id}:in`,
          accountId: tx.toAccountId,
          type: 'income',
          amount: destAmt,
          delta: destAmt,
          postingDate: tx.date,
          tradeDate: tx.date,
          category: tx.category,
          isVirtualDayTradeNet: false,
          isStockLinked: false,
          sourceTxId: tx.id,
        });
      }
      return;
    }

    const trade = tx.stockTradeId ? stockById.get(tx.stockTradeId) : undefined;
    const postingDate = getPostingDate(tx, stockById, holidaysByMarket);
    const tradeDate = trade?.date || tx.date;
    const delta = tx.type === 'income' ? tx.amount : -tx.amount;
    cashflows.push({
      id: tx.id,
      accountId: tx.accountId,
      type: tx.type,
      amount: tx.amount,
      delta,
      postingDate,
      tradeDate,
      category: tx.category,
      isVirtualDayTradeNet: false,
      isStockLinked: Boolean(trade),
      sourceTxId: tx.id,
    });
  };

  for (const tx of transactions) {
    if (tx.type === 'transfer') {
      pushDirectTxCashflow(tx);
      continue;
    }

    if (remainderTxIds.has(tx.id)) {
      pushDirectTxCashflow(tx);
      continue;
    }

    const trade = tx.stockTradeId ? stockById.get(tx.stockTradeId) : undefined;
    const ratio = trade ? exclusions.get(trade.id) ?? 0 : 0;

    if (
      trade &&
      (trade.side === 'buy' || trade.side === 'sell') &&
      ratio > 0 &&
      trade.date &&
      trade.symbol
    ) {
      const sym = trade.symbol.trim().toUpperCase();
      const cur = normalizeCurrencyInternal(trade.currency);
      const key = `${trade.date}\u0000${sym}\u0000${cur}`;
      const list = candidateGroups.get(key) ?? [];
      list.push(tx);
      candidateGroups.set(key, list);
      continue;
    }

    pushDirectTxCashflow(tx);
  }

  for (const [key, groupTxs] of candidateGroups.entries()) {
    const bucket = stockBuckets.get(key);
    const hasBuyLinked = groupTxs.some(
      (tx) =>
        tx.category !== DAY_TRADE_PNL_CATEGORY_NAME &&
        stockById.get(tx.stockTradeId ?? '')?.side === 'buy'
    );
    const hasSellLinked = groupTxs.some(
      (tx) =>
        tx.category !== DAY_TRADE_PNL_CATEGORY_NAME &&
        stockById.get(tx.stockTradeId ?? '')?.side === 'sell'
    );
    const hasDayTradePnlTx = groupTxs.some(
      (tx) => tx.category === DAY_TRADE_PNL_CATEGORY_NAME
    );

    const canMerge =
      Boolean(bucket) &&
      (bucket?.buys.length ?? 0) > 0 &&
      (bucket?.sells.length ?? 0) > 0 &&
      (hasDayTradePnlTx || (hasBuyLinked && hasSellLinked));

    if (!canMerge || !bucket) {
      for (const tx of groupTxs) {
        pushDirectTxCashflow(tx);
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
        pushDirectTxCashflow(tx);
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
      ? normalizeCurrencyInternal(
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
    const signedNetPnL = roundMoney2Internal(rawNetPnL * effectiveFxRate);

    const repTrade =
      bucket.sells.find((t) => Boolean(t.settleDateOverride) && t.settleDateSource !== 'auto') ??
      bucket.buys.find((t) => Boolean(t.settleDateOverride) && t.settleDateSource !== 'auto') ??
      bucket.sells[0] ??
      bucket.buys[0];
    const netPostingDate =
      resolveTradeSettleDate(repTrade, holidaysByMarket) ||
      addBusinessDays(bucket.date, resolveStockSettleDays(repTrade));

    if (hasDayTradePnlTx) {
      for (const tx of groupTxs) {
        if (tx.category !== DAY_TRADE_PNL_CATEGORY_NAME) continue;
        if (!tx.amount || tx.amount <= 0) continue;
        const postingDate = getPostingDate(tx, stockById, holidaysByMarket);
        const cfType: 'income' | 'expense' = tx.type === 'income' ? 'income' : 'expense';
        const delta = cfType === 'income' ? tx.amount : -tx.amount;
        cashflows.push({
          id: tx.id,
          accountId: tx.accountId,
          type: cfType,
          amount: tx.amount,
          delta,
          postingDate,
          tradeDate: bucket.date,
          category: DAY_TRADE_PNL_CATEGORY_NAME,
          isVirtualDayTradeNet: false,
          isStockLinked: true,
          sourceTxId: tx.id,
        });
      }
    } else if (Math.abs(signedNetPnL) > 1e-9 && repTx.accountId) {
      cashflows.push({
        id: `virtual-dt:${key}`,
        accountId: repTx.accountId,
        type: signedNetPnL >= 0 ? 'income' : 'expense',
        amount: Math.abs(signedNetPnL),
        delta: signedNetPnL,
        postingDate: netPostingDate,
        tradeDate: bucket.date,
        category: DAY_TRADE_PNL_CATEGORY_NAME,
        isVirtualDayTradeNet: true,
        isStockLinked: true,
      });
    }

    // Matched portions of buy/sell trades contribute 0 cashflow; only excess shares remain.
    for (const tx of groupTxs) {
      if (tx.category === DAY_TRADE_PNL_CATEGORY_NAME) continue;
      const trade = tx.stockTradeId ? stockById.get(tx.stockTradeId) : undefined;
      if (!trade) continue;
      const ratio = exclusions.get(trade.id) ?? 0;
      if (ratio >= 1 - 1e-9) continue;

      const remAmount = roundMoney2Internal(tx.amount * (1 - ratio));
      if (remAmount <= 0) continue;

      const postingDate = getPostingDate(tx, stockById, holidaysByMarket);
      const cfType: 'income' | 'expense' = tx.type === 'income' ? 'income' : 'expense';
      const delta = cfType === 'income' ? remAmount : -remAmount;
      cashflows.push({
        id: `${tx.id}__remainder`,
        accountId: tx.accountId,
        type: cfType,
        amount: remAmount,
        delta,
        postingDate,
        tradeDate: trade.date || tx.date,
        category: tx.category,
        isVirtualDayTradeNet: false,
        isStockLinked: true,
        sourceTxId: tx.id,
      });
    }
  }

  return cashflows;
}

export interface AccountBalanceSnapshot {
  accountId: string;
  settledBalance: number;
  pendingSettlement: number;
  pendingCount: number;
  totalCalculated: number;
  rawBalance: number;
  balanceDiff: number;
}

export function computeAccountBalancesFromCashflows(
  accounts: Account[],
  cashflows: EffectiveCashflow[],
  today: string = getTaipeiToday()
): Map<string, AccountBalanceSnapshot> {
  const settledMap = new Map<string, number>();
  const pendingMap = new Map<string, number>();
  const pendingCountMap = new Map<string, number>();

  for (const acc of accounts) {
    settledMap.set(acc.id, 0);
    pendingMap.set(acc.id, 0);
    pendingCountMap.set(acc.id, 0);
  }

  for (const cf of cashflows) {
    if (!cf.accountId || !Number.isFinite(cf.delta) || cf.delta === 0) continue;
    if (cf.postingDate > today) {
      pendingMap.set(cf.accountId, (pendingMap.get(cf.accountId) ?? 0) + cf.delta);
      pendingCountMap.set(
        cf.accountId,
        (pendingCountMap.get(cf.accountId) ?? 0) + 1
      );
    } else {
      settledMap.set(cf.accountId, (settledMap.get(cf.accountId) ?? 0) + cf.delta);
    }
  }

  const result = new Map<string, AccountBalanceSnapshot>();
  for (const acc of accounts) {
    const settledBalance = roundMoney2Internal(settledMap.get(acc.id) ?? 0);
    const pendingSettlement = roundMoney2Internal(pendingMap.get(acc.id) ?? 0);
    const pendingCount = pendingCountMap.get(acc.id) ?? 0;
    const totalCalculated = roundMoney2Internal(settledBalance + pendingSettlement);
    const balanceDiff = roundMoney2Internal(totalCalculated - acc.balance);
    result.set(acc.id, {
      accountId: acc.id,
      settledBalance,
      pendingSettlement,
      pendingCount,
      totalCalculated,
      rawBalance: acc.balance,
      balanceDiff,
    });
  }

  return result;
}
