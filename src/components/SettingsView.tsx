import { AlertTriangle, CalendarOff, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import type { HolidayMarket, MarketHoliday } from '../types/lifeos';
import { getTaipeiToday } from '../utils/postingDate';
import { DatePickerField } from './ui/DatePickerField';

const MARKET_OPTIONS: Array<{ value: HolidayMarket; label: string; exchange: string }> = [
  { value: 'TW', label: '台股（TW）', exchange: '台灣證券交易所 TWSE' },
  { value: 'US', label: '美股（US）', exchange: '紐約證交所 NYSE' },
  { value: 'JP', label: '日股（JP）', exchange: '日本交易所 JPX' },
];

const OFFICIAL_SYNC_ERROR_TEXT = '無法取得官方休市日，請手動新增或稍後再試';

interface SettingsViewProps {
  marketHolidays: MarketHoliday[];
  isCloudLoggedIn: boolean;
  onSyncHolidays: (
    market: HolidayMarket,
    year: number
  ) => Promise<{ updatedAt: string; count: number; cached: boolean }>;
  onAddManualHoliday: (input: {
    market: HolidayMarket;
    holidayDate: string;
    name: string;
  }) => Promise<void>;
  onDeleteHoliday: (id: string) => Promise<void>;
}

function formatSyncTimestamp(iso: string): string {
  if (!iso) return '';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso.slice(0, 16).replace('T', ' ');
    return new Intl.DateTimeFormat('zh-TW', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(dt);
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export function SettingsView({
  marketHolidays,
  isCloudLoggedIn,
  onSyncHolidays,
  onAddManualHoliday,
  onDeleteHoliday,
}: SettingsViewProps) {
  const today = getTaipeiToday();
  const currentYear = Number(today.slice(0, 4)) || 2026;

  const [selectedMarket, setSelectedMarket] = useState<HolidayMarket>('TW');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);

  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncByKey, setLastSyncByKey] = useState<
    Record<string, { updatedAt: string; count: number; cached: boolean }>
  >({});

  const [manualDate, setManualDate] = useState<string>(`${currentYear}-01-01`);
  const [manualName, setManualName] = useState<string>('');
  const [manualSaving, setManualSaving] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);

  const [pendingDeleteAutoId, setPendingDeleteAutoId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const yearOptions = useMemo(() => {
    const years = new Set<number>();
    for (let y = currentYear - 2; y <= currentYear + 2; y += 1) {
      years.add(y);
    }
    for (const h of marketHolidays) {
      const y = Number(String(h.holidayDate || '').slice(0, 4));
      if (Number.isInteger(y) && y >= 2000 && y <= 2100) {
        years.add(y);
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [currentYear, marketHolidays]);

  const filteredHolidays = useMemo(() => {
    const yearPrefix = `${selectedYear}-`;
    return marketHolidays
      .filter(
        (h) =>
          h.market === selectedMarket &&
          String(h.holidayDate || '').startsWith(yearPrefix)
      )
      .slice()
      .sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
  }, [marketHolidays, selectedMarket, selectedYear]);

  const syncKey = `${selectedMarket}-${selectedYear}`;
  const lastSyncInfo = lastSyncByKey[syncKey];
  const selectedMarketMeta =
    MARKET_OPTIONS.find((m) => m.value === selectedMarket) ?? MARKET_OPTIONS[0];

  const handleYearChange = (nextYear: number) => {
    setSelectedYear(nextYear);
    setPendingDeleteAutoId(null);
    setSyncError(null);
    setManualError(null);
    if (!manualDate.startsWith(`${nextYear}-`)) {
      setManualDate(nextYear === currentYear ? today : `${nextYear}-01-01`);
    }
  };

  const handleMarketChange = (nextMarket: HolidayMarket) => {
    setSelectedMarket(nextMarket);
    setPendingDeleteAutoId(null);
    setSyncError(null);
    setManualError(null);
  };

  const handleSyncClick = async () => {
    setSyncing(true);
    setSyncError(null);
    try {
      const result = await onSyncHolidays(selectedMarket, selectedYear);
      setLastSyncByKey((prev) => ({
        ...prev,
        [syncKey]: {
          updatedAt: result.updatedAt,
          count: result.count,
          cached: result.cached,
        },
      }));
    } catch {
      setSyncError(OFFICIAL_SYNC_ERROR_TEXT);
    } finally {
      setSyncing(false);
    }
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setManualError(null);
    const trimmedName = manualName.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(manualDate)) {
      setManualError('請選擇有效的休市日期');
      return;
    }
    if (!trimmedName) {
      setManualError('請輸入休市名稱');
      return;
    }
    setManualSaving(true);
    try {
      await onAddManualHoliday({
        market: selectedMarket,
        holidayDate: manualDate,
        name: trimmedName,
      });
      setManualName('');
      const addedYear = Number(manualDate.slice(0, 4));
      if (Number.isInteger(addedYear) && addedYear !== selectedYear) {
        setSelectedYear(addedYear);
      }
    } catch (err) {
      setManualError(err instanceof Error && err.message ? err.message : '新增休市日失敗');
    } finally {
      setManualSaving(false);
    }
  };

  const handleDeleteClick = async (holiday: MarketHoliday) => {
    setDeleteError(null);
    if (holiday.source === 'auto' && pendingDeleteAutoId !== holiday.id) {
      setPendingDeleteAutoId(holiday.id);
      return;
    }
    setDeletingId(holiday.id);
    try {
      await onDeleteHoliday(holiday.id);
      setPendingDeleteAutoId(null);
    } catch (err) {
      setDeleteError(err instanceof Error && err.message ? err.message : '刪除休市日失敗');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-3.5">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            設定
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            管理各證券市場休市日曆，作為股票 T+1／T+2 交割日自動推算依據
          </p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 pb-24 lg:pb-8">
        <section
          aria-label="休市日管理"
          className="rounded-xl border border-slate-200 bg-white shadow-xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 rounded-lg bg-slate-100 p-2 text-slate-700">
                <CalendarOff className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">休市日</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  目前檢視：{selectedMarketMeta.exchange} · {selectedYear} 年（共{' '}
                  {filteredHolidays.length} 筆）
                </p>
                {lastSyncInfo && (
                  <p className="text-xs text-emerald-700 mt-1 font-mono tabular-nums">
                    上次更新：{formatSyncTimestamp(lastSyncInfo.updatedAt)} · 共{' '}
                    {lastSyncInfo.count} 筆
                    {lastSyncInfo.cached ? '（今日快取）' : ''}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="選擇市場"
                value={selectedMarket}
                onChange={(e) => handleMarketChange(e.target.value as HolidayMarket)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                {MARKET_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="選擇年份"
                value={selectedYear}
                onChange={(e) => handleYearChange(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y} 年
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleSyncClick}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-btn px-3.5 py-2 text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {syncing ? '更新中...' : '更新休市日'}
              </button>
            </div>
          </div>

          {!isCloudLoggedIn && (
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-xs text-slate-600">
              目前為本機離線模式：自動抓取官方休市日需要登入雲端同步，您仍可直接在下方手動新增或刪除休市日。
            </div>
          )}

          {syncError && (
            <div
              role="alert"
              className="flex items-center gap-2 border-b border-rose-200 bg-rose-50 px-5 py-3 text-xs font-medium text-rose-700"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{syncError}</span>
            </div>
          )}

          {deleteError && (
            <div
              role="alert"
              className="flex items-center gap-2 border-b border-rose-200 bg-rose-50 px-5 py-3 text-xs font-medium text-rose-700"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{deleteError}</span>
            </div>
          )}

          {/* Manual Add Form */}
          <form
            onSubmit={handleManualSubmit}
            className="border-b border-slate-200 bg-slate-50/60 px-5 py-4"
          >
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label
                  htmlFor="manual-holiday-date"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  休市日期
                </label>
                <DatePickerField
                  id="manual-holiday-date"
                  ariaLabel="手動新增休市日期"
                  value={manualDate}
                  onChange={setManualDate}
                  className="w-40 px-2.5 py-1.5 bg-white"
                />
              </div>

              <div className="flex-1 min-w-[180px]">
                <label
                  htmlFor="manual-holiday-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  休市名稱
                </label>
                <input
                  id="manual-holiday-name"
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="例如：颱風假、國定假日補假"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={manualSaving}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {manualSaving ? '新增中...' : '手動新增休市日'}
              </button>
            </div>
            {manualError && (
              <p role="alert" className="mt-2 text-xs font-medium text-rose-600">
                {manualError}
              </p>
            )}
          </form>

          {/* Holiday Table */}
          <div className="overflow-x-auto">
            {filteredHolidays.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500">
                {selectedMarket} 市場 {selectedYear} 年尚未設定任何休市日；可點擊上方「更新休市日」抓取代號對應交易所公告，或手動新增。
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                    <th className="px-5 py-2.5 whitespace-nowrap">日期</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">名稱</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">來源</th>
                    <th className="px-5 py-2.5 text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredHolidays.map((h) => {
                    const isConfirmingAuto =
                      h.source === 'auto' && pendingDeleteAutoId === h.id;
                    const isDeleting = deletingId === h.id;

                    return (
                      <tr key={h.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                          {h.holidayDate}
                        </td>
                        <td className="px-4 py-3 text-slate-900 font-medium">
                          {h.name}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-mono font-medium ${
                              h.source === 'manual'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}
                          >
                            {h.source === 'manual' ? 'manual 手動' : 'auto 官方'}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          {isConfirmingAuto ? (
                            <div className="inline-flex flex-wrap items-center justify-end gap-2">
                              <span className="text-xs text-amber-700">
                                確定刪除此官方休市日？下次執行自動更新時可能會重新加回。
                              </span>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => handleDeleteClick(h)}
                                className="rounded-md bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                              >
                                {isDeleting ? '刪除中...' : '確定刪除'}
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setPendingDeleteAutoId(null)}
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => handleDeleteClick(h)}
                              aria-label={`刪除 ${h.holidayDate} ${h.name}`}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>刪除</span>
                            </button>
                          )}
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
    </div>
  );
}
