import type { TimeBlock } from '../types/lifeos';

export type IcsFilterMode = 'all' | 'plan' | 'log';

/**
 * Escapes special characters in RFC 5545 text values (\, ;, ,, newlines).
 */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Folds an iCalendar content line at 75 UTF-8 octets without splitting multi-byte characters.
 * Continuation lines begin with a single space (" ").
 */
export function foldIcsLine(line: string, maxOctets = 75): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= maxOctets) {
    return line;
  }

  const lines: string[] = [];
  let current = '';
  let currentBytes = 0;
  let isFirstLine = true;

  for (const char of line) {
    const charBytes = encoder.encode(char).length;
    const limit = isFirstLine ? maxOctets : maxOctets - 1; // continuation line has leading space (1 octet)

    if (currentBytes + charBytes > limit && current.length > 0) {
      lines.push(isFirstLine ? current : ` ${current}`);
      current = char;
      currentBytes = charBytes;
      isFirstLine = false;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }

  if (current.length > 0) {
    lines.push(isFirstLine ? current : ` ${current}`);
  }

  return lines.join('\r\n');
}

/**
 * Formats a YYYY-MM-DD date + slot index (0..48) into Asia/Taipei local iCalendar datetime (YYYYMMDDTHHMMSS).
 * If slot === 48 (24:00), rolls over cleanly to 00:00:00 of the following calendar day.
 */
export function formatTaipeiDateTime(dateStr: string, slot: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const clampedSlot = Math.max(0, Math.min(48, Math.round(slot)));

  const base = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  base.setUTCMinutes(clampedSlot * 30);

  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, '0');
  const d = String(base.getUTCDate()).padStart(2, '0');
  const hh = String(base.getUTCHours()).padStart(2, '0');
  const mm = String(base.getUTCMinutes()).padStart(2, '0');

  return `${y}${m}${d}T${hh}${mm}00`;
}

/**
 * Formats a Date into UTC DTSTAMP (YYYYMMDDTHHMMSSZ).
 */
export function formatUtcTimestamp(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

/**
 * Compiles True North TimeBlocks into a standards-compliant RFC 5545 iCalendar (.ics) string
 * tailored for Apple Calendar (iOS / macOS) with Asia/Taipei VTIMEZONE definition.
 */
export function generateIcsCalendar(
  blocks: TimeBlock[],
  options: {
    filter?: IcsFilterMode;
    calendarName?: string;
    now?: Date;
  } = {}
): string {
  const {
    filter = 'all',
    calendarName = 'True North 時間箱行程',
    now = new Date(),
  } = options;

  const filtered = blocks
    .filter((block) => (filter === 'all' ? true : block.kind === filter))
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.startSlot - b.startSlot;
    });

  const dtstamp = formatUtcTimestamp(now);

  const rawLines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//True North//Timeboxing Calendar 1.0//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    'X-WR-TIMEZONE:Asia/Taipei',
    'X-APPLE-CALENDAR-COLOR:#2563EB',
    'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
    'X-PUBLISHED-TTL:PT15M',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Taipei',
    'X-LIC-LOCATION:Asia/Taipei',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0800',
    'TZOFFSETTO:+0800',
    'TZNAME:CST',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];

  for (const block of filtered) {
    const dtStart = formatTaipeiDateTime(block.date, block.startSlot);
    const dtEnd = formatTaipeiDateTime(block.date, block.endSlot);
    const kindPrefix = block.kind === 'plan' ? '[計畫]' : '[紀錄]';
    const summary = `${kindPrefix} ${block.title}`;
    const descParts = [
      `狀態：${block.kind === 'plan' ? '計畫中 (Plan)' : '已完成紀錄 (Log)'}`,
      `分類：${block.category}`,
      block.description ? `備註：${block.description}` : '',
    ].filter(Boolean);

    rawLines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcsText(block.id)}@lifeos.app`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;TZID=Asia/Taipei:${dtStart}`,
      `DTEND;TZID=Asia/Taipei:${dtEnd}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
      `CATEGORIES:${escapeIcsText(block.category)}`,
      `STATUS:${block.kind === 'log' ? 'CONFIRMED' : 'TENTATIVE'}`,
      'TRANSP:OPAQUE',
      'END:VEVENT'
    );
  }

  rawLines.push('END:VCALENDAR');

  return rawLines.map((line) => foldIcsLine(line)).join('\r\n') + '\r\n';
}
