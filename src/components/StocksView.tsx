import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import type {
  Account,
  DayTradeReflection,
  MarketHoliday,
  StockMarket,
  StockSession,
  StockSetting,
  StockSide,
  StockTrade,
  Transaction,
} from '../types/lifeos';
import {
  ALL_STOCK_MONTHS,
  buildDayTradePairPayloads,
  buildStockPriceKey,
  buildStockTradeAvailableMonths,
  computeDayTradePairPreview,
  computeSettlementDate,
  computeStockPortfolioByCurrency,
  computeStockTradePeriodStats,
  DEFAULT_CURRENCY,
  filterStockTradesByMonthAndSearch,
  findDayTradePair,
  formatMoney,
  formatMonthLabel,
  formatStockFeeTaxInput,
  getMarketDefaults,
  groupPairedTradesForDisplay,
  isJpNonLotWarning,
  isValidCurrencyCode,
  normalizeCurrencyCode,
  normalizeStockMarket,
  normalizeStockSession,
  normalizeStockSettleDays,
  normalizeTradeTime,
  parseStockFeeAndTax,
  PRESET_CURRENCIES,
  roundMoney2,
  stepStockTradeMonth,
  STOCK_MARKET_OPTIONS,
  validateDayTradePairInventory,
  validateDeleteDayTradePair,
  validateStockShares,
  validateStockTradesChronology,
  validateStockUnitPrice,
} from '../utils/financeMath';
import { getTaipeiToday } from '../services/storageService';
import {
  buildHolidayDateMap,
  getHolidaysForMarket,
  isMarketHoliday,
  resolveTradeSettleDate,
} from '../utils/postingDate';
import { DayTradeView, type CurrencyUnrealizedSummary } from './DayTradeView';
import { DatePickerField } from './ui/DatePickerField';
import { MonthPickerField } from './ui/MonthPickerField';

type TradeFormMode = StockSide | 'daytrade';

const OTHER_CURRENCY_VALUE = '__OTHER__';

interface StocksViewProps {
  trades: StockTrade[];
  stockPrices: Record<string, number>;
  stockSettings?: StockSetting[];
  dayTradeReflections?: Record<string, DayTradeReflection>;
  accounts?: Account[];
  transactions?: Transaction[];
  marketHolidays?: MarketHoliday[];
  onAddTrade: (
    trade: Omit<StockTrade, 'id' | 'createdAt'>,
    linkedAccountId?: string
  ) => void;
  onUpdateTrade?: (
    id: string,
    trade: Omit<StockTrade, 'id' | 'createdAt'>,
    linkedAccountId?: string
  ) => void;
  onDeleteTrade: (id: string) => void;
  onAddDayTradePair?: (
    pair: {
      pairId?: string;
      buy: Omit<StockTrade, 'id' | 'createdAt'>;
      sell: Omit<StockTrade, 'id' | 'createdAt'>;
    },
    linkedAccountId?: string
  ) => void;
  onUpdateDayTradePair?: (
    pairId: string,
    pair: {
      buy: Omit<StockTrade, 'id' | 'createdAt'>;
      sell: Omit<StockTrade, 'id' | 'createdAt'>;
    },
    linkedAccountId?: string
  ) => void;
  onDeleteDayTradePair?: (pairId: string) => void;
  onUpdatePrice: (symbol: string, price: number) => void;
  onToggleLongTerm?: (symbol: string, isLongTerm: boolean) => void;
  onSaveDayTradeReflection?: (reflection: DayTradeReflection) => void;
  onDeleteDayTradeReflection?: (date: string) => void;
}

export function StocksView({
  trades,
  stockPrices,
  stockSettings = [],
  dayTradeReflections = {},
  accounts = [],
  transactions = [],
  marketHolidays = [],
  onAddTrade,
  onUpdateTrade,
  onDeleteTrade,
  onAddDayTradePair,
  onUpdateDayTradePair,
  onDeleteDayTradePair,
  onUpdatePrice,
  onToggleLongTerm,
  onSaveDayTradeReflection,
  onDeleteDayTradeReflection,
}: StocksViewProps) {
  const today = getTaipeiToday();
  const currentMonth = today.slice(0, 7);
  const [activeSubTab, setActiveSubTab] = useState<'holdings' | 'daytrade'>(
    'holdings'
  );
  const [search, setSearch] = useState('');
  const [historyMonth, setHistoryMonth] = useState<string>(currentMonth);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTrade, setEditingTrade] = useState<StockTrade | null>(null);
  const [editingPairId, setEditingPairId] = useState<string | null>(null);
  const [deletingPairId, setDeletingPairId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Trade form state
  const [formMode, setFormMode] = useState<TradeFormMode>('buy');
  const side: StockSide = formMode === 'daytrade' ? 'buy' : formMode;
  const isDayTradeMode = formMode === 'daytrade';
  const [market, setMarket] = useState<StockMarket>('TW');
  const [currencyPreset, setCurrencyPreset] = useState<string>(DEFAULT_CURRENCY);
  const [customCurrency, setCustomCurrency] = useState('');
  const [fxRateInput, setFxRateInput] = useState('');
  const [session, setSession] = useState<StockSession>('regular');
  const [tradeTime, setTradeTime] = useState('');
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [date, setDate] = useState(today);
  const [settleDays, setSettleDays] = useState<1 | 2>(2);
  const [settleDateOverride, setSettleDateOverride] = useState<string>('');
  const [settleDateSource, setSettleDateSource] = useState<'auto' | 'manual'>('auto');
  const [isEditingSettleDate, setIsEditingSettleDate] = useState(false);
  const [showManualRevertPrompt, setShowManualRevertPrompt] = useState(false);
  const [shares, setShares] = useState('');
  const [price, setPrice] = useState('');
  const [fee, setFee] = useState('');
  // Day-trade leg-specific fields
  const [dtBuyShares, setDtBuyShares] = useState('');
  const [dtBuyTime, setDtBuyTime] = useState('');
  const [dtBuyPrice, setDtBuyPrice] = useState('');
  const [dtBuyFee, setDtBuyFee] = useState('');
  const [dtSellShares, setDtSellShares] = useState('');
  const [dtSellTime, setDtSellTime] = useState('');
  const [dtSellPrice, setDtSellPrice] = useState('');
  const [dtSellFee, setDtSellFee] = useState('');
  const [note, setNote] = useState('');

  // Optional linked account cashflow (DEFAULT OFF)
  const [linkAccount, setLinkAccount] = useState(false);
  const [linkedAccountId, setLinkedAccountId] = useState('');
  const [formError, setFormError] = useState('');

  const holidaysByMarket = useMemo(
    () => buildHolidayDateMap(marketHolidays),
    [marketHolidays]
  );
  const activeMarketHolidays = useMemo(
    () => getHolidaysForMarket(holidaysByMarket, market),
    [holidaysByMarket, market]
  );

  const defaultBrokerageAccountId = useMemo(() => {
    const secAcc = accounts.find((a) => a.type === '投資證券');
    return secAcc?.id ?? accounts[0]?.id ?? '';
  }, [accounts]);

  const editingLinkedTx = useMemo(() => {
    if (editingPairId) {
      const pair = findDayTradePair(trades, editingPairId);
      if (!pair) return undefined;
      return transactions.find(
        (t) => t.stockTradeId === pair.buy.id || t.stockTradeId === pair.sell.id
      );
    }
    if (!editingTrade) return undefined;
    return transactions.find((t) => t.stockTradeId === editingTrade.id);
  }, [editingPairId, editingTrade, trades, transactions]);

  const longTermSymbols = useMemo(
    () =>
      new Set(
        stockSettings
          .filter((s) => s.isLongTerm)
          .map((s) => s.symbol.trim().toUpperCase())
          .filter(Boolean)
      ),
    [stockSettings]
  );

  const portfolioByCurrency = useMemo(
    () => computeStockPortfolioByCurrency(trades, stockPrices, longTermSymbols),
    [trades, stockPrices, longTermSymbols]
  );

  const unrealizedByCurrency = useMemo(() => {
    const map: Record<string, CurrencyUnrealizedSummary> = {};
    for (const g of portfolioByCurrency.groups) {
      map[g.currency] = {
        unrealizedPnL: g.totalUnrealizedPnL,
        unrealizedReturnPct: g.totalUnrealizedReturnPct,
        longTermCount: g.longTermCount,
      };
    }
    return map;
  }, [portfolioByCurrency.groups]);

  const filteredHoldings = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return portfolioByCurrency.holdings;
    return portfolioByCurrency.holdings.filter(
      (h) =>
        h.symbol.toLowerCase().includes(q) || h.name.toLowerCase().includes(q)
    );
  }, [portfolioByCurrency.holdings, search]);

  const availableHistoryMonths = useMemo(
    () => buildStockTradeAvailableMonths(trades, currentMonth),
    [trades, currentMonth]
  );
  const latestHistoryMonth = availableHistoryMonths[0] ?? currentMonth;
  const earliestHistoryMonth =
    availableHistoryMonths[availableHistoryMonths.length - 1] ?? currentMonth;
  const canGoPrevHistoryMonth = Boolean(
    historyMonth && historyMonth > earliestHistoryMonth
  );
  const canGoNextHistoryMonth = Boolean(
    historyMonth && historyMonth < latestHistoryMonth
  );

  const monthFilteredTrades = useMemo(
    () => filterStockTradesByMonthAndSearch(trades, historyMonth, ''),
    [trades, historyMonth]
  );

  const filteredTrades = useMemo(
    () => filterStockTradesByMonthAndSearch(trades, historyMonth, search),
    [trades, historyMonth, search]
  );

  const historyPeriodStats = useMemo(
    () => computeStockTradePeriodStats(monthFilteredTrades),
    [monthFilteredTrades]
  );

  const historyPeriodLabel = historyMonth
    ? formatMonthLabel(historyMonth)
    : '全部月份';

  const groupedDisplayTrades = useMemo(
    () => groupPairedTradesForDisplay(filteredTrades),
    [filteredTrades]
  );

  const applyMarketDefaults = (nextMarket: StockMarket) => {
    setMarket(nextMarket);
    const defaults = getMarketDefaults(nextMarket);
    const isPreset = (PRESET_CURRENCIES as readonly string[]).includes(
      defaults.currency
    );
    setCurrencyPreset(isPreset ? defaults.currency : OTHER_CURRENCY_VALUE);
    setCustomCurrency(isPreset ? '' : defaults.currency);
    setSettleDays(defaults.settleDays);
    if (settleDateSource === 'manual') {
      setShowManualRevertPrompt(true);
    }
  };

  const handleTradeDateChange = (nextDate: string) => {
    setDate(nextDate);
    if (settleDateSource === 'manual') {
      setShowManualRevertPrompt(true);
    }
  };

  const handleSettleDaysChange = (nextDays: 1 | 2) => {
    setSettleDays(nextDays);
    if (settleDateSource === 'manual') {
      setShowManualRevertPrompt(true);
    }
  };

  const handleRevertSettleDateToAuto = () => {
    setSettleDateSource('auto');
    setSettleDateOverride('');
    setIsEditingSettleDate(false);
    setShowManualRevertPrompt(false);
  };

  const openModal = () => {
    setEditingTrade(null);
    setEditingPairId(null);
    setFormMode('buy');
    setMarket('TW');
    setCurrencyPreset(DEFAULT_CURRENCY);
    setCustomCurrency('');
    setFxRateInput('');
    setSession('regular');
    setTradeTime('');
    setSymbol('');
    setName('');
    setDate(today);
    setSettleDays(2);
    setSettleDateOverride('');
    setSettleDateSource('auto');
    setIsEditingSettleDate(false);
    setShowManualRevertPrompt(false);
    setShares('');
    setPrice('');
    setFee('');
    setDtBuyShares('');
    setDtBuyTime('');
    setDtBuyPrice('');
    setDtBuyFee('');
    setDtSellShares('');
    setDtSellTime('');
    setDtSellPrice('');
    setDtSellFee('');
    setNote('');
    setLinkAccount(false);
    setLinkedAccountId(defaultBrokerageAccountId);
    setFormError('');
    setModalOpen(true);
  };

  const openEditPairModal = (pairId: string) => {
    const pair = findDayTradePair(trades, pairId);
    if (!pair) return;
    const { buy, sell } = pair;
    const tradeMarket = normalizeStockMarket(buy.market);
    const tradeCur = normalizeCurrencyCode(buy.currency);
    const isPreset = (PRESET_CURRENCIES as readonly string[]).includes(tradeCur);
    setEditingTrade(null);
    setEditingPairId(pairId);
    setFormMode('daytrade');
    setMarket(tradeMarket);
    setCurrencyPreset(isPreset ? tradeCur : OTHER_CURRENCY_VALUE);
    setCustomCurrency(isPreset ? '' : tradeCur);
    setFxRateInput(
      buy.fxRate != null && Number.isFinite(buy.fxRate) && buy.fxRate !== 1
        ? String(buy.fxRate)
        : ''
    );
    setSession(normalizeStockSession(buy.session));
    setSymbol(buy.symbol);
    setName(buy.name);
    setDate(buy.date);
    setSettleDays(normalizeStockSettleDays(buy.settleDays));
    const pairOverride =
      buy.settleDateSource === 'manual' && buy.settleDateOverride
        ? buy.settleDateOverride
        : sell.settleDateSource === 'manual' && sell.settleDateOverride
          ? sell.settleDateOverride
          : '';
    setSettleDateSource(pairOverride ? 'manual' : 'auto');
    setSettleDateOverride(pairOverride);
    setIsEditingSettleDate(false);
    setShowManualRevertPrompt(false);
    setShares('');
    setDtBuyShares(String(buy.shares));
    setDtBuyTime(normalizeTradeTime(buy.tradeTime) ?? '');
    setDtBuyPrice(String(buy.price));
    setDtBuyFee(formatStockFeeTaxInput(buy.fee, buy.tax, 'buy'));
    setDtSellShares(String(sell.shares));
    setDtSellTime(normalizeTradeTime(sell.tradeTime) ?? '');
    setDtSellPrice(String(sell.price));
    setDtSellFee(formatStockFeeTaxInput(sell.fee, sell.tax, 'sell'));
    setNote(buy.note ?? '');

    const existingLinked = transactions.find(
      (t) =>
        (t.stockTradeId === buy.id || t.stockTradeId === sell.id) &&
        Boolean(t.accountId)
    );
    if (existingLinked) {
      setLinkAccount(true);
      const matchedAcc = accounts.find((a) => a.id === existingLinked.accountId);
      setLinkedAccountId(matchedAcc ? matchedAcc.id : defaultBrokerageAccountId);
      if (
        matchedAcc &&
        normalizeCurrencyCode(matchedAcc.currency) !== tradeCur &&
        buy.fxRate != null &&
        Number.isFinite(buy.fxRate) &&
        buy.fxRate > 0
      ) {
        setFxRateInput(String(buy.fxRate));
      }
    } else {
      setLinkAccount(false);
      setLinkedAccountId(defaultBrokerageAccountId);
    }
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (trade: StockTrade) => {
    if (trade.pairId) {
      openEditPairModal(trade.pairId);
      return;
    }
    const tradeMarket = normalizeStockMarket(trade.market);
    const tradeCur = normalizeCurrencyCode(trade.currency);
    const isPreset = (PRESET_CURRENCIES as readonly string[]).includes(tradeCur);
    setEditingPairId(null);
    setEditingTrade(trade);
    setFormMode(trade.side);
    setMarket(tradeMarket);
    setCurrencyPreset(isPreset ? tradeCur : OTHER_CURRENCY_VALUE);
    setCustomCurrency(isPreset ? '' : tradeCur);
    setFxRateInput(
      trade.fxRate != null && Number.isFinite(trade.fxRate) && trade.fxRate !== 1
        ? String(trade.fxRate)
        : ''
    );
    setSession(normalizeStockSession(trade.session));
    setTradeTime(normalizeTradeTime(trade.tradeTime) ?? '');
    setSymbol(trade.symbol);
    setName(trade.name);
    setDate(trade.date);
    setSettleDays(normalizeStockSettleDays(trade.settleDays));
    const singleOverride =
      trade.settleDateSource === 'manual' && trade.settleDateOverride
        ? trade.settleDateOverride
        : '';
    setSettleDateSource(singleOverride ? 'manual' : 'auto');
    setSettleDateOverride(singleOverride);
    setIsEditingSettleDate(false);
    setShowManualRevertPrompt(false);
    setShares(String(trade.shares));
    setPrice(String(trade.price));
    setFee(formatStockFeeTaxInput(trade.fee, trade.tax, trade.side));
    setNote(trade.note ?? '');
    const existingLinkedTx = transactions.find(
      (t) => t.stockTradeId === trade.id && Boolean(t.accountId)
    );
    if (existingLinkedTx) {
      setLinkAccount(true);
      const matchedAcc = accounts.find((a) => a.id === existingLinkedTx.accountId);
      setLinkedAccountId(matchedAcc ? matchedAcc.id : defaultBrokerageAccountId);
      if (
        matchedAcc &&
        normalizeCurrencyCode(matchedAcc.currency) !== tradeCur &&
        trade.fxRate != null &&
        Number.isFinite(trade.fxRate) &&
        trade.fxRate > 0
      ) {
        setFxRateInput(String(trade.fxRate));
      }
    } else {
      setLinkAccount(false);
      setLinkedAccountId(defaultBrokerageAccountId);
    }
    setFormError('');
    setModalOpen(true);
  };

  const resolvedFormCurrency =
    currencyPreset === OTHER_CURRENCY_VALUE
      ? customCurrency.trim().toUpperCase()
      : currencyPreset;
  const linkedAccountObj = accounts.find((a) => a.id === linkedAccountId);
  const linkedAccountCurrency = linkedAccountObj
    ? normalizeCurrencyCode(linkedAccountObj.currency)
    : DEFAULT_CURRENCY;
  const isCrossCurrencyLink =
    linkAccount &&
    Boolean(linkedAccountObj) &&
    isValidCurrencyCode(resolvedFormCurrency) &&
    resolvedFormCurrency !== linkedAccountCurrency;

  const handleAttemptDeleteTrade = (trade: StockTrade) => {
    setDeleteError(null);
    if (trade.pairId) {
      setDeletingPairId(trade.pairId);
      return;
    }
    const remaining = trades.filter((t) => t.id !== trade.id);
    const check = validateStockTradesChronology(remaining, [trade.symbol]);
    if (!check.valid) {
      setDeleteError(
        check.message ??
          `刪除這筆 ${trade.symbol} 交易將導致庫存為負，已阻止刪除。`
      );
      return;
    }
    onDeleteTrade(trade.id);
  };

  const handleConfirmDeletePair = () => {
    if (!deletingPairId) return;
    setDeleteError(null);
    const pairMembers = trades.filter((t) => t.pairId === deletingPairId);
    const check = validateDeleteDayTradePair(trades, deletingPairId);
    if (!check.valid) {
      setDeletingPairId(null);
      setDeleteError(
        check.message ?? '刪除此組當沖交易將導致庫存為負，已阻止刪除。'
      );
      return;
    }
    if (onDeleteDayTradePair) {
      onDeleteDayTradePair(deletingPairId);
    } else {
      for (const m of pairMembers) {
        onDeleteTrade(m.id);
      }
    }
    setDeletingPairId(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();

    if (isDayTradeMode) {
      if (
        settleDateSource === 'manual' &&
        !/^\d{4}-\d{2}-\d{2}$/.test(settleDateOverride.trim())
      ) {
        setFormError('請選擇有效的手動交割日期');
        return;
      }

      const built = buildDayTradePairPayloads({
        pairId: editingPairId ?? undefined,
        symbol,
        name,
        date,
        market,
        currency: resolvedFormCurrency,
        session,
        settleDays,
        settleDateOverride:
          settleDateSource === 'manual' ? settleDateOverride.trim().slice(0, 10) : null,
        settleDateSource,
        buyShares: dtBuyShares,
        sellShares: dtSellShares,
        buyPrice: dtBuyPrice,
        buyFee: dtBuyFee,
        buyTradeTime: dtBuyTime,
        sellPrice: dtSellPrice,
        sellFee: dtSellFee,
        sellTradeTime: dtSellTime,
        note,
        linkAccount,
        linkedAccountId: linkAccount ? linkedAccountId : undefined,
        linkedAccountCurrency: linkedAccountObj ? linkedAccountCurrency : undefined,
        fxRateInput,
      });

      if (built.valid === false) {
        setFormError(built.message);
        return;
      }

      const inventoryCheck = validateDayTradePairInventory(trades, {
        symbol: built.buy.symbol,
        currency: built.buy.currency,
        date: built.buy.date,
        buyShares: built.buy.shares,
        sellShares: built.sell.shares,
        excludePairId: editingPairId,
      });
      if (!inventoryCheck.valid) {
        setFormError(inventoryCheck.message ?? '賣出股數超過可賣庫存');
        return;
      }

      const targetAccountId = linkAccount ? linkedAccountId : undefined;
      if (editingPairId && onUpdateDayTradePair) {
        onUpdateDayTradePair(
          editingPairId,
          { buy: built.buy, sell: built.sell },
          targetAccountId
        );
      } else if (onAddDayTradePair) {
        onAddDayTradePair(
          { pairId: built.pairId, buy: built.buy, sell: built.sell },
          targetAccountId
        );
      } else {
        setFormError('目前尚未啟用當沖成對交易儲存功能');
        return;
      }
      setModalOpen(false);
      return;
    }

    const sym = symbol.trim().toUpperCase();

    if (!sym) {
      setFormError('請輸入股票代號');
      return;
    }
    if (!isValidCurrencyCode(resolvedFormCurrency)) {
      setFormError('請輸入有效的三碼英文幣別代碼（例如 USD、JPY）');
      return;
    }

    const sharesValidation = validateStockShares(shares, market);
    if (sharesValidation.valid === false) {
      setFormError(sharesValidation.message);
      return;
    }
    const sh = sharesValidation.shares;

    const priceValidation = validateStockUnitPrice(price, side);
    if (!priceValidation.valid) {
      setFormError(priceValidation.message);
      return;
    }

    const feeValidation = parseStockFeeAndTax(fee, side);
    if (!feeValidation.valid) {
      setFormError(feeValidation.message);
      return;
    }

    if (linkAccount && !linkedAccountId) {
      setFormError('請選擇要連動的資金帳戶，或取消勾選連動帳戶');
      return;
    }

    let resolvedFxRate = 1;
    if (isCrossCurrencyLink) {
      const fx = Number(fxRateInput);
      if (!fxRateInput.trim() || Number.isNaN(fx) || !Number.isFinite(fx) || fx <= 0) {
        setFormError(
          `連動帳戶幣別（${linkedAccountCurrency}）與交易幣別（${resolvedFormCurrency}）不同，請填寫大於 0 的匯率`
        );
        return;
      }
      resolvedFxRate = fx;
    }

    if (
      side !== 'dividend' &&
      settleDateSource === 'manual' &&
      !/^\d{4}-\d{2}-\d{2}$/.test(settleDateOverride.trim())
    ) {
      setFormError('請選擇有效的手動交割日期');
      return;
    }

    const normalizedTime = normalizeTradeTime(tradeTime);
    const manualSettleOverride =
      side !== 'dividend' && settleDateSource === 'manual' && settleDateOverride.trim()
        ? settleDateOverride.trim().slice(0, 10)
        : null;
    const resolvedSettleSource: 'auto' | 'manual' = manualSettleOverride
      ? 'manual'
      : 'auto';
    const tradePayload: Omit<StockTrade, 'id' | 'createdAt'> = {
      symbol: sym,
      name: name.trim() || sym,
      date,
      side,
      shares: sh,
      price: priceValidation.price,
      fee: feeValidation.fee,
      tax: feeValidation.tax,
      settleDays: normalizeStockSettleDays(settleDays),
      settleDateOverride: manualSettleOverride,
      settleDateSource: resolvedSettleSource,
      market,
      currency: resolvedFormCurrency,
      fxRate: resolvedFxRate,
      session,
      ...(normalizedTime ? { tradeTime: normalizedTime } : {}),
      note: note.trim(),
    };

    const candidateTrade: StockTrade = {
      ...tradePayload,
      id: editingTrade?.id ?? '__pending__',
      createdAt: editingTrade?.createdAt ?? new Date().toISOString(),
    };

    const nextTrades = editingTrade
      ? trades.map((t) => (t.id === editingTrade.id ? candidateTrade : t))
      : [...trades, candidateTrade];
    const targetSymbols = editingTrade ? [editingTrade.symbol, sym] : [sym];

    const validation = validateStockTradesChronology(nextTrades, targetSymbols);
    if (!validation.valid) {
      setFormError(
        validation.message ?? '此交易會導致庫存為負，請確認股數與日期順序。'
      );
      return;
    }

    const targetAccountId = linkAccount ? linkedAccountId : undefined;
    if (editingTrade && onUpdateTrade) {
      onUpdateTrade(editingTrade.id, tradePayload, targetAccountId);
    } else {
      onAddTrade(tradePayload, targetAccountId);
    }
    setModalOpen(false);
  };

  const previewCurrency = isValidCurrencyCode(resolvedFormCurrency)
    ? resolvedFormCurrency
    : DEFAULT_CURRENCY;
  const previewGross =
    Number(shares) > 0 && Number(price) > 0
      ? Number(shares) * Number(price)
      : 0;
  const parsedFeePreview = parseStockFeeAndTax(fee, side);
  const previewFee = parsedFeePreview.valid ? parsedFeePreview.fee : 0;
  const previewTax = parsedFeePreview.valid ? parsedFeePreview.tax : 0;
  const previewSettlement =
    side === 'buy'
      ? previewGross + previewFee + previewTax
      : Math.max(0, previewGross - previewFee - previewTax);
  const autoSettlementDate = computeSettlementDate(
    date,
    settleDays,
    activeMarketHolidays
  );
  const previewSettlementDate =
    settleDateSource === 'manual' && /^\d{4}-\d{2}-\d{2}$/.test(settleDateOverride)
      ? settleDateOverride
      : autoSettlementDate;
  const isTradeDateMarketHoliday =
    (isDayTradeMode || side !== 'dividend') &&
    isMarketHoliday(date, activeMarketHolidays);
  const parsedFxPreview = Number(fxRateInput);
  const previewLinkedAccountAmount = isCrossCurrencyLink
    ? Number.isFinite(parsedFxPreview) && parsedFxPreview > 0
      ? roundMoney2(previewSettlement * parsedFxPreview)
      : null
    : roundMoney2(previewSettlement);

  // Day-trade preview calculations
  const parsedDtBuyFee = parseStockFeeAndTax(dtBuyFee, 'buy');
  const parsedDtSellFee = parseStockFeeAndTax(dtSellFee, 'sell');
  const dtPreview = computeDayTradePairPreview({
    buyShares: Number(dtBuyShares),
    sellShares: Number(dtSellShares),
    buyPrice: Number(dtBuyPrice),
    buyFee: parsedDtBuyFee.valid ? parsedDtBuyFee.fee : 0,
    buyTax: parsedDtBuyFee.valid ? parsedDtBuyFee.tax : 0,
    sellPrice: Number(dtSellPrice),
    sellFee: parsedDtSellFee.valid ? parsedDtSellFee.fee : 0,
    sellTax: parsedDtSellFee.valid ? parsedDtSellFee.tax : 0,
  });
  const dtEffectiveFx = isCrossCurrencyLink
    ? Number.isFinite(parsedFxPreview) && parsedFxPreview > 0
      ? parsedFxPreview
      : null
    : 1;
  const dtPreviewLinkedNetAmount =
    dtEffectiveFx != null ? roundMoney2(Math.abs(dtPreview.netPnL) * dtEffectiveFx) : null;
  const dtPreviewLinkedExcessBuyAmount =
    dtEffectiveFx != null && dtPreview.excessBuyShares > 0 && Number(dtBuyShares) > 0
      ? roundMoney2(dtPreview.excessBuyCost * dtEffectiveFx)
      : null;
  const dtPreviewExcessSellProceeds =
    dtEffectiveFx != null && dtPreview.excessSellShares > 0 && Number(dtSellShares) > 0
      ? roundMoney2(
          (dtPreview.excessSellShares * Number(dtSellPrice) -
            ((parsedDtSellFee.valid ? parsedDtSellFee.fee + parsedDtSellFee.tax : 0) *
              (dtPreview.excessSellShares / Number(dtSellShares)))) *
            dtEffectiveFx
        )
      : null;

  const showJpLotHint = isJpNonLotWarning(market, Number(shares));
  const showDtBuyJpLotHint = isJpNonLotWarning(market, Number(dtBuyShares));
  const showDtSellJpLotHint = isJpNonLotWarning(market, Number(dtSellShares));

  return (
    <div className="flex flex-col h-full">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-3.5 dark:border-zinc-800 dark:bg-zinc-950">
        <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-zinc-50 whitespace-nowrap shrink-0">
          股票買賣紀錄與損益試算
        </h1>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="搜尋股票代號或名稱"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="篩選代號或股名（如 2330）..."
            className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-1.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openModal}
            className="inline-flex items-center gap-2 rounded-lg bg-btn px-4 py-2 text-sm font-medium text-white hover:bg-btn-hover transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            新增交易／股利
          </button>
        </div>
      </header>

      {/* Sub-view Tabs */}
      <div className="border-b border-slate-200 bg-white px-6 py-2 dark:border-zinc-800 dark:bg-zinc-950">
        <div
          role="tablist"
          aria-label="股票功能切換"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'holdings'}
            onClick={() => setActiveSubTab('holdings')}
            className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeSubTab === 'holdings'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-50'
                : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
            }`}
          >
            持股與紀錄
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'daytrade'}
            onClick={() => setActiveSubTab('daytrade')}
            className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeSubTab === 'daytrade'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-50'
                : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
            }`}
          >
            當沖損益
          </button>
        </div>
      </div>

      {activeSubTab === 'daytrade' ? (
        <DayTradeView
          trades={trades}
          unrealizedByCurrency={unrealizedByCurrency}
          dayTradeReflections={dayTradeReflections}
          onSaveDayTradeReflection={onSaveDayTradeReflection}
          onDeleteDayTradeReflection={onDeleteDayTradeReflection}
        />
      ) : (
        <>
          {/* Portfolio KPI Strip (Grouped Strictly by Currency) */}
          <div className="divide-y divide-slate-200 border-b border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-950">
            {portfolioByCurrency.groups.map((group) => (
              <div
                key={group.currency}
                className="grid grid-cols-2 lg:grid-cols-4"
              >
                <div className="px-6 py-3.5 border-r border-b lg:border-b-0 border-slate-200 dark:border-zinc-800">
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    {group.currency} 在庫總投入成本
                  </div>
                  <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                    {formatMoney(group.totalInvested, group.currency)}
                  </div>
                </div>
                <div className="px-6 py-3.5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-zinc-800">
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    {group.currency} 目前預估市值
                  </div>
                  <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                    {formatMoney(group.totalMarketValue, group.currency)}
                  </div>
                </div>
                <div className="px-6 py-3.5 border-r border-slate-200 dark:border-zinc-800">
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    {group.currency} 累積已實現收益（含股利）
                  </div>
                  <div
                    className={`mt-0.5 text-xl font-semibold font-mono tabular-nums ${
                      group.totalRealizedPnL >= 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {formatMoney(group.totalRealizedPnL, group.currency, true)}
                  </div>
                </div>
                <div className="px-6 py-3.5">
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    {group.currency} 累積總報酬（未實現＋已實現）
                  </div>
                  <div
                    className={`mt-0.5 text-xl font-semibold font-mono tabular-nums ${
                      group.totalReturn >= 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {formatMoney(group.totalReturn, group.currency, true)}
                  </div>
                </div>
              </div>
            ))}
          </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 pb-24 lg:pb-8">
        {/* Oversell / Integrity Warning Banner */}
        {portfolioByCurrency.warnings.length > 0 && (
          <div
            role="alert"
            className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-1 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {portfolioByCurrency.warnings.map((w) => (
              <div key={w} className="flex items-center gap-2 font-medium">
                <AlertTriangle
                  className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden="true"
                />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Delete Blocked Error Banner */}
        {deleteError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{deleteError}</span>
            </div>
            <button
              type="button"
              onClick={() => setDeleteError(null)}
              aria-label="關閉錯誤提示"
              className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-900/50"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Holdings Table */}
        <section aria-label="庫存持股與現價試算" className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              目前庫存持股（可直接輸入現價即時試算損益）
            </h2>
            <p className="text-xs text-slate-800 dark:text-zinc-400">
              採台股習慣標示：獲利為紅字、虧損為綠字；移動加權平均成本含買入手續費（股利不影響持股成本）
            </p>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {filteredHoldings.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-zinc-400">
                目前無庫存持股，點擊右上角「新增交易／股利」建立部位。
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
                    <th className="px-4 py-2.5 whitespace-nowrap">代號 / 名稱</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">庫存股數</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">平均成本</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">總投入金額</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">手動輸入現價</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">目前市值</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">未實現損益</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">已實現（含股利）</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm dark:divide-zinc-800/80">
                  {filteredHoldings.map((h) => {
                    const isProfit = h.unrealizedPnL >= 0;
                    const priceKey = buildStockPriceKey(h.symbol, h.currency);
                    return (
                      <tr
                        key={`${h.symbol}-${h.currency}`}
                        className="hover:bg-slate-50/70 dark:hover:bg-zinc-800/30"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                            <span>{h.symbol}</span>
                            <span className="font-normal text-slate-400 dark:text-zinc-500">
                              {h.market} · {h.currency}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-zinc-100">
                            <span>{h.name}</span>
                            <label className="inline-flex items-center gap-1 text-xs font-normal text-slate-500 dark:text-zinc-400 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={h.isLongTerm}
                                onChange={(e) =>
                                  onToggleLongTerm?.(h.symbol, e.target.checked)
                                }
                                aria-label={`${h.symbol} ${h.name} 長期持股`}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                              />
                              <span>長期持股</span>
                            </label>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                          {h.shares.toLocaleString('zh-TW')} 股
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                          {h.avgCost.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                          {formatMoney(h.totalInvested, h.currency)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {h.isLongTerm ? (
                            <span className="text-xs text-slate-400 dark:text-zinc-500">
                              長期持股 · 不需現價
                            </span>
                          ) : (
                            <input
                              type="number"
                              step="any"
                              min="0"
                              aria-label={`${h.symbol} ${h.name} 現價`}
                              value={stockPrices[priceKey] ?? stockPrices[h.symbol] ?? h.currentPrice}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                if (!Number.isNaN(val) && val >= 0) {
                                  onUpdatePrice(priceKey, val);
                                }
                              }}
                              className="w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-right text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                            />
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-100 whitespace-nowrap">
                          {formatMoney(h.marketValue, h.currency)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            h.isLongTerm
                              ? 'text-slate-400 dark:text-zinc-500'
                              : isProfit
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {h.isLongTerm ? (
                            <span>—</span>
                          ) : (
                            <>
                              <div>{formatMoney(h.unrealizedPnL, h.currency, true)}</div>
                              <div className="text-xs font-normal">
                                {h.unrealizedReturnPct >= 0 ? '+' : ''}
                                {h.unrealizedReturnPct.toFixed(2)}%
                              </div>
                            </>
                          )}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                            h.realizedPnL >= 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {formatMoney(h.realizedPnL, h.currency, true)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* Trade Ledger Table */}
        <section aria-label="買賣與股利明細" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              交易與現金股利歷史紀錄
            </h2>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <label
                htmlFor="stocks-history-month-filter"
                className="text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap mr-1"
              >
                歷史統計月份
              </label>
              <button
                type="button"
                onClick={() =>
                  setHistoryMonth((prev) =>
                    stepStockTradeMonth(prev, availableHistoryMonths, -1)
                  )
                }
                disabled={!canGoPrevHistoryMonth}
                aria-label="上一個月"
                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <MonthPickerField
                id="stocks-history-month-filter"
                ariaLabel="歷史統計月份"
                value={historyMonth}
                min={earliestHistoryMonth}
                max={latestHistoryMonth}
                allowEmpty
                emptyActionLabel="全部月份"
                placeholder="全部月份"
                onChange={(nextMonth) => setHistoryMonth(nextMonth)}
              />
              <button
                type="button"
                onClick={() =>
                  setHistoryMonth((prev) =>
                    stepStockTradeMonth(prev, availableHistoryMonths, 1)
                  )
                }
                disabled={!canGoNextHistoryMonth}
                aria-label="下一個月"
                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>

              {historyMonth !== currentMonth && (
                <button
                  type="button"
                  onClick={() => setHistoryMonth(currentMonth)}
                  className="ml-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-blue-600 hover:bg-blue-50 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-950 dark:text-blue-400"
                >
                  回到本月
                </button>
              )}

              {historyMonth !== ALL_STOCK_MONTHS && (
                <button
                  type="button"
                  onClick={() => setHistoryMonth(ALL_STOCK_MONTHS)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
                >
                  全部月份
                </button>
              )}
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
            {historyPeriodStats.byCurrency.length === 0
              ? `${historyPeriodLabel} · 0 筆 · 買進 $0 · 賣出 $0 · 現金股利 $0`
              : historyPeriodStats.byCurrency.length === 1
                ? (() => {
                    const g = historyPeriodStats.byCurrency[0];
                    return `${historyPeriodLabel} · ${historyPeriodStats.count} 筆 · 買進 ${formatMoney(g.buyTotal, g.currency)} · 賣出 ${formatMoney(g.sellTotal, g.currency)} · 現金股利 ${formatMoney(g.dividendTotal, g.currency)}`;
                  })()
                : `${historyPeriodLabel} · ${historyPeriodStats.count} 筆 · ${historyPeriodStats.byCurrency
                    .map(
                      (g) =>
                        `${g.currency} 買進 ${formatMoney(g.buyTotal, g.currency)} · 賣出 ${formatMoney(g.sellTotal, g.currency)} · 現金股利 ${formatMoney(g.dividendTotal, g.currency)}`
                    )
                    .join(' ｜ ')}`}
          </p>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {filteredTrades.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-zinc-400">
                {monthFilteredTrades.length === 0
                  ? historyMonth
                    ? `${formatMonthLabel(historyMonth)}沒有股票交易紀錄`
                    : '尚無任何股票交易或股利紀錄。'
                  : '找不到符合搜尋條件的股票交易紀錄。'}
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
                    <th className="px-4 py-2.5 whitespace-nowrap">交易日期</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">類型</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">股票</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">股數</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">單價 / 每股股利</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">手續費 / 交易稅</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">交割 / 股利金額</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {groupedDisplayTrades.map(({ trade: t, pairPosition }) => {
                    const gross = t.shares * t.price;
                    const settlement =
                      t.side === 'buy'
                        ? gross + t.fee + t.tax
                        : gross - t.fee - t.tax;
                    const tradeCur = normalizeCurrencyCode(t.currency);
                    const tradeMarket = normalizeStockMarket(t.market);
                    const tradeSession = normalizeStockSession(t.session);
                    const displayTime = normalizeTradeTime(t.tradeTime);
                    const isPaired = pairPosition !== 'none';
                    const rowBorderClass =
                      pairPosition === 'first'
                        ? 'border-b border-dashed border-amber-200 dark:border-amber-800/60'
                        : 'border-b border-slate-100 last:border-b-0 dark:border-zinc-800/80';

                    return (
                      <tr
                        key={t.id}
                        className={`${rowBorderClass} hover:bg-slate-50/70 dark:hover:bg-zinc-800/30`}
                      >
                        <td
                          className={`px-4 py-3 font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 whitespace-nowrap ${
                            isPaired
                              ? 'border-l-2 border-l-amber-400 dark:border-l-amber-500'
                              : ''
                          }`}
                        >
                          <div>
                            {t.side === 'dividend'
                              ? t.date
                              : `成交 ${t.date} · 交割 ${resolveTradeSettleDate(t, holidaysByMarket)}${t.settleDateSource === 'manual' && t.settleDateOverride ? '（手動）' : ''}`}
                          </div>
                          {(tradeSession === 'night' || displayTime) && (
                            <div className="text-[11px] text-slate-400 dark:text-zinc-500">
                              {tradeSession === 'night' ? '夜盤' : '一般'}
                              {displayTime ? ` · ${displayTime}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {t.side === 'buy' ? (
                              <span className="text-rose-600 dark:text-rose-400">
                                買入
                              </span>
                            ) : t.side === 'sell' ? (
                              <span className="text-emerald-600 dark:text-emerald-400">
                                賣出
                              </span>
                            ) : (
                              <span className="text-blue-600 dark:text-blue-400">
                                現金股利
                              </span>
                            )}
                            {isPaired && (
                              <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-300">
                                當沖
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-zinc-100">
                            <span className="font-mono text-xs text-slate-500 dark:text-zinc-400 mr-1.5">
                              {t.symbol}
                            </span>
                            {t.name}
                            <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-400 dark:text-zinc-500">
                              {tradeMarket} · {tradeCur}
                            </span>
                          </div>
                          {t.note && (
                            <div className="text-xs text-slate-500 dark:text-zinc-400">
                              {t.note}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                          {t.shares.toLocaleString('zh-TW')}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                          {Number.isInteger(t.price * 100) ? t.price.toFixed(2) : String(t.price)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          {formatMoney(t.fee, tradeCur)} / {formatMoney(t.tax, tradeCur)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-100 whitespace-nowrap">
                          {t.side === 'dividend'
                            ? formatMoney(settlement, tradeCur, true)
                            : formatMoney(settlement, tradeCur)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {(t.pairId ? onUpdateDayTradePair : onUpdateTrade) && (
                              <button
                                type="button"
                                onClick={() => openEditModal(t)}
                                aria-label={
                                  t.pairId
                                    ? `編輯 ${t.date} ${t.symbol} 當沖組合`
                                    : `編輯 ${t.date} ${t.symbol} 交易`
                                }
                                className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleAttemptDeleteTrade(t)}
                              aria-label={
                                t.pairId
                                  ? `刪除 ${t.date} ${t.symbol} 當沖組合`
                                  : `刪除 ${t.date} ${t.symbol} 交易`
                              }
                              className="p-1.5 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:text-zinc-500 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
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
        </>
      )}

      {/* Add/Edit Stock Trade Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-modal-title"
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-zinc-800">
              <h2
                id="stock-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-zinc-50"
              >
                {editingPairId
                  ? '編輯當沖交易組合'
                  : editingTrade
                    ? '編輯股票／股利紀錄'
                    : '新增股票交易／現金股利'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="關閉股票交易視窗"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
              {editingPairId && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                  此為一組當沖紀錄，儲存時將同步更新買進與賣出兩筆交易。
                </div>
              )}

              <div className="grid grid-cols-4 gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800">
                <button
                  type="button"
                  disabled={Boolean(editingPairId)}
                  onClick={() => {
                    setFormMode('buy');
                    setFormError('');
                  }}
                  className={`py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                    formMode === 'buy'
                      ? 'bg-rose-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                  }`}
                >
                  買入
                </button>
                <button
                  type="button"
                  disabled={Boolean(editingPairId)}
                  onClick={() => {
                    setFormMode('sell');
                    setFormError('');
                  }}
                  className={`py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                    formMode === 'sell'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                  }`}
                >
                  賣出
                </button>
                <button
                  type="button"
                  disabled={Boolean(editingPairId)}
                  onClick={() => {
                    setFormMode('dividend');
                    setFormError('');
                  }}
                  className={`py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                    formMode === 'dividend'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                  }`}
                >
                  現金股利
                </button>
                <button
                  type="button"
                  disabled={Boolean(editingTrade && !editingPairId)}
                  onClick={() => {
                    setFormMode('daytrade');
                    setFormError('');
                  }}
                  className={`py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                    formMode === 'daytrade'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                  }`}
                >
                  當沖
                </button>
              </div>

              {/* Market & Currency */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="st-market"
                    className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                  >
                    市場
                  </label>
                  <select
                    id="st-market"
                    value={market}
                    onChange={(e) => applyMarketDefaults(e.target.value as StockMarket)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    {STOCK_MARKET_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="st-currency"
                    className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                  >
                    交易幣別
                  </label>
                  <select
                    id="st-currency"
                    value={currencyPreset}
                    onChange={(e) => setCurrencyPreset(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    {PRESET_CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                    <option value={OTHER_CURRENCY_VALUE}>其他（手動輸入）</option>
                  </select>
                </div>
              </div>

              {currencyPreset === OTHER_CURRENCY_VALUE && (
                <div>
                  <label
                    htmlFor="st-currency-custom"
                    className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                  >
                    自訂幣別代碼（三碼英文）
                  </label>
                  <input
                    id="st-currency-custom"
                    type="text"
                    maxLength={3}
                    value={customCurrency}
                    onChange={(e) => setCustomCurrency(e.target.value.toUpperCase())}
                    placeholder="例如：GBP、SGD"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono uppercase text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="st-symbol"
                    className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                  >
                    股票代號
                  </label>
                  <input
                    id="st-symbol"
                    type="text"
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value)}
                    placeholder={market === 'US' ? 'AAPL' : market === 'JP' ? '7203' : '2330'}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    autoFocus
                  />
                </div>
                <div>
                  <label
                    htmlFor="st-name"
                    className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                  >
                    股票名稱
                  </label>
                  <input
                    id="st-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={market === 'US' ? 'Apple' : market === 'JP' ? 'Toyota' : '台積電'}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="st-date"
                    className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                  >
                    {side === 'dividend' ? '發放／除息日' : '成交日期'}
                  </label>
                  <DatePickerField
                    id="st-date"
                    ariaLabel={side === 'dividend' ? '發放／除息日' : '成交日期'}
                    value={date}
                    onChange={handleTradeDateChange}
                    className="w-full px-2.5 py-2"
                  />
                </div>
              </div>

              {isTradeDateMarketHoliday && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200"
                >
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>
                    提醒：{date} 為 {market} 市場休市日，交割日已自動順延至下一個營業日起算。
                  </span>
                </div>
              )}

              {showManualRevertPrompt && settleDateSource === 'manual' && (isDayTradeMode || side !== 'dividend') && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900 dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-blue-200"
                >
                  <span>交割日已手動指定，是否改回自動計算？</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleRevertSettleDateToAuto}
                      className="rounded border border-blue-300 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
                    >
                      改回自動計算
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowManualRevertPrompt(false)}
                      className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-white/60"
                    >
                      維持手動
                    </button>
                  </div>
                </div>
              )}

              {/* Session & Optional Trade Time (single trade mode keeps time inline; day-trade puts time in each leg) */}
              <div className={`grid gap-3 ${isDayTradeMode ? 'grid-cols-2' : 'grid-cols-2'}`}>
                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1">
                    盤別
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="盤別"
                    className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800"
                  >
                    {(
                      [
                        { value: 'regular', label: '一般' },
                        { value: 'night', label: '夜盤' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={session === opt.value}
                        onClick={() => setSession(opt.value)}
                        className={`py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          session === opt.value
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-50'
                            : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                {isDayTradeMode ? (
                  <div>
                    <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1">
                      交割
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="交割日設定"
                      className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800"
                    >
                      {([1, 2] as const).map((days) => (
                        <button
                          key={days}
                          type="button"
                          role="radio"
                          aria-checked={settleDays === days}
                          onClick={() => handleSettleDaysChange(days)}
                          className={`py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                            settleDays === days
                              ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-50'
                              : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                          }`}
                        >
                          T+{days}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="st-time"
                      className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                    >
                      成交時間（選填，用於同日排序）
                    </label>
                    <input
                      id="st-time"
                      type="time"
                      value={tradeTime}
                      onChange={(e) => setTradeTime(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                  </div>
                )}
              </div>

              {isDayTradeMode ? (
                <>
                  {/* Buy Leg Block */}
                  <div className="rounded-lg border border-rose-200/80 bg-rose-50/40 p-3 space-y-2.5 dark:border-rose-900/50 dark:bg-rose-950/20">
                    <div className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                      買進
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label
                          htmlFor="dt-buy-shares"
                          className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                        >
                          買進股數
                        </label>
                        <input
                          id="dt-buy-shares"
                          type="number"
                          min={market === 'TW' ? '1' : '0'}
                          step={market === 'TW' ? '1' : 'any'}
                          value={dtBuyShares}
                          onChange={(e) => setDtBuyShares(e.target.value)}
                          placeholder={market === 'US' ? '例如 10' : '1000'}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="dt-buy-price"
                          className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                        >
                          買進單價（{previewCurrency}）
                        </label>
                        <input
                          id="dt-buy-price"
                          type="number"
                          step="any"
                          value={dtBuyPrice}
                          onChange={(e) => setDtBuyPrice(e.target.value)}
                          placeholder="1000"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="dt-buy-time"
                          className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                        >
                          成交時間（選填）
                        </label>
                        <input
                          id="dt-buy-time"
                          type="time"
                          value={dtBuyTime}
                          onChange={(e) => setDtBuyTime(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                        />
                      </div>
                    </div>
                    {showDtBuyJpLotHint && (
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        提醒：日股一般以 100 股為一單位（單元株），買進股數非 100 的倍數，仍可正常儲存。
                      </p>
                    )}
                    <div>
                      <label
                        htmlFor="dt-buy-fee"
                        className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                      >
                        手續費＋交易稅
                      </label>
                      <input
                        id="dt-buy-fee"
                        type="text"
                        value={dtBuyFee}
                        onChange={(e) => setDtBuyFee(e.target.value)}
                        placeholder="例如 20+5"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                      />
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
                        格式:手續費+交易稅,例如 20+5;不需要稅就只填手續費
                      </p>
                    </div>
                  </div>

                  {/* Sell Leg Block */}
                  <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-3 space-y-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                    <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      賣出
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label
                          htmlFor="dt-sell-shares"
                          className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                        >
                          賣出股數
                        </label>
                        <input
                          id="dt-sell-shares"
                          type="number"
                          min={market === 'TW' ? '1' : '0'}
                          step={market === 'TW' ? '1' : 'any'}
                          value={dtSellShares}
                          onChange={(e) => setDtSellShares(e.target.value)}
                          placeholder={market === 'US' ? '例如 10' : '1000'}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="dt-sell-price"
                          className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                        >
                          賣出單價（{previewCurrency}）
                        </label>
                        <input
                          id="dt-sell-price"
                          type="number"
                          step="any"
                          value={dtSellPrice}
                          onChange={(e) => setDtSellPrice(e.target.value)}
                          placeholder="1010"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="dt-sell-time"
                          className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                        >
                          成交時間（選填）
                        </label>
                        <input
                          id="dt-sell-time"
                          type="time"
                          value={dtSellTime}
                          onChange={(e) => setDtSellTime(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                        />
                      </div>
                    </div>
                    {showDtSellJpLotHint && (
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        提醒：日股一般以 100 股為一單位（單元株），賣出股數非 100 的倍數，仍可正常儲存。
                      </p>
                    )}
                    <div>
                      <label
                        htmlFor="dt-sell-fee"
                        className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                      >
                        手續費＋交易稅
                      </label>
                      <input
                        id="dt-sell-fee"
                        type="text"
                        value={dtSellFee}
                        onChange={(e) => setDtSellFee(e.target.value)}
                        placeholder="例如 20+5"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                      />
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
                        格式:手續費+交易稅,例如 20+5;不需要稅就只填手續費
                      </p>
                    </div>
                  </div>

                  {/* Day-Trade PnL Preview */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs space-y-1.5 dark:border-zinc-800 dark:bg-zinc-950/60">
                    <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400">
                      <span>當沖配對股數</span>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-zinc-200">
                        {dtPreview.matchedShares.toLocaleString('zh-TW')} 股
                      </span>
                    </div>
                    <div className="flex items-center justify-between font-medium">
                      <span className="text-slate-700 dark:text-zinc-200">當沖毛利</span>
                      <span
                        className={`font-mono tabular-nums ${
                          dtPreview.grossPnL > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : dtPreview.grossPnL < 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-700 dark:text-zinc-200'
                        }`}
                      >
                        {formatMoney(dtPreview.grossPnL, previewCurrency, true)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400">
                      <span>當沖費用</span>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-zinc-200">
                        {formatMoney(dtPreview.dayTradeFee, previewCurrency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200 pt-1.5 font-semibold dark:border-zinc-800">
                      <span className="text-slate-900 dark:text-zinc-100">當沖淨損益</span>
                      <span
                        className={`font-mono tabular-nums ${
                          dtPreview.netPnL > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : dtPreview.netPnL < 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-zinc-100'
                        }`}
                      >
                        {formatMoney(dtPreview.netPnL, previewCurrency, true)}
                      </span>
                    </div>
                    {dtPreview.excessBuyShares > 0 && (
                      <div className="rounded-md border border-rose-200/80 bg-rose-50/70 px-2.5 py-1.5 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                        買進超出 {dtPreview.excessBuyShares.toLocaleString('zh-TW')} 股，將成為一般持股，成本{' '}
                        {previewCurrency === 'TWD'
                          ? `${dtPreview.excessBuyCost.toLocaleString('zh-TW')} 元`
                          : formatMoney(dtPreview.excessBuyCost, previewCurrency)}
                        （含費用比例）
                      </div>
                    )}
                    {dtPreview.excessSellShares > 0 && (
                      <div className="rounded-md border border-amber-200/80 bg-amber-50/70 px-2.5 py-1.5 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
                        賣出超出 {dtPreview.excessSellShares.toLocaleString('zh-TW')} 股，需由既有庫存扣除
                      </div>
                    )}
                    <div className="pt-1 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                        <span>
                          成交 {date} · 交割日 {previewSettlementDate} (T+{settleDays})
                          {settleDateSource === 'manual' ? '（手動）' : ''}
                        </span>
                        <div className="inline-flex items-center gap-2 font-sans">
                          {settleDateSource === 'manual' && (
                            <button
                              type="button"
                              onClick={handleRevertSettleDateToAuto}
                              className="text-xs font-medium text-blue-600 hover:underline"
                            >
                              改回自動
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (!settleDateOverride) {
                                setSettleDateOverride(previewSettlementDate);
                              }
                              setIsEditingSettleDate((v) => !v);
                            }}
                            className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            {isEditingSettleDate ? '完成修改' : '手動修改'}
                          </button>
                        </div>
                      </div>
                      {isEditingSettleDate && (
                        <div className="flex items-center gap-2 pt-0.5">
                          <span className="text-xs text-slate-600 whitespace-nowrap">
                            指定交割日：
                          </span>
                          <DatePickerField
                            ariaLabel="手動指定交割日"
                            value={settleDateOverride || previewSettlementDate}
                            onChange={(nextVal) => {
                              setSettleDateOverride(nextVal);
                              setSettleDateSource('manual');
                              setShowManualRevertPrompt(false);
                            }}
                            className="px-2.5 py-1 bg-white"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="st-shares"
                        className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                      >
                        {side === 'dividend' ? '參與除息股數' : '股數'}
                      </label>
                      <input
                        id="st-shares"
                        type="number"
                        min={market === 'TW' ? '1' : '0'}
                        step={market === 'TW' ? '1' : 'any'}
                        value={shares}
                        onChange={(e) => setShares(e.target.value)}
                        placeholder={market === 'US' ? '例如 0.5' : '1000'}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                      />
                      {showJpLotHint && (
                        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                          提醒：日股一般以 100 股為一單位（單元株），目前股數非 100 的倍數，仍可正常儲存。
                        </p>
                      )}
                    </div>
                    <div>
                      <label
                        htmlFor="st-price"
                        className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                      >
                        {side === 'dividend'
                          ? `每股股利（${previewCurrency}）`
                          : `成交單價（${previewCurrency}）`}
                      </label>
                      <input
                        id="st-price"
                        type="number"
                        step="any"
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        placeholder={side === 'dividend' ? '4.0' : '1000'}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                      />
                    </div>
                  </div>

                  {side !== 'dividend' && (
                    <div>
                      <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1">
                        交割
                      </span>
                      <div
                        role="radiogroup"
                        aria-label="交割日設定"
                        className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800"
                      >
                        {([1, 2] as const).map((days) => (
                          <button
                            key={days}
                            type="button"
                            role="radio"
                            aria-checked={settleDays === days}
                            onClick={() => handleSettleDaysChange(days)}
                            className={`py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                              settleDays === days
                                ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-50'
                                : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                            }`}
                          >
                            T+{days}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Fee & Tax Combined Input (single fee for dividend) */}
                  <div>
                    <label
                      htmlFor="st-fee"
                      className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                    >
                      {side === 'dividend' ? '匯費等手續費' : '手續費＋交易稅'}
                    </label>
                    <input
                      id="st-fee"
                      type="text"
                      value={fee}
                      placeholder={side === 'dividend' ? '0' : '例如 20+5'}
                      onChange={(e) => setFee(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                    <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                      {side === 'dividend'
                        ? '請輸入匯費等手續費（僅接受非負數字）'
                        : '格式:手續費+交易稅,例如 20+5;不需要稅就只填手續費'}
                    </p>
                  </div>

                  {/* Cost Preview */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs space-y-1.5 dark:border-zinc-800 dark:bg-zinc-950/60">
                    <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400">
                      <span>成交金額</span>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-zinc-200">
                        {formatMoney(previewGross, previewCurrency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400">
                      <span>手續費</span>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-zinc-200">
                        {side === 'buy' ? '+' : '-'}
                        {formatMoney(previewFee, previewCurrency)}
                      </span>
                    </div>
                    {side !== 'dividend' && (
                      <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400">
                        <span>交易稅</span>
                        <span className="font-mono tabular-nums text-slate-700 dark:text-zinc-200">
                          {side === 'buy' ? '+' : '-'}
                          {formatMoney(previewTax, previewCurrency)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between border-t border-slate-200 pt-1.5 font-semibold text-slate-900 dark:border-zinc-800 dark:text-zinc-100">
                      <span>合計</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(previewSettlement, previewCurrency)}
                      </span>
                    </div>
                    {side !== 'dividend' && (
                      <div className="pt-1 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                          <span>
                            成交 {date} · 交割日 {previewSettlementDate} (T+{settleDays})
                            {settleDateSource === 'manual' ? '（手動）' : ''}
                          </span>
                          <div className="inline-flex items-center gap-2 font-sans">
                            {settleDateSource === 'manual' && (
                              <button
                                type="button"
                                onClick={handleRevertSettleDateToAuto}
                                className="text-xs font-medium text-blue-600 hover:underline"
                              >
                                改回自動
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (!settleDateOverride) {
                                  setSettleDateOverride(previewSettlementDate);
                                }
                                setIsEditingSettleDate((v) => !v);
                              }}
                              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              {isEditingSettleDate ? '完成修改' : '手動修改'}
                            </button>
                          </div>
                        </div>
                        {isEditingSettleDate && (
                          <div className="flex items-center gap-2 pt-0.5">
                            <span className="text-xs text-slate-600 whitespace-nowrap">
                              指定交割日：
                            </span>
                            <DatePickerField
                              ariaLabel="手動指定交割日"
                              value={settleDateOverride || previewSettlementDate}
                              onChange={(nextVal) => {
                                setSettleDateOverride(nextVal);
                                setSettleDateSource('manual');
                                setShowManualRevertPrompt(false);
                              }}
                              className="px-2.5 py-1 bg-white"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Optional Linked Funding Account (DEFAULT OFF) */}
              <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={linkAccount}
                    onChange={(e) => setLinkAccount(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>
                    {(editingTrade || editingPairId) && editingLinkedTx
                      ? isDayTradeMode
                        ? '連動資金帳戶（已連動，儲存時將同步重算整組當沖損益與剩餘交易）'
                        : '連動資金帳戶（已連動，儲存時將同步更新或取消該筆交易）'
                      : isDayTradeMode
                        ? '連動資金帳戶（配對部分僅寫入「當沖損益」淨額）'
                        : '連動資金帳戶扣款／入帳（預設關閉）'}
                  </span>
                </label>

                {linkAccount && (
                  <div className="space-y-2 pt-1">
                    {accounts.length === 0 ? (
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        目前尚無資金帳戶，請先至記帳分頁建立帳戶。
                      </p>
                    ) : (
                      <>
                        <select
                          aria-label="選擇連動資金帳戶"
                          value={linkedAccountId}
                          onChange={(e) => setLinkedAccountId(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                        >
                          {accounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              [{acc.type}] {acc.name}（{normalizeCurrencyCode(acc.currency)} · 餘額{' '}
                              {formatMoney(acc.balance, acc.currency)}）
                            </option>
                          ))}
                        </select>
                        {isCrossCurrencyLink && (
                          <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-2.5 space-y-1.5 dark:border-blue-900/60 dark:bg-blue-950/30">
                            <label
                              htmlFor="st-fx-rate"
                              className="block text-xs font-medium text-blue-900 dark:text-blue-200"
                            >
                              匯率（1 {previewCurrency} ＝ ？ {linkedAccountCurrency}）
                            </label>
                            <input
                              id="st-fx-rate"
                              type="number"
                              min="0"
                              step="any"
                              value={fxRateInput}
                              onChange={(e) => setFxRateInput(e.target.value)}
                              placeholder="必填，例如 32.5"
                              className="w-full rounded-lg border border-blue-300 bg-white px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:border-blue-800 dark:bg-zinc-950 dark:text-zinc-100"
                            />
                          </div>
                        )}
                        <p className="text-xs text-slate-500 dark:text-zinc-400">
                          {isDayTradeMode
                            ? dtPreviewLinkedNetAmount == null
                              ? `請先填寫匯率以計算 ${linkedAccountCurrency} 當沖淨損益與剩餘交易金額`
                              : (() => {
                                  const parts: string[] = [];
                                  if (dtPreviewLinkedNetAmount > 0) {
                                    parts.push(
                                      `當沖損益 ${dtPreview.netPnL >= 0 ? '收入 +' : '支出 -'}${formatMoney(dtPreviewLinkedNetAmount, linkedAccountCurrency)}`
                                    );
                                  } else {
                                    parts.push('當沖淨損益為 0，不寫入當沖損益交易');
                                  }
                                  if (
                                    dtPreviewLinkedExcessBuyAmount != null &&
                                    dtPreviewLinkedExcessBuyAmount > 0
                                  ) {
                                    parts.push(
                                      `剩餘買進 ${dtPreview.excessBuyShares.toLocaleString('zh-TW')} 股支出 -${formatMoney(dtPreviewLinkedExcessBuyAmount, linkedAccountCurrency)}`
                                    );
                                  } else if (
                                    dtPreviewExcessSellProceeds != null &&
                                    dtPreviewExcessSellProceeds > 0
                                  ) {
                                    parts.push(
                                      `剩餘賣出 ${dtPreview.excessSellShares.toLocaleString('zh-TW')} 股收入 +${formatMoney(dtPreviewExcessSellProceeds, linkedAccountCurrency)}`
                                    );
                                  }
                                  return `將寫入：${parts.join('、')}（交割日 ${previewSettlementDate}）`;
                                })()
                            : previewLinkedAccountAmount == null
                              ? `請先填寫匯率以計算 ${linkedAccountCurrency} 扣款／入帳金額`
                              : side === 'buy'
                                ? `將從此帳戶扣款（含手續費與交易稅）：-${formatMoney(previewLinkedAccountAmount, linkedAccountCurrency)}（交割日 ${previewSettlementDate}）`
                                : side === 'sell'
                                  ? `將入帳至此帳戶（已扣除手續費與交易稅）：+${formatMoney(previewLinkedAccountAmount, linkedAccountCurrency)}（交割日 ${previewSettlementDate}）`
                                  : `將入帳至此帳戶（已扣除匯費等手續費）：+${formatMoney(previewLinkedAccountAmount, linkedAccountCurrency)}（發放日 ${date}）`}
                        </p>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="st-note"
                  className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                >
                  備註（選填）
                </label>
                <input
                  id="st-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="例如：定期定額、Q3 配息、逢高獲利了結"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              {formError && (
                <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-btn text-xs font-medium text-white hover:bg-btn-hover transition-colors"
                >
                  {isDayTradeMode
                    ? editingPairId
                      ? '儲存當沖變更'
                      : '儲存當沖紀錄'
                    : editingTrade
                      ? '儲存變更'
                      : '儲存紀錄'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Day-Trade Pair Modal */}
      {deletingPairId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-pair-modal-title"
          onClick={() => setDeletingPairId(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="delete-pair-modal-title"
              className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-zinc-50"
            >
              <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
              刪除當沖紀錄
            </h2>
            <p className="mt-3 text-sm text-slate-600 dark:text-zinc-300">
              此為一組當沖，要一併刪除兩筆嗎？
            </p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-zinc-400">
              確認後將同步刪除買進與賣出兩筆交易，以及對應的連動資金交易紀錄。
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingPairId(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmDeletePair}
                className="px-4 py-2 rounded-lg bg-rose-600 text-xs font-medium text-white hover:bg-rose-700 transition-colors"
              >
                一併刪除兩筆
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
