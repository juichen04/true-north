import { Check, Copy, Download, ExternalLink, Smartphone, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { TimeBlock } from '../types/lifeos';
import { generateIcsCalendar, type IcsFilterMode } from '../utils/icsGenerator';

interface AppleCalendarModalProps {
  isOpen: boolean;
  timeBlocks: TimeBlock[];
  userId?: string | null;
  onClose: () => void;
}

export function AppleCalendarModal({
  isOpen,
  timeBlocks,
  userId,
  onClose,
}: AppleCalendarModalProps) {
  const [filterMode, setFilterMode] = useState<IcsFilterMode>('all');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedIcs, setCopiedIcs] = useState(false);

  const icsContent = useMemo(
    () =>
      generateIcsCalendar(timeBlocks, {
        filter: filterMode,
        calendarName:
          filterMode === 'plan'
            ? 'LifeOS 計畫時間箱'
            : filterMode === 'log'
            ? 'LifeOS 實際時間紀錄'
            : 'LifeOS 時間箱行程',
      }),
    [timeBlocks, filterMode]
  );

  if (!isOpen) return null;

  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://your-lifeos-domain.vercel.app';
  const uidParam = userId ? `&uid=${encodeURIComponent(userId)}` : '';
  const httpsSubscriptionUrl = `${origin}/api/calendar.ics?filter=${filterMode}${uidParam}`;
  const webcalSubscriptionUrl = httpsSubscriptionUrl.replace(/^https?:\/\//, 'webcal://');

  const eventCount = timeBlocks.filter((b) =>
    filterMode === 'all' ? true : b.kind === filterMode
  ).length;

  const handleCopyText = async (text: string, type: 'url' | 'ics') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'url') {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2000);
      } else {
        setCopiedIcs(true);
        setTimeout(() => setCopiedIcs(false), 2000);
      }
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const handleDownloadIcs = () => {
    const blob = new Blob([icsContent], {
      type: 'text/calendar;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lifeos-${filterMode}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apple-cal-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-zinc-800">
          <div>
            <h2
              id="apple-cal-modal-title"
              className="text-lg font-semibold text-slate-900 dark:text-zinc-50"
            >
              Apple 日曆訂閱設定（RFC 5545 .ics）
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              台灣時區 Asia/Taipei · 目前共編譯 {eventCount} 筆 VEVENT 行程
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉 Apple 日曆訂閱設定"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Filter Selection */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                訂閱同步範圍
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                可選擇同時匯出「計畫中」與「已完成紀錄」，或僅訂閱單一類型
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-zinc-800">
              {(
                [
                  { id: 'all', label: '全部行程' },
                  { id: 'plan', label: '僅計畫中 (Plan)' },
                  { id: 'log', label: '僅已完成紀錄 (Log)' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilterMode(opt.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    filterMode === opt.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-950 dark:text-zinc-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Subscription URL Box */}
          <section className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                訂閱網址（Vercel Serverless API：/api/calendar.ics）
              </h3>
              <a
                href={webcalSubscriptionUrl}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                透過 webcal:// 喚起本機日曆
              </a>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                aria-label="Apple 日曆訂閱網址"
                value={httpsSubscriptionUrl}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              />
              <button
                type="button"
                onClick={() => handleCopyText(httpsSubscriptionUrl, 'url')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-xs font-medium text-white hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 whitespace-nowrap shrink-0"
              >
                {copiedUrl ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    已複製網址
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    複製訂閱連結
                  </>
                )}
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-zinc-400">
              專案已內附 <span className="font-mono">api/calendar.js</span> 與{' '}
              <span className="font-mono">vercel.json</span>，請於 Vercel 後台設定{' '}
              <span className="font-mono">SUPABASE_URL</span> 與{' '}
              <span className="font-mono">SUPABASE_SERVICE_ROLE_KEY</span> 環境變數，Apple 日曆即可自動讀取最新行程並背景更新。
            </p>
          </section>

          {/* iPhone Step-by-Step Guide */}
          <section className="rounded-lg border border-slate-200 p-4 dark:border-zinc-800">
            <div className="flex items-center gap-2 mb-3">
              <Smartphone
                className="h-4 w-4 text-blue-600 dark:text-blue-400"
                aria-hidden="true"
              />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                iPhone / iPad 一鍵訂閱教學步驟
              </h3>
            </div>
            <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-600 dark:text-zinc-300">
              <li className="rounded-md bg-slate-50 px-3 py-2 dark:bg-zinc-950">
                <span className="font-semibold text-slate-900 dark:text-zinc-100">
                  步驟 1：
                </span>
                開啟 iPhone「設定」App，往下滑選擇「App」&gt;「日曆」。
              </li>
              <li className="rounded-md bg-slate-50 px-3 py-2 dark:bg-zinc-950">
                <span className="font-semibold text-slate-900 dark:text-zinc-100">
                  步驟 2：
                </span>
                點選「帳號」&gt;「加入帳號」&gt;「其他」。
              </li>
              <li className="rounded-md bg-slate-50 px-3 py-2 dark:bg-zinc-950">
                <span className="font-semibold text-slate-900 dark:text-zinc-100">
                  步驟 3：
                </span>
                點選「加入已訂閱的日曆」，貼上上方複製的訂閱連結並按「下一步」。
              </li>
              <li className="rounded-md bg-slate-50 px-3 py-2 dark:bg-zinc-950">
                <span className="font-semibold text-slate-900 dark:text-zinc-100">
                  步驟 4：
                </span>
                確認伺服器資訊後點選「儲存」，即可於 Apple 日曆即時檢視時間箱。
              </li>
            </ol>
          </section>

          {/* Live RFC 5545 .ics Preview */}
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                即時 .ics 原始碼預覽（標準 RFC 5545）
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyText(icsContent, 'ics')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  {copiedIcs ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      已複製 .ics 內容
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      複製 .ics 內容
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadIcs}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  下載 .ics 檔案匯入
                </button>
              </div>
            </div>

            <pre className="max-h-60 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 text-xs font-mono leading-relaxed text-slate-100 dark:border-zinc-800">
              {icsContent}
            </pre>
          </section>
        </div>
      </div>
    </div>
  );
}
