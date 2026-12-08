import {
  ArrowRight,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type {
  CopiedTimeBlock,
  InboxTask,
  TimeBlock,
  TimeBlockCategory,
  TimeBlockKind,
} from '../types/lifeos';
import {
  TOTAL_SLOTS,
  computeDailyTimeStats,
  computeDraggedSlotRange,
  computePasteRange,
  findNextAvailableSlot,
  formatSlotDuration,
  formatSlotRange,
  hasSlotOverlap,
  slotToTime,
} from '../utils/timeSlots';
import { getTaipeiToday } from '../services/storageService';
import { TimeBlockModal } from './TimeBlockModal';

const SLOT_HEIGHT = 40; // px per 30-min block
const CATEGORIES: TimeBlockCategory[] = [
  '深度工作',
  '會議溝通',
  '學習成長',
  '健康運動',
  '生活雜務',
];

interface TimeboxingViewProps {
  selectedDate: string;
  onChangeDate: (date: string) => void;
  inboxTasks: InboxTask[];
  timeBlocks: TimeBlock[];
  copiedBlock: CopiedTimeBlock | null;
  onCopyTimeBlock: (block: CopiedTimeBlock | null) => void;
  onAddInboxTask: (task: Omit<InboxTask, 'id' | 'createdAt' | 'completed'>) => void;
  onToggleInboxTask: (id: string) => void;
  onDeleteInboxTask: (id: string) => void;
  onSaveTimeBlock: (payload: {
    id?: string;
    date: string;
    kind: TimeBlockKind;
    title: string;
    description: string;
    category: TimeBlockCategory;
    startSlot: number;
    endSlot: number;
    sourceInboxId?: string;
  }) => Promise<void> | void;
  onDeleteTimeBlock: (id: string) => void;
  onOpenAppleCalendar: () => void;
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function TimeboxingView({
  selectedDate,
  onChangeDate,
  inboxTasks,
  timeBlocks,
  copiedBlock,
  onCopyTimeBlock,
  onAddInboxTask,
  onToggleInboxTask,
  onDeleteInboxTask,
  onSaveTimeBlock,
  onDeleteTimeBlock,
  onOpenAppleCalendar,
}: TimeboxingViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const planTrackRef = useRef<HTMLDivElement>(null);
  const logTrackRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  // Inbox state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState<TimeBlockCategory>('深度工作');
  const [taskSlots, setTaskSlots] = useState(2);
  const [taskPriority, setTaskPriority] = useState<'高' | '中' | '低'>('高');
  const [inboxFilter, setInboxFilter] = useState<'pending' | 'all' | 'done'>('pending');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Inbox "+" time picker state ("加入到幾點")
  const [pickerTaskId, setPickerTaskId] = useState<string | null>(null);
  const [pickerStartSlot, setPickerStartSlot] = useState(18);
  const [pickerEndSlot, setPickerEndSlot] = useState(20);

  // Long-press drag state for timeline blocks
  interface DragPreviewState {
    block: TimeBlock;
    targetKind: TimeBlockKind;
    targetStartSlot: number;
    targetEndSlot: number;
    hasOverlap: boolean;
  }
  const [dragState, setDragState] = useState<DragPreviewState | null>(null);
  const dragStateRef = useRef<DragPreviewState | null>(null);
  const pressSessionRef = useRef<{
    block: TimeBlock;
    pointerId: number;
    startX: number;
    startY: number;
    grabOffsetY: number;
    active: boolean;
  } | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalInitialKind, setModalInitialKind] = useState<TimeBlockKind>('plan');
  const [modalStartSlot, setModalStartSlot] = useState(18);
  const [modalEndSlot, setModalEndSlot] = useState(20);
  const [editingBlock, setEditingBlock] = useState<TimeBlock | null>(null);

  // Copy / paste hover & preview state
  interface PastePreviewState {
    targetKind: TimeBlockKind;
    startSlot: number;
    endSlot: number;
    hasOverlap: boolean;
  }
  const [pastePreview, setPastePreview] = useState<PastePreviewState | null>(null);
  const pastePreviewRef = useRef<PastePreviewState | null>(null);
  const hoveredBlockRef = useRef<TimeBlock | null>(null);
  const hoverTargetRef = useRef<{ kind: TimeBlockKind; slot: number } | null>(null);
  const lastTrackClientPosRef = useRef<{
    kind: TimeBlockKind;
    clientX: number;
    clientY: number;
  } | null>(null);
  const isPastingRef = useRef(false);

  const today = getTaipeiToday();

  const showNotice = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => {
      setFeedbackMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const latestRef = useRef({
    timeBlocks,
    selectedDate,
    onSaveTimeBlock,
    copiedBlock,
    onCopyTimeBlock,
    modalOpen,
    showNotice,
  });
  latestRef.current = {
    timeBlocks,
    selectedDate,
    onSaveTimeBlock,
    copiedBlock,
    onCopyTimeBlock,
    modalOpen,
    showNotice,
  };

  const syncPastePreview = (
    hover: { kind: TimeBlockKind; slot: number } | null,
    copied: CopiedTimeBlock | null,
    blocks: TimeBlock[],
    date: string,
    isDragging: boolean,
    isModalOpen: boolean
  ) => {
    if (!hover || !copied || isDragging || isModalOpen) {
      if (pastePreviewRef.current !== null) {
        pastePreviewRef.current = null;
        setPastePreview(null);
      }
      return;
    }

    const res = computePasteRange(
      blocks,
      date,
      hover.kind,
      hover.slot,
      { kind: copied.kind, startSlot: copied.originalStartSlot },
      copied.durationSlots
    );

    if (!res.previewRange) {
      if (pastePreviewRef.current !== null) {
        pastePreviewRef.current = null;
        setPastePreview(null);
      }
      return;
    }

    const next: PastePreviewState = {
      targetKind: res.kind,
      startSlot: res.previewRange.startSlot,
      endSlot: res.previewRange.endSlot,
      hasOverlap: res.range === null,
    };
    const prev = pastePreviewRef.current;
    if (
      !prev ||
      prev.targetKind !== next.targetKind ||
      prev.startSlot !== next.startSlot ||
      prev.endSlot !== next.endSlot ||
      prev.hasOverlap !== next.hasOverlap
    ) {
      pastePreviewRef.current = next;
      setPastePreview(next);
    }
  };

  // Auto-scroll timeline to 07:30 on first mount
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 15 * SLOT_HEIGHT; // 07:30
    }
  }, []);

  // Cleanup active pointer listeners / timer on unmount
  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
      cleanupListenersRef.current?.();
    };
  }, []);

  // Reset inline picker and stale hover block when switching dates
  useEffect(() => {
    setPickerTaskId(null);
    hoveredBlockRef.current = null;
  }, [selectedDate]);

  // Keep hoveredBlockRef valid if blocks are updated/deleted and refresh paste preview
  useEffect(() => {
    if (
      hoveredBlockRef.current &&
      !timeBlocks.some(
        (b) =>
          b.id === hoveredBlockRef.current?.id && b.date === selectedDate
      )
    ) {
      hoveredBlockRef.current = null;
    }
    syncPastePreview(
      hoverTargetRef.current,
      copiedBlock,
      timeBlocks,
      selectedDate,
      Boolean(dragState),
      modalOpen
    );
  }, [copiedBlock, timeBlocks, selectedDate, dragState, modalOpen]);

  // Keyboard listener for Cmd/Ctrl+C, Cmd/Ctrl+V, Esc (active only while TimeboxingView is mounted)
  useEffect(() => {
    const isEditableElement = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      return el.isContentEditable;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;

      // Do not intercept while TimeBlockModal or any other modal dialog is open
      if (latestRef.current.modalOpen) return;
      if (document.querySelector('[role="dialog"]')) return;

      // Do not intercept while typing/focusing inside inputs, textareas, selects, or contentEditable
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) {
        return;
      }

      // Esc clears clipboard content
      if (
        e.key === 'Escape' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        if (latestRef.current.copiedBlock) {
          e.preventDefault();
          latestRef.current.onCopyTimeBlock(null);
          pastePreviewRef.current = null;
          setPastePreview(null);
        }
        return;
      }

      const isShortcutModifier =
        (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
      if (!isShortcutModifier) return;

      const lowerKey = e.key.toLowerCase();

      if (lowerKey === 'c') {
        const selection = window.getSelection();
        if (selection && selection.toString().length > 0) return;

        const hovered = hoveredBlockRef.current;
        if (!hovered) return;

        e.preventDefault();
        const copied: CopiedTimeBlock = {
          title: hovered.title,
          description: hovered.description ?? '',
          category: hovered.category,
          kind: hovered.kind,
          durationSlots: Math.max(1, hovered.endSlot - hovered.startSlot),
          originalStartSlot: hovered.startSlot,
        };
        latestRef.current.onCopyTimeBlock(copied);
        latestRef.current.showNotice(`已複製「${copied.title}」`);
        return;
      }

      if (lowerKey === 'v') {
        const copied = latestRef.current.copiedBlock;
        const hover = hoverTargetRef.current;

        if (!copied) {
          if (hover) {
            e.preventDefault();
            latestRef.current.showNotice('尚未複製任何時間區塊');
          }
          return;
        }

        e.preventDefault();
        if (isPastingRef.current) return;

        const { timeBlocks: currentBlocks, selectedDate: currentDate } =
          latestRef.current;

        const result = computePasteRange(
          currentBlocks,
          currentDate,
          hover?.kind ?? null,
          hover?.slot ?? null,
          { kind: copied.kind, startSlot: copied.originalStartSlot },
          copied.durationSlots
        );

        if (!result.range) {
          latestRef.current.showNotice(result.reason ?? '無法貼上此時間區塊');
          return;
        }

        const targetRange = result.range;
        isPastingRef.current = true;

        void Promise.resolve(
          latestRef.current.onSaveTimeBlock({
            date: currentDate,
            kind: result.kind,
            title: copied.title,
            description: copied.description,
            category: copied.category,
            startSlot: targetRange.startSlot,
            endSlot: targetRange.endSlot,
          })
        )
          .then(() => {
            const [, mm, dd] = currentDate.split('-');
            latestRef.current.showNotice(
              `已貼上「${copied.title}」至 ${mm}/${dd} ${slotToTime(
                targetRange.startSlot
              )}`
            );
          })
          .finally(() => {
            window.setTimeout(() => {
              isPastingRef.current = false;
            }, 0);
          });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const dayStats = useMemo(
    () => computeDailyTimeStats(timeBlocks, selectedDate),
    [timeBlocks, selectedDate]
  );

  const dayPlanBlocks = useMemo(
    () =>
      timeBlocks
        .filter((b) => b.date === selectedDate && b.kind === 'plan')
        .sort((a, b) => a.startSlot - b.startSlot),
    [timeBlocks, selectedDate]
  );

  const dayLogBlocks = useMemo(
    () =>
      timeBlocks
        .filter((b) => b.date === selectedDate && b.kind === 'log')
        .sort((a, b) => a.startSlot - b.startSlot),
    [timeBlocks, selectedDate]
  );

  const occupiedPlanSlots = useMemo(() => {
    const occupied = new Set<number>();
    for (const b of dayPlanBlocks) {
      for (let s = b.startSlot; s < b.endSlot; s++) {
        occupied.add(s);
      }
    }
    return occupied;
  }, [dayPlanBlocks]);

  const filteredInbox = useMemo(() => {
    return inboxTasks.filter((t) => {
      if (inboxFilter === 'pending') return !t.completed;
      if (inboxFilter === 'done') return t.completed;
      return true;
    });
  }, [inboxTasks, inboxFilter]);

  // Taipei current time indicator slot (fractional)
  const currentTaipeiSlot = useMemo(() => {
    if (selectedDate !== today) return null;
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Taipei',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    return h * 2 + m / 30;
  }, [selectedDate, today]);

  const handleAddTask = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = taskTitle.trim();
    if (!trimmed) return;
    onAddInboxTask({
      title: trimmed,
      category: taskCategory,
      estimatedSlots: taskSlots,
      priority: taskPriority,
    });
    setTaskTitle('');
  };

  const handleOpenSchedulePicker = (task: InboxTask) => {
    if (pickerTaskId === task.id) {
      setPickerTaskId(null);
      return;
    }
    const suggested = findNextAvailableSlot(
      timeBlocks,
      selectedDate,
      'plan',
      task.estimatedSlots,
      18 // 09:00 onward
    );
    const defaultStart = suggested ? suggested.startSlot : 18;
    const defaultEnd = suggested
      ? suggested.endSlot
      : Math.min(TOTAL_SLOTS, defaultStart + Math.max(1, task.estimatedSlots));
    setPickerStartSlot(defaultStart);
    setPickerEndSlot(defaultEnd);
    setPickerTaskId(task.id);
  };

  const handlePickerStartChange = (nextStart: number, task: InboxTask) => {
    setPickerStartSlot(nextStart);
    const desiredSpan = Math.max(1, task.estimatedSlots);
    setPickerEndSlot(Math.min(TOTAL_SLOTS, nextStart + desiredSpan));
  };

  const pickerHasOverlap =
    pickerTaskId !== null &&
    hasSlotOverlap(timeBlocks, selectedDate, 'plan', pickerStartSlot, pickerEndSlot);

  const handleConfirmSchedulePicker = (task: InboxTask) => {
    if (pickerEndSlot <= pickerStartSlot) return;
    if (
      hasSlotOverlap(
        timeBlocks,
        selectedDate,
        'plan',
        pickerStartSlot,
        pickerEndSlot
      )
    ) {
      showNotice('此時段已有其他計畫行程，請選擇其他時間。');
      return;
    }

    onSaveTimeBlock({
      date: selectedDate,
      kind: 'plan',
      title: task.title,
      description: `由待辦事項池排入（預估 ${formatSlotDuration(
        pickerEndSlot - pickerStartSlot
      )}）`,
      category: task.category,
      startSlot: pickerStartSlot,
      endSlot: pickerEndSlot,
      sourceInboxId: task.id,
    });

    if (scrollContainerRef.current) {
      const targetY = Math.max(0, (pickerStartSlot - 2) * SLOT_HEIGHT);
      scrollContainerRef.current.scrollTo({ top: targetY, behavior: 'smooth' });
    }

    setPickerTaskId(null);
    showNotice(
      `已將「${task.title}」加入 ${formatSlotRange(
        pickerStartSlot,
        pickerEndSlot
      )} 計畫軸`
    );
  };

  const handleBlockPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    block: TimeBlock
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button[data-quick-control="true"]')) return;

    cleanupListenersRef.current?.();
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }

    const cardRect = e.currentTarget.getBoundingClientRect();
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const grabOffsetY = e.clientY - cardRect.top;

    pressSessionRef.current = {
      block,
      pointerId,
      startX,
      startY,
      grabOffsetY,
      active: false,
    };

    const endSession = () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;
      pressSessionRef.current = null;
    };

    longPressTimerRef.current = window.setTimeout(() => {
      const session = pressSessionRef.current;
      if (!session || session.pointerId !== pointerId) return;
      session.active = true;
      suppressClickRef.current = true;
      const initialPreview: DragPreviewState = {
        block,
        targetKind: block.kind,
        targetStartSlot: block.startSlot,
        targetEndSlot: block.endSlot,
        hasOverlap: false,
      };
      dragStateRef.current = initialPreview;
      setDragState(initialPreview);
    }, 260);

    const onWindowPointerMove = (ev: PointerEvent) => {
      const session = pressSessionRef.current;
      if (!session || ev.pointerId !== session.pointerId) return;

      if (!session.active) {
        if (Math.hypot(ev.clientX - session.startX, ev.clientY - session.startY) > 8) {
          endSession();
        }
        return;
      }

      if (ev.cancelable) ev.preventDefault();

      const planRect = planTrackRef.current?.getBoundingClientRect() ?? null;
      const logRect = logTrackRef.current?.getBoundingClientRect() ?? null;
      let targetKind: TimeBlockKind =
        dragStateRef.current?.targetKind ?? session.block.kind;

      if (logRect && ev.clientX >= logRect.left) {
        targetKind = 'log';
      } else if (planRect && ev.clientX <= planRect.right) {
        targetKind = 'plan';
      }

      const trackRect = targetKind === 'plan' ? planRect : logRect;
      if (!trackRect) return;

      const offsetY = ev.clientY - trackRect.top - session.grabOffsetY;
      const span = session.block.endSlot - session.block.startSlot;
      const { startSlot, endSlot } = computeDraggedSlotRange(
        offsetY,
        SLOT_HEIGHT,
        span
      );

      const overlap = hasSlotOverlap(
        latestRef.current.timeBlocks,
        latestRef.current.selectedDate,
        targetKind,
        startSlot,
        endSlot,
        session.block.id
      );

      const prev = dragStateRef.current;
      if (
        !prev ||
        prev.targetKind !== targetKind ||
        prev.targetStartSlot !== startSlot ||
        prev.targetEndSlot !== endSlot ||
        prev.hasOverlap !== overlap
      ) {
        const nextPreview: DragPreviewState = {
          block: session.block,
          targetKind,
          targetStartSlot: startSlot,
          targetEndSlot: endSlot,
          hasOverlap: overlap,
        };
        dragStateRef.current = nextPreview;
        setDragState(nextPreview);
      }

      const scroller = scrollContainerRef.current;
      if (scroller) {
        const scrollerRect = scroller.getBoundingClientRect();
        if (ev.clientY < scrollerRect.top + 36) {
          scroller.scrollTop = Math.max(0, scroller.scrollTop - 12);
        } else if (ev.clientY > scrollerRect.bottom - 36) {
          scroller.scrollTop += 12;
        }
      }
    };

    const onWindowPointerUp = (ev: PointerEvent) => {
      const session = pressSessionRef.current;
      if (!session || ev.pointerId !== session.pointerId) return;
      const wasActive = session.active;
      const finalPreview = dragStateRef.current;
      endSession();

      if (wasActive && finalPreview) {
        dragStateRef.current = null;
        setDragState(null);

        const moved =
          finalPreview.targetKind !== finalPreview.block.kind ||
          finalPreview.targetStartSlot !== finalPreview.block.startSlot;

        if (moved) {
          if (finalPreview.hasOverlap) {
            showNotice(
              `無法移至 ${formatSlotRange(
                finalPreview.targetStartSlot,
                finalPreview.targetEndSlot
              )}：該時段已有其他行程。`
            );
          } else {
            latestRef.current.onSaveTimeBlock({
              id: finalPreview.block.id,
              date: finalPreview.block.date,
              kind: finalPreview.targetKind,
              title: finalPreview.block.title,
              description: finalPreview.block.description ?? '',
              category: finalPreview.block.category,
              startSlot: finalPreview.targetStartSlot,
              endSlot: finalPreview.targetEndSlot,
            });
            showNotice(
              `已將「${finalPreview.block.title}」移至 ${formatSlotRange(
                finalPreview.targetStartSlot,
                finalPreview.targetEndSlot
              )}（${finalPreview.targetKind === 'plan' ? '計畫中' : '已完成紀錄'}）`
            );
          }
        }

        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
      } else {
        suppressClickRef.current = false;
      }
    };

    window.addEventListener('pointermove', onWindowPointerMove, { passive: false });
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);

    cleanupListenersRef.current = () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    };
  };

  const openCreateModal = (kind: TimeBlockKind, startSlot: number) => {
    setEditingBlock(null);
    setModalInitialKind(kind);
    setModalStartSlot(startSlot);
    setModalEndSlot(Math.min(TOTAL_SLOTS, startSlot + 1));
    setModalOpen(true);
  };

  const openEditModal = (block: TimeBlock) => {
    setEditingBlock(block);
    setModalInitialKind(block.kind);
    setModalStartSlot(block.startSlot);
    setModalEndSlot(block.endSlot);
    setModalOpen(true);
  };

  const handleCopyPlanToLog = (block: TimeBlock) => {
    if (
      hasSlotOverlap(
        timeBlocks,
        block.date,
        'log',
        block.startSlot,
        block.endSlot
      )
    ) {
      // Open modal prefilled for Log so user can adjust time slot cleanly
      setEditingBlock(null);
      setModalInitialKind('log');
      setModalStartSlot(block.startSlot);
      setModalEndSlot(block.endSlot);
      setModalOpen(true);
      showNotice('實際紀錄軸該時段已有內容，請選擇替代時段。');
      return;
    }
    onSaveTimeBlock({
      date: block.date,
      kind: 'log',
      title: block.title,
      description: block.description ?? '',
      category: block.category,
      startSlot: block.startSlot,
      endSlot: block.endSlot,
    });
    setModalOpen(false);
    showNotice(`已將「${block.title}」轉入實際紀錄軸`);
  };

  const scrollToSlot = (slot: number) => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({
        top: Math.max(0, slot * SLOT_HEIGHT),
        behavior: 'smooth',
      });
    }
  };

  const computeSlotFromTrackClientY = (
    trackEl: HTMLDivElement,
    clientY: number
  ): number => {
    const rect = trackEl.getBoundingClientRect();
    const offsetY = clientY - rect.top;
    return Math.max(
      0,
      Math.min(TOTAL_SLOTS - 1, Math.floor(offsetY / SLOT_HEIGHT))
    );
  };

  const handleTrackMouseMove = (
    kind: TimeBlockKind,
    e: ReactMouseEvent<HTMLDivElement>
  ) => {
    const trackEl = kind === 'plan' ? planTrackRef.current : logTrackRef.current;
    if (!trackEl) return;
    const slot = computeSlotFromTrackClientY(trackEl, e.clientY);
    lastTrackClientPosRef.current = {
      kind,
      clientX: e.clientX,
      clientY: e.clientY,
    };
    const prevHover = hoverTargetRef.current;
    if (!prevHover || prevHover.kind !== kind || prevHover.slot !== slot) {
      hoverTargetRef.current = { kind, slot };
      syncPastePreview(
        hoverTargetRef.current,
        copiedBlock,
        timeBlocks,
        selectedDate,
        Boolean(dragStateRef.current),
        modalOpen
      );
    }
  };

  const handleTrackMouseLeave = (kind: TimeBlockKind) => {
    if (hoverTargetRef.current?.kind === kind) {
      hoverTargetRef.current = null;
      lastTrackClientPosRef.current = null;
      syncPastePreview(
        null,
        copiedBlock,
        timeBlocks,
        selectedDate,
        Boolean(dragStateRef.current),
        modalOpen
      );
    }
  };

  const handleTimelineScroll = () => {
    const pos = lastTrackClientPosRef.current;
    if (!pos) return;
    const trackEl =
      pos.kind === 'plan' ? planTrackRef.current : logTrackRef.current;
    if (!trackEl) return;
    const slot = computeSlotFromTrackClientY(trackEl, pos.clientY);
    const prevHover = hoverTargetRef.current;
    if (!prevHover || prevHover.kind !== pos.kind || prevHover.slot !== slot) {
      hoverTargetRef.current = { kind: pos.kind, slot };
      syncPastePreview(
        hoverTargetRef.current,
        copiedBlock,
        timeBlocks,
        selectedDate,
        Boolean(dragStateRef.current),
        modalOpen
      );
    }
  };

  const renderBlockCard = (block: TimeBlock) => {
    const span = block.endSlot - block.startSlot;
    const isCompact = span === 1;
    const isPlan = block.kind === 'plan';
    const isBeingDragged = dragState?.block.id === block.id;

    return (
      <div
        key={block.id}
        data-block-id={block.id}
        onPointerDown={(e) => handleBlockPointerDown(e, block)}
        onMouseEnter={() => {
          hoveredBlockRef.current = block;
        }}
        onMouseLeave={() => {
          if (hoveredBlockRef.current?.id === block.id) {
            hoveredBlockRef.current = null;
          }
        }}
        onContextMenu={(e) => {
          if (dragState?.block.id === block.id) e.preventDefault();
        }}
        title="點擊編輯，長按拖移，Cmd+C 複製"
        style={{
          top: `${block.startSlot * SLOT_HEIGHT + 2}px`,
          height: `${span * SLOT_HEIGHT - 4}px`,
        }}
        className={`group absolute inset-x-1.5 z-20 flex flex-col justify-between overflow-hidden rounded-lg border px-2.5 py-1.5 select-none transition-colors ${
          isBeingDragged
            ? 'opacity-45 ring-2 ring-blue-500 shadow-lg cursor-grabbing touch-none z-30'
            : 'cursor-grab'
        } ${
          isPlan
            ? 'border-blue-300 bg-blue-50/95 text-slate-900 hover:border-blue-500 dark:border-blue-800/80 dark:bg-blue-950/60 dark:text-zinc-100'
            : 'border-emerald-300 bg-emerald-50/95 text-slate-900 hover:border-emerald-500 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-zinc-100'
        }`}
      >
        <div className="flex items-start justify-between gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (suppressClickRef.current) return;
              openEditModal(block);
            }}
            className="flex-1 min-w-0 text-left focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <div className="flex items-center gap-1.5 text-[11px] leading-tight">
              <span
                className={`font-semibold whitespace-nowrap ${
                  isPlan
                    ? 'text-blue-700 dark:text-blue-300'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {isPlan ? '計畫' : '紀錄'}
              </span>
              <span className="text-slate-400 dark:text-zinc-500" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-zinc-300 whitespace-nowrap">
                {formatSlotRange(block.startSlot, block.endSlot)}
              </span>
              {!isCompact && (
                <>
                  <span className="text-slate-400 dark:text-zinc-500" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-slate-500 dark:text-zinc-400 truncate">
                    {block.category}
                  </span>
                </>
              )}
            </div>
            <div
              className={`font-medium truncate text-slate-900 dark:text-zinc-50 ${
                isCompact ? 'text-xs leading-tight mt-0.5' : 'text-sm mt-0.5'
              }`}
            >
              {block.title}
            </div>
          </button>

          {/* Inline quick controls */}
          <div className="flex items-center gap-0.5 shrink-0">
            {isPlan && (
              <button
                type="button"
                data-quick-control="true"
                onClick={() => handleCopyPlanToLog(block)}
                title="複製至實際紀錄"
                aria-label={`將「${block.title}」轉為實際紀錄`}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/60 whitespace-nowrap"
              >
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
                <span>紀錄</span>
              </button>
            )}
            <button
              type="button"
              data-quick-control="true"
              onClick={() => {
                onDeleteTimeBlock(block.id);
                showNotice(`已刪除「${block.title}」`);
              }}
              title="刪除行程"
              aria-label={`刪除「${block.title}」`}
              className="p-1 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:text-zinc-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {span >= 3 && block.description && (
          <p className="text-xs text-slate-600 dark:text-zinc-300 line-clamp-2 mt-1">
            {block.description}
          </p>
        )}
      </div>
    );
  };

  const renderDragGhost = (trackKind: TimeBlockKind) => {
    if (!dragState || dragState.targetKind !== trackKind) return null;
    const span = dragState.targetEndSlot - dragState.targetStartSlot;
    return (
      <div
        aria-hidden="true"
        style={{
          top: `${dragState.targetStartSlot * SLOT_HEIGHT + 2}px`,
          height: `${span * SLOT_HEIGHT - 4}px`,
        }}
        className={`pointer-events-none absolute inset-x-1.5 z-30 flex items-center justify-between rounded-lg border-2 border-dashed px-3 py-1 text-xs font-medium shadow-sm ${
          dragState.hasOverlap
            ? 'border-rose-500 bg-rose-100/90 text-rose-700'
            : trackKind === 'plan'
            ? 'border-blue-500 bg-blue-100/90 text-blue-800'
            : 'border-emerald-500 bg-emerald-100/90 text-emerald-800'
        }`}
      >
        <span className="truncate">{dragState.block.title}</span>
        <span className="font-mono tabular-nums whitespace-nowrap ml-2">
          {dragState.hasOverlap
            ? `時段重疊 (${formatSlotRange(
                dragState.targetStartSlot,
                dragState.targetEndSlot
              )})`
            : formatSlotRange(
                dragState.targetStartSlot,
                dragState.targetEndSlot
              )}
        </span>
      </div>
    );
  };

  const renderPasteGhost = (trackKind: TimeBlockKind) => {
    if (
      !copiedBlock ||
      dragState ||
      !pastePreview ||
      pastePreview.targetKind !== trackKind
    ) {
      return null;
    }
    const span = pastePreview.endSlot - pastePreview.startSlot;
    return (
      <div
        aria-hidden="true"
        data-testid={`paste-ghost-${trackKind}`}
        style={{
          top: `${pastePreview.startSlot * SLOT_HEIGHT + 2}px`,
          height: `${span * SLOT_HEIGHT - 4}px`,
        }}
        className={`pointer-events-none absolute inset-x-1.5 z-30 flex items-center justify-between rounded-lg border-2 border-dashed px-3 py-1 text-xs font-medium shadow-sm ${
          pastePreview.hasOverlap
            ? 'border-rose-500 bg-rose-100/90 text-rose-700'
            : trackKind === 'plan'
            ? 'border-blue-500 bg-blue-100/90 text-blue-800'
            : 'border-emerald-500 bg-emerald-100/90 text-emerald-800'
        }`}
      >
        <span className="truncate">貼上：{copiedBlock.title}</span>
        <span className="font-mono tabular-nums whitespace-nowrap ml-2">
          {pastePreview.hasOverlap
            ? `時段重疊 (${formatSlotRange(
                pastePreview.startSlot,
                pastePreview.endSlot
              )})`
            : formatSlotRange(pastePreview.startSlot, pastePreview.endSlot)}
        </span>
      </div>
    );
  };

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Top Bar (3-zone contract) */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-3.5 dark:border-zinc-800 dark:bg-zinc-950">
        <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-zinc-50 whitespace-nowrap shrink-0">
          時間箱與行程規劃
        </h1>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onChangeDate(shiftDate(selectedDate, -1))}
            aria-label="前一天"
            className="p-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <input
            type="date"
            aria-label="選擇檢視日期"
            value={selectedDate}
            onChange={(e) => {
              if (e.target.value) onChangeDate(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono text-slate-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <button
            type="button"
            onClick={() => onChangeDate(today)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900 whitespace-nowrap"
          >
            今天
          </button>
          <button
            type="button"
            onClick={() => onChangeDate(shiftDate(selectedDate, 1))}
            aria-label="後一天"
            className="p-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenAppleCalendar}
          className="inline-flex items-center gap-2 rounded-lg bg-btn px-4 py-2 text-sm font-medium text-white hover:bg-btn-hover transition-colors whitespace-nowrap shrink-0"
        >
          <CalendarPlus className="h-4 w-4" aria-hidden="true" />
          Apple 日曆訂閱設定
        </button>
      </header>

      {/* Daily Plan vs Log Summary Strip */}
      <div className="grid grid-cols-2 border-b border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="px-6 py-3 border-r border-slate-200 dark:border-zinc-800">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            今日計畫時數（Plan）
          </div>
          <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-blue-700 dark:text-blue-400">
            {dayStats.planHours.toFixed(1)} 小時
          </div>
        </div>
        <div className="px-6 py-3">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            今日實際紀錄（Log）
          </div>
          <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {dayStats.logHours.toFixed(1)} 小時
          </div>
        </div>
      </div>

      {feedbackMsg && (
        <div
          role="status"
          className="border-b border-blue-200 bg-blue-50 px-6 py-2 text-xs font-medium text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-200"
        >
          {feedbackMsg}
        </div>
      )}

      {/* Workspace Split: Left Inbox + Right 48-slot Timeline */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-0 min-h-0 lg:overflow-hidden">
        {/* Left Panel: Inbox / 提醒事項 */}
        <section
          aria-label="待辦事項池"
          className="lg:col-span-4 xl:col-span-3 flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
        >
          <div className="p-4 border-b border-slate-200 dark:border-zinc-800">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                待辦事項池（Inbox）
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                {inboxTasks.filter((t) => !t.completed).length} 項待辦
              </span>
            </div>

            <form onSubmit={handleAddTask} className="mt-3 space-y-2">
              <input
                type="text"
                aria-label="新增待辦事項名稱"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="輸入待辦事項，點 ＋ 指定時間排入..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
              <div className="grid grid-cols-3 gap-1.5">
                <select
                  aria-label="待辦分類"
                  value={taskCategory}
                  onChange={(e) =>
                    setTaskCategory(e.target.value as TimeBlockCategory)
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="預估時間"
                  value={taskSlots}
                  onChange={(e) => setTaskSlots(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  <option value={1}>30 分鐘</option>
                  <option value={2}>60 分鐘</option>
                  <option value={3}>90 分鐘</option>
                  <option value={4}>2 小時</option>
                </select>
                <select
                  aria-label="優先順序"
                  value={taskPriority}
                  onChange={(e) =>
                    setTaskPriority(e.target.value as '高' | '中' | '低')
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  <option value="高">高優先</option>
                  <option value="中">中優先</option>
                  <option value="低">低優先</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-btn px-3 py-2 text-xs font-medium text-white hover:bg-btn-hover transition-colors"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                加入待辦事項池
              </button>
            </form>

            {/* Filter Segmented Control */}
            <div className="mt-3 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-zinc-900">
              {(
                [
                  { id: 'pending', label: '待排程' },
                  { id: 'all', label: '全部' },
                  { id: 'done', label: '已完成' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInboxFilter(tab.id)}
                  className={`py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    inboxFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-900">
            {filteredInbox.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400 dark:text-zinc-400">
                目前沒有符合篩選條件的待辦事項。
              </div>
            ) : (
              filteredInbox.map((task) => (
                <div
                  key={task.id}
                  className="flex items-start gap-2.5 p-3.5 hover:bg-slate-50/70 dark:hover:bg-zinc-900/40 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onToggleInboxTask(task.id)}
                    aria-label={
                      task.completed
                        ? `將「${task.title}」標記為未完成`
                        : `將「${task.title}」標記為完成`
                    }
                    className="mt-0.5 text-slate-400 hover:text-emerald-600 dark:text-zinc-500 dark:hover:text-emerald-400 shrink-0"
                  >
                    {task.completed ? (
                      <CheckCircle2
                        className="h-4 w-4 text-emerald-700 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <Circle className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>

                  <div className="flex-1 min-w-0">
                    <div
                      className={`text-sm font-medium leading-snug ${
                        task.completed
                          ? 'line-through text-slate-400 dark:text-zinc-500'
                          : 'text-slate-900 dark:text-zinc-100'
                      }`}
                    >
                      {task.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                      <span>{task.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{task.priority}優先</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatSlotDuration(task.estimatedSlots)}
                      </span>
                    </div>

                    {!task.completed && (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() => handleOpenSchedulePicker(task)}
                          aria-label={`將「${task.title}」加入時間軸指定時段`}
                          aria-expanded={pickerTaskId === task.id}
                          title="加入到幾點"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        {pickerTaskId === task.id && (
                          <div className="mt-2 rounded-lg border border-blue-200 bg-blue-50/60 p-2.5 space-y-2">
                            <div className="flex items-center justify-between text-[11px] font-medium text-blue-800">
                              <span>加入到幾點</span>
                              <span className="font-mono tabular-nums text-blue-700">
                                {formatSlotRange(pickerStartSlot, pickerEndSlot)}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-1.5">
                              <div>
                                <label
                                  htmlFor={`inbox-start-${task.id}`}
                                  className="block text-[10px] text-slate-600 mb-0.5"
                                >
                                  開始時間
                                </label>
                                <select
                                  id={`inbox-start-${task.id}`}
                                  aria-label="選擇開始時間"
                                  value={pickerStartSlot}
                                  onChange={(e) =>
                                    handlePickerStartChange(
                                      Number(e.target.value),
                                      task
                                    )
                                  }
                                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-mono text-slate-900"
                                >
                                  {Array.from(
                                    { length: TOTAL_SLOTS },
                                    (_, slot) => (
                                      <option key={slot} value={slot}>
                                        {slotToTime(slot)}
                                        {occupiedPlanSlots.has(slot)
                                          ? '（已排）'
                                          : ''}
                                      </option>
                                    )
                                  )}
                                </select>
                              </div>

                              <div>
                                <label
                                  htmlFor={`inbox-end-${task.id}`}
                                  className="block text-[10px] text-slate-600 mb-0.5"
                                >
                                  結束時間
                                </label>
                                <select
                                  id={`inbox-end-${task.id}`}
                                  aria-label="選擇結束時間"
                                  value={pickerEndSlot}
                                  onChange={(e) =>
                                    setPickerEndSlot(Number(e.target.value))
                                  }
                                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-mono text-slate-900"
                                >
                                  {Array.from(
                                    { length: TOTAL_SLOTS - pickerStartSlot },
                                    (_, offset) => pickerStartSlot + offset + 1
                                  ).map((slot) => (
                                    <option key={slot} value={slot}>
                                      {slotToTime(slot)}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            {pickerHasOverlap && (
                              <p className="text-[11px] font-medium text-rose-600">
                                此時段已有其他計畫行程，請選擇其他時間。
                              </p>
                            )}

                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPickerTaskId(null)}
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                disabled={pickerHasOverlap}
                                onClick={() =>
                                  handleConfirmSchedulePicker(task)
                                }
                                className="rounded-md bg-btn px-2.5 py-1 text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-40 transition-colors"
                              >
                                加入
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteInboxTask(task.id)}
                    aria-label={`刪除待辦：${task.title}`}
                    className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:text-zinc-500 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Right Panel: 48-slot 30-minute Timeline */}
        <section
          aria-label="30分鐘時間軸"
          className="lg:col-span-8 xl:col-span-9 flex flex-col min-h-0 bg-app-bg dark:bg-zinc-950 min-w-0"
        >
          {/* Timeline Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-zinc-300">
              <span className="font-semibold text-slate-900 dark:text-zinc-100">
                00:00 – 23:30（48 格 × 30 分鐘）
              </span>
              <span className="text-slate-300 dark:text-zinc-700" aria-hidden="true">
                |
              </span>
              <span className="text-blue-700 dark:text-blue-300 font-medium">
                左側：計畫中（Plan）
              </span>
              <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                右側：已完成紀錄（Log）
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {copiedBlock && (
                <div
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium max-w-[260px] ${
                    copiedBlock.kind === 'plan'
                      ? 'border-blue-300 bg-blue-50 text-blue-800'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  <span className="truncate">
                    已複製：{copiedBlock.title}（
                    {copiedBlock.kind === 'plan' ? '計畫' : '紀錄'} ·{' '}
                    {formatSlotDuration(copiedBlock.durationSlots)}）
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onCopyTimeBlock(null);
                      pastePreviewRef.current = null;
                      setPastePreview(null);
                    }}
                    aria-label="清除已複製的時間區塊"
                    title="清除剪貼內容 (Esc)"
                    className="p-0.5 rounded hover:bg-black/10 shrink-0"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => scrollToSlot(15)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900 whitespace-nowrap"
              >
                跳至 07:30
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('plan', 18)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                手動新增行程
              </button>
            </div>
          </div>

          {/* Column Sticky Header */}
          <div className="grid grid-cols-[72px_1fr_1fr] border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300">
            <div className="px-3 py-2 text-center border-r border-slate-200 dark:border-zinc-800">
              時間
            </div>
            <div className="px-4 py-2 border-r border-slate-200 dark:border-zinc-800 text-blue-700 dark:text-blue-300">
              計畫中（Plan）
            </div>
            <div className="px-4 py-2 text-emerald-700 dark:text-emerald-300">
              已完成紀錄（Log）
            </div>
          </div>

          {/* Scrollable 48-Slot Grid */}
          <div
            ref={scrollContainerRef}
            data-testid="timeline-scroll-area"
            onScroll={handleTimelineScroll}
            className="flex-1 min-h-0 overflow-y-auto h-[540px] lg:h-auto bg-white dark:bg-zinc-950"
          >
            <div
              className="relative grid grid-cols-[72px_1fr_1fr]"
              style={{ height: `${TOTAL_SLOTS * SLOT_HEIGHT}px` }}
            >
              {/* Current Time Line */}
              {currentTaipeiSlot !== null && (
                <div
                  aria-hidden="true"
                  style={{ top: `${currentTaipeiSlot * SLOT_HEIGHT}px` }}
                  className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-rose-500/80"
                >
                  <span className="absolute left-1 -top-2.5 rounded bg-rose-500 px-1 text-[10px] font-mono font-semibold text-white">
                    現在
                  </span>
                </div>
              )}

              {/* Time Labels Column */}
              <div className="border-r border-slate-200 dark:border-zinc-800">
                {Array.from({ length: TOTAL_SLOTS }, (_, slot) => {
                  const isHour = slot % 2 === 0;
                  return (
                    <div
                      key={slot}
                      style={{ height: `${SLOT_HEIGHT}px` }}
                      className={`flex items-start justify-center pt-1 text-xs font-mono tabular-nums border-b ${
                        isHour
                          ? 'border-slate-200 font-medium text-slate-600 dark:border-zinc-800 dark:text-zinc-300'
                          : 'border-slate-100 text-slate-400 dark:border-zinc-900 dark:text-zinc-600'
                      }`}
                    >
                      {slotToTime(slot)}
                    </div>
                  );
                })}
              </div>

              {/* Plan Track Column */}
              <div
                ref={planTrackRef}
                onMouseMove={(e) => handleTrackMouseMove('plan', e)}
                onMouseLeave={() => handleTrackMouseLeave('plan')}
                className="relative border-r border-slate-200 dark:border-zinc-800"
              >
                {Array.from({ length: TOTAL_SLOTS }, (_, slot) => {
                  const isHour = slot % 2 === 0;
                  const timeLabel = slotToTime(slot);
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => openCreateModal('plan', slot)}
                      aria-label={`新增 ${timeLabel} 計畫行程`}
                      style={{ height: `${SLOT_HEIGHT}px` }}
                      className={`group w-full flex items-center justify-end px-3 text-left border-b transition-colors hover:bg-blue-50/40 dark:hover:bg-blue-950/25 ${
                        isHour
                          ? 'border-slate-200 dark:border-zinc-800'
                          : 'border-slate-100 border-dashed dark:border-zinc-900'
                      }`}
                    >
                      <span className="opacity-0 group-hover:opacity-100 text-[11px] font-medium text-blue-700 dark:text-blue-400 transition-opacity">
                        + 新增 {timeLabel} 計畫
                      </span>
                    </button>
                  );
                })}

                {dayPlanBlocks.map(renderBlockCard)}
                {renderDragGhost('plan')}
                {renderPasteGhost('plan')}
              </div>

              {/* Log Track Column */}
              <div
                ref={logTrackRef}
                onMouseMove={(e) => handleTrackMouseMove('log', e)}
                onMouseLeave={() => handleTrackMouseLeave('log')}
                className="relative"
              >
                {Array.from({ length: TOTAL_SLOTS }, (_, slot) => {
                  const isHour = slot % 2 === 0;
                  const timeLabel = slotToTime(slot);
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => openCreateModal('log', slot)}
                      aria-label={`新增 ${timeLabel} 實際紀錄`}
                      style={{ height: `${SLOT_HEIGHT}px` }}
                      className={`group w-full flex items-center justify-end px-3 text-left border-b transition-colors hover:bg-emerald-50/40 dark:hover:bg-emerald-950/25 ${
                        isHour
                          ? 'border-slate-200 dark:border-zinc-800'
                          : 'border-slate-100 border-dashed dark:border-zinc-900'
                      }`}
                    >
                      <span className="opacity-0 group-hover:opacity-100 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 transition-opacity">
                        + 補登 {timeLabel} 紀錄
                      </span>
                    </button>
                  );
                })}

                {dayLogBlocks.map(renderBlockCard)}
                {renderDragGhost('log')}
                {renderPasteGhost('log')}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Modal for Create / Edit TimeBlock */}
      {modalOpen && (
        <TimeBlockModal
          isOpen={modalOpen}
          date={selectedDate}
          initialKind={modalInitialKind}
          initialStartSlot={modalStartSlot}
          initialEndSlot={modalEndSlot}
          editingBlock={editingBlock}
          allBlocks={timeBlocks}
          onClose={() => setModalOpen(false)}
          onSave={(payload) => {
            onSaveTimeBlock(payload);
            setModalOpen(false);
          }}
          onDelete={(id) => {
            onDeleteTimeBlock(id);
            setModalOpen(false);
          }}
          onDuplicateToLog={handleCopyPlanToLog}
        />
      )}
    </div>
  );
}
