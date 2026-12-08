import type { TransactionType } from '../types/lifeos';

export const MIN_IMPORT_DATE = '2025-06-01';

export interface ColumnMapping {
  dateCol: string;
  noteCol: string;
  expenseCol: string;
  incomeCol: string;
}

export interface ParsedPreviewRow {
  rowId: string;
  selected: boolean;
  date: string;
  type: Extract<TransactionType, 'expense' | 'income'>;
  amount: number;
  category: string;
  note: string;
}

export interface BuildPreviewResult {
  rows: ParsedPreviewRow[];
  skippedBeforeMinDate: number;
  skippedInvalid: number;
}

/**
 * Parses common bank/credit-card statement dates into YYYY-MM-DD:
 * - ISO / slash: 2025-06-15, 2025/6/5, 2025/06/15 14:20:00
 * - Compact: 20250615
 * - Taiwan ROC year: 114/06/15 or 114-06-15 (adds 1911)
 * - Excel serial number (e.g. 45809 => 2025-06-01)
 */
export function parseSpreadsheetDate(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    // Excel epoch: 1899-12-30 UTC
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000;
    const dt = new Date(utcMs);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;

  // Check Excel serial stored as string
  if (/^\d{5}$/.test(text)) {
    const serial = Number(text);
    if (serial > 20000 && serial < 90000) {
      return parseSpreadsheetDate(serial);
    }
  }

  // YYYYMMDD
  const compact = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) {
    return validateCalendarDate(
      Number(compact[1]),
      Number(compact[2]),
      Number(compact[3])
    );
  }

  // YYYY-MM-DD or YYYY/MM/DD or ROC YYY/MM/DD (with optional time)
  const sep = text.match(/^(\d{2,4})[\/\-年.](\d{1,2})[\/\-月.](\d{1,2})/);
  if (sep) {
    let year = Number(sep[1]);
    const month = Number(sep[2]);
    const day = Number(sep[3]);
    if (year < 200) {
      year += 1911; // 民國年轉西元年
    }
    return validateCalendarDate(year, month, day);
  }

  return null;
}

function validateCalendarDate(y: number, m: number, d: number): string | null {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() + 1 !== m ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Parses numeric amount strings such as "NT$ 1,250", "-320", "(450)", "1,200.00".
 */
export function parseAmountValue(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (typeof raw !== 'string') return 0;
  let cleaned = raw.trim();
  if (!cleaned || cleaned === '-' || cleaned === '--') return 0;

  let negative = false;
  if (cleaned.startsWith('(') && cleaned.endsWith(')')) {
    negative = true;
    cleaned = cleaned.slice(1, -1);
  }

  cleaned = cleaned.replace(/NT\$|NTD|TWD|\$|,|元|\s+/gi, '');
  const val = Number(cleaned);
  if (!Number.isFinite(val)) return 0;
  return negative ? -Math.abs(val) : val;
}

const EXPENSE_KEYWORD_RULES: Array<{ category: string; keywords: string[] }> = [
  {
    category: '喝',
    keywords: [
      '星巴克',
      'starbucks',
      '咖啡',
      'cafe',
      'cama',
      '路易莎',
      'louisa',
      '飲料',
      '手搖',
      '五十嵐',
      '迷客夏',
      '麻古',
      '清心',
      'coco',
      '可不可',
      '得正',
      '茶湯會',
      '龜記',
      '珍煮丹',
      '鮮茶道',
      '茶飲',
      '奶茶',
      '拿鐵',
      '酒吧',
      '啤酒',
    ],
  },
  {
    category: '吃',
    keywords: [
      '超商',
      '7-11',
      '7-eleven',
      '統一超',
      '全家',
      '萊爾富',
      'ok超商',
      'ubereats',
      'uber eats',
      'foodpanda',
      '餐廳',
      '美食',
      '便當',
      '麥當勞',
      '肯德基',
      '摩斯',
      '漢堡',
      '八方雲集',
      '早餐',
      '午餐',
      '晚餐',
      '火鍋',
      '燒肉',
      '拉麵',
      '鼎泰豐',
      '小吃',
      '麵店',
      '自助餐',
      '壽司',
      '牛排',
    ],
  },
  {
    category: '交通',
    keywords: [
      '高鐵',
      '台灣高鐵',
      '台鐵',
      '鐵路',
      '捷運',
      '北捷',
      '高捷',
      '公車',
      '悠遊卡',
      '一卡通',
      '中油',
      '台灣中油',
      '台塑石油',
      '加油',
      '停車',
      'etag',
      '遠通電收',
      '計程車',
      '台灣大車隊',
      'yoxi',
      'uber',
      '航空',
      '長榮',
      '華航',
      '星宇',
      '虎航',
      '機票',
      'gogoro',
      'ubike',
      'youbike',
    ],
  },
  {
    category: '購物',
    keywords: [
      '蝦皮',
      'shopee',
      'momo',
      'pchome',
      'amazon',
      'coupang',
      '酷澎',
      '全聯',
      '家樂福',
      '好市多',
      'costco',
      '大潤發',
      '愛買',
      'uniqlo',
      'gu',
      'zara',
      'net',
      '無印良品',
      'muji',
      '宜家',
      'ikea',
      '寶雅',
      '屈臣氏',
      '康是美',
      '百貨',
      '新光三越',
      '遠東',
      'sogo',
      '誠品',
      '網購',
      '購物',
    ],
  },
  {
    category: '居住',
    keywords: [
      '房租',
      '租金',
      '房貸',
      '管理費',
      '台電',
      '電費',
      '水費',
      '自來水',
      '瓦斯',
      '天然氣',
      '中華電信',
      '台灣大哥大',
      '遠傳',
      '網路費',
      '寬頻',
      '電信',
      '居家',
      '水電',
    ],
  },
  {
    category: '娛樂',
    keywords: [
      'netflix',
      'spotify',
      'youtube',
      'disney',
      '電影',
      '威秀',
      '秀泰',
      '國賓',
      'steam',
      'playstation',
      'nintendo',
      'switch',
      '遊戲',
      'ktv',
      '錢櫃',
      '好樂迪',
      '旅遊',
      '飯店',
      'agoda',
      'booking',
      'airbnb',
      'klook',
      'kkday',
    ],
  },
  {
    category: '投資手續費',
    keywords: [
      '手續費',
      '跨行',
      '匯費',
      '證券',
      '券商',
      '交易稅',
      '保管費',
      '帳管費',
      '利息',
      '違約金',
    ],
  },
  {
    category: '軟體訂閱',
    keywords: [
      'apple.com',
      'icloud',
      'app store',
      'google',
      'chatgpt',
      'openai',
      'claude',
      'anthropic',
      'adobe',
      'notion',
      'figma',
      'github',
      'vercel',
      'microsoft',
      '365',
      '訂閱',
    ],
  },
  {
    category: '醫療健康',
    keywords: [
      '醫院',
      '診所',
      '藥局',
      '大樹藥局',
      '丁丁藥局',
      '掛號',
      '牙醫',
      '眼科',
      '健檢',
      '健身',
      'world gym',
      '健身工廠',
    ],
  },
];

/**
 * Automatically guesses expense category based on Taiwanese credit card / bank statement text.
 */
export function guessExpenseCategory(description: string): string {
  const normalized = (description || '').toLowerCase();
  if (!normalized) return '其他';

  for (const rule of EXPENSE_KEYWORD_RULES) {
    for (const kw of rule.keywords) {
      if (normalized.includes(kw.toLowerCase())) {
        return rule.category;
      }
    }
  }
  return '其他';
}

/**
 * Guesses best default header mapping for uploaded CSV / Excel statements.
 */
export function guessColumnMapping(headers: string[]): ColumnMapping {
  const findFirst = (patterns: RegExp[]): string => {
    for (const pat of patterns) {
      const hit = headers.find((h) => pat.test(h.trim()));
      if (hit) return hit;
    }
    return '';
  };

  return {
    dateCol: findFirst([
      /^(交易日期|消費日期|入帳日期|日期|date|transaction\s*date)$/i,
      /(交易日|消費日|帳務日|日期|date)/i,
    ]),
    noteCol: findFirst([
      /^(摘要|消費明細|交易說明|項目|明細|備註|商家|description|memo|merchant|note)$/i,
      /(摘要|明細|說明|商家|項目|備註|desc|memo|title)/i,
    ]),
    expenseCol: findFirst([
      /^(支出金額|消費金額|支出|借方金額|借方|扣款金額|出帳|debit|expense|withdrawal)$/i,
      /(支出|消費|扣款|借方|金額|amount|debit)/i,
    ]),
    incomeCol: findFirst([
      /^(收入金額|存入金額|收入|退款|貸方金額|貸方|入帳|credit|income|deposit)$/i,
      /(收入|存入|退款|回饋|貸方|入帳|credit|deposit)/i,
    ]),
  };
}

/**
 * Builds structured transaction preview rows from parsed spreadsheet objects,
 * enforcing the `minDate` ('2025-06-01') cutoff and auto-guessing categories.
 */
export function buildImportPreviewRows(
  rawRows: Array<Record<string, unknown>>,
  mapping: ColumnMapping,
  minDate = MIN_IMPORT_DATE
): BuildPreviewResult {
  const rows: ParsedPreviewRow[] = [];
  let skippedBeforeMinDate = 0;
  let skippedInvalid = 0;

  rawRows.forEach((raw, idx) => {
    const date = mapping.dateCol ? parseSpreadsheetDate(raw[mapping.dateCol]) : null;
    if (!date) {
      skippedInvalid += 1;
      return;
    }

    if (date < minDate) {
      skippedBeforeMinDate += 1;
      return;
    }

    const rawNote = mapping.noteCol ? String(raw[mapping.noteCol] ?? '').trim() : '';
    const expenseVal = mapping.expenseCol ? parseAmountValue(raw[mapping.expenseCol]) : 0;
    const incomeVal = mapping.incomeCol ? parseAmountValue(raw[mapping.incomeCol]) : 0;

    let type: Extract<TransactionType, 'expense' | 'income'> | null = null;
    let amount = 0;

    if (mapping.expenseCol && mapping.incomeCol) {
      if (expenseVal > 0) {
        type = 'expense';
        amount = expenseVal;
      } else if (incomeVal > 0) {
        type = 'income';
        amount = incomeVal;
      } else if (expenseVal < 0) {
        type = 'income';
        amount = Math.abs(expenseVal);
      }
    } else if (mapping.expenseCol) {
      if (expenseVal > 0) {
        type = 'expense';
        amount = expenseVal;
      } else if (expenseVal < 0) {
        type = 'income';
        amount = Math.abs(expenseVal);
      }
    } else if (mapping.incomeCol) {
      if (incomeVal > 0) {
        type = 'income';
        amount = incomeVal;
      } else if (incomeVal < 0) {
        type = 'expense';
        amount = Math.abs(incomeVal);
      }
    }

    if (!type || amount <= 0) {
      skippedInvalid += 1;
      return;
    }

    const category =
      type === 'expense'
        ? guessExpenseCategory(rawNote)
        : rawNote.includes('退') || rawNote.includes('回饋')
        ? '退款回饋'
        : '其他收入';

    rows.push({
      rowId: `import-row-${idx}`,
      selected: true,
      date,
      type,
      amount: Math.round(amount),
      category,
      note: rawNote || (type === 'expense' ? '帳單匯入支出' : '帳單匯入入帳'),
    });
  });

  return { rows, skippedBeforeMinDate, skippedInvalid };
}
