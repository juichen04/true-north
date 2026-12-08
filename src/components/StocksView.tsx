import { Calculator, Plus, Search, Trash2, X } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import type { StockSide, StockTrade } from '../types/lifeos';
import { computeStockPortfolio, formatCurrency } from '../utils/financeMath';
import { getTaipeiToday } from '../services/storageService';

interface StocksViewProps {
  trades: StockTrade[];
  stockPrices: Record<string, number>;
  onAddTrade: (trade: Omit<StockTrade, 'id' | 'createdAt'>) => void;
  onDeleteTrade: (id: string) => void;
  onUpdatePrice: (symbol: string, price: number) => void;
}

export function StocksView({
  trades,
  stockPrices,
  onAddTrade,
  onDeleteTrade,
  onUpdatePrice,
}: StocksViewProps) {
  const today = getTaipeiToday();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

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
  const [formError, setFormError] = useState('');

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

  const openModal = () => {
    setSide('buy');
    setSymbol('');
    setName('');
    setDate(today);
    setShares('');
    setPrice('');
    setFee('20');
    setTax('0');
    setNote('');
    setFormError('');
    setModalOpen(true);
  };

  const handleAutoCalcFeeTax = () => {
    const sh = Number(shares);
    const pr = Number(price);
    if (Number.isNaN(sh) || Number.isNaN(pr) || sh <= 0 || pr <= 0) return;
    const gross = sh * pr;
    const calcFee = Math.max(20, Math.floor(gross * 0.001425));
    const calcTax = side === 'sell' ? Math.floor(gross * 0.003) : 0;
    setFee(String(calcFee));
    setTax(String(calcTax));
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
      setFormError('成交單價必須大於 0');
      return;
    }
    if (Number.isNaN(fe) || fe < 0 || Number.isNaN(tx) || tx < 0) {
      setFormError('手續費與交易稅不可為負數');
      return;
    }

    if (side === 'sell') {
      const held = portfolio.holdings.find((h) => h.symbol === sym)?.shares ?? 0;
      if (sh > held) {
        setFormError(`賣出股數不可超過目前庫存（${held.toLocaleString('zh-TW')} 股）`);
        return;
      }
    }

    onAddTrade({
      symbol: sym,
      name: name.trim() || sym,
      date,
      side,
      shares: sh,
      price: pr,
      fee: fe,
      tax: tx,
      note: note.trim(),
    });
    setModalOpen(false);
  };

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

        <button
          type="button"
          onClick={openModal}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          新增買賣紀錄
        </button>
      </header>

      {/* Portfolio KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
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
        <div className="px-6 py-3.5 border-r border-slate-200 dark:border-zinc-800">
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
        <div className="px-6 py-3.5">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            累積已實現損益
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
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 pb-24 lg:pb-8">
        {/* Holdings Table */}
        <section aria-label="庫存持股與現價試算" className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              目前庫存持股（可直接輸入現價即時試算損益）
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              採台股習慣標示：獲利為紅字、虧損為綠字；移動加權平均成本含買入手續費
            </p>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {filteredHoldings.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-zinc-400">
                目前無庫存持股，點擊右上角「新增買賣紀錄」建立部位。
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
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* Trade Ledger Table */}
        <section aria-label="買賣成交明細" className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            買賣交易歷史紀錄
          </h2>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {filteredTrades.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-zinc-400">
                尚無任何買賣紀錄。
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
                    <th className="px-4 py-2.5 whitespace-nowrap">交易日期</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">買賣別</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">股票</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">股數</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">成交價</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">手續費 / 交易稅</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">總交割金額</th>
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
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              賣出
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
                          {formatCurrency(settlement)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onDeleteTrade(t.id)}
                            aria-label={`刪除 ${t.date} ${t.symbol} 交易`}
                            className="p-1.5 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:text-zinc-500 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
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

      {/* Add Stock Trade Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-modal-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-zinc-800">
              <h2
                id="stock-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-zinc-50"
              >
                新增股票買賣紀錄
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
              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setSide('buy');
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
                    成交日期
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
                    股數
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
                    成交單價
                  </label>
                  <input
                    id="st-price"
                    type="number"
                    min="0.01"
                    step="0.05"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="1000"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    交易成本設定
                  </span>
                  <button
                    type="button"
                    onClick={handleAutoCalcFeeTax}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                  >
                    <Calculator className="h-3 w-3" aria-hidden="true" />
                    試算台股手續費與證交稅
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="st-fee"
                      className="block text-xs text-slate-500 dark:text-zinc-400 mb-1"
                    >
                      手續費（TWD）
                    </label>
                    <input
                      id="st-fee"
                      type="number"
                      min="0"
                      step="1"
                      value={fee}
                      onChange={(e) => setFee(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="st-tax"
                      className="block text-xs text-slate-500 dark:text-zinc-400 mb-1"
                    >
                      證券交易稅（TWD）
                    </label>
                    <input
                      id="st-tax"
                      type="number"
                      min="0"
                      step="1"
                      value={tax}
                      onChange={(e) => setTax(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="st-note"
                  className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                >
                  交易備註（選填）
                </label>
                <input
                  id="st-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="例如：定期定額、逢高獲利了結"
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
                  儲存交易紀錄
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
