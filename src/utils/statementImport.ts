import type { Transaction, TransactionType } from '../types/lifeos';
import {
  buildCategoryMemory,
  isSameMerchantKey,
  merchantKey,
  suggestCategory,
  type CategoryConfidence,
  type CategoryEvidence,
  type CategoryMemoryIndex,
  type CategorySuggestionSource,
} from './categoryMemory';

export type SingleAmountPolarity = 'expense' | 'income';

export type SkipReason =
  | 'invalid_date'
  | 'before_min_date'
  | 'zero_or_empty'
  | 'subtotal';

export const SKIP_REASON_LABELS: Record<SkipReason, string> = {
  invalid_date: '日期無法辨識',
  before_min_date: '早於截止日',
  zero_or_empty: '金額為 0 或空白',
  subtotal: '小計或合計列',
};

export interface ColumnMapping {
  dateCol: string;
  noteCol: string;
  expenseCol: string;
  incomeCol: string;
}

export interface ParsedPreviewRow {
  rowId: string;
  sourceRowNumber: number;
  sourceRowLabel?: string;
  selected: boolean;
  possibleDuplicate: boolean;
  date: string;
  type: Extract<TransactionType, 'expense' | 'income'>;
  amount: number;
  category: string;
  note: string;
  categorySource?: CategorySuggestionSource;
  categoryConfidence?: CategoryConfidence;
  categoryEvidence?: CategoryEvidence;
  merchantKey?: string;
  manuallyEditedCategory?: boolean;
}

export interface SkippedRowDetail {
  rowNumber: number;
  rowLabel: string;
  reason: SkipReason;
  rawRow: Record<string, unknown>;
  expenseAmount: number;
  incomeAmount: number;
}

export interface ReconciliationSummary {
  totalSourceRows: number;
  importableCount: number;
  skippedCount: number;
  duplicateCount: number;
  rawExpenseTotal: number;
  rawIncomeTotal: number;
  selectedExpenseTotal: number;
  selectedIncomeTotal: number;
  skippedByReason: Record<SkipReason, SkippedRowDetail[]>;
  skippedExpenseByReason: Record<SkipReason, number>;
  skippedIncomeByReason: Record<SkipReason, number>;
}

export interface BuildPreviewResult {
  rows: ParsedPreviewRow[];
  skippedBeforeMinDate: number;
  skippedInvalid: number;
  skippedDetails: SkippedRowDetail[];
  summary: ReconciliationSummary;
}

export interface StatementTableSource {
  id: string;
  name: string;
  matrix: unknown[][];
  detectedHeaderRowIndex: number;
}

export interface ImportPreviewOptions {
  expenseCategories?: string[];
  incomeCategories?: string[];
  defaultYear?: number;
  singleAmountPositiveAs?: SingleAmountPolarity;
  rowLabels?: string[];
  existingTransactions?: Array<
    Pick<Transaction, 'date' | 'type' | 'amount' | 'note'>
  >;
  historyTransactions?: Array<
    Pick<Transaction, 'type' | 'note' | 'category' | 'amount' | 'date' | 'createdAt'>
  >;
  useHistoryCategory?: boolean;
  expenseMemory?: CategoryMemoryIndex;
  incomeMemory?: CategoryMemoryIndex;
}

export function roundCurrency2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  return (Math.round(Math.abs(value) * 100 + 1e-9) / 100) * sign;
}

export function formatDecimalCurrency(value: number, showSign = false): string {
  const rounded = roundCurrency2(value);
  const absFormatted = Math.abs(rounded).toLocaleString('zh-TW', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  if (rounded < 0) return `-$${absFormatted}`;
  if (showSign && rounded > 0) return `+$${absFormatted}`;
  return `$${absFormatted}`;
}

/**
 * Parses common bank/credit-card statement dates into YYYY-MM-DD:
 * - ISO / slash / dot: 2025-06-15, 2025/6/5, 2025.06.15, with optional weekday or time
 * - Chinese: 2025年6月5日, 114年6月15日, 2025年6月5日 (四) 14:20
 * - Compact: 20250615
 * - Two-digit Western year: 25/06/15, 25-6-5 (00..99 => 2000 + year)
 * - Taiwan ROC year: 114/06/15 or 114-06-15 (100..199 => year + 1911)
 * - Yearless month/day: 6/15, 06-15, 6月15日 (uses defaultYear)
 * - Excel serial number (e.g. 45809 => 2025-06-01)
 */
export function parseSpreadsheetDate(
  raw: unknown,
  defaultYear: number = new Date().getFullYear()
): string | null {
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
      return parseSpreadsheetDate(serial, defaultYear);
    }
  }

  // YYYYMMDD (optionally followed by time / weekday)
  const compact = text.match(/^(\d{4})(\d{2})(\d{2})(?=$|[\sT(（,])/);
  if (compact) {
    return validateCalendarDate(
      Number(compact[1]),
      Number(compact[2]),
      Number(compact[3])
    );
  }

  // 3-part date: YYYY/MM/DD, YYYY年M月D日, 114/06/15, 25/06/15
  const fullSep = text.match(
    /^(\d{2,4})\s*[\/\-年.]\s*(\d{1,2})\s*[\/\-月.]\s*(\d{1,2})\s*(?:日)?(?=$|[\sT(（,星期週])/
  );
  if (fullSep) {
    const yearStr = fullSep[1];
    let year = Number(yearStr);
    const month = Number(fullSep[2]);
    const day = Number(fullSep[3]);
    if (yearStr.length <= 2) {
      year += 2000; // 兩位數西元年（如 25/06/15 => 2025）
    } else if (year >= 100 && year < 200) {
      year += 1911; // 三位數民國年（如 114/06/15 => 2025）
    }
    return validateCalendarDate(year, month, day);
  }

  // 2-part yearless date: 6/15, 06-15, 6月15日, 06.15 (with optional weekday or time)
  const safeDefaultYear =
    Number.isFinite(defaultYear) && defaultYear >= 1990 && defaultYear <= 2100
      ? Math.round(defaultYear)
      : new Date().getFullYear();

  const monthDaySep = text.match(
    /^(\d{1,2})\s*[\/\-月.]\s*(\d{1,2})\s*(?:日)?(?=$|[\sT(（,星期週])/
  );
  if (monthDaySep) {
    const month = Number(monthDaySep[1]);
    const day = Number(monthDaySep[2]);
    return validateCalendarDate(safeDefaultYear, month, day);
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
 * Parses numeric amount strings such as "NT$ 1,250.50", "-320.25", "(450)", "1,200.00".
 */
export function parseAmountValue(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? roundCurrency2(raw) : 0;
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
  return roundCurrency2(negative ? -Math.abs(val) : val);
}

/**
 * Strips Markdown formatting (**bold**, `code`, [link](url)) and unescapes \|.
 */
export function cleanMarkdownCell(raw: string): string {
  let text = raw;
  // Iteratively unwrap markdown links/images [text](url) => text
  let prev = '';
  while (prev !== text) {
    prev = text;
    text = text.replace(
      /!?\[([^\]]*)\]\((?:[^()\n]+|\([^()\n]*\))*\)/g,
      '$1'
    );
  }
  // Unwrap inline code `...`
  text = text.replace(/`([^`]*)`/g, '$1');
  // Unwrap bold **...** and __...__
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  // Restore escaped pipes
  text = text.replace(/\\\|/g, '|');
  return text.trim();
}

const ESCAPED_PIPE_SENTINEL = '\u0000PIPE\u0000';

function splitMarkdownRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const masked = trimmed.replace(/\\\|/g, ESCAPED_PIPE_SENTINEL);
  if (!masked.includes('|')) return null;

  const parts = masked.split('|');
  if (masked.startsWith('|')) parts.shift();
  if (masked.endsWith('|')) parts.pop();

  if (parts.length < 2) return null;
  return parts.map((cell) =>
    cell.replace(new RegExp(ESCAPED_PIPE_SENTINEL, 'g'), '\\|')
  );
}

function isMarkdownSeparatorRow(cells: string[]): boolean {
  if (cells.length < 2) return false;
  return cells.every((cell) => /^:?-{1,}:?$/.test(cell.trim()));
}

/**
 * Extracts all Markdown tables (header + |---|---| separator + body rows) from text.
 * Ignores text outside tables.
 */
export function parseMarkdownTables(markdownText: string): StatementTableSource[] {
  const lines = (markdownText || '').split(/\r?\n/);
  const tables: StatementTableSource[] = [];

  let i = 0;
  while (i < lines.length - 1) {
    const headerCells = splitMarkdownRow(lines[i]);
    const sepCells = splitMarkdownRow(lines[i + 1]);

    if (
      headerCells &&
      sepCells &&
      headerCells.length === sepCells.length &&
      isMarkdownSeparatorRow(sepCells)
    ) {
      const colCount = headerCells.length;
      const matrix: unknown[][] = [headerCells.map(cleanMarkdownCell)];
      let j = i + 2;

      while (j < lines.length) {
        const bodyCells = splitMarkdownRow(lines[j]);
        if (!bodyCells) break;
        const normalizedRow = Array.from({ length: colCount }, (_, idx) =>
          cleanMarkdownCell(bodyCells[idx] ?? '')
        );
        if (normalizedRow.some((c) => c !== '')) {
          matrix.push(normalizedRow);
        }
        j += 1;
      }

      const tableIndex = tables.length + 1;
      tables.push({
        id: `md-table-${tableIndex}`,
        name: `表格 ${tableIndex}`,
        matrix,
        detectedHeaderRowIndex: 0,
      });
      i = j;
      continue;
    }

    i += 1;
  }

  return tables;
}

const HEADER_KEYWORD_RE =
  /^(?:交易日期|消費日期|入帳日期|日期|date|transaction\s*date|摘要|明細|消費明細|交易說明|說明|備註|商家|支出|收入|支出金額|收入金額|消費金額|存入金額|金額|餘額|類別|分類|項目|扣款|存入|退款|借方|貸方|debit|credit|amount|note|description|memo|merchant|balance|category)$/i;

function isPureAmountLikeCell(cell: unknown): boolean {
  if (typeof cell === 'number') {
    return Number.isFinite(cell);
  }
  if (typeof cell !== 'string') return false;
  const trimmed = cell.trim();
  if (!trimmed) return false;
  return /^[+-]?\s*(?:NT\$|NTD|TWD|\$)?\s*\(?[\d,]+(?:\.\d+)?\)?\s*元?$/i.test(
    trimmed
  );
}

export function detectHeaderRowIndex(matrix: unknown[][]): number {
  const idx = matrix.findIndex(
    (row) =>
      Array.isArray(row) &&
      row.filter((cell) => String(cell ?? '').trim() !== '').length >= 2
  );
  if (idx < 0) return -1;

  const firstRow = matrix[idx] ?? [];
  const nonEmptyCells = firstRow.filter(
    (cell) => String(cell ?? '').trim() !== ''
  );

  // If any cell matches standard header keywords, it is definitely a header row
  if (
    nonEmptyCells.some((cell) => HEADER_KEYWORD_RE.test(String(cell).trim()))
  ) {
    return idx;
  }

  // If first multi-cell row already contains a valid date or pure currency/number,
  // treat the file as headerless (-1) so row 1 is preserved as data.
  const looksLikeData = nonEmptyCells.some(
    (cell) =>
      parseSpreadsheetDate(cell) !== null || isPureAmountLikeCell(cell)
  );
  return looksLikeData ? -1 : idx;
}

export function extractHeadersFromRow(rawHeaderRow: unknown[]): string[] {
  const cols: string[] = [];
  const seen = new Map<string, number>();

  rawHeaderRow.forEach((cell, idx) => {
    const base = String(cell ?? '').trim() || `欄位_${idx + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    cols.push(count === 0 ? base : `${base}_${count + 1}`);
  });
  return cols;
}

function getSyntheticHeaders(matrix: unknown[][]): string[] {
  let maxCols = 0;
  for (const row of matrix) {
    if (!Array.isArray(row)) continue;
    const hasAnyValue = row.some((c) => String(c ?? '').trim() !== '');
    if (hasAnyValue && row.length > maxCols) {
      maxCols = row.length;
    }
  }
  return Array.from({ length: maxCols }, (_, i) => `欄位 ${i + 1}`);
}

export function matrixToTableData(
  matrix: unknown[][],
  headerRowIndex: number
): {
  cols: string[];
  objects: Array<Record<string, unknown>>;
  rowNumbers: number[];
} {
  if (matrix.length === 0) {
    return { cols: [], objects: [], rowNumbers: [] };
  }

  const isHeaderless = headerRowIndex < 0;
  const cols = isHeaderless
    ? getSyntheticHeaders(matrix)
    : extractHeadersFromRow(
        matrix[Math.min(matrix.length - 1, headerRowIndex)] ?? []
      );

  const startRow = isHeaderless
    ? 0
    : Math.min(matrix.length - 1, headerRowIndex) + 1;

  const objects: Array<Record<string, unknown>> = [];
  const rowNumbers: number[] = [];

  for (let r = startRow; r < matrix.length; r += 1) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    const hasAnyValue = row.some((c) => String(c ?? '').trim() !== '');
    if (!hasAnyValue) continue;
    const obj: Record<string, unknown> = {};
    cols.forEach((col, cIdx) => {
      obj[col] = row[cIdx] ?? '';
    });
    objects.push(obj);
    rowNumbers.push(r + 1);
  }

  return { cols, objects, rowNumbers };
}

function getTableColumnHeaders(tbl: StatementTableSource): string[] {
  if (tbl.detectedHeaderRowIndex < 0) {
    return getSyntheticHeaders(tbl.matrix);
  }
  return extractHeadersFromRow(
    tbl.matrix[tbl.detectedHeaderRowIndex] ?? []
  );
}

export function canMergeStatementTables(
  tables: StatementTableSource[]
): boolean {
  if (tables.length <= 1) return false;
  const firstCols = getTableColumnHeaders(tables[0]);
  if (firstCols.length < 2) return false;
  const signature = firstCols.join('\u0000');

  return tables.every((t) => {
    const cols = getTableColumnHeaders(t);
    return cols.length >= 2 && cols.join('\u0000') === signature;
  });
}

export function mergeStatementTables(tables: StatementTableSource[]): {
  cols: string[];
  objects: Array<Record<string, unknown>>;
  rowLabels: string[];
  previewMatrix: unknown[][];
} {
  const first = tables[0];
  const cols = getTableColumnHeaders(first);
  const objects: Array<Record<string, unknown>> = [];
  const rowLabels: string[] = [];
  const previewMatrix: unknown[][] =
    first.detectedHeaderRowIndex >= 0 && first.matrix[first.detectedHeaderRowIndex]
      ? [first.matrix[first.detectedHeaderRowIndex]]
      : [];

  for (const tbl of tables) {
    const { objects: tblObjs, rowNumbers } = matrixToTableData(
      tbl.matrix,
      tbl.detectedHeaderRowIndex
    );
    tblObjs.forEach((obj, idx) => {
      objects.push(obj);
      rowLabels.push(`${tbl.name} 第 ${rowNumbers[idx]} 列`);
    });
    const startR =
      tbl.detectedHeaderRowIndex < 0 ? 0 : tbl.detectedHeaderRowIndex + 1;
    for (
      let r = startR;
      r < tbl.matrix.length && previewMatrix.length < 5;
      r += 1
    ) {
      const row = tbl.matrix[r];
      if (Array.isArray(row) && row.some((c) => String(c ?? '').trim() !== '')) {
        previewMatrix.push(row);
      }
    }
  }

  return { cols, objects, rowLabels, previewMatrix };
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
 * Falls back to '其他' when the guessed category is not in `allowedCategories` (if provided).
 */
export function guessExpenseCategory(
  description: string,
  allowedCategories?: string[]
): string {
  const normalized = (description || '').toLowerCase();
  if (!normalized) return '其他';

  const allowedSet = allowedCategories ? new Set(allowedCategories) : null;

  for (const rule of EXPENSE_KEYWORD_RULES) {
    for (const kw of rule.keywords) {
      if (normalized.includes(kw.toLowerCase())) {
        if (allowedSet && !allowedSet.has(rule.category)) {
          return '其他';
        }
        return rule.category;
      }
    }
  }
  return '其他';
}

export function guessIncomeCategory(
  description: string,
  allowedCategories?: string[]
): string {
  const text = (description || '').trim();
  const guessed =
    text.includes('退') || text.includes('回饋') ? '退款回饋' : '其他收入';
  if (allowedCategories && !allowedCategories.includes(guessed)) {
    return allowedCategories.includes('其他收入') ? '其他收入' : '其他';
  }
  return guessed;
}

export function needsCategoryReview(
  row: Pick<ParsedPreviewRow, 'categorySource' | 'categoryConfidence'>
): boolean {
  return (
    row.categorySource === 'history-similar' ||
    row.categorySource === 'fallback' ||
    row.categoryConfidence === 'low'
  );
}

export function classifyImportRow(
  type: Extract<TransactionType, 'expense' | 'income'>,
  note: string,
  amount: number,
  options: {
    expenseCategories?: string[];
    incomeCategories?: string[];
    expenseMemory?: CategoryMemoryIndex;
    incomeMemory?: CategoryMemoryIndex;
    useHistoryCategory?: boolean;
  }
): {
  category: string;
  categorySource: CategorySuggestionSource;
  categoryConfidence: CategoryConfidence;
  categoryEvidence: CategoryEvidence;
  merchantKey: string;
} {
  const mKey = merchantKey(note);
  const useHistory = options.useHistoryCategory !== false;
  const keywordFn =
    type === 'expense'
      ? (n: string) => guessExpenseCategory(n, options.expenseCategories)
      : (n: string) => guessIncomeCategory(n, options.incomeCategories);

  const memory = useHistory
    ? type === 'expense'
      ? options.expenseMemory
      : options.incomeMemory
    : undefined;

  if (memory) {
    const suggestion = suggestCategory(note, amount, memory, keywordFn);
    return {
      category: suggestion.category,
      categorySource: suggestion.source,
      categoryConfidence: suggestion.confidence,
      categoryEvidence: suggestion.evidence,
      merchantKey: mKey,
    };
  }

  const kwCategory = keywordFn(note);
  const isFallback = kwCategory === '其他' || kwCategory === '其他收入';
  return {
    category: kwCategory,
    categorySource: isFallback ? 'fallback' : 'keyword',
    categoryConfidence: isFallback ? 'low' : 'medium',
    categoryEvidence: {},
    merchantKey: mKey,
  };
}

export function recalculatePreviewRowsCategories(
  rows: ParsedPreviewRow[],
  options: {
    expenseCategories?: string[];
    incomeCategories?: string[];
    expenseMemory?: CategoryMemoryIndex;
    incomeMemory?: CategoryMemoryIndex;
    useHistoryCategory?: boolean;
  }
): ParsedPreviewRow[] {
  return rows.map((row) => {
    if (row.manuallyEditedCategory) {
      return row;
    }
    const result = classifyImportRow(row.type, row.note, row.amount, options);
    return {
      ...row,
      category: result.category,
      categorySource: result.categorySource,
      categoryConfidence: result.categoryConfidence,
      categoryEvidence: result.categoryEvidence,
      merchantKey: result.merchantKey,
    };
  });
}

export function findSameMerchantUneditedRowIds(
  rows: ParsedPreviewRow[],
  editedRowId: string,
  type: Extract<TransactionType, 'expense' | 'income'>,
  targetMerchantKey: string,
  targetCategory: string
): string[] {
  if (!targetMerchantKey) return [];
  const ids: string[] = [];
  for (const row of rows) {
    if (row.rowId === editedRowId) continue;
    if (row.type !== type) continue;
    if (row.manuallyEditedCategory) continue;
    const rowKey = row.merchantKey ?? merchantKey(row.note);
    if (!isSameMerchantKey(rowKey, targetMerchantKey)) continue;
    if (row.category === targetCategory) continue;
    ids.push(row.rowId);
  }
  return ids;
}

export function applyMerchantCategoryToPreviewRows(
  rows: ParsedPreviewRow[],
  editedRowId: string,
  type: Extract<TransactionType, 'expense' | 'income'>,
  targetMerchantKey: string,
  targetCategory: string,
  sampleNote: string
): { rows: ParsedPreviewRow[]; updatedCount: number } {
  if (!targetMerchantKey) {
    return { rows, updatedCount: 0 };
  }
  const matchingIds = new Set(
    findSameMerchantUneditedRowIds(
      rows,
      editedRowId,
      type,
      targetMerchantKey,
      targetCategory
    )
  );
  if (matchingIds.size === 0) {
    return { rows, updatedCount: 0 };
  }
  const updatedCount = matchingIds.size + 1;
  const nextRows = rows.map((row) => {
    if (!matchingIds.has(row.rowId)) return row;
    return {
      ...row,
      category: targetCategory,
      categorySource: 'history-merchant' as const,
      categoryConfidence: 'high' as const,
      categoryEvidence: {
        merchantKey: targetMerchantKey,
        sampleNote,
        matchCount: updatedCount,
      },
    };
  });
  return { rows: nextRows, updatedCount };
}

/**
 * Guesses best default header mapping for uploaded CSV / Excel / Markdown statements.
 * Falls back to sampling row values when headers are synthetic (e.g. headerless files).
 */
export function guessColumnMapping(
  headers: string[],
  sampleRows?: Array<Record<string, unknown>>
): ColumnMapping {
  const findFirst = (patterns: RegExp[]): string => {
    for (const pat of patterns) {
      const hit = headers.find((h) => pat.test(h.trim()));
      if (hit) return hit;
    }
    return '';
  };

  const result: ColumnMapping = {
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

  if (sampleRows && sampleRows.length > 0) {
    const sample = sampleRows.slice(0, 10);
    const used = new Set(
      [result.dateCol, result.noteCol, result.expenseCol, result.incomeCol].filter(
        Boolean
      )
    );

    const colRatio = (col: string, pred: (val: unknown) => boolean): number => {
      const nonEmpty = sample
        .map((r) => r[col])
        .filter((v) => String(v ?? '').trim() !== '');
      if (nonEmpty.length === 0) return 0;
      const matches = nonEmpty.filter(pred).length;
      return matches / nonEmpty.length;
    };

    if (!result.dateCol) {
      const hit = headers.find(
        (h) => !used.has(h) && colRatio(h, (v) => parseSpreadsheetDate(v) !== null) >= 0.5
      );
      if (hit) {
        result.dateCol = hit;
        used.add(hit);
      }
    }

    const amountCandidates = headers.filter(
      (h) => !used.has(h) && colRatio(h, (v) => isPureAmountLikeCell(v)) >= 0.5
    );
    if (!result.expenseCol && amountCandidates.length > 0) {
      result.expenseCol = amountCandidates[0];
      used.add(amountCandidates[0]);
      if (!result.incomeCol && amountCandidates.length > 1) {
        result.incomeCol = amountCandidates[1];
        used.add(amountCandidates[1]);
      }
    }

    if (!result.noteCol) {
      const hit = headers.find(
        (h) =>
          !used.has(h) &&
          colRatio(
            h,
            (v) =>
              parseSpreadsheetDate(v) === null && !isPureAmountLikeCell(v)
          ) >= 0.5
      );
      if (hit) {
        result.noteCol = hit;
        used.add(hit);
      }
    }
  }

  return result;
}

const SUBTOTAL_EXACT_RE =
  /^(小計|合計|總計|總金額|本期合計|本期應繳|應繳總額|應繳總金額|帳單合計|本日小計|本月合計|累計|subtotal|total|grand\s*total)$/i;
const SUBTOTAL_CONTAINS_RE =
  /(?:小計|合計|總計|應繳總額|帳單合計|subtotal|grand\s*total)/i;

function isSubtotalRow(
  raw: Record<string, unknown>,
  mapping: ColumnMapping,
  parsedDate: string | null
): boolean {
  const dateText = mapping.dateCol
    ? String(raw[mapping.dateCol] ?? '').trim()
    : '';
  const noteText = mapping.noteCol
    ? String(raw[mapping.noteCol] ?? '').trim()
    : '';

  if (SUBTOTAL_EXACT_RE.test(noteText) || SUBTOTAL_EXACT_RE.test(dateText)) {
    return true;
  }

  if (!parsedDate) {
    if (SUBTOTAL_CONTAINS_RE.test(dateText) || SUBTOTAL_CONTAINS_RE.test(noteText)) {
      return true;
    }
    for (const val of Object.values(raw)) {
      const text = String(val ?? '').trim();
      if (SUBTOTAL_EXACT_RE.test(text)) {
        return true;
      }
    }
  }

  return false;
}

function buildDuplicateKey(
  date: string,
  type: Extract<TransactionType, 'expense' | 'income'>,
  amount: number,
  note: string
): string {
  return `${date}\u0000${type}\u0000${roundCurrency2(amount).toFixed(2)}\u0000${note.trim()}`;
}

/**
 * Builds structured transaction preview rows from parsed spreadsheet/markdown objects,
 * optional cutoff `minDate`, dual-column splitting, single-column polarity, duplicate detection,
 * and full reconciliation summary.
 */
export function buildImportPreviewRows(
  rawRows: Array<Record<string, unknown>>,
  mapping: ColumnMapping,
  minDate = '',
  options?: ImportPreviewOptions
): BuildPreviewResult {
  const rows: ParsedPreviewRow[] = [];
  const skippedDetails: SkippedRowDetail[] = [];
  const skippedByReason: Record<SkipReason, SkippedRowDetail[]> = {
    invalid_date: [],
    before_min_date: [],
    zero_or_empty: [],
    subtotal: [],
  };
  const skippedExpenseByReason: Record<SkipReason, number> = {
    invalid_date: 0,
    before_min_date: 0,
    zero_or_empty: 0,
    subtotal: 0,
  };
  const skippedIncomeByReason: Record<SkipReason, number> = {
    invalid_date: 0,
    before_min_date: 0,
    zero_or_empty: 0,
    subtotal: 0,
  };

  const defaultYear = options?.defaultYear ?? new Date().getFullYear();
  const hasExpenseCol = Boolean(mapping.expenseCol);
  const hasIncomeCol = Boolean(mapping.incomeCol);
  const isSingleCol = hasExpenseCol !== hasIncomeCol;
  const singlePositiveAs: SingleAmountPolarity =
    options?.singleAmountPositiveAs ??
    (hasExpenseCol ? 'expense' : 'income');

  const existingDupKeys = new Set<string>();
  for (const tx of options?.existingTransactions ?? []) {
    if (tx.type !== 'expense' && tx.type !== 'income') continue;
    existingDupKeys.add(
      buildDuplicateKey(tx.date, tx.type, tx.amount, tx.note ?? '')
    );
  }

  const useHistory = options?.useHistoryCategory !== false;
  const expenseMemory = useHistory
    ? options?.expenseMemory ??
      (options?.historyTransactions
        ? buildCategoryMemory(options.historyTransactions, {
            type: 'expense',
            allowedCategories: options.expenseCategories ?? ['其他'],
          })
        : undefined)
    : undefined;
  const incomeMemory = useHistory
    ? options?.incomeMemory ??
      (options?.historyTransactions
        ? buildCategoryMemory(options.historyTransactions, {
            type: 'income',
            allowedCategories: options.incomeCategories ?? ['其他收入'],
          })
        : undefined)
    : undefined;

  let rawExpenseTotal = 0;
  let rawIncomeTotal = 0;

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    const rowLabel = options?.rowLabels?.[idx] ?? `第 ${rowNumber} 列`;

    const expenseVal = hasExpenseCol
      ? parseAmountValue(raw[mapping.expenseCol])
      : 0;
    const incomeVal = hasIncomeCol
      ? parseAmountValue(raw[mapping.incomeCol])
      : 0;

    // Determine the raw row's contribution to file-level expense/income totals
    let rowRawExpense = 0;
    let rowRawIncome = 0;

    if (hasExpenseCol && hasIncomeCol) {
      if (expenseVal > 0) rowRawExpense = roundCurrency2(rowRawExpense + expenseVal);
      else if (expenseVal < 0) rowRawIncome = roundCurrency2(rowRawIncome + Math.abs(expenseVal));

      if (incomeVal > 0) rowRawIncome = roundCurrency2(rowRawIncome + incomeVal);
      else if (incomeVal < 0) rowRawExpense = roundCurrency2(rowRawExpense + Math.abs(incomeVal));
    } else if (isSingleCol) {
      const singleVal = hasExpenseCol ? expenseVal : incomeVal;
      if (singleVal > 0) {
        if (singlePositiveAs === 'expense') rowRawExpense = roundCurrency2(singleVal);
        else rowRawIncome = roundCurrency2(singleVal);
      } else if (singleVal < 0) {
        if (singlePositiveAs === 'expense') rowRawIncome = roundCurrency2(Math.abs(singleVal));
        else rowRawExpense = roundCurrency2(Math.abs(singleVal));
      }
    }

    rawExpenseTotal = roundCurrency2(rawExpenseTotal + rowRawExpense);
    rawIncomeTotal = roundCurrency2(rawIncomeTotal + rowRawIncome);

    const recordSkip = (reason: SkipReason) => {
      const detail: SkippedRowDetail = {
        rowNumber,
        rowLabel,
        reason,
        rawRow: raw,
        expenseAmount: rowRawExpense,
        incomeAmount: rowRawIncome,
      };
      skippedDetails.push(detail);
      skippedByReason[reason].push(detail);
      skippedExpenseByReason[reason] = roundCurrency2(
        skippedExpenseByReason[reason] + rowRawExpense
      );
      skippedIncomeByReason[reason] = roundCurrency2(
        skippedIncomeByReason[reason] + rowRawIncome
      );
    };

    const date = mapping.dateCol
      ? parseSpreadsheetDate(raw[mapping.dateCol], defaultYear)
      : null;

    if (isSubtotalRow(raw, mapping, date)) {
      recordSkip('subtotal');
      return;
    }

    if (!date) {
      recordSkip('invalid_date');
      return;
    }

    if (minDate && date < minDate) {
      recordSkip('before_min_date');
      return;
    }

    const rawNote = mapping.noteCol
      ? String(raw[mapping.noteCol] ?? '').trim()
      : '';

    const entries: Array<{
      type: Extract<TransactionType, 'expense' | 'income'>;
      amount: number;
      suffix: string;
    }> = [];

    if (hasExpenseCol && hasIncomeCol) {
      if (expenseVal > 0) {
        entries.push({
          type: 'expense',
          amount: roundCurrency2(expenseVal),
          suffix: 'exp',
        });
      } else if (expenseVal < 0) {
        entries.push({
          type: 'income',
          amount: roundCurrency2(Math.abs(expenseVal)),
          suffix: 'exp-neg',
        });
      }

      if (incomeVal > 0) {
        entries.push({
          type: 'income',
          amount: roundCurrency2(incomeVal),
          suffix: 'inc',
        });
      } else if (incomeVal < 0) {
        entries.push({
          type: 'expense',
          amount: roundCurrency2(Math.abs(incomeVal)),
          suffix: 'inc-neg',
        });
      }
    } else if (isSingleCol) {
      const singleVal = hasExpenseCol ? expenseVal : incomeVal;
      if (singleVal > 0) {
        entries.push({
          type: singlePositiveAs,
          amount: roundCurrency2(singleVal),
          suffix: singlePositiveAs,
        });
      } else if (singleVal < 0) {
        const negType: Extract<TransactionType, 'expense' | 'income'> =
          singlePositiveAs === 'expense' ? 'income' : 'expense';
        entries.push({
          type: negType,
          amount: roundCurrency2(Math.abs(singleVal)),
          suffix: `${negType}-neg`,
        });
      }
    }

    if (entries.length === 0) {
      recordSkip('zero_or_empty');
      return;
    }

    for (const entry of entries) {
      if (entry.amount <= 0) continue;
      const classification = classifyImportRow(
        entry.type,
        rawNote,
        entry.amount,
        {
          expenseCategories: options?.expenseCategories,
          incomeCategories: options?.incomeCategories,
          expenseMemory,
          incomeMemory,
          useHistoryCategory: useHistory,
        }
      );

      const note =
        rawNote || (entry.type === 'expense' ? '帳單匯入支出' : '帳單匯入入帳');
      const possibleDuplicate = existingDupKeys.has(
        buildDuplicateKey(date, entry.type, entry.amount, note)
      );

      rows.push({
        rowId: `import-row-${idx}-${entry.suffix}`,
        sourceRowNumber: rowNumber,
        sourceRowLabel: rowLabel,
        selected: !possibleDuplicate,
        possibleDuplicate,
        date,
        type: entry.type,
        amount: entry.amount,
        category: classification.category,
        note,
        categorySource: classification.categorySource,
        categoryConfidence: classification.categoryConfidence,
        categoryEvidence: classification.categoryEvidence,
        merchantKey: classification.merchantKey,
        manuallyEditedCategory: false,
      });
    }
  });

  let selectedExpenseTotal = 0;
  let selectedIncomeTotal = 0;
  let duplicateCount = 0;
  for (const r of rows) {
    if (r.possibleDuplicate) duplicateCount += 1;
    if (r.selected) {
      if (r.type === 'expense') {
        selectedExpenseTotal = roundCurrency2(selectedExpenseTotal + r.amount);
      } else {
        selectedIncomeTotal = roundCurrency2(selectedIncomeTotal + r.amount);
      }
    }
  }

  return {
    rows,
    skippedBeforeMinDate: skippedByReason.before_min_date.length,
    skippedInvalid:
      skippedByReason.invalid_date.length +
      skippedByReason.zero_or_empty.length +
      skippedByReason.subtotal.length,
    skippedDetails,
    summary: {
      totalSourceRows: rawRows.length,
      importableCount: rows.length,
      skippedCount: skippedDetails.length,
      duplicateCount,
      rawExpenseTotal,
      rawIncomeTotal,
      selectedExpenseTotal,
      selectedIncomeTotal,
      skippedByReason,
      skippedExpenseByReason,
      skippedIncomeByReason,
    },
  };
}
