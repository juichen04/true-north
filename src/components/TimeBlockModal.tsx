import { Copy, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type {
  FinanceCategory,
  TimeBlock,
  TimeBlockCategory,
  TimeBlockKind,
} from '../types/lifeos';
import {
  ADD_CATEGORY_OPTION_VALUE,
  buildCategoryDropdownOptions,
  validateCategoryNameForList,
} from '../utils/financeMath';
import {
  TIME_BLOCK_KIND_STYLES as KIND_STYLES,
  TOTAL_SLOTS,
  formatSlotDuration,
  hasSlotOverlap,
  slotToTime,
} from '../utils/timeSlots';

interface TimeBlockModalProps {
  isOpen: boolean;
  date: string;
  initialKind: TimeBlockKind;
  initialStartSlot: number;
  initialEndSlot: number;
  editingBlock: TimeBlock | null;
  allBlocks: TimeBlock[];
  categories: string[];
  onAddCategory?: (name: string) => Promise<FinanceCategory>;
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
  categories,
  onAddCategory,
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
    editingBlock?.category ?? categories[0] ?? '深度工作'
  );
  const [startSlot, setStartSlot] = useState(
    editingBlock?.startSlot ?? initialStartSlot
  );
  const [endSlot, setEndSlot] = useState(
    editingBlock?.endSlot ?? initialEndSlot
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [inlineAddOpen, setInlineAddOpen] = useState(false);
  const [inlineAddName, setInlineAddName] = useState('');
  const [inlineAddError, setInlineAddError] = useState('');
  const [inlineAddSaving, setInlineAddSaving] = useState(false);

  if (!isOpen) return null;

  const categoryOptions = buildCategoryDropdownOptions(categories, category);

  const handleConfirmInlineAddTag = async () => {
    if (!onAddCategory || inlineAddSaving) return;
    const check = validateCategoryNameForList('timeblock', inlineAddName, categories);
    if (check.valid === false) {
      setInlineAddError(check.message ?? '標籤名稱格式不正確');
      return;
    }
    setInlineAddSaving(true);
    setInlineAddError('');
    try {
      const created = await onAddCategory(check.name ?? inlineAddName.trim());
      setCategory(created.name);
      setInlineAddOpen(false);
      setInlineAddName('');
      setInlineAddError('');
    } catch (err) {
      setInlineAddError(err instanceof Error ? err.message : '新增標籤失敗');
    } finally {
      setInlineAddSaving(false);
    }
  };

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
            className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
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
                    ? KIND_STYLES.plan.modalToggleActive
                    : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-zinc-100'
                }`}
              >
                計畫中
              </button>
              <button
                type="button"
                onClick={() => {
                  setKind('log');
                  setErrorMsg('');
                }}
                className={`py-2 px-3 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  kind === 'log'
                    ? KIND_STYLES.log.modalToggleActive
                    : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-zinc-100'
                }`}
              >
                已完成紀錄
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
                onChange={(e) => {
                  if (e.target.value === ADD_CATEGORY_OPTION_VALUE) {
                    setInlineAddOpen(true);
                    setInlineAddName('');
                    setInlineAddError('');
                    return;
                  }
                  setCategory(e.target.value as TimeBlockCategory);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                {onAddCategory && (
                  <option value={ADD_CATEGORY_OPTION_VALUE}>
                    ＋ 新增標籤…
                  </option>
                )}
              </select>
            </div>
          </div>

          {inlineAddOpen && onAddCategory && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  aria-label="新標籤名稱"
                  value={inlineAddName}
                  onChange={(e) => {
                    setInlineAddName(e.target.value);
                    setInlineAddError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      void handleConfirmInlineAddTag();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setInlineAddOpen(false);
                      setInlineAddName('');
                      setInlineAddError('');
                    }
                  }}
                  placeholder="輸入標籤名稱（1-12字）"
                  maxLength={12}
                  disabled={inlineAddSaving}
                  className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  autoFocus
                />
                <button
                  type="button"
                  disabled={inlineAddSaving}
                  onClick={() => void handleConfirmInlineAddTag()}
                  className="px-2.5 py-1.5 rounded-lg bg-btn text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-50 whitespace-nowrap"
                >
                  {inlineAddSaving ? '新增中' : '確認'}
                </button>
                <button
                  type="button"
                  disabled={inlineAddSaving}
                  onClick={() => {
                    setInlineAddOpen(false);
                    setInlineAddName('');
                    setInlineAddError('');
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  取消
                </button>
              </div>
              {inlineAddError && (
                <p
                  role="alert"
                  className="text-xs font-medium text-rose-600 dark:text-rose-400"
                >
                  {inlineAddError}
                </p>
              )}
            </div>
          )}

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
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap ${KIND_STYLES.log.modalActionButton}`}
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
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-btn text-sm font-medium text-white hover:bg-btn-hover transition-colors whitespace-nowrap"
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
