import type { TimeBlock, TimeBlockKind } from '../types/lifeos';

export const TOTAL_SLOTS = 48; // 00:00 to 23:30 (30-min increments)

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
  const safeHeight = slotHeight > 0 ? slotHeight : 40;
  const span = Math.max(1, Math.min(TOTAL_SLOTS, Math.round(durationSlots)));
  const maxStart = TOTAL_SLOTS - span;
  const rawStart = Math.round(offsetY / safeHeight);
  const startSlot = Math.max(0, Math.min(maxStart, rawStart));
  return {
    startSlot,
    endSlot: startSlot + span,
  };
}
