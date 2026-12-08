import {
  AlertTriangle,
  Calculator,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { Account, StockSide, StockTrade, Transaction } from '../types/lifeos';
import {
  calculateTaiwanStockCosts,
  computeStockPortfolio,
  formatCurrency,
  validateStockTradesChronology,
} from '../utils/financeMath';
import { getTaipeiToday } from '../services/storageService';

const STOCK_SETTINGS_KEY = 'lifeos_stock_fee_settings_v1';

interface StockFeeSettings {
  feeDiscount: number; // e.g. 0.6 for 6折
  minFee: number; // 20 (整股) or 1 (零股)
}

function loadStockFeeSettings(): StockFeeSettings {
  if (typeof window === 'undefined') return { feeDiscount: 0.6, minFee: 20 };
  try {
    const raw = window.localStorage.getItem(STOCK_SETTINGS_KEY);
    if (!raw) return { feeDiscount: 0.6, minFee: 20 };
    const parsed = JSON.parse(raw);
    const feeDiscount = Number(parsed?.feeDiscount);
    const minFee = Number(parsed?.minFee);
    return {
      feeDiscount:
        Number.isFinite(feeDiscount) && feeDiscount > 0 && feeDiscount <= 1
          ? feeDiscount
          : 0.6,
      minFee: Number.isFinite(minFee) && minFee >= 0 ? minFee : 20,
    };
  } catch {
    return { feeDiscount: 0.6, minFee: 20 };
  }
}

function saveStockFeeSettings(settings: StockFeeSettings) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STOCK_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

interface StocksViewProps {
  trades: StockTrade[];
  stockPrices: Record<string, number>;
  accounts?: Account[];
  transactions?: Transaction[];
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
  onUpdatePrice: (symbol: string, price: number) => void;
}

export function StocksView({
  trades,
  stockPrices,
  accounts = [],
  transactions = [],
  onAddTrade,
  onUpdateTrade,
  onDeleteTrade,
  onUpdatePrice,
}: StocksViewProps) {
  const today = getTaipeiToday();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTrade, setEditingTrade] = useState<StockTrade | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Persisted brokerage fee settings (default 6折, min 20元)
  const [feeSettings, setFeeSettings] = useState<StockFeeSettings>(() =>
    loadStockFeeSettings()
  );
  const [discountInputZhe, setDiscountInputZhe] = useState(() =>
    String(Math.round(loadStockFeeSettings().feeDiscount * 100) / 10)
  );

  useEffect(() => {
    saveStockFeeSettings(feeSettings);
  }, [feeSettings]);

  // Trade form state
  const [side, setSide] = useState<StockSide>('buy');
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [date, setDate] = useState(today);
  const [shares, setShares] = useState('');
  const [price, setPrice] = useState('');
  const [fee, setFee] = useState('20');
  const [tax, setTax] = useState('0');
  const [note, setNote] = useState('');
  const [isEtf, setIsEtf] = useState(false);
  const [useOddLotMinFee, setUseOddLotMinFee] = useState(
    feeSettings.minFee === 1
  );
  const [feeOverridden, setFeeOverridden] = useState(false);
  const [taxOverridden, setTaxOverridden] = useState(false);

  // Optional linked account cashflow (DEFAULT OFF)
  const [linkAccount, setLinkAccount] = useState(false);
  const [linkedAccountId, setLinkedAccountId] = useState('');
  const [formError, setFormError] = useState('');

  const defaultBrokerageAccountId = useMemo(() => {
    const secAcc = accounts.find((a) => a.type === '投資證券');
    return secAcc?.id ?? accounts[0]?.id ?? '';
  }, [accounts]);

  const editingLinkedTx = useMemo(() => {
    if (!editingTrade) return undefined;
    return transactions.find((t) => t.stockTradeId === editingTrade.id);
  }, [editingTrade, transactions]);

  const portfolio = useMemo(
    () => computeStockPortfolio(trades, stockPrices),
    [trades, stockPrices]
  );

  const filteredHoldings = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return portfolio.holdings;
    return portfolio.holdings.filter(
      (h) =>
        h.symbol.toLowerCase().includes(q) || h.name.toLowerCase().includes(q)
    );
  }, [portfolio.holdings, search]);

  const filteredTrades = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trades
      .filter((t) => {
        if (!q) return true;
        return (
          t.symbol.toLowerCase().includes(q) ||
          t.name.toLowerCase().includes(q) ||
          (t.note ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [trades, search]);

  const totalUnrealizedPct =
    portfolio.totalInvested > 0
      ? (portfolio.totalUnrealizedPnL / portfolio.totalInvested) * 100
      : 0;

  // Auto-calculate fee & tax when inputs change unless manually overridden
  useEffect(() => {
    if (!modalOpen) return;
    if (side === 'dividend') {
      if (!feeOverridden) setFee('0');
      if (!taxOverridden) setTax('0');
      return;
    }

    const sh = Number(shares);
    const pr = Number(price);
    if (Number.isNaN(sh) || Number.isNaN(pr) || sh <= 0 || pr <= 0) return;

    const effectiveMinFee = useOddLotMinFee ? 1 : feeSettings.minFee;
    const calc = calculateTaiwanStockCosts({
      side,
      shares: sh,
      price: pr,
      feeDiscount: feeSettings.feeDiscount,
      minFee: effectiveMinFee,
      isEtf,
    });
    if (!feeOverridden) setFee(String(calc.fee));
    if (!taxOverridden) setTax(String(calc.tax));
  }, [
    modalOpen,
    side,
    shares,
    price,
    isEtf,
    useOddLotMinFee,
    feeSettings.feeDiscount,
    feeSettings.minFee,
    feeOverridden,
    taxOverridden,
  ]);

  const openModal = () => {
    setEditingTrade(null);
    setSide('buy');
    setSymbol('');
    setName('');
    setDate(today);
    setShares('');
    setPrice('');
    setIsEtf(false);
    setUseOddLotMinFee(feeSettings.minFee === 1);
    setFee(String(feeSettings.minFee));
    setTax('0');
    setFeeOverridden(false);
    setTaxOverridden(false);
    setNote('');
    setLinkAccount(false);
    setLinkedAccountId(defaultBrokerageAccountId);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (trade: StockTrade) => {
    setEditingTrade(trade);
    setSide(trade.side);
    setSymbol(trade.symbol);
    setName(trade.name);
    setDate(trade.date);
    setShares(String(trade.shares));
    setPrice(String(trade.price));
    const guessEtf =
      trade.symbol.startsWith('00') ||
      (trade.side === 'sell' &&
        trade.shares * trade.price > 0 &&
        Math.abs(trade.tax - Math.floor(trade.shares * trade.price * 0.001)) <= 2);
    setIsEtf(guessEtf);
    setUseOddLotMinFee(trade.fee > 0 && trade.fee < 20);
    setFee(String(trade.fee));
    setTax(String(trade.tax));
    setFeeOverridden(true);
    setTaxOverridden(true);
    setNote(trade.note ?? '');
    const existingLinkedTx = transactions.find(
      (t) => t.stockTradeId === trade.id && Boolean(t.accountId)
    );
    if (existingLinkedTx) {
      setLinkAccount(true);
      setLinkedAccountId(
        accounts.some((a) => a.id === existingLinkedTx.accountId)
          ? (existingLinkedTx.accountId ?? defaultBrokerageAccountId)
          : defaultBrokerageAccountId
      );
    } else {
      setLinkAccount(false);
      setLinkedAccountId(defaultBrokerageAccountId);
    }
    setFormError('');
    setModalOpen(true);
  };

  const handleAutoCalcFeeTax = () => {
    setFeeOverridden(false);
    setTaxOverridden(false);
    if (side === 'dividend') {
      setFee('0');
      setTax('0');
      return;
    }
    const sh = Number(shares);
    const pr = Number(price);
    if (Number.isNaN(sh) || Number.isNaN(pr) || sh <= 0 || pr <= 0) return;
    const effectiveMinFee = useOddLotMinFee ? 1 : feeSettings.minFee;
    const calc = calculateTaiwanStockCosts({
      side,
      shares: sh,
      price: pr,
      feeDiscount: feeSettings.feeDiscount,
      minFee: effectiveMinFee,
      isEtf,
    });
    setFee(String(calc.fee));
    setTax(String(calc.tax));
  };

  const handleAttemptDeleteTrade = (trade: StockTrade) => {
    setDeleteError(null);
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

  const handleDiscountChange = (val: string) => {
    setDiscountInputZhe(val);
    const zhe = Number(val);
    if (!Number.isNaN(zhe) && zhe > 0 && zhe <= 10) {
      setFeeSettings((prev) => ({
        ...prev,
        feeDiscount: Math.round((zhe / 10) * 10000) / 10000,
      }));
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const sym = symbol.trim().toUpperCase();
    const sh = Number(shares);
    const pr = Number(price);
    const fe = Number(fee || '0');
    const tx = Number(tax || '0');

    if (!sym) {
      setFormError('請輸入股票代號');
      return;
    }
    if (Number.isNaN(sh) || sh <= 0) {
      setFormError('股數必須大於 0');
      return;
    }
    if (Number.isNaN(pr) || pr <= 0) {
      setFormError(
        side === 'dividend' ? '每股股利必須大於 0' : '成交單價必須大於 0'
      );
      return;
    }
    if (Number.isNaN(fe) || fe < 0 || Number.isNaN(tx) || tx < 0) {
      setFormError('手續費與交易稅不可為負數');
      return;
    }
    if (linkAccount && !linkedAccountId) {
      setFormError('請選擇要連動的資金帳戶，或取消勾選連動帳戶');
      return;
    }

    const tradePayload: Omit<StockTrade, 'id' | 'createdAt'> = {
      symbol: sym,
      name: name.trim() || sym,
      date,
      side,
      shares: sh,
      price: pr,
      fee: fe,
      tax: tx,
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

  const previewGross =
    Number(shares) > 0 && Number(price) > 0
      ? Number(shares) * Number(price)
      : 0;
  const previewFee = Math.max(0, Number(fee || '0') || 0);
  const previewTax = Math.max(0, Number(tax || '0') || 0);
  const previewSettlement =
    side === 'buy'
      ? previewGross + previewFee + previewTax
      : Math.max(0, previewGross - previewFee - previewTax);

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
            onClick={() => setSettingsOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            費率設定（{Math.round(feeSettings.feeDiscount * 100) / 10} 折 · 最低{' '}
            {feeSettings.minFee} 元）
          </button>

          <button
            type="button"
            onClick={openModal}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            新增交易／股利
          </button>
        </div>
      </header>

      {/* Fee Settings Panel */}
      {settingsOpen && (
        <div className="border-b border-slate-200 bg-slate-50 px-6 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="stock-fee-discount"
                  className="font-medium text-slate-700 dark:text-zinc-300 whitespace-nowrap"
                >
                  券商手續費折扣（折）
                </label>
                <input
                  id="stock-fee-discount"
                  type="number"
                  min="0.1"
                  max="10"
                  step="0.1"
                  value={discountInputZhe}
                  onChange={(e) => handleDiscountChange(e.target.value)}
                  className="w-20 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
                <span className="text-slate-500 dark:text-zinc-400">
                  （{Math.round(feeSettings.feeDiscount * 100)}% · 預設 6 折）
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-medium text-slate-700 dark:text-zinc-300 whitespace-nowrap">
                  預設最低手續費：
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setFeeSettings((prev) => ({ ...prev, minFee: 20 }))
                  }
                  className={`px-2.5 py-1 rounded-md border font-medium ${
                    feeSettings.minFee === 20
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950'
                      : 'border-slate-300 bg-white text-slate-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300'
                  }`}
                >
                  整股 20 元
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFeeSettings((prev) => ({ ...prev, minFee: 1 }))
                  }
                  className={`px-2.5 py-1 rounded-md border font-medium ${
                    feeSettings.minFee === 1
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950'
                      : 'border-slate-300 bg-white text-slate-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300'
                  }`}
                >
                  零股 1 元
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            >
              收合設定
            </button>
          </div>
        </div>
      )}

      {/* Portfolio KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 border-b border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="px-6 py-3.5 border-r border-b lg:border-b-0 border-slate-200 dark:border-zinc-800">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            在庫總投入成本
          </div>
          <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
            {formatCurrency(portfolio.totalInvested)}
          </div>
        </div>
        <div className="px-6 py-3.5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-zinc-800">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            目前預估市值
          </div>
          <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
            {formatCurrency(portfolio.totalMarketValue)}
          </div>
        </div>
        <div className="px-6 py-3.5 border-r border-b lg:border-b-0 border-slate-200 dark:border-zinc-800">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            未實現損益（含手續費成本）
          </div>
          <div
            className={`mt-0.5 text-xl font-semibold font-mono tabular-nums ${
              portfolio.totalUnrealizedPnL >= 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatCurrency(portfolio.totalUnrealizedPnL, true)}{' '}
            <span className="text-xs font-medium">
              ({totalUnrealizedPct >= 0 ? '+' : ''}
              {totalUnrealizedPct.toFixed(2)}%)
            </span>
          </div>
        </div>
        <div className="px-6 py-3.5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-zinc-800">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            累積已實現收益（含股利）
          </div>
          <div
            className={`mt-0.5 text-xl font-semibold font-mono tabular-nums ${
              portfolio.totalRealizedPnL >= 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatCurrency(portfolio.totalRealizedPnL, true)}
          </div>
        </div>
        <div className="px-6 py-3.5 col-span-2 lg:col-span-1">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            累積總報酬（未實現＋已實現）
          </div>
          <div
            className={`mt-0.5 text-xl font-semibold font-mono tabular-nums ${
              portfolio.totalReturn >= 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatCurrency(portfolio.totalReturn, true)}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 pb-24 lg:pb-8">
        {/* Oversell / Integrity Warning Banner */}
        {portfolio.warnings.length > 0 && (
          <div
            role="alert"
            className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-1 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {portfolio.warnings.map((w) => (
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
            <p className="text-xs text-slate-500 dark:text-zinc-400">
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
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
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
                    return (
                      <tr
                        key={h.symbol}
                        className="hover:bg-slate-50/70 dark:hover:bg-zinc-800/30"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                            {h.symbol}
                          </div>
                          <div className="font-medium text-slate-900 dark:text-zinc-100">
                            {h.name}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 dark:text-zinc-200 whitespace-nowrap">
                          {h.shares.toLocaleString('zh-TW')} 股
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 dark:text-zinc-200 whitespace-nowrap">
                          {h.avgCost.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 dark:text-zinc-200 whitespace-nowrap">
                          {formatCurrency(h.totalInvested)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <input
                            type="number"
                            step="0.05"
                            min="0"
                            aria-label={`${h.symbol} ${h.name} 現價`}
                            value={stockPrices[h.symbol] ?? h.currentPrice}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (!Number.isNaN(val) && val >= 0) {
                                onUpdatePrice(h.symbol, val);
                              }
                            }}
                            className="w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-right text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                          />
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-100 whitespace-nowrap">
                          {formatCurrency(h.marketValue)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            isProfit
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          <div>{formatCurrency(h.unrealizedPnL, true)}</div>
                          <div className="text-xs font-normal">
                            {h.unrealizedReturnPct >= 0 ? '+' : ''}
                            {h.unrealizedReturnPct.toFixed(2)}%
                          </div>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                            h.realizedPnL >= 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {formatCurrency(h.realizedPnL, true)}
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
          <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            交易與現金股利歷史紀錄
          </h2>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {filteredTrades.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-zinc-400">
                尚無任何股票交易或股利紀錄。
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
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
                <tbody className="divide-y divide-slate-100 text-sm dark:divide-zinc-800/80">
                  {filteredTrades.map((t) => {
                    const gross = t.shares * t.price;
                    const settlement =
                      t.side === 'buy'
                        ? gross + t.fee + t.tax
                        : gross - t.fee - t.tax;

                    return (
                      <tr
                        key={t.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-zinc-800/30"
                      >
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600 dark:text-zinc-400 whitespace-nowrap">
                          {t.date}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold whitespace-nowrap">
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
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-zinc-100">
                            <span className="font-mono text-xs text-slate-500 dark:text-zinc-400 mr-1.5">
                              {t.symbol}
                            </span>
                            {t.name}
                          </div>
                          {t.note && (
                            <div className="text-xs text-slate-500 dark:text-zinc-400">
                              {t.note}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 dark:text-zinc-200 whitespace-nowrap">
                          {t.shares.toLocaleString('zh-TW')}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 dark:text-zinc-200 whitespace-nowrap">
                          {t.price.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          {formatCurrency(t.fee)} / {formatCurrency(t.tax)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-100 whitespace-nowrap">
                          {t.side === 'dividend'
                            ? formatCurrency(settlement, true)
                            : formatCurrency(settlement)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {onUpdateTrade && (
                              <button
                                type="button"
                                onClick={() => openEditModal(t)}
                                aria-label={`編輯 ${t.date} ${t.symbol} 交易`}
                                className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleAttemptDeleteTrade(t)}
                              aria-label={`刪除 ${t.date} ${t.symbol} 交易`}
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
                {editingTrade ? '編輯股票／股利紀錄' : '新增股票交易／現金股利'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="關閉股票交易視窗"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setSide('buy');
                    setFeeOverridden(false);
                    setTaxOverridden(false);
                    setTax('0');
                    setFormError('');
                  }}
                  className={`py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    side === 'buy'
                      ? 'bg-rose-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                  }`}
                >
                  買入（Buy）
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSide('sell');
                    setFeeOverridden(false);
                    setTaxOverridden(false);
                    setFormError('');
                  }}
                  className={`py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    side === 'sell'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                  }`}
                >
                  賣出（Sell）
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSide('dividend');
                    setFeeOverridden(false);
                    setTaxOverridden(false);
                    setFee('0');
                    setTax('0');
                    setFormError('');
                  }}
                  className={`py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    side === 'dividend'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'
                  }`}
                >
                  現金股利
                </button>
              </div>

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
                    placeholder="2330"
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
                    placeholder="台積電"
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
                  <input
                    id="st-date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
              </div>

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
                    min="1"
                    step="1"
                    value={shares}
                    onChange={(e) => setShares(e.target.value)}
                    placeholder="1000"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="st-price"
                    className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                  >
                    {side === 'dividend' ? '每股股利（TWD）' : '成交單價'}
                  </label>
                  <input
                    id="st-price"
                    type="number"
                    min="0.0001"
                    step={side === 'dividend' ? '0.01' : '0.05'}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder={side === 'dividend' ? '4.0' : '1000'}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
              </div>

              {/* Cost calculation & toggles */}
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    {side === 'dividend'
                      ? '股利費用設定（匯費／二代健保補充保費，預設為 0）'
                      : `交易成本（${Math.round(feeSettings.feeDiscount * 100) / 10} 折 · 最低 ${useOddLotMinFee ? 1 : feeSettings.minFee} 元）`}
                  </span>
                  {side !== 'dividend' && (
                    <button
                      type="button"
                      onClick={handleAutoCalcFeeTax}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      <Calculator className="h-3 w-3" aria-hidden="true" />
                      依費率重算手續費與稅
                    </button>
                  )}
                </div>

                {side !== 'dividend' && (
                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-zinc-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useOddLotMinFee}
                        onChange={(e) => {
                          setUseOddLotMinFee(e.target.checked);
                          setFeeOverridden(false);
                        }}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>零股交易（最低手續費 1 元）</span>
                    </label>

                    {side === 'sell' && (
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isEtf}
                          onChange={(e) => {
                            setIsEtf(e.target.checked);
                            setTaxOverridden(false);
                          }}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <span>ETF（賣出證交稅 0.1%，一般股 0.3%）</span>
                      </label>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="st-fee"
                      className="block text-xs text-slate-500 dark:text-zinc-400 mb-1"
                    >
                      {side === 'dividend' ? '匯費等手續費（TWD）' : '手續費（可手動覆寫）'}
                    </label>
                    <input
                      id="st-fee"
                      type="number"
                      min="0"
                      step="1"
                      value={fee}
                      onChange={(e) => {
                        setFeeOverridden(true);
                        setFee(e.target.value);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="st-tax"
                      className="block text-xs text-slate-500 dark:text-zinc-400 mb-1"
                    >
                      {side === 'dividend'
                        ? '補充保費／稅額（TWD）'
                        : '證券交易稅（可手動覆寫）'}
                    </label>
                    <input
                      id="st-tax"
                      type="number"
                      min="0"
                      step="1"
                      value={tax}
                      onChange={(e) => {
                        setTaxOverridden(true);
                        setTax(e.target.value);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                  </div>
                </div>
              </div>

              {/* Optional Linked Funding Account (DEFAULT OFF) */}
              <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={linkAccount}
                    onChange={(e) => setLinkAccount(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>
                    {editingTrade && editingLinkedTx
                      ? '連動資金帳戶（已連動，儲存時將同步更新或取消該筆交易）'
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
                              [{acc.type}] {acc.name}（目前餘額{' '}
                              {formatCurrency(acc.balance)}）
                            </option>
                          ))}
                        </select>
                        <p className="text-xs text-slate-500 dark:text-zinc-400">
                          {side === 'buy'
                            ? `將從此帳戶扣款（含手續費）：-${formatCurrency(previewSettlement)}`
                            : `將入帳至此帳戶（已扣除手續費與稅）：+${formatCurrency(previewSettlement)}`}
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
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 dark:border-zinc-700 dark:text-zinc-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-slate-900 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-950"
                >
                  {editingTrade ? '儲存變更' : '儲存紀錄'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
