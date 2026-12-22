import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Tags,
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
  CategoryKind,
  CopiedTimeBlock,
  FinanceCategory,
  TimeBlock,
  TimeBlockCategory,
  TimeBlockKind,
} from '../types/lifeos';
import {
  ensureDefaultTimeBlockCategories,
  getSortedCategoriesByKind,
  getTimeBlockCategoryColor,
  validateCategoryName,
} from '../utils/financeMath';
import {
  TIME_BLOCK_KIND_STYLES as KIND_STYLES,
  TOTAL_SLOTS,
  computeDailyTimeStats,
  computeDraggedSlotRange,
  computePasteRange,
  formatSlotDuration,
  formatSlotRange,
  hasSlotOverlap,
  slotToTime,
} from '../utils/timeSlots';
import { getTaipeiToday } from '../services/storageService';
import { TimeBlockModal } from './TimeBlockModal';
import { DatePickerField } from './ui/DatePickerField';

const SLOT_HEIGHT = 56; // px per 30-min block

interface TimeboxingViewProps {
  selectedDate: string;
  onChangeDate: (date: string) => void;
  timeBlocks: TimeBlock[];
  categories?: FinanceCategory[];
  copiedBlock: CopiedTimeBlock | null;
  onCopyTimeBlock: (block: CopiedTimeBlock | null) => void;
  onSaveTimeBlock: (payload: {
    id?: string;
    date: string;
    kind: TimeBlockKind;
    title: string;
    description: string;
    category: TimeBlockCategory;
    startSlot: number;
    endSlot: number;
  }) => Promise<void> | void;
  onDeleteTimeBlock: (id: string) => void;
  onAddCategory?: (kind: CategoryKind, name: string) => Promise<FinanceCategory>;
  onRenameCategory?: (id: string, newName: string) => Promise<void>;
  onDeleteCategory?: (id: string, mode: 'keep' | 'reassign') => Promise<void>;
  onReorderCategory?: (id: string, direction: 'up' | 'down') => void;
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
  timeBlocks,
  categories,
  copiedBlock,
  onCopyTimeBlock,
  onSaveTimeBlock,
  onDeleteTimeBlock,
  onAddCategory,
  onRenameCategory,
  onDeleteCategory,
  onReorderCategory,
  onOpenAppleCalendar,
}: TimeboxingViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const planTrackRef = useRef<HTMLDivElement>(null);
  const logTrackRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Tag manager modal state
  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [tagManagerError, setTagManagerError] = useState('');
  const [tagManagerBusy, setTagManagerBusy] = useState(false);
  const [renamingTagId, setRenamingTagId] = useState<string | null>(null);
  const [renameTagValue, setRenameTagValue] = useState('');
  const [renameTagError, setRenameTagError] = useState('');
  const [deletingTagId, setDeletingTagId] = useState<string | null>(null);
  const [deleteTagError, setDeleteTagError] = useState('');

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

  // Reset stale hover block when switching dates
  useEffect(() => {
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
      if (latestRef.current.modalOpen || tagManagerOpen) return;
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
  }, [tagManagerOpen]);

  const normalizedCategories = useMemo(
    () => ensureDefaultTimeBlockCategories(categories),
    [categories]
  );

  const timeBlockCategoryItems = useMemo(
    () => getSortedCategoriesByKind(normalizedCategories, 'timeblock'),
    [normalizedCategories]
  );

  const timeBlockCategoryNames = useMemo(
    () => timeBlockCategoryItems.map((c) => c.name),
    [timeBlockCategoryItems]
  );

  const countBlocksForTag = (tagName: string) =>
    timeBlocks.filter((b) => b.category === tagName).length;

  const handleManagerAddTag = async (e: FormEvent) => {
    e.preventDefault();
    if (!onAddCategory || tagManagerBusy) return;
    const check = validateCategoryName('timeblock', newTagName, normalizedCategories);
    if (check.valid === false) {
      setTagManagerError(check.message ?? '標籤名稱格式不正確');
      return;
    }
    setTagManagerBusy(true);
    setTagManagerError('');
    try {
      await onAddCategory('timeblock', check.name ?? newTagName.trim());
      setNewTagName('');
      setTagManagerError('');
    } catch (err) {
      setTagManagerError(err instanceof Error ? err.message : '新增標籤失敗');
    } finally {
      setTagManagerBusy(false);
    }
  };

  const handleConfirmRenameTag = async (tagId: string) => {
    if (!onRenameCategory || tagManagerBusy) return;
    const check = validateCategoryName('timeblock', renameTagValue, normalizedCategories, tagId);
    if (check.valid === false) {
      setRenameTagError(check.message ?? '標籤名稱格式不正確');
      return;
    }
    setTagManagerBusy(true);
    setRenameTagError('');
    try {
      await onRenameCategory(tagId, check.name ?? renameTagValue.trim());
      setRenamingTagId(null);
      setRenameTagValue('');
      setRenameTagError('');
    } catch (err) {
      setRenameTagError(err instanceof Error ? err.message : '重新命名標籤失敗');
    } finally {
      setTagManagerBusy(false);
    }
  };

  const handleConfirmDeleteTag = async (tagId: string) => {
    if (!onDeleteCategory || tagManagerBusy) return;
    setTagManagerBusy(true);
    setDeleteTagError('');
    try {
      await onDeleteCategory(tagId, 'keep');
      setDeletingTagId(null);
      setDeleteTagError('');
    } catch (err) {
      setDeleteTagError(err instanceof Error ? err.message : '刪除標籤失敗');
    } finally {
      setTagManagerBusy(false);
    }
  };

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
        title={`${block.title}｜${formatSlotRange(block.startSlot, block.endSlot)}｜點擊編輯，長按拖移，Cmd+C 複製`}
        style={{
          top: `${block.startSlot * SLOT_HEIGHT + 2}px`,
          height: `${span * SLOT_HEIGHT - 4}px`,
        }}
        className={`group absolute inset-x-1.5 z-20 flex flex-col justify-between overflow-hidden rounded-lg border px-2.5 py-1 select-none transition-colors ${
          isBeingDragged
            ? `opacity-45 ring-2 ${KIND_STYLES[block.kind].dragRing} shadow-lg cursor-grabbing touch-none z-30`
            : 'cursor-grab'
        } ${KIND_STYLES[block.kind].card}`}
      >
        <div className="flex items-start justify-between gap-2 min-w-0">
          <button
            type="button"
            aria-label={`${isPlan ? '計畫' : '紀錄'}：${block.title}，${slotToTime(block.startSlot)} 到 ${slotToTime(block.endSlot)}`}
            onClick={() => {
              if (suppressClickRef.current) return;
              openEditModal(block);
            }}
            className="flex-1 min-w-0 text-left focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <div className="flex items-center gap-1.5 text-[11px] leading-snug">
              <span className="font-mono tabular-nums text-slate-600 dark:text-zinc-300 whitespace-nowrap">
                {formatSlotRange(block.startSlot, block.endSlot)}
              </span>
              {!isCompact && (
                <>
                  <span className="text-slate-400 dark:text-zinc-500" aria-hidden="true">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-zinc-400 truncate">
                    <span
                      aria-hidden="true"
                      style={{ backgroundColor: getTimeBlockCategoryColor(block.category) }}
                      className="h-2 w-2 rounded-full shrink-0"
                    />
                    <span className="truncate">{block.category}</span>
                  </span>
                </>
              )}
            </div>
            <div
              className={`font-medium leading-snug text-slate-900 dark:text-zinc-50 mt-0.5 ${
                isCompact ? 'text-xs truncate' : 'text-sm line-clamp-2'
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
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium whitespace-nowrap ${KIND_STYLES.log.quickButton}`}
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
        className={`pointer-events-none absolute inset-x-1.5 z-30 flex items-center justify-between rounded-lg border-2 border-dashed px-3 py-1 text-xs leading-snug font-medium shadow-sm ${
          dragState.hasOverlap
            ? 'border-rose-500 bg-rose-100 text-rose-700'
            : KIND_STYLES[trackKind].ghost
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
        className={`pointer-events-none absolute inset-x-1.5 z-30 flex items-center justify-between rounded-lg border-2 border-dashed px-3 py-1 text-xs leading-snug font-medium shadow-sm ${
          pastePreview.hasOverlap
            ? 'border-rose-500 bg-rose-100 text-rose-700'
            : KIND_STYLES[trackKind].ghost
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
          <DatePickerField
            ariaLabel="選擇檢視日期"
            value={selectedDate}
            onChange={onChangeDate}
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

        <div className="flex items-center gap-2 shrink-0">
          {onAddCategory && (
            <button
              type="button"
              onClick={() => {
                setTagManagerOpen(true);
                setTagManagerError('');
                setRenamingTagId(null);
                setDeletingTagId(null);
                setRenameTagError('');
                setDeleteTagError('');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Tags className="h-4 w-4" aria-hidden="true" />
              管理標籤
            </button>
          )}
          <button
            type="button"
            onClick={onOpenAppleCalendar}
            className="inline-flex items-center gap-2 rounded-lg bg-btn px-4 py-2 text-sm font-medium text-white hover:bg-btn-hover transition-colors whitespace-nowrap shrink-0"
          >
            <CalendarPlus className="h-4 w-4" aria-hidden="true" />
            Apple 日曆訂閱設定
          </button>
        </div>
      </header>

      {/* Daily Plan vs Log Summary Strip */}
      <div className="grid grid-cols-2 gap-4 bg-app-bg px-6 py-4 dark:bg-zinc-950">
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            今日計畫時數
          </div>
          <div className={`mt-0.5 text-xl font-semibold font-mono tabular-nums ${KIND_STYLES.plan.statText}`}>
            {dayStats.planHours.toFixed(1)} 小時
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            今日實際紀錄
          </div>
          <div className={`mt-0.5 text-xl font-semibold font-mono tabular-nums ${KIND_STYLES.log.statText}`}>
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

      {/* Full-width 48-slot Timeline */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-0 min-h-0 lg:overflow-hidden">
        <section
          aria-label="30分鐘時間軸"
          className="lg:col-span-12 flex flex-col min-h-0 bg-app-bg dark:bg-zinc-950 min-w-0"
        >
          {copiedBlock && (
            <div className="flex items-center justify-end border-b border-slate-200 bg-white px-5 py-2.5 dark:border-zinc-800 dark:bg-zinc-950">
              <div
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium max-w-[260px] ${KIND_STYLES[copiedBlock.kind].copiedBadge}`}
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
                  title="清除剪貼內容"
                  className="p-0.5 rounded hover:bg-black/10 shrink-0"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* Column Sticky Header */}
          <div className="grid grid-cols-[72px_1fr_1fr] border-t border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300">
            <div className="px-3 py-2 text-center border-r border-slate-200 dark:border-zinc-800">
              時間
            </div>
            <div className={`px-4 py-2 border-r border-slate-200 dark:border-zinc-800 ${KIND_STYLES.plan.columnHeader}`}>
              計畫中
            </div>
            <div className={`px-4 py-2 ${KIND_STYLES.log.columnHeader}`}>
              已完成紀錄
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
                      className={`group w-full flex items-center justify-end px-3 text-left border-b transition-colors ${KIND_STYLES.plan.slotHoverBg} ${
                        isHour
                          ? 'border-slate-200 dark:border-zinc-800'
                          : 'border-slate-100 border-dashed dark:border-zinc-900'
                      }`}
                    >
                      <span className={`opacity-0 group-hover:opacity-100 text-[11px] font-medium ${KIND_STYLES.plan.slotHoverText} transition-opacity`}>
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
                      className={`group w-full flex items-center justify-end px-3 text-left border-b transition-colors ${KIND_STYLES.log.slotHoverBg} ${
                        isHour
                          ? 'border-slate-200 dark:border-zinc-800'
                          : 'border-slate-100 border-dashed dark:border-zinc-900'
                      }`}
                    >
                      <span className={`opacity-0 group-hover:opacity-100 text-[11px] font-medium ${KIND_STYLES.log.slotHoverText} transition-opacity`}>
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
          categories={timeBlockCategoryNames}
          onAddCategory={
            onAddCategory
              ? (name) => onAddCategory('timeblock', name)
              : undefined
          }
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

      {/* Manage TimeBlock Tags Modal */}
      {tagManagerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tag-manager-title"
        >
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-zinc-800">
              <div>
                <h2
                  id="tag-manager-title"
                  className="text-base font-semibold text-slate-900 dark:text-zinc-50"
                >
                  管理時間箱標籤
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  自訂分類標籤名稱與排序；改名時將同步更新所有既有時間區塊
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTagManagerOpen(false)}
                aria-label="關閉管理標籤視窗"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-6 pb-3 space-y-4 border-b border-slate-200 dark:border-zinc-800">
              <form onSubmit={handleManagerAddTag} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label="新增標籤名稱"
                    value={newTagName}
                    onChange={(e) => {
                      setNewTagName(e.target.value);
                      setTagManagerError('');
                    }}
                    placeholder="輸入新標籤名稱（1–12 字）"
                    maxLength={12}
                    disabled={tagManagerBusy}
                    className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    disabled={tagManagerBusy}
                    className="inline-flex items-center gap-1 rounded-lg bg-btn px-4 py-2 text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-50 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    新增
                  </button>
                </div>
                {tagManagerError && (
                  <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                    {tagManagerError}
                  </p>
                )}
              </form>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-2">
              {timeBlockCategoryItems.map((tag, idx, list) => {
                const blockCount = countBlocksForTag(tag.name);
                const isRenaming = renamingTagId === tag.id;
                const isDeleting = deletingTagId === tag.id;

                return (
                  <div
                    key={tag.id}
                    className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5 dark:border-zinc-800 dark:bg-zinc-950/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-mono tabular-nums text-slate-400 w-5 text-right shrink-0">
                          {idx + 1}.
                        </span>
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: getTimeBlockCategoryColor(tag.name) }}
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                        />
                        <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                          {tag.name}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          · {blockCount} 個區塊
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {onReorderCategory && (
                          <>
                            <button
                              type="button"
                              disabled={idx === 0 || tagManagerBusy}
                              onClick={() => onReorderCategory(tag.id, 'up')}
                              aria-label={`上移標籤：${tag.name}`}
                              className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                            >
                              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === list.length - 1 || tagManagerBusy}
                              onClick={() => onReorderCategory(tag.id, 'down')}
                              aria-label={`下移標籤：${tag.name}`}
                              className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                            >
                              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </>
                        )}
                        {onRenameCategory && (
                          <button
                            type="button"
                            disabled={tagManagerBusy}
                            onClick={() => {
                              setDeletingTagId(null);
                              setDeleteTagError('');
                              setRenamingTagId(isRenaming ? null : tag.id);
                              setRenameTagValue(tag.name);
                              setRenameTagError('');
                            }}
                            aria-label={`重新命名標籤：${tag.name}`}
                            className="p-1.5 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {onDeleteCategory && (
                          <button
                            type="button"
                            disabled={tagManagerBusy}
                            title="刪除標籤"
                            onClick={() => {
                              setRenamingTagId(null);
                              setRenameTagError('');
                              setDeletingTagId(isDeleting ? null : tag.id);
                              setDeleteTagError('');
                            }}
                            aria-label={`刪除標籤：${tag.name}`}
                            className="p-1.5 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isRenaming && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 dark:border-zinc-800 dark:bg-zinc-900">
                        <p className="text-xs text-slate-600 dark:text-zinc-300">
                          {blockCount > 0
                            ? `此標籤目前有 ${blockCount} 個既有時間區塊，改名後將一併更新為新名稱。`
                            : '此標籤目前尚無既有時間區塊。'}
                        </p>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            aria-label="輸入新標籤名稱"
                            value={renameTagValue}
                            onChange={(e) => {
                              setRenameTagValue(e.target.value);
                              setRenameTagError('');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleConfirmRenameTag(tag.id);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setRenamingTagId(null);
                                setRenameTagError('');
                              }
                            }}
                            maxLength={12}
                            disabled={tagManagerBusy}
                            className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                            autoFocus
                          />
                          <button
                            type="button"
                            disabled={tagManagerBusy}
                            onClick={() => void handleConfirmRenameTag(tag.id)}
                            className="px-3 py-1.5 rounded-lg bg-btn text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-50 whitespace-nowrap"
                          >
                            確認改名
                          </button>
                          <button
                            type="button"
                            disabled={tagManagerBusy}
                            onClick={() => {
                              setRenamingTagId(null);
                              setRenameTagError('');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 whitespace-nowrap"
                          >
                            取消
                          </button>
                        </div>
                        {renameTagError && (
                          <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                            {renameTagError}
                          </p>
                        )}
                      </div>
                    )}

                    {isDeleting && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3 space-y-2.5 dark:border-rose-900/60 dark:bg-rose-950/30">
                        <div className="text-xs font-medium text-slate-900 dark:text-zinc-100">
                          確認刪除「{tag.name}」？（目前共 {blockCount} 個時間區塊使用此標籤）
                        </div>
                        <p className="text-xs text-slate-700 dark:text-zinc-300">
                          刪除後，既有的時間區塊將保留原標籤名稱「{tag.name}」，不會清空或重新歸類。
                        </p>
                        {deleteTagError && (
                          <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                            {deleteTagError}
                          </p>
                        )}
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={tagManagerBusy}
                            onClick={() => {
                              setDeletingTagId(null);
                              setDeleteTagError('');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={tagManagerBusy}
                            onClick={() => void handleConfirmDeleteTag(tag.id)}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            確認刪除
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {timeBlockCategoryItems.length === 0 && (
                <p className="py-6 text-center text-xs text-slate-400 dark:text-zinc-500">
                  目前尚無自訂標籤，請於上方輸入名稱新增。
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
