import { Copy, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type {
  TimeBlock,
  TimeBlockCategory,
  TimeBlockKind,
} from '../types/lifeos';
import {
  TOTAL_SLOTS,
  formatSlotDuration,
  hasSlotOverlap,
  slotToTime,
} from '../utils/timeSlots';

const CATEGORIES: TimeBlockCategory[] = [
  '深度工作',
  '會議溝通',
  '學習成長',
  '健康運動',
  '生活雜務',
];

interface TimeBlockModalProps {
  isOpen: boolean;
  date: string;
  initialKind: TimeBlockKind;
  initialStartSlot: number;
  initialEndSlot: number;
  editingBlock: TimeBlock | null;
  allBlocks: TimeBlock[];
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    date: string;
    kind: TimeBlockKind;
    title: string;
    description: string;
    category: TimeBlockCategory;
    startSlot: number;
    endSlot: number;
  }) => void;
  onDelete: (id: string) => void;
  onDuplicateToLog?: (block: TimeBlock) => void;
}

export function TimeBlockModal({
  isOpen,
  date,
  initialKind,
  initialStartSlot,
  initialEndSlot,
  editingBlock,
  allBlocks,
  onClose,
  onSave,
  onDelete,
  onDuplicateToLog,
}: TimeBlockModalProps) {
  const [kind, setKind] = useState<TimeBlockKind>(
    editingBlock?.kind ?? initialKind
  );
  const [title, setTitle] = useState(editingBlock?.title ?? '');
  const [description, setDescription] = useState(
    editingBlock?.description ?? ''
  );
  const [category, setCategory] = useState<TimeBlockCategory>(
    editingBlock?.category ?? '深度工作'
  );
  const [startSlot, setStartSlot] = useState(
    editingBlock?.startSlot ?? initialStartSlot
  );
  const [endSlot, setEndSlot] = useState(
    editingBlock?.endSlot ?? initialEndSlot
  );
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const handleStartChange = (newStart: number) => {
    setStartSlot(newStart);
    if (endSlot <= newStart) {
      setEndSlot(Math.min(TOTAL_SLOTS, newStart + 1));
    }
    setErrorMsg('');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setErrorMsg('請輸入行程標題');
      return;
    }
    if (endSlot <= startSlot) {
      setErrorMsg('結束時間必須晚於開始時間');
      return;
    }
    if (
      hasSlotOverlap(
        allBlocks,
        date,
        kind,
        startSlot,
        endSlot,
        editingBlock?.id
      )
    ) {
      setErrorMsg(
        `此時段與既有的「${kind === 'plan' ? '計畫中' : '已完成紀錄'}」行程重疊，請調整起訖時間。`
      );
      return;
    }

    onSave({
      id: editingBlock?.id,
      date,
      kind,
      title: trimmed,
      description: description.trim(),
      category,
      startSlot,
      endSlot,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="timeblock-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-zinc-800">
          <div>
            <h2
              id="timeblock-modal-title"
              className="text-lg font-semibold text-slate-900 dark:text-zinc-50"
            >
              {editingBlock ? '編輯時間塊' : '新增 30 分鐘時間塊'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono mt-0.5">
              {date} · {slotToTime(startSlot)} - {slotToTime(endSlot)}（
              {formatSlotDuration(endSlot - startSlot)}）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉視窗"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
              類型區分
            </span>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-slate-100 dark:bg-zinc-800">
              <button
                type="button"
                onClick={() => {
                  setKind('plan');
                  setErrorMsg('');
                }}
                className={`py-2 px-3 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  kind === 'plan'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-zinc-100'
                }`}
              >
                計畫中（Plan）
              </button>
              <button
                type="button"
                onClick={() => {
                  setKind('log');
                  setErrorMsg('');
                }}
                className={`py-2 px-3 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  kind === 'log'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-zinc-100'
                }`}
              >
                已完成紀錄（Log）
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="tb-title"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
            >
              行程標題
            </label>
            <input
              id="tb-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setErrorMsg('');
              }}
              placeholder="例如：深度開發核心模組、團隊週會"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="tb-start"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
              >
                開始時間
              </label>
              <select
                id="tb-start"
                value={startSlot}
                onChange={(e) => handleStartChange(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              >
                {Array.from({ length: TOTAL_SLOTS }, (_, idx) => (
                  <option key={idx} value={idx}>
                    {slotToTime(idx)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tb-end"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
              >
                結束時間
              </label>
              <select
                id="tb-end"
                value={endSlot}
                onChange={(e) => {
                  setEndSlot(Number(e.target.value));
                  setErrorMsg('');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              >
                {Array.from(
                  { length: TOTAL_SLOTS - startSlot },
                  (_, offset) => startSlot + offset + 1
                ).map((slot) => (
                  <option key={slot} value={slot}>
                    {slotToTime(slot)}（{formatSlotDuration(slot - startSlot)}）
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tb-category"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
              >
                分類標籤
              </label>
              <select
                id="tb-category"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as TimeBlockCategory)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="tb-desc"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
            >
              備註與執行細節（會同步至 Apple 日曆描述）
            </label>
            <textarea
              id="tb-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="記錄預期產出或實際執行的心得..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {errorMsg}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              {editingBlock && (
                <button
                  type="button"
                  onClick={() => onDelete(editingBlock.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  刪除
                </button>
              )}
              {editingBlock &&
                editingBlock.kind === 'plan' &&
                onDuplicateToLog && (
                  <button
                    type="button"
                    onClick={() => onDuplicateToLog(editingBlock)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40 whitespace-nowrap"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    複製為實際紀錄
                  </button>
                )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-slate-900 text-sm font-medium text-white hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 whitespace-nowrap"
              >
                {editingBlock ? '儲存變更' : '建立時間塊'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
