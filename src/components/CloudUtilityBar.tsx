import {
  AlertCircle,
  Cloud,
  Download,
  LogOut,
  RefreshCw,
  Sparkles,
} from 'lucide-react';

export type SyncState = 'synced' | 'syncing' | 'error' | 'local';

interface CloudUtilityBarProps {
  syncState: SyncState;
  userEmail?: string | null;
  isCloudEnabled: boolean;
  isEmptyCloudAccount: boolean;
  onSeedCloudDemo: () => void;
  onSignOut: () => void;
  onOpenAuthScreen?: () => void;
}

export function CloudUtilityBar({
  syncState,
  userEmail,
  isCloudEnabled,
  isEmptyCloudAccount,
  onSeedCloudDemo,
  onSignOut,
  onOpenAuthScreen,
}: CloudUtilityBarProps) {

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900/60">
      {/* Left: Account Context */}
      <div className="flex items-center gap-2 text-slate-600 dark:text-zinc-400 min-w-0">
        {isCloudEnabled && userEmail ? (
          <span className="truncate">
            個人雲端帳號：<span className="font-medium text-slate-900 dark:text-zinc-100">{userEmail}</span>
          </span>
        ) : (
          <span className="truncate">
            本機儲存模式（設定 Supabase 環境變數即可啟用雲端登入與跨裝置同步）
          </span>
        )}

        {isCloudEnabled && isEmptyCloudAccount && (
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

      {/* Right: Sync Status Indicator + Auth action */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Green Cloud Sync Status Indicator requested by user */}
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


        {isCloudEnabled && userEmail ? (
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
  );
}
