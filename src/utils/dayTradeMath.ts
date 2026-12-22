import type { StockTrade } from '../types/lifeos';
import {
  DEFAULT_CURRENCY,
  formatMoney,
  getCurrencyLabelOrder,
  normalizeCurrencyCode,
} from './financeMath';

export interface DayTradeItem {
  date: string;
  symbol: string;
  name: string;
  currency?: string;
  buyShares: number;
  sellShares: number;
  matchedShares: number;
  avgBuyPrice: number;
  avgSellPrice: number;
  feesAndTax: number;
  pnl: number;
}

export interface DayTradeDaySummary {
  date: string;
  stockCount: number;
  totalPnL: number;
  items: DayTradeItem[];
}

export interface DayTradeSymbolSummary {
  symbol: string;
  name: string;
  totalPnL: number;
  dayCount: number;
}

export interface DayTradeOverallSummary {
  totalProfit: number;
  totalLoss: number;
  netPnL: number;
  tradingDays: number;
  winDays: number;
  lossDays: number;
  winRate: number;
}

export interface DayTradePnLResult {
  days: DayTradeDaySummary[];
  bySymbol: DayTradeSymbolSummary[];
  summary: DayTradeOverallSummary;
}

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatDayTradeIntCurrency(
  value: number,
  currency = DEFAULT_CURRENCY
): string {
  return formatMoney(value, currency, true);
}

export function formatDayTradeAvgPrice(value: number): string {
  const rounded = round2(value);
  return rounded.toLocaleString('zh-TW', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Computes day-trade P&L from stock buy/sell trades.
 * - Ignores cash dividends.
 * - Groups by (date, symbol) without considering intra-day order.
 * - Matched shares M = min(B, S); ignored if M <= 0.
 * - PnL = M * (sellAvg - buyAvg) - buyFee * (M / B) - sellFee * (M / S) - sellTax * (M / S).
 */
export function computeDayTradePnL(
  trades: StockTrade[],
  monthFilter?: string
): DayTradePnLResult {
  interface DaySymbolBucket {
    date: string;
    symbol: string;
    name: string;
    currency: string;
    buyShares: number;
    buyGross: number;
    buyFee: number;
    sellShares: number;
    sellGross: number;
    sellFee: number;
    sellTax: number;
  }

  const buckets = new Map<string, DaySymbolBucket>();

  for (const t of trades) {
    if (t.side !== 'buy' && t.side !== 'sell') continue;
    if (!t.date || !t.symbol) continue;
    if (monthFilter && !t.date.startsWith(monthFilter)) continue;
    if (
      !Number.isFinite(t.shares) ||
      !Number.isFinite(t.price) ||
      t.shares <= 0 ||
      t.price <= 0
    ) {
      continue;
    }

    const sym = t.symbol.trim().toUpperCase();
    const cur = normalizeCurrencyCode(t.currency);
    const key = `${t.date}\u0000${sym}\u0000${cur}`;
    const bucket = buckets.get(key) ?? {
      date: t.date,
      symbol: sym,
      name: t.name?.trim() || sym,
      currency: cur,
      buyShares: 0,
      buyGross: 0,
      buyFee: 0,
      sellShares: 0,
      sellGross: 0,
      sellFee: 0,
      sellTax: 0,
    };

    if (t.name?.trim()) {
      bucket.name = t.name.trim();
    }

    const safeFee = Number.isFinite(t.fee) && t.fee > 0 ? t.fee : 0;
    const safeTax = Number.isFinite(t.tax) && t.tax > 0 ? t.tax : 0;

    if (t.side === 'buy') {
      bucket.buyShares += t.shares;
      bucket.buyGross += t.shares * t.price;
      bucket.buyFee += safeFee;
    } else {
      bucket.sellShares += t.shares;
      bucket.sellGross += t.shares * t.price;
      bucket.sellFee += safeFee;
      bucket.sellTax += safeTax;
    }

    buckets.set(key, bucket);
  }

  const daysMap = new Map<string, DayTradeItem[]>();

  for (const b of buckets.values()) {
    const matchedShares = Math.min(b.buyShares, b.sellShares);
    if (matchedShares <= 0) continue;

    const exactBuyAvg = b.buyGross / b.buyShares;
    const exactSellAvg = b.sellGross / b.sellShares;
    const buyRatio = matchedShares / b.buyShares;
    const sellRatio = matchedShares / b.sellShares;

    const exactFeesAndTax =
      b.buyFee * buyRatio + b.sellFee * sellRatio + b.sellTax * sellRatio;
    const exactPnl =
      matchedShares * (exactSellAvg - exactBuyAvg) - exactFeesAndTax;

    const item: DayTradeItem = {
      date: b.date,
      symbol: b.symbol,
      name: b.name,
      currency: b.currency,
      buyShares: b.buyShares,
      sellShares: b.sellShares,
      matchedShares,
      avgBuyPrice: round2(exactBuyAvg),
      avgSellPrice: round2(exactSellAvg),
      feesAndTax: round2(exactFeesAndTax),
      pnl: round2(exactPnl),
    };

    const list = daysMap.get(b.date) ?? [];
    list.push(item);
    daysMap.set(b.date, list);
  }

  const days: DayTradeDaySummary[] = Array.from(daysMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, items]) => {
      items.sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl) || a.symbol.localeCompare(b.symbol));
      const totalPnL = round2(items.reduce((sum, it) => sum + it.pnl, 0));
      return {
        date,
        stockCount: items.length,
        totalPnL,
        items,
      };
    });

  const symbolMap = new Map<
    string,
    { symbol: string; name: string; totalPnL: number; dayCount: number }
  >();
  for (const day of days) {
    for (const item of day.items) {
      const existing = symbolMap.get(item.symbol) ?? {
        symbol: item.symbol,
        name: item.name,
        totalPnL: 0,
        dayCount: 0,
      };
      existing.name = item.name || existing.name;
      existing.totalPnL = round2(existing.totalPnL + item.pnl);
      existing.dayCount += 1;
      symbolMap.set(item.symbol, existing);
    }
  }

  const bySymbol: DayTradeSymbolSummary[] = Array.from(
    symbolMap.values()
  ).sort(
    (a, b) =>
      Math.abs(b.totalPnL) - Math.abs(a.totalPnL) ||
      a.symbol.localeCompare(b.symbol)
  );

  let totalProfit = 0;
  let totalLoss = 0;
  let netPnL = 0;
  let winDays = 0;
  let lossDays = 0;

  for (const day of days) {
    netPnL = round2(netPnL + day.totalPnL);
    if (day.totalPnL > 0) {
      winDays += 1;
      totalProfit = round2(totalProfit + day.totalPnL);
    } else if (day.totalPnL < 0) {
      lossDays += 1;
      totalLoss = round2(totalLoss + Math.abs(day.totalPnL));
    }
  }

  const tradingDays = days.length;
  const winRate = tradingDays > 0 ? round2((winDays / tradingDays) * 100) : 0;

  return {
    days,
    bySymbol,
    summary: {
      totalProfit,
      totalLoss,
      netPnL,
      tradingDays,
      winDays,
      lossDays,
      winRate,
    },
  };
}

/**
 * Computes day-trade P&L strictly grouped by trade currency without cross-currency summing.
 */
export function computeDayTradePnLByCurrency(
  trades: StockTrade[],
  monthFilter?: string
): {
  currencies: string[];
  byCurrency: Record<string, DayTradePnLResult>;
} {
  const grouped = new Map<string, StockTrade[]>();
  for (const t of trades) {
    if (t.side !== 'buy' && t.side !== 'sell') continue;
    const cur = normalizeCurrencyCode(t.currency);
    const list = grouped.get(cur) ?? [];
    list.push(t);
    grouped.set(cur, list);
  }

  const currencies = getCurrencyLabelOrder(
    grouped.size > 0 ? Array.from(grouped.keys()) : [DEFAULT_CURRENCY]
  );
  const byCurrency: Record<string, DayTradePnLResult> = {};
  for (const code of currencies) {
    byCurrency[code] = computeDayTradePnL(grouped.get(code) ?? [], monthFilter);
  }
  return { currencies, byCurrency };
}

/**
 * Collects unique YYYY-MM months that contain buy/sell stock trades plus currentMonth,
 * sorted descending (newest first).
 */
export function buildDayTradeAvailableMonths(
  trades: StockTrade[],
  currentMonth: string
): string[] {
  const months = new Set<string>();
  if (/^\d{4}-\d{2}$/.test(currentMonth)) {
    months.add(currentMonth);
  }
  for (const t of trades) {
    if (t.side !== 'buy' && t.side !== 'sell') continue;
    const ym = t.date?.slice(0, 7);
    if (ym && /^\d{4}-\d{2}$/.test(ym)) {
      months.add(ym);
    }
  }
  return Array.from(months).sort((a, b) => b.localeCompare(a));
}

export interface DayTradeBarPoint {
  day: number;
  date: string;
  pnl: number | null;
}

/**
 * Builds 1..lastDay bar chart points for the given YYYY-MM month.
 * Days without day trades have pnl = null so no bar is drawn.
 */
export function buildMonthlyDayTradeBars(
  days: DayTradeDaySummary[],
  monthFilter: string
): DayTradeBarPoint[] {
  const [yStr, mStr] = monthFilter.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return [];
  }
  const daysInMonth = new Date(year, month, 0).getDate();
  const dayMap = new Map<string, number>();
  for (const d of days) {
    dayMap.set(d.date, d.totalPnL);
  }

  const points: DayTradeBarPoint[] = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    const date = `${monthFilter}-${String(d).padStart(2, '0')}`;
    const pnl = dayMap.has(date) ? dayMap.get(date)! : null;
    points.push({ day: d, date, pnl });
  }
  return points;
}
