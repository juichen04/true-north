export type ThemeMode = 'light' | 'dark';

export type ModuleTab = 'timeboxing' | 'finance' | 'stocks' | 'reflection' | 'settings';

export type TimeBlockKind = 'plan' | 'log';

export type TimeBlockCategory = string;

export interface TimeBlock {
  id: string;
  date: string; // YYYY-MM-DD
  kind: TimeBlockKind;
  title: string;
  description?: string;
  category: TimeBlockCategory;
  startSlot: number; // 0..47 (0 = 00:00, 1 = 00:30, ..., 47 = 23:30)
  endSlot: number; // 1..48 (exclusive, e.g. startSlot=18, endSlot=21 => 09:00-10:30)
  createdAt: string;
}

export interface CopiedTimeBlock {
  title: string;
  description: string;
  category: TimeBlockCategory;
  kind: TimeBlockKind;
  durationSlots: number;
  originalStartSlot: number;
}

export type AccountType = '現金' | '銀行活存' | '信用卡' | '投資證券' | '電子票證';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  balance: number;
  creditLimit?: number;
  currency: string;
  note?: string;
}

export type TransactionType = 'expense' | 'income' | 'transfer';

export type CategoryKind = 'expense' | 'income' | 'timeblock';

export interface FinanceCategory {
  id: string;
  kind: CategoryKind;
  name: string;
  sortOrder: number;
  createdAt: string;
}

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  type: TransactionType;
  amount: number; // positive number (source amount for transfer)
  toAmount?: number; // destination credited amount for cross-currency transfer
  fxRate?: number; // exchange rate (1 source currency = fxRate destination currency)
  fee?: number; // transfer fee deducted from source account
  accountId: string | null; // primary account (or source account for transfer), null if deleted
  accountName?: string; // snapshot of primary/source account name
  toAccountId?: string | null; // destination account for transfer, null if deleted
  toAccountName?: string; // snapshot of destination account name
  stockTradeId?: string; // linked stock trade id (cascade delete)
  category: string;
  note?: string;
  countsAsCashflow?: boolean; // for transfer: whether to include in income/expense cashflow stats (defaults to true, except false for credit card repayments)
  createdAt: string;
}

export type StockSide = 'buy' | 'sell' | 'dividend';

export type StockMarket = 'TW' | 'US' | 'JP' | 'OTHER';

export type StockSession = 'regular' | 'night';

export type HolidayMarket = 'TW' | 'US' | 'JP';

export type HolidaySource = 'auto' | 'manual';

export type SettleDateSource = 'auto' | 'manual';

export interface MarketHoliday {
  id: string;
  market: HolidayMarket;
  holidayDate: string; // YYYY-MM-DD
  name: string;
  source: HolidaySource;
  createdAt: string;
}

export interface StockTrade {
  id: string;
  symbol: string; // e.g. '2330'
  name: string; // e.g. '台積電'
  date: string; // YYYY-MM-DD
  side: StockSide;
  shares: number;
  price: number;
  fee: number;
  tax: number;
  settleDays?: 1 | 2;
  market?: StockMarket;
  currency?: string;
  fxRate?: number;
  tradeTime?: string; // HH:MM or HH:MM:SS (optional)
  session?: StockSession;
  pairId?: string | null; // shared UUID linking buy & sell legs of a day-trade pair
  settleDateOverride?: string | null; // YYYY-MM-DD manual override
  settleDateSource?: SettleDateSource; // 'auto' | 'manual'
  note?: string;
  createdAt: string;
}

export interface StockSetting {
  symbol: string;
  isLongTerm: boolean;
}

export interface StockHolding {
  symbol: string;
  name: string;
  market: StockMarket;
  currency: string;
  shares: number;
  avgCost: number;
  totalInvested: number;
  realizedPnL: number;
  currentPrice: number;
  marketValue: number;
  unrealizedPnL: number;
  unrealizedReturnPct: number;
  isLongTerm: boolean;
}

export type ReflectionMood = '極佳' | '平穩' | '疲憊' | '焦慮';

export interface DailyReflection {
  date: string; // YYYY-MM-DD (primary key)
  mood: ReflectionMood;
  focusScore: number; // 1..5
  highlights: string;
  timeReview: string;
  tomorrowMit: string;
  updatedAt: string;
}

export interface DayTradeReflection {
  date: string; // YYYY-MM-DD (primary key)
  mood: ReflectionMood;
  disciplineScore: number; // 1..5
  why: string;
  symbolNotes: Record<string, string>;
  review: string;
  improvement: string;
  updatedAt: string;
}

export interface LifeOSData {
  theme: ThemeMode;
  timeBlocks: TimeBlock[];
  accounts: Account[];
  transactions: Transaction[];
  categories?: FinanceCategory[];
  stockTrades: StockTrade[];
  stockPrices: Record<string, number>;
  stockSettings?: StockSetting[];
  marketHolidays?: MarketHoliday[];
  reflections: Record<string, DailyReflection>;
  dayTradeReflections?: Record<string, DayTradeReflection>;
}
