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
import { useRef, useState, type ChangeEvent } from 'react';
import { getTaipeiToday } from '../services/storageService';
import type { LifeOSData } from '../types/lifeos';
import {
  buildCsvBackup,
  buildJsonBackup,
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
  onImportJsonBackup: (backup: ParsedJsonBackup) => Promise<void>;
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
  const [pendingBackup, setPendingBackup] = useState<{
    fileName: string;
    parsed: ParsedJsonBackup;
  } | null>(null);
  const [importError, setImportError] = useState('');
  const [importing, setImporting] = useState(false);

  const isCloudLoggedIn = isCloudEnabled && Boolean(userEmail);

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
    try {
      const text = await file.text();
      const parsed = parseJsonBackup(text);
      setPendingBackup({ fileName: file.name, parsed });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '解析 JSON 備份檔失敗');
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingBackup || importing) return;
    setImporting(true);
    setImportError('');
    try {
      await onImportJsonBackup(pendingBackup.parsed);
      setPendingBackup(null);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '匯入 JSON 備份失敗');
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900/60">
        {/* Left: Account Context */}
        <div className="flex items-center gap-2 text-slate-600 dark:text-zinc-400 min-w-0">
          {isCloudLoggedIn ? (
            <span className="truncate">
              個人雲端帳號：<span className="font-medium text-slate-900 dark:text-zinc-100">{userEmail}</span>
            </span>
          ) : (
            <span className="truncate">
              本機儲存模式（設定 Supabase 環境變數即可啟用雲端登入與跨裝置同步）
            </span>
          )}

          {isCloudLoggedIn && isEmptyCloudAccount && (
            <button
              type="button"
              onClick={onSeedCloudDemo}
              className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300 whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              匯入初始範例資料
            </button>
          )}
        </div>

        {/* Right: Export / Import + Sync Status + Auth action */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
            匯出 JSON 備份
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            匯出 CSV
          </button>

          <button
            type="button"
            onClick={() => {
              setImportError('');
              fileInputRef.current?.click();
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            匯入 JSON 備份
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleSelectJsonFile}
            className="sr-only"
            aria-label="選擇 JSON 備份檔案"
          />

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

          {isCloudLoggedIn ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              登出
            </button>
          ) : onOpenAuthScreen ? (
            <button
              type="button"
              onClick={onOpenAuthScreen}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              雲端設定
            </button>
          ) : null}
        </div>
      </div>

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
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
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
                onClick={() => {
                  setPendingBackup(null);
                  setImportError('');
                }}
                aria-label="取消匯入"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs text-slate-700">
              <div className="font-semibold text-slate-900">備份內容筆數摘要：</div>
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">資金帳戶</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.accounts.length} 筆
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">記帳與轉帳</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.transactions.length} 筆
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">時間箱行程</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.timeBlocks.length} 筆
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">待辦任務</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.inboxTasks.length} 筆
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">股票交易</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.stockTrades.length} 筆
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">每日省思</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {pendingBackup.parsed.reflections.length} 筆
                  </span>
                </div>
                <div className="col-span-2 flex items-center justify-between border-t border-slate-200 pt-2">
                  <span className="text-slate-500">股票自訂現價</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {Object.keys(pendingBackup.parsed.stockPrices).length} 檔
                  </span>
                </div>
              </div>

              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800 leading-relaxed">
                {isCloudLoggedIn
                  ? '雲端模式將逐表寫入您的 Supabase 帳戶（accounts → transactions → inbox_tasks → schedules → stocks → stock_prices → reflections），並由資料庫 trigger 重新計算帳戶餘額。'
                  : '本機展示模式將以這份備份資料覆蓋目前的本機資料。'}
              </p>

              {importError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700"
                >
                  {importError}
                </div>
              )}
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={importing}
                onClick={() => {
                  setPendingBackup(null);
                  setImportError('');
                }}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                取消
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {importing ? '正在逐表寫入...' : '確定匯入備份'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

