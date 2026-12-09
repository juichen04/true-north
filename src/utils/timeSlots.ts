import type { TimeBlock, TimeBlockKind } from '../types/lifeos';

export const TOTAL_SLOTS = 48; // 00:00 to 23:30 (30-min increments)

export const TIME_BLOCK_KIND_STYLES: Record<
  TimeBlockKind,
  {
    card: string;
    dragRing: string;
    ghost: string;
    copiedBadge: string;
    quickButton: string;
    statText: string;
    columnHeader: string;
    slotHoverBg: string;
    slotHoverText: string;
    modalToggleActive: string;
    modalActionButton: string;
  }
> = {
  plan: {
    card: 'border-blue-300 bg-blue-50 text-slate-900 hover:border-blue-500 dark:border-blue-800/80 dark:bg-blue-950 dark:text-zinc-100',
    dragRing: 'ring-blue-500',
    ghost: 'border-blue-500 bg-blue-100 text-blue-800',
    copiedBadge: 'border-blue-300 bg-blue-50 text-blue-800',
    quickButton:
      'text-blue-700 hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-900/60',
    statText: 'text-blue-700 dark:text-blue-400',
    columnHeader: 'text-blue-700 dark:text-blue-300',
    slotHoverBg: 'hover:bg-blue-50/40 dark:hover:bg-blue-950/25',
    slotHoverText: 'text-blue-700 dark:text-blue-400',
    modalToggleActive: 'bg-blue-600 text-white',
    modalActionButton:
      'text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/40',
  },
  log: {
    card: 'border-orange-300 bg-orange-50 text-slate-900 hover:border-orange-500 dark:border-orange-800/80 dark:bg-orange-950 dark:text-zinc-100',
    dragRing: 'ring-orange-500',
    ghost: 'border-orange-500 bg-orange-100 text-orange-800',
    copiedBadge: 'border-orange-500 bg-orange-100 text-orange-800',
    quickButton:
      'text-orange-700 hover:bg-orange-100 dark:text-orange-300 dark:hover:bg-orange-900/60',
    statText: 'text-orange-700 dark:text-orange-300',
    columnHeader: 'text-orange-700 dark:text-orange-300',
    slotHoverBg: 'hover:bg-orange-50/40 dark:hover:bg-orange-950/25',
    slotHoverText: 'text-orange-700 dark:text-orange-300',
    modalToggleActive: 'bg-orange-600 text-white',
    modalActionButton:
      'text-orange-700 hover:bg-orange-50 dark:text-orange-300 dark:hover:bg-orange-950/40',
  },
};

/**
 * Converts a slot index (0..48) to HH:mm string (00:00 .. 24:00).
 */
export function slotToTime(slot: number): string {
  const clamped = Math.max(0, Math.min(TOTAL_SLOTS, Math.round(slot)));
  const totalMinutes = clamped * 30;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Formats a slot span into readable range e.g. "09:00 - 10:30"
 */
export function formatSlotRange(startSlot: number, endSlot: number): string {
  return `${slotToTime(startSlot)} - ${slotToTime(endSlot)}`;
}

/**
 * Formats slot duration in Traditional Chinese e.g. "1 小時 30 分" or "30 分鐘"
 */
export function formatSlotDuration(slots: number): string {
  const mins = Math.max(1, slots) * 30;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours === 0) return `${remMins} 分鐘`;
  if (remMins === 0) return `${hours} 小時`;
  return `${hours} 小時 ${remMins} 分`;
}

/**
 * Checks if adding/updating a block collides with existing blocks on the same date and track (kind).
 */
export function hasSlotOverlap(
  blocks: TimeBlock[],
  date: string,
  kind: TimeBlockKind,
  startSlot: number,
  endSlot: number,
  excludeBlockId?: string
): boolean {
  return blocks.some((block) => {
    if (block.id === excludeBlockId) return false;
    if (block.date !== date || block.kind !== kind) return false;
    return startSlot < block.endSlot && endSlot > block.startSlot;
  });
}

/**
 * Finds the next available contiguous slot window on a given date and track.
 * Defaults to searching from slot 18 (09:00) onward first, then wrapping to 00:00.
 */
export function findNextAvailableSlot(
  blocks: TimeBlock[],
  date: string,
  kind: TimeBlockKind,
  durationSlots: number,
  preferredStartSlot = 18
): { startSlot: number; endSlot: number } | null {
  const span = Math.max(1, Math.min(TOTAL_SLOTS, durationSlots));
  const candidates: number[] = [];
  for (let s = preferredStartSlot; s <= TOTAL_SLOTS - span; s++) candidates.push(s);
  for (let s = 0; s < preferredStartSlot && s <= TOTAL_SLOTS - span; s++) candidates.push(s);

  for (const start of candidates) {
    const end = start + span;
    if (!hasSlotOverlap(blocks, date, kind, start, end)) {
      return { startSlot: start, endSlot: end };
    }
  }
  return null;
}

/**
 * Computes daily timeboxing metrics comparing planned hours vs logged hours.
 */
export function computeDailyTimeStats(blocks: TimeBlock[], date: string) {
  const dayBlocks = blocks.filter((b) => b.date === date);
  const planSlots = dayBlocks
    .filter((b) => b.kind === 'plan')
    .reduce((sum, b) => sum + (b.endSlot - b.startSlot), 0);
  const logSlots = dayBlocks
    .filter((b) => b.kind === 'log')
    .reduce((sum, b) => sum + (b.endSlot - b.startSlot), 0);

  const planHours = (planSlots * 30) / 60;
  const logHours = (logSlots * 30) / 60;
  const executionRate = planSlots > 0 ? Math.round((logSlots / planSlots) * 100) : 0;

  return {
    planBlocksCount: dayBlocks.filter((b) => b.kind === 'plan').length,
    logBlocksCount: dayBlocks.filter((b) => b.kind === 'log').length,
    planHours,
    logHours,
    diffHours: Number((logHours - planHours).toFixed(1)),
    executionRate,
  };
}

/**
 * Computes the snapped [startSlot, endSlot] window when dragging a time block
 * vertically inside a 48-slot timeline grid.
 */
export function computeDraggedSlotRange(
  offsetY: number,
  slotHeight: number,
  durationSlots: number
): { startSlot: number; endSlot: number } {
  const safeHeight = slotHeight > 0 ? slotHeight : 56;
  const span = Math.max(1, Math.min(TOTAL_SLOTS, Math.round(durationSlots)));
  const maxStart = TOTAL_SLOTS - span;
  const rawStart = Math.round(offsetY / safeHeight);
  const startSlot = Math.max(0, Math.min(maxStart, rawStart));
  return {
    startSlot,
    endSlot: startSlot + span,
  };
}

export interface PasteOriginalSource {
  kind: TimeBlockKind;
  startSlot: number;
}

export interface PasteRangeResult {
  kind: TimeBlockKind;
  range: { startSlot: number; endSlot: number } | null;
  previewRange: { startSlot: number; endSlot: number } | null;
  reason: string | null;
}

/**
 * Computes the target slot range when pasting a copied time block onto a date/track.
 * - When hoverSlot is provided (cursor on a track): starts at hoverSlot (clamped so
 *   endSlot <= 48), and rejects without auto-shifting if it overlaps an existing block.
 * - When hoverSlot is null (cursor not on any track): targets original.kind at
 *   original.startSlot, falling back to findNextAvailableSlot if occupied.
 */
export function computePasteRange(
  blocks: TimeBlock[],
  date: string,
  kind: TimeBlockKind | null,
  hoverSlot: number | null,
  original: PasteOriginalSource,
  durationSlots: number
): PasteRangeResult {
  const span = Math.max(1, Math.min(TOTAL_SLOTS, Math.round(durationSlots)));

  if (hoverSlot !== null && Number.isFinite(hoverSlot)) {
    const targetKind = kind ?? original.kind;
    const maxStart = TOTAL_SLOTS - span;
    const startSlot = Math.max(0, Math.min(maxStart, Math.floor(hoverSlot)));
    const endSlot = startSlot + span;

    if (hasSlotOverlap(blocks, date, targetKind, startSlot, endSlot)) {
      return {
        kind: targetKind,
        range: null,
        previewRange: { startSlot, endSlot },
        reason: '此時段與既有行程重疊，無法貼上',
      };
    }

    return {
      kind: targetKind,
      range: { startSlot, endSlot },
      previewRange: { startSlot, endSlot },
      reason: null,
    };
  }

  const targetKind = original.kind;
  const maxStart = TOTAL_SLOTS - span;
  const preferredStart = Math.max(
    0,
    Math.min(maxStart, Math.round(original.startSlot))
  );
  const available = findNextAvailableSlot(
    blocks,
    date,
    targetKind,
    span,
    preferredStart
  );

  if (!available) {
    return {
      kind: targetKind,
      range: null,
      previewRange: null,
      reason: '當天已無足夠連續空檔，無法貼上',
    };
  }

  return {
    kind: targetKind,
    range: available,
    previewRange: available,
    reason: null,
  };
}
