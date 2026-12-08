import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

export interface WheelOption<T extends string | number = number> {
  value: T;
  label: string;
}

interface WheelColumnProps<T extends string | number> {
  items: WheelOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  scrollHintSeq?: number;
}

const ITEM_HEIGHT = 44;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function WheelColumn<T extends string | number>({
  items,
  value,
  onChange,
  ariaLabel,
  scrollHintSeq = 0,
}: WheelColumnProps<T>) {
  const listId = useId();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rafRef = useRef<number | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const suppressCommitRef = useRef(false);
  const suppressResetTimerRef = useRef<number | null>(null);
  const prevScrollHintSeqRef = useRef(scrollHintSeq);
  const lastCommittedRef = useRef<T>(value);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startY: number;
    startScrollTop: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startY: 0,
    startScrollTop: 0,
    moved: false,
  });
  const didDragRef = useRef(false);

  const selectedIndex = useMemo(() => {
    const idx = items.findIndex((item) => item.value === value);
    return idx >= 0 ? idx : 0;
  }, [items, value]);

  const applyDistanceStyles = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const centerIdx = scroller.scrollTop / ITEM_HEIGHT;
    const activeIdx = Math.round(centerIdx);
    const list = itemRefs.current;

    for (let i = 0; i < list.length; i += 1) {
      const el = list[i];
      if (!el) continue;
      const dist = Math.abs(i - centerIdx);
      const clamped = Math.min(dist, 2.5);
      const scale = 1 - clamped * 0.085;
      const opacity = Math.max(0.24, 1 - clamped * 0.34);
      el.style.transform = `scale(${scale.toFixed(3)})`;
      el.style.opacity = opacity.toFixed(3);
      el.style.fontWeight = i === activeIdx ? '600' : '400';
    }
  }, []);

  const scheduleStyleUpdate = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      applyDistanceStyles();
    });
  }, [applyDistanceStyles]);

  const commitNearestFromScroll = useCallback(() => {
    const scroller = scrollerRef.current;
    const currentItems = itemsRef.current;
    if (!scroller || currentItems.length === 0) return;
    if (dragRef.current.active) return;

    const rawIdx = Math.round(scroller.scrollTop / ITEM_HEIGHT);
    const clampedIdx = Math.max(0, Math.min(currentItems.length - 1, rawIdx));
    const nextItem = currentItems[clampedIdx];
    if (!nextItem) return;

    if (nextItem.value !== lastCommittedRef.current) {
      lastCommittedRef.current = nextItem.value;
      onChangeRef.current(nextItem.value);
    }
  }, []);

  const scrollToIndex = useCallback(
    (index: number, behavior: ScrollBehavior) => {
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const clamped = Math.max(0, Math.min(itemsRef.current.length - 1, index));
      const targetTop = clamped * ITEM_HEIGHT;

      if (behavior === 'auto') {
        suppressCommitRef.current = true;
        if (suppressResetTimerRef.current !== null) {
          window.clearTimeout(suppressResetTimerRef.current);
        }
        scroller.scrollTo({ top: targetTop, behavior: 'auto' });
        applyDistanceStyles();
        suppressResetTimerRef.current = window.setTimeout(() => {
          suppressCommitRef.current = false;
          suppressResetTimerRef.current = null;
        }, 60);
      } else {
        scroller.scrollTo({
          top: targetTop,
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        });
      }
    },
    [applyDistanceStyles]
  );

  // Sync scroll position when value or items list changes
  useEffect(() => {
    lastCommittedRef.current = value;
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const targetTop = selectedIndex * ITEM_HEIGHT;
    const smoothRequested = scrollHintSeq !== prevScrollHintSeqRef.current;
    prevScrollHintSeqRef.current = scrollHintSeq;

    if (Math.abs(scroller.scrollTop - targetTop) > 1) {
      scrollToIndex(selectedIndex, smoothRequested ? 'smooth' : 'auto');
    } else {
      applyDistanceStyles();
    }
  }, [selectedIndex, value, items, scrollHintSeq, scrollToIndex, applyDistanceStyles]);

  // Listen to scroll + scrollend (with 80ms debounce fallback)
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const supportsScrollEnd = 'onscrollend' in window;

    const handleScroll = () => {
      scheduleStyleUpdate();
      if (suppressCommitRef.current || dragRef.current.active) return;

      if (!supportsScrollEnd) {
        if (debounceTimerRef.current !== null) {
          window.clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = window.setTimeout(() => {
          debounceTimerRef.current = null;
          commitNearestFromScroll();
        }, 80);
      }
    };

    const handleScrollEnd = () => {
      if (suppressCommitRef.current || dragRef.current.active) return;
      commitNearestFromScroll();
    };

    scroller.addEventListener('scroll', handleScroll, { passive: true });
    if (supportsScrollEnd) {
      scroller.addEventListener('scrollend', handleScrollEnd);
    }

    // Initial visual update
    applyDistanceStyles();

    return () => {
      scroller.removeEventListener('scroll', handleScroll);
      if (supportsScrollEnd) {
        scroller.removeEventListener('scrollend', handleScrollEnd);
      }
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      if (suppressResetTimerRef.current !== null) {
        window.clearTimeout(suppressResetTimerRef.current);
      }
    };
  }, [applyDistanceStyles, commitNearestFromScroll, scheduleStyleUpdate]);

  // Mouse pointer drag support
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      const scroller = scrollerRef.current;
      if (!scroller) return;

      const deltaY = e.clientY - drag.startY;
      if (!drag.moved && Math.abs(deltaY) > 4) {
        drag.moved = true;
        didDragRef.current = true;
        scroller.style.scrollSnapType = 'none';
      }

      if (drag.moved) {
        const maxTop = Math.max(0, (itemsRef.current.length - 1) * ITEM_HEIGHT);
        const nextTop = Math.max(0, Math.min(maxTop, drag.startScrollTop - deltaY));
        scroller.scrollTop = nextTop;
        scheduleStyleUpdate();
      }
    };

    const finishDrag = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      const wasMoved = drag.moved;
      drag.active = false;
      drag.pointerId = -1;
      drag.moved = false;

      const scroller = scrollerRef.current;
      if (!scroller) return;
      scroller.style.scrollSnapType = '';

      if (wasMoved) {
        const currentItems = itemsRef.current;
        if (currentItems.length > 0) {
          const nearestIdx = Math.max(
            0,
            Math.min(currentItems.length - 1, Math.round(scroller.scrollTop / ITEM_HEIGHT))
          );
          const nextItem = currentItems[nearestIdx];
          scrollToIndex(nearestIdx, prefersReducedMotion() ? 'auto' : 'smooth');
          if (nextItem && nextItem.value !== lastCommittedRef.current) {
            lastCommittedRef.current = nextItem.value;
            onChangeRef.current(nextItem.value);
          }
        }
        window.setTimeout(() => {
          didDragRef.current = false;
        }, 0);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [scheduleStyleUpdate, scrollToIndex]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startScrollTop: scroller.scrollTop,
      moved: false,
    };
  };

  const selectByIndex = (idx: number) => {
    const currentItems = itemsRef.current;
    if (currentItems.length === 0) return;
    const clamped = Math.max(0, Math.min(currentItems.length - 1, idx));
    const nextItem = currentItems[clamped];
    if (!nextItem) return;
    scrollToIndex(clamped, prefersReducedMotion() ? 'auto' : 'smooth');
    if (nextItem.value !== lastCommittedRef.current) {
      lastCommittedRef.current = nextItem.value;
      onChangeRef.current(nextItem.value);
    }
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (items.length === 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowUp') {
      nextIdx = Math.max(0, selectedIndex - 1);
    } else if (e.key === 'ArrowDown') {
      nextIdx = Math.min(items.length - 1, selectedIndex + 1);
    } else if (e.key === 'PageUp') {
      nextIdx = Math.max(0, selectedIndex - 5);
    } else if (e.key === 'PageDown') {
      nextIdx = Math.min(items.length - 1, selectedIndex + 5);
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = items.length - 1;
    }

    if (nextIdx !== null) {
      e.preventDefault();
      e.stopPropagation();
      selectByIndex(nextIdx);
    }
  };

  const activeOptionId =
    items[selectedIndex] !== undefined
      ? `${listId}-opt-${selectedIndex}`
      : undefined;

  // Keep itemRefs array trimmed to current length
  itemRefs.current.length = items.length;

  return (
    <div className="relative h-[220px] flex-1 min-w-0 select-none">
      {/* Center selection band */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-1 top-1/2 -translate-y-1/2 h-[44px] rounded-lg bg-[var(--color-surface-alt)] dark:bg-zinc-800/80"
      />

      {/* Scrollable wheel listbox */}
      <div
        ref={scrollerRef}
        role="listbox"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-activedescendant={activeOptionId}
        onPointerDown={handlePointerDown}
        onKeyDown={handleKeyDown}
        className="wheel-column-scroll wheel-column-mask relative z-10 h-full overflow-y-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 rounded-lg cursor-grab active:cursor-grabbing"
      >
        <div className="h-[88px] shrink-0" aria-hidden="true" />
        {items.map((item, idx) => {
          const isSelected = idx === selectedIndex;
          return (
            <button
              key={String(item.value)}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              id={`${listId}-opt-${idx}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={isSelected}
              onClick={() => {
                if (didDragRef.current) return;
                selectByIndex(idx);
              }}
              className="wheel-column-item w-full flex items-center justify-center px-1 text-base font-mono tabular-nums text-slate-900 dark:text-zinc-100 whitespace-nowrap focus:outline-none cursor-pointer"
            >
              {item.label}
            </button>
          );
        })}
        <div className="h-[88px] shrink-0" aria-hidden="true" />
      </div>
    </div>
  );
}
