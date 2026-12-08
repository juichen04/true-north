/**
 * Vercel Serverless API Route: /api/calendar.js (對應 /api/calendar.ics)
 * ------------------------------------------------------------------------
 * 部署至 Vercel 後，使用 Server-side 環境變數：
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY (略過 RLS 限制，僅於後端 Serverless 讀取)
 *   - CALENDAR_FEED_TOKEN (選填：若設定則須於網址加上 ?token=... 才允許讀取)
 *
 * 直接從 Supabase `schedules` 資料表讀取行程，
 * 並回傳 Content-Type: text/calendar; charset=utf-8 的標準 RFC 5545 (.ics) 純文字內容。
 */

/**
 * @param {unknown} value
 * @returns {string}
 */
export function escapeIcsText(value = '') {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * RFC 5545 §3.1: 單行不得超過 75 octets (bytes)，以 UTF-8 字元邊界安全折行
 * @param {string} line
 * @param {number} maxOctets
 * @returns {string}
 */
export function foldIcsLine(line, maxOctets = 75) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= maxOctets) return line;

  const lines = [];
  let current = '';
  let currentBytes = 0;
  let isFirstLine = true;

  for (const char of line) {
    const charBytes = encoder.encode(char).length;
    const limit = isFirstLine ? maxOctets : maxOctets - 1;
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
 * 解析 YYYY-MM-DD (相容 ISO 字串)
 * @param {unknown} rawDate
 * @returns {string | null}
 */
export function normalizeDateStr(rawDate) {
  if (!rawDate) return null;
  const match = String(rawDate).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

/**
 * 解析 "HH:mm" / "HH:mm:ss" 為小時與分鐘，支援 "24:00"
 * @param {unknown} timeStr
 * @returns {{ hours: number; minutes: number } | null}
 */
export function parseTimeString(timeStr) {
  if (typeof timeStr !== 'string') return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    Number.isNaN(hours) ||
    Number.isNaN(minutes) ||
    hours < 0 ||
    hours > 24 ||
    minutes < 0 ||
    minutes > 59 ||
    (hours === 24 && minutes > 0)
  ) {
    return null;
  }
  return { hours, minutes };
}

/**
 * 依據 dateStr + slot (0~48) 或 timeStr ("09:00" ~ "24:00") 格式化為 Asia/Taipei 本地時間 YYYYMMDDTHHMMSS
 * @param {string} dateStr
 * @param {unknown} slotValue
 * @param {unknown} timeValue
 * @param {number} fallbackMinutes
 * @returns {string}
 */
export function formatTaipeiDateTime(
  dateStr,
  slotValue,
  timeValue = null,
  fallbackMinutes = 0
) {
  const [year, month, day] = dateStr.split('-').map(Number);
  let totalMinutes = fallbackMinutes;

  if (typeof slotValue === 'number' && Number.isFinite(slotValue)) {
    const clampedSlot = Math.max(0, Math.min(48, Math.round(slotValue)));
    totalMinutes = clampedSlot * 30;
  } else if (
    typeof slotValue === 'string' &&
    slotValue.trim() !== '' &&
    Number.isFinite(Number(slotValue))
  ) {
    const clampedSlot = Math.max(0, Math.min(48, Math.round(Number(slotValue))));
    totalMinutes = clampedSlot * 30;
  } else {
    const parsed = parseTimeString(timeValue);
    if (parsed) {
      totalMinutes = parsed.hours * 60 + parsed.minutes;
    }
  }

  const base = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  base.setUTCMinutes(totalMinutes);

  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, '0');
  const d = String(base.getUTCDate()).padStart(2, '0');
  const hh = String(base.getUTCHours()).padStart(2, '0');
  const mm = String(base.getUTCMinutes()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}00`;
}

/**
 * @param {Date} [date]
 * @returns {string}
 */
export function formatUtcTimestamp(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

/**
 * 將 Supabase schedules 陣列編譯為符合 RFC 5545 標準之 iCalendar (.ics) 純文字
 * @param {Array<Record<string, any>>} schedules
 * @param {{ filter?: string; now?: Date }} [options]
 * @returns {string}
 */
export function buildIcsFromSchedules(schedules, options = {}) {
  const filter = options.filter || 'all';
  const dtstamp = formatUtcTimestamp(options.now ?? new Date());
  const calendarName =
    filter === 'plan'
      ? 'LifeOS 計畫時間箱'
      : filter === 'log'
      ? 'LifeOS 實際時間紀錄'
      : 'LifeOS 時間箱行程';

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LifeOS//Timeboxing Calendar 1.0//ZH',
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

  for (const block of schedules) {
    const normalizedDate = normalizeDateStr(block?.date);
    if (!normalizedDate) continue;

    const kind = block.status || block.kind || 'plan';
    const startSlot = block.start_slot ?? block.startSlot;
    const endSlot = block.end_slot ?? block.endSlot;
    const startTime = block.start_time ?? block.startTime;
    const endTime = block.end_time ?? block.endTime;

    const dtStart = formatTaipeiDateTime(normalizedDate, startSlot, startTime, 0);
    const fallbackEndMinutes =
      typeof startSlot === 'number' ? Math.min(48, startSlot + 1) * 30 : 30;
    const dtEnd = formatTaipeiDateTime(
      normalizedDate,
      endSlot,
      endTime,
      fallbackEndMinutes
    );

    const prefix = kind === 'plan' ? '[計畫]' : '[紀錄]';
    const title = block.title || '未命名時間箱';
    const desc = [
      `狀態：${kind === 'plan' ? '計畫中 (Plan)' : '已完成紀錄 (Log)'}`,
      `分類：${block.category || '一般'}`,
      block.description ? `備註：${block.description}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcsText(block.id || `${normalizedDate}-${dtStart}-${kind}`)}@lifeos.app`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;TZID=Asia/Taipei:${dtStart}`,
      `DTEND;TZID=Asia/Taipei:${dtEnd}`,
      `SUMMARY:${escapeIcsText(`${prefix} ${title}`)}`,
      `DESCRIPTION:${escapeIcsText(desc)}`,
      `CATEGORIES:${escapeIcsText(block.category || 'LifeOS')}`,
      `STATUS:${kind === 'log' ? 'CONFIRMED' : 'TENTATIVE'}`,
      'TRANSP:OPAQUE',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.map((line) => foldIcsLine(line)).join('\r\n') + '\r\n';
}

/**
 * Vercel Serverless Function Handler (GET /api/calendar 或 /api/calendar.ics)
 * @param {any} req
 * @param {any} res
 */
export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  // 若有設定 CALENDAR_FEED_TOKEN，則須附帶 ?token= 驗證，提升私有訂閱網址安全性
  const requiredToken = process.env.CALENDAR_FEED_TOKEN;
  if (requiredToken && req.query?.token !== requiredToken) {
    return res.status(401).send('Unauthorized calendar feed token');
  }

  const rawFilter = String(req.query?.filter || 'all').toLowerCase();
  const filter =
    rawFilter === 'plan' || rawFilter === 'log' ? rawFilter : 'all';
  const userId = req.query?.uid ? String(req.query.uid) : null;

  /** @type {Array<Record<string, any>>} */
  let schedules = [];

  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const { createClient } = await import('@supabase/supabase-js');
      // 使用 SERVICE_ROLE_KEY 並停用前端 Session 持久化，確保在 Serverless 環境略過 RLS 讀取
      const supabase = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        }
      );

      let query = supabase
        .from('schedules')
        .select(
          'id, user_id, date, title, description, category, start_slot, end_slot, start_time, end_time, status'
        )
        .order('date', { ascending: true })
        .order('start_slot', { ascending: true });

      if (userId) {
        query = query.eq('user_id', userId);
      }
      if (filter === 'plan' || filter === 'log') {
        query = query.eq('status', filter);
      }

      const { data, error } = await query;
      if (error) {
        return res.status(500).send(`Supabase query error: ${error.message}`);
      }
      schedules = data ?? [];
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to connect to Supabase';
      return res.status(500).send(message);
    }
  } else {
    // 本機開發或尚未填入環境變數時的測試展示範例資料
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    schedules = [
      {
        id: 'demo-plan-1',
        date: today,
        status: 'plan',
        title: '核心系統架構設計與開發',
        description: '由 LifeOS 時間箱同步至 Apple 日曆',
        category: '深度工作',
        start_slot: 18,
        end_slot: 21,
        start_time: '09:00',
        end_time: '10:30',
      },
      {
        id: 'demo-log-1',
        date: today,
        status: 'log',
        title: '晨間咖啡與今日任務盤點',
        description: '已完成時間紀錄',
        category: '學習成長',
        start_slot: 16,
        end_slot: 17,
        start_time: '08:00',
        end_time: '08:30',
      },
    ].filter((b) => (filter === 'all' ? true : b.status === filter));
  }

  const payload = buildIcsFromSchedules(schedules, { filter });

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    'inline; filename="lifeos-calendar.ics"'
  );
  res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
  return res.status(200).send(payload);
}
