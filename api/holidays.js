import { createClient } from '@supabase/supabase-js';

export const ALLOWED_HOLIDAY_MARKETS = new Set(['TW', 'US', 'JP']);

const OFFICIAL_HOLIDAY_URLS = {
  TW: (year) =>
    `https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?date=${year}0101&response=json`,
  US: () => 'https://www.nyse.com/markets/hours-calendars',
  JP: () => 'https://www.jpx.co.jp/corporate/about-jpx/calendar/index.html',
};

const MONTH_NAME_TO_NUM = {
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12',
};

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–');
}

function stripHtmlAndSup(html) {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export function isValidIsoDate(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function getTaipeiDayKey(nowInput = new Date()) {
  const dt = nowInput instanceof Date ? nowInput : new Date(nowInput);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

export function parseTwseHolidays(payload, year) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.data)) {
    throw new Error('TWSE 回傳格式異常（缺少 data 陣列）');
  }
  if (String(payload.stat || '').toLowerCase() !== 'ok') {
    throw new Error(`TWSE 回傳狀態異常：${payload.stat || 'unknown'}`);
  }
  if (payload.data.length === 0) {
    throw new Error(`TWSE 尚未公告 ${year} 年市場開休市資料`);
  }

  const yearPrefix = `${year}-`;
  const byDate = new Map();

  for (const row of payload.data) {
    if (!Array.isArray(row) || row.length < 2) {
      throw new Error('TWSE 資料列格式不符預期');
    }
    const holidayDate = String(row[0] || '').trim();
    const name = String(row[1] || '').replace(/\s+/g, ' ').trim();
    const note = String(row[2] || '').replace(/\s+/g, ' ').trim();

    if (!isValidIsoDate(holidayDate)) {
      throw new Error(`TWSE 日期格式無效：${holidayDate}`);
    }
    if (!holidayDate.startsWith(yearPrefix)) {
      continue;
    }

    // 排除「開始交易日 / 最後交易日」（當日有開盤交易）與「僅辦理結算交割作業」（當日仍辦理 T+N 交割）
    if (
      name.includes('開始交易') ||
      name.includes('最後交易') ||
      name.includes('僅辦理結算交割') ||
      note.includes('僅辦理結算交割')
    ) {
      continue;
    }

    if (!byDate.has(holidayDate)) {
      byDate.set(holidayDate, {
        holidayDate,
        name: name || '休市日',
      });
    }
  }

  if (byDate.size === 0) {
    throw new Error(`TWSE 未包含 ${year} 年有效休市日資料`);
  }

  return Array.from(byDate.values()).sort((a, b) =>
    a.holidayDate.localeCompare(b.holidayDate)
  );
}

export function parseNyseHolidays(html, year) {
  if (typeof html !== 'string' || !html.includes('<table')) {
    throw new Error('NYSE 官方頁面回傳格式不符預期（找不到假日表格）');
  }

  const tables = html.match(/<table\b[^>]*>[\s\S]*?<\/table>/gi) || [];
  let targetTable = null;
  let yearColIndex = -1;

  for (const tableHtml of tables) {
    const theadMatch = tableHtml.match(/<thead\b[^>]*>([\s\S]*?)<\/thead>/i);
    const headerRowSource = theadMatch ? theadMatch[1] : tableHtml;
    const trMatch = headerRowSource.match(/<tr\b[^>]*>([\s\S]*?)<\/tr>/i);
    if (!trMatch) continue;

    const thMatches = Array.from(trMatch[1].matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi));
    const headers = thMatches.map((m) => stripHtmlAndSup(m[1]));
    const idx = headers.findIndex((h) => h === String(year));
    if (idx >= 1) {
      targetTable = tableHtml;
      yearColIndex = idx;
      break;
    }
  }

  if (!targetTable || yearColIndex < 1) {
    throw new Error(`NYSE 官方頁面目前未提供 ${year} 年休市資料`);
  }

  const tbodyMatch = targetTable.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i);
  if (!tbodyMatch) {
    throw new Error('NYSE 假日表格缺少 tbody 內容');
  }

  const rows = Array.from(tbodyMatch[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi));
  const byDate = new Map();

  for (const rowMatch of rows) {
    const rowHtml = rowMatch[1];
    const thMatch = rowHtml.match(/<th\b[^>]*>([\s\S]*?)<\/th>/i);
    const tdMatches = Array.from(rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi));
    if (!thMatch || tdMatches.length < yearColIndex) {
      continue;
    }

    const baseName = stripHtmlAndSup(thMatch[1]);
    const cellHtml = tdMatches[yearColIndex - 1][1];
    const cellText = stripHtmlAndSup(cellHtml);

    if (!cellText || cellText === '—' || cellText === '-' || cellText === '–') {
      continue;
    }

    const dateMatch = cellText.match(
      /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})\b/i
    );
    if (!dateMatch) {
      continue;
    }

    const month = MONTH_NAME_TO_NUM[dateMatch[1].toLowerCase()];
    const day = String(Number(dateMatch[2])).padStart(2, '0');
    const holidayDate = `${year}-${month}-${day}`;
    if (!isValidIsoDate(holidayDate)) {
      throw new Error(`NYSE 解析出無效日期：${holidayDate}`);
    }

    const isObserved = /\bobserved\b/i.test(cellText);
    const displayName =
      isObserved && !/\bobserved\b/i.test(baseName)
        ? `${baseName} (Observed)`
        : baseName || 'NYSE Holiday';

    if (!byDate.has(holidayDate)) {
      byDate.set(holidayDate, {
        holidayDate,
        name: displayName,
      });
    }
  }

  if (byDate.size === 0) {
    throw new Error(`NYSE 官方頁面解析失敗或無 ${year} 年休市日資料`);
  }

  return Array.from(byDate.values()).sort((a, b) =>
    a.holidayDate.localeCompare(b.holidayDate)
  );
}

export function parseJpxHolidays(html, year) {
  if (typeof html !== 'string' || !html.includes('<table')) {
    throw new Error('JPX 官方頁面回傳格式不符預期（找不到休業日表格）');
  }

  const trMatches = Array.from(html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi));
  const byDate = new Map();

  for (const tr of trMatches) {
    const rowHtml = tr[1];
    // 使用 split('<td') 兼容 JPX 網頁偶發的 </td" 閉合標籤錯字
    const parts = rowHtml.split(/<td\b[^>]*>/i);
    if (parts.length < 3) {
      continue;
    }
    const cleanCell = (raw) =>
      decodeHtmlEntities(
        String(raw || '')
          .replace(/<\/td[^>]*>[\s\S]*$/i, '')
          .replace(/<[^>]+>/g, ' ')
      )
        .replace(/\s+/g, ' ')
        .trim();

    const dateCell = cleanCell(parts[1]);
    const nameCell = cleanCell(parts[2]);

    const dateMatch = dateCell.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (!dateMatch) {
      continue;
    }
    const parsedYear = Number(dateMatch[1]);
    if (parsedYear !== year) {
      continue;
    }

    const month = String(Number(dateMatch[2])).padStart(2, '0');
    const day = String(Number(dateMatch[3])).padStart(2, '0');
    const holidayDate = `${year}-${month}-${day}`;
    if (!isValidIsoDate(holidayDate)) {
      throw new Error(`JPX 解析出無效日期：${holidayDate}`);
    }

    if (!byDate.has(holidayDate)) {
      byDate.set(holidayDate, {
        holidayDate,
        name: nameCell || '休業日',
      });
    }
  }

  if (byDate.size === 0) {
    throw new Error(`JPX 官方頁面目前未提供 ${year} 年休市資料`);
  }

  return Array.from(byDate.values()).sort((a, b) =>
    a.holidayDate.localeCompare(b.holidayDate)
  );
}

export async function fetchOfficialHolidays({ market, year, fetchImpl = fetch }) {
  if (!ALLOWED_HOLIDAY_MARKETS.has(market)) {
    throw new Error(`不支援的市場別：${market}`);
  }
  const url = OFFICIAL_HOLIDAY_URLS[market](year);
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; TrueNorthLifeOS/1.0; +https://github.com)',
        Accept:
          market === 'TW'
            ? 'application/json, text/plain, */*'
            : 'text/html,application/xhtml+xml,*/*',
      },
      signal: AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined,
    });
  } catch (err) {
    throw new Error(
      `無法連線至 ${market} 官方休市日來源：${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!response || !response.ok) {
    throw new Error(
      `${market} 官方休市日來源回應失敗（HTTP ${response ? response.status : 'unknown'}）`
    );
  }

  if (market === 'TW') {
    let json;
    try {
      json = await response.json();
    } catch {
      throw new Error('TWSE 回應非有效 JSON 格式');
    }
    return parseTwseHolidays(json, year);
  }

  const html = await response.text();
  if (market === 'US') {
    return parseNyseHolidays(html, year);
  }
  return parseJpxHolidays(html, year);
}

function getBearerToken(req) {
  const raw =
    req?.headers?.authorization ||
    req?.headers?.Authorization ||
    '';
  if (typeof raw !== 'string') return null;
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function mapHolidayRow(row) {
  return {
    id: row.id,
    market: row.market,
    holidayDate: String(row.holiday_date).slice(0, 10),
    name: row.name || '',
    source: row.source === 'auto' ? 'auto' : 'manual',
    createdAt: row.created_at || new Date().toISOString(),
  };
}

export function createHolidaysHandler(deps = {}) {
  const fetchImpl = deps.fetchImpl || fetch;
  const getNow = deps.getNow || (() => new Date());
  const createSupabaseClient =
    deps.createSupabaseClient ||
    (() => {
      const supabaseUrl = process.env.SUPABASE_URL;
      const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!supabaseUrl || !serviceRoleKey) {
        return null;
      }
      return createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    });

  // 同一個 (userId, market, year) 一天最多抓取一次外部官方網頁
  const dailyFetchCache = deps.dailyFetchCache || new Map();

  return async function handler(req, res) {
    try {
      const method = String(req?.method || 'POST').toUpperCase();
      if (method !== 'GET' && method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
      }

      const body =
        req?.body && typeof req.body === 'object' ? req.body : {};
      const query =
        req?.query && typeof req.query === 'object' ? req.query : {};

      const market = String(body.market ?? query.market ?? '')
        .trim()
        .toUpperCase();
      const yearRaw = body.year ?? query.year ?? '';
      const year = Number(yearRaw);

      if (!ALLOWED_HOLIDAY_MARKETS.has(market)) {
        res.status(400).json({ error: '市場必須為 TW、US 或 JP' });
        return;
      }
      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        res.status(400).json({ error: '年份必須為 2000 至 2100 的整數' });
        return;
      }

      const supabase = createSupabaseClient();
      if (!supabase) {
        res.status(500).json({ error: '伺服器缺少 Supabase 設定（SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY）' });
        return;
      }

      const token = getBearerToken(req);
      if (!token) {
        res.status(401).json({ error: '請先登入雲端帳號再更新官方休市日' });
        return;
      }

      const { data: userData, error: authError } = await supabase.auth.getUser(token);
      if (authError || !userData?.user?.id) {
        res.status(401).json({ error: '登入驗證失敗或憑證已過期' });
        return;
      }

      const userId = userData.user.id;
      const yearStart = `${year}-01-01`;
      const yearEnd = `${year}-12-31`;
      const now = getNow();
      const todayTaipei = getTaipeiDayKey(now);
      const cacheKey = `${userId}:${market}:${year}`;

      const loadYearRows = async () => {
        const { data: rows, error: listError } = await supabase
          .from('market_holidays')
          .select('id, market, holiday_date, name, source, created_at')
          .eq('user_id', userId)
          .eq('market', market)
          .gte('holiday_date', yearStart)
          .lte('holiday_date', yearEnd)
          .order('holiday_date', { ascending: true });
        if (listError) {
          throw new Error(listError.message || '讀取休市日資料失敗');
        }
        return Array.isArray(rows) ? rows : [];
      };

      const memCached = dailyFetchCache.get(cacheKey);
      if (memCached && memCached.day === todayTaipei) {
        const existingRows = await loadYearRows();
        res.status(200).json({
          ok: true,
          market,
          year,
          cached: true,
          updatedAt: memCached.updatedAt,
          count: existingRows.filter((r) => r.source === 'auto').length,
          holidays: existingRows.map(mapHolidayRow),
        });
        return;
      }

      const existingBefore = await loadYearRows();
      const hasAutoFetchedTodayInDb = existingBefore.some(
        (r) =>
          r.source === 'auto' &&
          r.created_at &&
          getTaipeiDayKey(r.created_at) === todayTaipei
      );
      if (hasAutoFetchedTodayInDb) {
        const latestUpdatedAt =
          existingBefore
            .filter((r) => r.source === 'auto' && r.created_at)
            .map((r) => r.created_at)
            .sort()
            .pop() || now.toISOString();
        dailyFetchCache.set(cacheKey, {
          day: todayTaipei,
          updatedAt: latestUpdatedAt,
        });
        res.status(200).json({
          ok: true,
          market,
          year,
          cached: true,
          updatedAt: latestUpdatedAt,
          count: existingBefore.filter((r) => r.source === 'auto').length,
          holidays: existingBefore.map(mapHolidayRow),
        });
        return;
      }

      // 先抓取並驗證官方休市日；若失敗或格式不符，立刻中斷且不更動資料庫任何資料
      let parsedHolidays;
      try {
        parsedHolidays = await fetchOfficialHolidays({ market, year, fetchImpl });
      } catch (fetchErr) {
        res.status(502).json({
          error:
            fetchErr instanceof Error
              ? fetchErr.message
              : '無法取得官方休市日，請手動新增或稍後再試',
        });
        return;
      }

      const manualDates = new Set(
        existingBefore
          .filter((r) => r.source === 'manual')
          .map((r) => String(r.holiday_date).slice(0, 10))
      );

      // 只更新 source = 'auto' 的休市日，絕不覆寫任何 source = 'manual' 的資料
      const { error: deleteError } = await supabase
        .from('market_holidays')
        .delete()
        .eq('user_id', userId)
        .eq('market', market)
        .eq('source', 'auto')
        .gte('holiday_date', yearStart)
        .lte('holiday_date', yearEnd);

      if (deleteError) {
        res.status(500).json({ error: deleteError.message || '清除舊自動休市日失敗' });
        return;
      }

      const nowIso = now.toISOString();
      const rowsToInsert = parsedHolidays
        .filter((h) => !manualDates.has(h.holidayDate))
        .map((h) => ({
          user_id: userId,
          market,
          holiday_date: h.holidayDate,
          name: h.name,
          source: 'auto',
          created_at: nowIso,
        }));

      if (rowsToInsert.length > 0) {
        const { error: insertError } = await supabase
          .from('market_holidays')
          .insert(rowsToInsert);
        if (insertError) {
          res.status(500).json({ error: insertError.message || '寫入休市日失敗' });
          return;
        }
      }

      const finalRows = await loadYearRows();
      dailyFetchCache.set(cacheKey, {
        day: todayTaipei,
        updatedAt: nowIso,
      });

      res.status(200).json({
        ok: true,
        market,
        year,
        cached: false,
        updatedAt: nowIso,
        count: rowsToInsert.length,
        holidays: finalRows.map(mapHolidayRow),
      });
    } catch (err) {
      console.error('[holidays] Unexpected error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : '更新官方休市日發生未知錯誤',
      });
    }
  };
}

export default createHolidaysHandler();
