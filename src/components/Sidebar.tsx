import {
  BookOpen,
  CalendarClock,
  RotateCcw,
  Settings,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import type { ModuleTab } from '../types/lifeos';

interface SidebarProps {
  activeTab: ModuleTab;
  onSelectTab: (tab: ModuleTab) => void;
  onResetDemo: () => void;
}

const NAV_ITEMS: Array<{
  id: ModuleTab;
  label: string;
  sublabel: string;
  icon: typeof CalendarClock;
}> = [
  { id: 'timeboxing', label: '時間箱軸', sublabel: '30分鐘規劃與日曆', icon: CalendarClock },
  { id: 'finance', label: '收支紀錄', sublabel: '收支與帳戶互轉', icon: Wallet },
  { id: 'stocks', label: '股票紀錄', sublabel: '成本與未實現損益', icon: TrendingUp },
  { id: 'reflection', label: '每日省思', sublabel: '復盤與明日聚焦', icon: BookOpen },
  { id: 'settings', label: '設定', sublabel: '休市日與偏好設定', icon: Settings },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  onResetDemo,
}: SidebarProps) {
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col border-r border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex h-16 items-center px-6 border-b border-slate-200 dark:border-zinc-800">
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-zinc-50 whitespace-nowrap">
            True North
          </span>
        </div>

        <nav aria-label="主功能導覽" className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors focus-visible:outline-2 focus-visible:outline-btn ${
                    isActive
                    ? 'bg-btn text-white hover:bg-btn-hover'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-zinc-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold leading-tight whitespace-nowrap truncate">
                    {item.label}
                  </div>
                  <div
                    className={`text-xs mt-0.5 truncate ${
                      isActive
                        ? 'text-white/80'
                        : 'text-slate-400 dark:text-zinc-500'
                    }`}
                  >
                    {item.sublabel}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3 space-y-1.5 dark:border-zinc-800">

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-200 dark:hover:bg-zinc-900 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">重設範例資料</span>
            </button>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-900">
              <p className="text-xs text-slate-600 dark:text-zinc-300 mb-2">
                確定還原為預設範例資料？
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onResetDemo();
                    setConfirmReset(false);
                  }}
                  className="flex-1 px-2.5 py-1 text-xs font-medium rounded bg-rose-600 text-white hover:bg-rose-700 whitespace-nowrap"
                >
                  確定重設
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="flex-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  取消
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="行動版功能導覽"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur px-1 py-1.5 dark:border-zinc-800 dark:bg-zinc-950/95"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 min-h-[44px] min-w-0 px-1 py-1 rounded-lg text-[11px] sm:text-xs font-medium transition-colors ${
                isActive
                  ? 'text-btn font-semibold'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap truncate max-w-full">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
