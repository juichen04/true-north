import { Calendar } from 'lucide-react';
import { useRef, useState } from 'react';
import { getTaipeiToday } from '../../services/storageService';
import { formatMonthPickerLabel } from '../../utils/datePicker';
import { WheelPickerDialog } from './WheelPickerDialog';

export interface MonthPickerFieldProps {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  id?: string;
  ariaLabel?: string;
  className?: string;
  allowEmpty?: boolean;
  emptyActionLabel?: string;
  placeholder?: string;
}

export function MonthPickerField({
  value,
  onChange,
  min,
  max,
  id,
  ariaLabel,
  className = '',
  allowEmpty = false,
  emptyActionLabel = '清除',
  placeholder = '請選擇月份',
}: MonthPickerFieldProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const currentMonth = getTaipeiToday().slice(0, 7);

  const hasValue = Boolean(value && value.trim());
  const displayText = hasValue ? formatMonthPickerLabel(value) : placeholder;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-left text-sm font-mono tabular-nums hover:bg-slate-50 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:hover:bg-zinc-900 ${
          hasValue
            ? 'text-slate-900 dark:text-zinc-100'
            : 'text-slate-400 dark:text-zinc-500'
        } ${className}`}
      >
        <Calendar
          className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500"
          aria-hidden="true"
        />
        <span className="truncate whitespace-nowrap">{displayText}</span>
      </button>

      <WheelPickerDialog
        isOpen={open}
        mode="month"
        value={value}
        min={min}
        max={max}
        allowEmpty={allowEmpty}
        emptyActionLabel={emptyActionLabel}
        todayValue={currentMonth}
        onConfirm={onChange}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
      />
    </>
  );
}
