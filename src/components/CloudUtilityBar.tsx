import {
  AlertCircle,
  Cloud,
  Download,
  FileJson,
  FileSpreadsheet,
  LogOut,
  RefreshCw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { getTaipeiToday } from '../services/storageService';
import type { LifeOSData } from '../types/lifeos';
import {
  buildCsvBackup,
  buildJsonBackup,
  formatUserAccountLabel,
  parseJsonBackup,
  triggerDownloadFile,
  type ParsedJsonBackup,
} from '../utils/exportBackup';

export type SyncState = 'synced' | 'syncing' | 'error' | 'local';

interface CloudUtilityBarProps {
  data: LifeOSData;
  syncState: SyncState;
  userEmail?: string | null;
  isCloudEnabled: boolean;
  isEmptyCloudAccount: boolean;
  onSeedCloudDemo: () => void;
  onImportJsonBackup: (
    backup: ParsedJsonBackup,
    options?: { clearExisting?: boolean }
  ) => Promise<void>;
  onSignOut: () => void;
  onOpenAuthScreen?: () => void;
}

export function CloudUtilityBar({
  data,
  syncState,
  userEmail,
  isCloudEnabled,
  isEmptyCloudAccount,
  onSeedCloudDemo,
  onImportJsonBackup,
  onSignOut,
  onOpenAuthScreen,
}: CloudUtilityBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<{
    fileName: string;
    parsed: ParsedJsonBackup;
  } | null>(null);
  const [importError, setImportError] = useState('');
  const [importing, setImporting] = useState(false);
  const [clearStepActive, setClearStepActive] = useState(false);
  const [clearConfirmInput, setClearConfirmInput] = useState('');

  const isCloudLoggedIn = isCloudEnabled && Boolean(userEmail);
  const displayUserLabel = userEmail ? formatUserAccountLabel(userEmail) : '';

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const hasExistingData =
    data.accounts.length > 0 ||
    data.transactions.length > 0 ||
    data.timeBlocks.length > 0 ||
    data.inboxTasks.length > 0 ||
    data.stockTrades.length > 0 ||
    Object.keys(data.stockPrices).length > 0 ||
    Object.keys(data.reflections).length > 0;

  const resetImportModal = () => {
    setPendingBackup(null);
    setImportError('');
    setClearStepActive(false);
    setClearConfirmInput('');
  };

  const handleExportJson = () => {
    const today = getTaipeiToday();
    const content = buildJsonBackup(data);
    triggerDownloadFile(
      `true-north-backup-${today}.json`,
      content,
      'application/json;charset=utf-8'
    );
  };

  const handleExportCsv = () => {
    const today = getTaipeiToday();
    const content = buildCsvBackup(data);
    triggerDownloadFile(
      `true-north-export-${today}.csv`,
      content,
      'text/csv;charset=utf-8'
    );
  };

  const handleSelectJsonFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportError('');
    setClearStepActive(false);
    setClearConfirmInput('');
    try {
      const text = await file.text();
      const parsed = parseJsonBackup(text);
      setPendingBackup({ fileName: file.name, parsed });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '解析 JSON 備份檔失敗');
    }
  };

  const handleImportBlankAccount = async () => {
    if (!pendingBackup || importing || hasExistingData) return;
    setImporting(true);
    setImportError('');
    try {
      await onImportJsonBackup(pendingBackup.parsed, { clearExisting: false });
      resetImportModal();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '匯入 JSON 備份失敗');
    } finally {
      setImporting(false);
    }
  };

  const handleClearAndImport = async () => {
    if (!pendingBackup || importing || clearConfirmInput.trim() !== '清除') return;
    setImporting(true);
    setImportError('');
    try {
      // 清除現有資料前先自動下載一份目前資料的 JSON 備份
      const today = getTaipeiToday();
      const preClearBackup = buildJsonBackup(data);
      triggerDownloadFile(
        `true-north-pre-clear-backup-${today}.json`,
        preClearBackup,
        'application/json;charset=utf-8'
      );

      await onImportJsonBackup(pendingBackup.parsed, { clearExisting: true });
      resetImportModal();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '清除並匯入 JSON 備份失敗');
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <div
        ref={menuRef}
        className="fixed bottom-[72px] right-4 lg:bottom-5 lg:right-5 z-40"
      >
        {menuOpen && (
          <div
            role="menu"
            aria-label="帳號與備份選單"
            className="absolute bottom-14 right-0 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 text-xs space-y-3"
          >
            {/* Account Context */}
            <div className="space-y-1.5 border-b border-slate-100 pb-2.5 dark:border-zinc-800">
              <div className="text-slate-600 dark:text-zinc-400">
                {isCloudLoggedIn ? (
                  <div className="truncate">
                    個人雲端帳號：
                    <span className="font-semibold text-slate-900 dark:text-zinc-100">
                      {displayUserLabel}
                    </span>
                  </div>
                ) : (
                  <div className="leading-relaxed">
                    本機儲存模式（設定 Supabase 環境變數即可啟用雲端登入與跨裝置同步）
                  </div>
                )}
              </div>

              {/* Cloud Sync Status Indicator */}
              <div
                role="status"
                aria-live="polite"
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium whitespace-nowrap ${
                  syncState === 'synced'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : syncState === 'syncing'
                    ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300'
                    : syncState === 'error'
                    ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                }`}
              >
                {syncState === 'syncing' ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : syncState === 'error' ? (
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <span
                    className="h-2 w-2 rounded-full bg-emerald-500"
                    aria-hidden="true"
                  />
                )}
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {syncState === 'syncing'
                    ? '雲端同步中...'
                    : syncState === 'error'
                    ? '同步失敗'
                    : syncState === 'local'
                    ? '本機已儲存（雲端就緒）'
                    : '雲端已同步'}
                </span>
              </div>
            </div>

            {/* Menu Options */}
            <div className="flex flex-col gap-1.5">
              {isCloudLoggedIn && isEmptyCloudAccount && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onSeedCloudDemo();
                  }}
                  className="w-full inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  匯入初始範例資料
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  handleExportJson();
                }}
                className="w-full inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <FileJson className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                匯出 JSON 備份
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  handleExportCsv();
                }}
                className="w-full inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                匯出 CSV
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setImportError('');
                  fileInputRef.current?.click();
                }}
                className="w-full inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                匯入 JSON 備份
              </button>

              {isCloudLoggedIn ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onSignOut();
                  }}
                  className="w-full inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  登出
                </button>
              ) : onOpenAuthScreen ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenAuthScreen();
                  }}
                  className="w-full inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  雲端設定
                </button>
              ) : null}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label="開啟帳號與備份選單"
          title="帳號與備份選單"
          className="h-11 w-11 rounded-full overflow-hidden border border-black/20 bg-slate-900 shadow-lg hover:scale-105 active:scale-95 transition-transform focus-visible:outline-2 focus-visible:outline-btn flex items-center justify-center"
        >
          <img
            src="/favicon.png"
            alt="True North"
            className="h-full w-full object-cover"
          />
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleSelectJsonFile}
        className="sr-only"
        aria-label="選擇 JSON 備份檔案"
      />

      {importError && !pendingBackup && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-6 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <span>JSON 備份匯入失敗：{importError}</span>
          <button
            type="button"
            onClick={() => setImportError('')}
            aria-label="關閉錯誤提示"
            className="rounded p-0.5 hover:bg-rose-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {pendingBackup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-json-title"
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2
                  id="import-json-title"
                  className="text-base font-semibold text-slate-900"
                >
                  確認匯入 JSON 備份
                </h2>
                <p className="mt-1 text-xs text-slate-500 break-all">
                  檔案：{pendingBackup.fileName}
                  {pendingBackup.parsed.exportedAt
                    ? ` · 匯出時間：${pendingBackup.parsed.exportedAt.slice(0, 19).replace('T', ' ')}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                disabled={importing}
                onClick={resetImportModal}
                aria-label="取消匯入"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-xs text-slate-700">
              <div className="font-semibold text-slate-900">備份內容筆數摘要：</div>
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">資金帳戶</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.accounts.length} 筆
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">記帳與轉帳</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.transactions.length} 筆
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">時間箱行程</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.timeBlocks.length} 筆
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">待辦任務</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.inboxTasks.length} 筆
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">股票交易</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.stockTrades.length} 筆
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">每日省思</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.reflections.length} 筆
                  </span>
                </div>
                <div className="col-span-2 flex items-center justify-between border-t border-slate-200 pt-2">
                  <span className="text-slate-600">股票自訂現價</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {Object.keys(pendingBackup.parsed.stockPrices).length} 檔
                  </span>
                </div>
              </div>

              {/* Mandatory Duplicate Warning */}
              <div
                role="alert"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-amber-900 leading-relaxed font-medium"
              >
                匯入會新增資料而不會覆蓋或清除現有資料，若目前帳號已有資料，可能出現重複。
              </div>

              {hasExistingData && (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600 leading-relaxed">
                  目前帳號已偵測到現有資料，已停用「僅匯入到空白帳號」。請選擇「清除現有資料後匯入」。
                </p>
              )}

              {clearStepActive && (
                <div className="space-y-2.5 rounded-lg border border-rose-200 bg-rose-50/70 p-3.5 text-rose-900">
                  <p className="font-semibold">
                    二次確認：清除現有資料後匯入
                  </p>
                  <p className="leading-relaxed text-rose-800">
                    執行清除前會自動下載一份目前資料的 JSON 備份，接著依外鍵順序刪除現有資料（先刪 transactions 由資料庫 trigger 還原餘額，再依序清除 schedules、inbox_tasks、stocks、stock_prices、reflections、accounts），最後逐表寫入新備份。
                  </p>
                  <div>
                    <label
                      htmlFor="clear-import-confirm-input"
                      className="block font-medium text-rose-900 mb-1"
                    >
                      請輸入「清除」二字以確認執行：
                    </label>
                    <input
                      id="clear-import-confirm-input"
                      type="text"
                      value={clearConfirmInput}
                      onChange={(e) => setClearConfirmInput(e.target.value)}
                      placeholder="請輸入「清除」"
                      disabled={importing}
                      className="w-full rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {importError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700"
                >
                  {importError}
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={importing}
                onClick={resetImportModal}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                取消
              </button>

              <button
                type="button"
                disabled={hasExistingData || importing}
                onClick={handleImportBlankAccount}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-900 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {importing && !clearStepActive ? '匯入中...' : '僅匯入到空白帳號'}
              </button>

              {!clearStepActive ? (
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => {
                    setImportError('');
                    setClearConfirmInput('');
                    setClearStepActive(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-40"
                >
                  清除現有資料後匯入
                </button>
              ) : (
                <button
                  type="button"
                  disabled={importing || clearConfirmInput.trim() !== '清除'}
                  onClick={handleClearAndImport}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  {importing ? '正在備份、清除並匯入...' : '確認清除並匯入備份'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

