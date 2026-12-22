import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  buildDayList,
  buildMonthList,
  buildYearList,
  clampDate,
  formatDateLabel,
  formatMonthPickerLabel,
  parseYearMonth,
  parseYearMonthDay,
  reconcileDateParts,
  reconcileMonthParts,
} from '../../utils/datePicker';
import { WheelColumn, type WheelOption } from './WheelColumn';

interface WheelPickerDialogProps {
  isOpen: boolean;
  mode: 'date' | 'month';
  value: string;
  min?: string;
  max?: string;
  allowEmpty?: boolean;
  emptyActionLabel?: string;
  todayValue: string;
  onConfirm: (nextValue: string) => void;
  onClose: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}

export function WheelPickerDialog({
  isOpen,
  mode,
  value,
  min,
  max,
  allowEmpty = false,
  emptyActionLabel = '清除',
  todayValue,
  onConfirm,
  onClose,
  triggerRef,
}: WheelPickerDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);
  const [jumpSeq, setJumpSeq] = useState(0);

  const initialDraft = useMemo(() => {
    const base = value.trim() ? value.trim() : todayValue;
    return clampDate(base, min, max);
  }, [value, todayValue, min, max]);

  const [draft, setDraft] = useState(initialDraft);

  // Sync draft when dialog opens
  useEffect(() => {
    if (isOpen) {
      setDraft(initialDraft);
    }
  }, [isOpen, initialDraft]);

  // Body scroll lock, focus management, and capture-phase Escape handling
  useEffect(() => {
    if (!isOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        triggerRef.current?.focus();
      }
      return;
    }

    wasOpenRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.requestAnimationFrame(() => {
      dialogRef.current?.focus();
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(focusTimer);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose, triggerRef]);

  const todayYear = useMemo(() => {
    const parsed = parseYearMonth(todayValue);
    return parsed?.year ?? new Date().getFullYear();
  }, [todayValue]);

  const draftParts = useMemo(() => {
    if (mode === 'date') {
      const parsed =
        parseYearMonthDay(draft) ??
        parseYearMonthDay(todayValue) ?? {
          year: todayYear,
          month: 1,
          day: 1,
        };
      return parsed;
    }
    const parsed =
      parseYearMonth(draft) ??
      parseYearMonth(todayValue) ?? {
        year: todayYear,
        month: 1,
      };
    return { year: parsed.year, month: parsed.month, day: 1 };
  }, [mode, draft, todayValue, todayYear]);

  const yearOptions = useMemo<WheelOption<number>[]>(() => {
    const years = buildYearList(todayYear, min, max, draft);
    return years.map((y) => ({ value: y, label: `${y} 年` }));
  }, [todayYear, min, max, draft]);

  const monthOptions = useMemo<WheelOption<number>[]>(() => {
    const months = buildMonthList(draftParts.year, min, max);
    return months.map((m) => ({ value: m, label: `${m} 月` }));
  }, [draftParts.year, min, max]);

  const dayOptions = useMemo<WheelOption<number>[]>(() => {
    if (mode !== 'date') return [];
    const days = buildDayList(draftParts.year, draftParts.month, min, max);
    return days.map((d) => ({ value: d, label: `${d} 日` }));
  }, [mode, draftParts.year, draftParts.month, min, max]);

  const isTodayOutOfRange = useMemo(() => {
    const clampedToday = clampDate(todayValue, min, max);
    return clampedToday !== todayValue;
  }, [todayValue, min, max]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleYearChange = (nextYear: number) => {
    if (mode === 'date') {
      setDraft(
        reconcileDateParts(
          nextYear,
          draftParts.month,
          draftParts.day,
          min,
          max
        )
      );
    } else {
      setDraft(reconcileMonthParts(nextYear, draftParts.month, min, max));
    }
  };

  const handleMonthChange = (nextMonth: number) => {
    if (mode === 'date') {
      setDraft(
        reconcileDateParts(
          draftParts.year,
          nextMonth,
          draftParts.day,
          min,
          max
        )
      );
    } else {
      setDraft(reconcileMonthParts(draftParts.year, nextMonth, min, max));
    }
  };

  const handleDayChange = (nextDay: number) => {
    setDraft(
      reconcileDateParts(draftParts.year, draftParts.month, nextDay, min, max)
    );
  };

  const handleJumpToday = () => {
    if (isTodayOutOfRange) return;
    setDraft(todayValue);
    setJumpSeq((seq) => seq + 1);
  };

  const handleConfirm = () => {
    const finalValue = clampDate(draft, min, max);
    onConfirm(finalValue);
    onClose();
  };

  const handleClear = () => {
    onConfirm('');
    onClose();
  };

  const previewLabel =
    mode === 'date' ? formatDateLabel(draft) : formatMonthPickerLabel(draft);

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'date' ? '選擇日期' : '選擇月份'}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="picker-panel-enter w-full rounded-t-2xl sm:rounded-2xl sm:max-w-[320px] border-t sm:border border-slate-200 dark:border-zinc-800 bg-[var(--color-surface)] dark:bg-zinc-900 px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-4 shadow-2xl focus:outline-none"
      >
        {/* Mobile drag handle indicator */}
        <div
          aria-hidden="true"
          className="mx-auto mb-2 h-1 w-9 rounded-full bg-slate-300 dark:bg-zinc-700 sm:hidden"
        />

        {/* Preview Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-2.5">
          <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            {mode === 'date' ? '選擇日期' : '選擇月份'}
          </span>
          <span className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-100">
            {previewLabel}
          </span>
        </div>

        {/* Wheel Columns */}
        <div className="my-3 flex items-center gap-1">
          <WheelColumn
            items={yearOptions}
            value={draftParts.year}
            onChange={handleYearChange}
            ariaLabel="年"
            scrollHintSeq={jumpSeq}
          />
          <WheelColumn
            items={monthOptions}
            value={draftParts.month}
            onChange={handleMonthChange}
            ariaLabel="月"
            scrollHintSeq={jumpSeq}
          />
          {mode === 'date' && (
            <WheelColumn
              items={dayOptions}
              value={draftParts.day}
              onChange={handleDayChange}
              ariaLabel="日"
              scrollHintSeq={jumpSeq}
            />
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleJumpToday}
              disabled={isTodayOutOfRange}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 whitespace-nowrap"
            >
              {mode === 'date' ? '今天' : '本月'}
            </button>

            {allowEmpty && (
              <button
                type="button"
                onClick={handleClear}
                className="px-2 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100 whitespace-nowrap"
              >
                {emptyActionLabel}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleConfirm}
            className="rounded-lg bg-[var(--color-btn)] px-4 py-1.5 text-xs font-medium text-white hover:bg-[var(--color-btn-hover)] transition-colors whitespace-nowrap"
          >
            完成
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
