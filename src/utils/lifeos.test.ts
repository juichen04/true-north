import test from 'node:test';
import assert from 'node:assert/strict';
import {
  slotToTime,
  formatSlotRange,
  hasSlotOverlap,
  findNextAvailableSlot,
  computeDailyTimeStats,
  computeDraggedSlotRange,
} from './timeSlots';
import {
  escapeIcsText,
  foldIcsLine,
  formatTaipeiDateTime,
  generateIcsCalendar,
} from './icsGenerator';
import {
  applyTransactionsBatchToAccounts,
  applyTransactionToAccounts,
  BALANCE_ADJUSTMENT_CATEGORY,
  computeFinanceSummary,
  computeStockPortfolio,
  createBalanceAdjustmentPayload,
} from './financeMath';
import type { Account, StockTrade, TimeBlock, Transaction } from '../types/lifeos';

test('slotToTime and formatSlotRange handle 48 slots including midnight rollover', () => {
  assert.equal(slotToTime(0), '00:00');
  assert.equal(slotToTime(18), '09:00');
  assert.equal(slotToTime(21), '10:30');
  assert.equal(slotToTime(47), '23:30');
  assert.equal(slotToTime(48), '24:00');
  assert.equal(formatSlotRange(18, 21), '09:00 - 10:30');
});

test('hasSlotOverlap detects collisions only on same date and same track', () => {
  const blocks: TimeBlock[] = [
    {
      id: 'b1',
      date: '2026-11-30',
      kind: 'plan',
      title: 'Deep Work',
      category: '深度工作',
      startSlot: 18,
      endSlot: 21,
      createdAt: '2026-11-30T00:00:00Z',
    },
  ];

  // Same track & overlap
  assert.equal(hasSlotOverlap(blocks, '2026-11-30', 'plan', 20, 22), true);
  // Adjacent end/start should NOT overlap
  assert.equal(hasSlotOverlap(blocks, '2026-11-30', 'plan', 21, 23), false);
  // Different track (log vs plan) at same time should NOT overlap
  assert.equal(hasSlotOverlap(blocks, '2026-11-30', 'log', 18, 21), false);
  // Excluding self during edit should NOT overlap
  assert.equal(hasSlotOverlap(blocks, '2026-11-30', 'plan', 18, 22, 'b1'), false);
});

test('findNextAvailableSlot skips occupied range', () => {
  const blocks: TimeBlock[] = [
    {
      id: 'b1',
      date: '2026-11-30',
      kind: 'plan',
      title: 'Morning Focus',
      category: '深度工作',
      startSlot: 18,
      endSlot: 20,
      createdAt: '2026-11-30T00:00:00Z',
    },
  ];
  const next = findNextAvailableSlot(blocks, '2026-11-30', 'plan', 2, 18);
  assert.deepEqual(next, { startSlot: 20, endSlot: 22 });
});

test('computeDailyTimeStats compares planned vs logged hours', () => {
  const blocks: TimeBlock[] = [
    {
      id: 'p1',
      date: '2026-11-30',
      kind: 'plan',
      title: 'Plan 1',
      category: '深度工作',
      startSlot: 18,
      endSlot: 22, // 2h
      createdAt: '',
    },
    {
      id: 'l1',
      date: '2026-11-30',
      kind: 'log',
      title: 'Log 1',
      category: '深度工作',
      startSlot: 18,
      endSlot: 21, // 1.5h
      createdAt: '',
    },
  ];
  const stats = computeDailyTimeStats(blocks, '2026-11-30');
  assert.equal(stats.planHours, 2);
  assert.equal(stats.logHours, 1.5);
  assert.equal(stats.diffHours, -0.5);
  assert.equal(stats.executionRate, 75);
});

test('RFC 5545 ICS generator produces valid VTIMEZONE Asia/Taipei, CRLF, and handles 24:00 endSlot', () => {
  assert.equal(formatTaipeiDateTime('2026-11-30', 48), '20261201T000000');
  assert.equal(escapeIcsText('A, B; C\nD'), 'A\\, B\\; C\\nD');

  const folded = foldIcsLine('SUMMARY:這是一段非常長的繁體中文行程標題用來測試RFC5545在七十五位元組處是否安全折行不會切斷UTF8字元');
  for (const part of folded.split('\r\n')) {
    assert.ok(new TextEncoder().encode(part).length <= 75);
  }

  const blocks: TimeBlock[] = [
    {
      id: 'evt-1',
      date: '2026-11-30',
      kind: 'plan',
      title: '系統設計, 會議; 檢視',
      description: '第一行\n第二行',
      category: '深度工作',
      startSlot: 18,
      endSlot: 21,
      createdAt: '2026-11-30T00:00:00Z',
    },
  ];

  const ics = generateIcsCalendar(blocks, {
    filter: 'all',
    now: new Date('2026-11-30T01:00:00Z'),
  });

  assert.ok(ics.includes('\r\n'));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.includes('TZID:Asia/Taipei\r\n'));
  assert.ok(ics.includes('DTSTART;TZID=Asia/Taipei:20261130T090000\r\n'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Taipei:20261130T103000\r\n'));
  assert.ok(ics.includes('SUMMARY:[計畫] 系統設計\\, 會議\\; 檢視\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});

test('applyTransactionToAccounts & financeSummary handle transfers with fees and reversals accurately', () => {
  let accounts: Account[] = [
    { id: 'cash', name: '現金', type: '現金', balance: 5000, currency: 'TWD' },
    { id: 'bank', name: '銀行', type: '銀行活存', balance: 20000, currency: 'TWD' },
  ];
  const txs: Transaction[] = [
    {
      id: 't1',
      date: '2026-11-30',
      type: 'income',
      amount: 10000,
      accountId: 'bank',
      category: '薪資',
      createdAt: '',
    },
    {
      id: 't2',
      date: '2026-11-30',
      type: 'transfer',
      amount: 5000,
      fee: 15,
      accountId: 'bank',
      toAccountId: 'cash',
      category: '帳戶互轉',
      createdAt: '',
    },
    {
      id: 't3',
      date: '2026-11-30',
      type: 'expense',
      amount: 300,
      accountId: 'cash',
      category: '吃',
      createdAt: '',
    },
  ];

  for (const tx of txs) {
    accounts = applyTransactionToAccounts(accounts, tx, 1);
  }
  const cash = accounts.find((a) => a.id === 'cash')!;
  const bank = accounts.find((a) => a.id === 'bank')!;

  assert.equal(cash.balance, 5000 + 5000 - 300);
  assert.equal(bank.balance, 20000 + 10000 - 5000 - 15);

  // Reversing transfer t2 restores exact prior balances
  const afterUndo = applyTransactionToAccounts(accounts, txs[1], -1);
  assert.equal(afterUndo.find((a) => a.id === 'cash')!.balance, 5000 - 300);
  assert.equal(afterUndo.find((a) => a.id === 'bank')!.balance, 20000 + 10000);

  // Batch reversing t2 + t3 restores cash and bank accurately
  const afterBatchDelete = applyTransactionsBatchToAccounts(
    accounts,
    [txs[1], txs[2]],
    -1
  );
  assert.equal(afterBatchDelete.find((a) => a.id === 'cash')!.balance, 5000);
  assert.equal(
    afterBatchDelete.find((a) => a.id === 'bank')!.balance,
    20000 + 10000
  );

  const summary = computeFinanceSummary(accounts, txs, '2026-11');
  assert.equal(summary.netWorth, 34685);
  assert.equal(summary.monthlyIncome, 10000);
  assert.equal(summary.monthlyExpense, 315);
  assert.equal(summary.monthlyNet, 9685);
});

test('computeStockPortfolio calculates moving weighted average cost, realized and unrealized P&L', () => {
  const trades: StockTrade[] = [
    {
      id: 's1',
      symbol: '2330',
      name: '台積電',
      date: '2026-11-01',
      side: 'buy',
      shares: 100,
      price: 1000,
      fee: 142,
      tax: 0,
      createdAt: '2026-11-01T01:00:00Z',
    },
    {
      id: 's2',
      symbol: '2330',
      name: '台積電',
      date: '2026-11-10',
      side: 'buy',
      shares: 100,
      price: 1100,
      fee: 156,
      tax: 0,
      createdAt: '2026-11-10T01:00:00Z',
    },
    {
      id: 's3',
      symbol: '2330',
      name: '台積電',
      date: '2026-11-20',
      side: 'sell',
      shares: 100,
      price: 1200,
      fee: 171,
      tax: 360,
      createdAt: '2026-11-20T01:00:00Z',
    },
  ];

  const portfolio = computeStockPortfolio(trades, { '2330': 1250 });
  assert.equal(portfolio.holdings.length, 1);
  const tsmc = portfolio.holdings[0];
  assert.equal(tsmc.shares, 100);
  // Total buy cost = 100142 + 110156 = 210298 => avgCost = 1051.49
  assert.equal(Math.round(tsmc.avgCost * 100) / 100, 1051.49);
  assert.equal(Math.round(tsmc.totalInvested), 105149);
  assert.equal(tsmc.marketValue, 125000);
  assert.equal(Math.round(tsmc.unrealizedPnL), 19851);
  // Realized = (120000 - 171 - 360) - 105149 = 14320
  assert.equal(Math.round(tsmc.realizedPnL), 14320);
});

import { buildCsvBackup, buildJsonBackup } from './exportBackup';
import type { LifeOSData } from '../types/lifeos';

test('buildCsvBackup and buildJsonBackup serialize all LifeOS modules safely', () => {
  const sample: LifeOSData = {
    theme: 'light',
    inboxTasks: [],
    timeBlocks: [
      {
        id: 'tb-1',
        date: '2026-11-30',
        kind: 'plan',
        title: '系統設計, 階段一',
        category: '深度工作',
        startSlot: 18,
        endSlot: 20,
        createdAt: '2026-11-30T00:00:00Z',
      },
    ],
    accounts: [
      {
        id: 'acc-1',
        name: '國泰活存',
        type: '銀行活存',
        balance: 10000,
        currency: 'TWD',
      },
    ],
    transactions: [
      {
        id: 'tx-1',
        date: '2026-11-30',
        type: 'expense',
        amount: 120,
        accountId: 'acc-1',
        category: '吃',
        note: '午餐',
        createdAt: '2026-11-30T04:00:00Z',
      },
    ],
    stockTrades: [],
    stockPrices: { '2330': 1065 },
    reflections: {
      '2026-11-30': {
        date: '2026-11-30',
        mood: '極佳',
        focusScore: 5,
        highlights: '完成核心模組',
        timeReview: '節奏穩定',
        tomorrowMit: '測試部署',
        updatedAt: '2026-11-30T12:00:00Z',
      },
    },
  };

  const csv = buildCsvBackup(sample);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"系統設計, 階段一"'));
  assert.ok(csv.includes('國泰活存'));
  assert.ok(csv.includes('完成核心模組'));

  const json = JSON.parse(buildJsonBackup(sample, '2026-11-30T00:00:00Z'));
  assert.equal(json.data.accounts.length, 1);
  assert.equal(json.data.schedules.length, 1);
  assert.equal(json.data.reflections.length, 1);
});

import calendarHandler, {
  buildIcsFromSchedules,
  formatTaipeiDateTime as formatApiTaipeiDateTime,
} from '../../api/calendar.js';

test('api/calendar.js buildIcsFromSchedules supports start_slot/end_slot and start_time/end_time fallback', () => {
  assert.equal(formatApiTaipeiDateTime('2026-11-30', null, '09:30'), '20261130T093000');
  assert.equal(formatApiTaipeiDateTime('2026-11-30', null, '24:00'), '20261201T000000');

  const ics = buildIcsFromSchedules(
    [
      {
        id: 'row-slot',
        date: '2026-11-30',
        status: 'plan',
        title: '架構設計',
        description: '核心任務',
        category: '深度工作',
        start_slot: 18,
        end_slot: 20,
      },
      {
        id: 'row-time',
        date: '2026-11-30T00:00:00.000Z',
        status: 'log',
        title: '夜間回顧',
        category: '省思',
        start_time: '23:00',
        end_time: '24:00',
      },
    ],
    { filter: 'all', now: new Date('2026-11-30T00:00:00Z') }
  );

  assert.ok(ics.includes('X-WR-CALNAME:LifeOS 時間箱行程\r\n'));
  assert.ok(ics.includes('DTSTART;TZID=Asia/Taipei:20261130T090000\r\n'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Taipei:20261130T100000\r\n'));
  assert.ok(ics.includes('DTSTART;TZID=Asia/Taipei:20261130T230000\r\n'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Taipei:20261201T000000\r\n'));
});

test('api/calendar.js handler enforces GET, returns text/calendar charset=utf-8, and handles token auth', async () => {
  const createMockRes = () => {
    const headers: Record<string, string> = {};
    let statusCode = 200;
    let body: unknown = '';
    return {
      headers,
      get statusCode() {
        return statusCode;
      },
      get body() {
        return body;
      },
      setHeader(key: string, value: string) {
        headers[key.toLowerCase()] = value;
      },
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        body = payload;
        return this;
      },
      send(payload: unknown) {
        body = payload;
        return this;
      },
    };
  };

  // Non-GET -> 405
  const postRes = createMockRes();
  await calendarHandler({ method: 'POST', query: {} }, postRes);
  assert.equal(postRes.statusCode, 405);
  assert.equal(postRes.headers['allow'], 'GET');

  // Optional token guard
  const prevToken = process.env.CALENDAR_FEED_TOKEN;
  process.env.CALENDAR_FEED_TOKEN = 'secret-feed-123';
  try {
    const unauthorizedRes = createMockRes();
    await calendarHandler({ method: 'GET', query: { token: 'wrong' } }, unauthorizedRes);
    assert.equal(unauthorizedRes.statusCode, 401);

    const authorizedRes = createMockRes();
    await calendarHandler(
      { method: 'GET', query: { filter: 'plan', token: 'secret-feed-123' } },
      authorizedRes
    );
    assert.equal(authorizedRes.statusCode, 200);
    assert.equal(
      authorizedRes.headers['content-type'],
      'text/calendar; charset=utf-8'
    );
    const text = String(authorizedRes.body);
    assert.ok(text.includes('BEGIN:VCALENDAR\r\n'));
    assert.ok(text.includes('X-WR-CALNAME:LifeOS 計畫時間箱\r\n'));
    assert.ok(text.includes('[計畫]'));
    assert.ok(!text.includes('[紀錄]'));
  } finally {
    if (prevToken === undefined) {
      delete process.env.CALENDAR_FEED_TOKEN;
    } else {
      process.env.CALENDAR_FEED_TOKEN = prevToken;
    }
  }
});

import {
  buildAvailableMonths,
  clampFinanceMonth,
  computeExpenseBreakdown,
  formatMonthLabel,
} from './financeMath';
import {
  buildImportPreviewRows,
  guessColumnMapping,
  guessExpenseCategory,
  parseAmountValue,
  parseSpreadsheetDate,
} from './statementImport';

test('createBalanceAdjustmentPayload computes +125, -125, and null for unchanged balance', () => {
  const inc = createBalanceAdjustmentPayload('acc-1', 1000, 1125, '2026-11-30');
  assert.deepEqual(inc, {
    date: '2026-11-30',
    type: 'income',
    amount: 125,
    fee: 0,
    accountId: 'acc-1',
    category: BALANCE_ADJUSTMENT_CATEGORY,
    note: '修改金額 +125',
  });

  const dec = createBalanceAdjustmentPayload('acc-1', 1000, 875, '2026-11-30');
  assert.deepEqual(dec, {
    date: '2026-11-30',
    type: 'expense',
    amount: 125,
    fee: 0,
    accountId: 'acc-1',
    category: BALANCE_ADJUSTMENT_CATEGORY,
    note: '修改金額 -125',
  });

  const none = createBalanceAdjustmentPayload('acc-1', -4200, -4200, '2026-11-30');
  assert.equal(none, null);
});

test('computeExpenseBreakdown and computeFinanceSummary include 餘額校正 adjustments in totals', () => {
  const accounts: Account[] = [
    { id: 'a1', name: '活存', type: '銀行活存', balance: 50000, currency: 'TWD' },
  ];
  const txs: Transaction[] = [
    {
      id: 'e1',
      date: '2025-08-05',
      type: 'expense',
      amount: 600,
      accountId: 'a1',
      category: '吃',
      createdAt: '',
    },
    {
      id: 'e2',
      date: '2025-08-06',
      type: 'expense',
      amount: 400,
      accountId: 'a1',
      category: '交通',
      createdAt: '',
    },
    {
      id: 'adj-exp',
      date: '2025-08-07',
      type: 'expense',
      amount: 125,
      accountId: 'a1',
      category: BALANCE_ADJUSTMENT_CATEGORY,
      note: '修改金額 -125',
      createdAt: '',
    },
    {
      id: 'adj-inc',
      date: '2025-08-08',
      type: 'income',
      amount: 250,
      accountId: 'a1',
      category: BALANCE_ADJUSTMENT_CATEGORY,
      note: '修改金額 +250',
      createdAt: '',
    },
    {
      id: 'i1',
      date: '2025-08-10',
      type: 'income',
      amount: 50000,
      accountId: 'a1',
      category: '薪資收入',
      createdAt: '',
    },
    {
      id: 't1',
      date: '2025-08-12',
      type: 'transfer',
      amount: 10000,
      fee: 15,
      accountId: 'a1',
      toAccountId: 'a2',
      category: '帳戶互轉',
      createdAt: '',
    },
    {
      id: 'other-month',
      date: '2025-09-01',
      type: 'expense',
      amount: 9999,
      accountId: 'a1',
      category: '購物',
      createdAt: '',
    },
  ];

  const breakdown = computeExpenseBreakdown(txs, '2025-08');
  assert.equal(breakdown.totalExpense, 1125);
  assert.equal(breakdown.slices.length, 3);
  assert.equal(breakdown.slices[0].category, '吃');
  assert.equal(breakdown.slices[1].category, '交通');
  assert.equal(breakdown.slices[2].category, BALANCE_ADJUSTMENT_CATEGORY);

  const summary = computeFinanceSummary(accounts, txs, '2025-08');
  assert.equal(summary.monthlyIncome, 50250);
  assert.equal(summary.monthlyExpense, 1140);
  assert.equal(summary.monthlyNet, 49110);
});

test('historical month range helpers clamp to 2025-06 minimum', () => {
  const months = buildAvailableMonths('2025-08');
  assert.deepEqual(months, ['2025-08', '2025-07', '2025-06']);
  assert.equal(clampFinanceMonth('2024-12', '2026-11'), '2025-06');
  assert.equal(clampFinanceMonth('2027-02', '2026-11'), '2026-11');
  assert.equal(formatMonthLabel('2025-06'), '2025 年 06 月');
});

test('statementImport handles ROC/Excel dates, amounts, keyword category guessing, and 2025-06-01 filtering', () => {
  assert.equal(parseSpreadsheetDate('114/06/15'), '2025-06-15');
  assert.equal(parseSpreadsheetDate('20250601'), '2025-06-01');
  assert.equal(parseSpreadsheetDate(45809), '2025-06-01');
  assert.equal(parseAmountValue('NT$ 1,250'), 1250);
  assert.equal(parseAmountValue('(450)'), -450);

  assert.equal(guessExpenseCategory('7-ELEVEN 統一超商'), '吃');
  assert.equal(guessExpenseCategory('UberEats 台北美食'), '吃');
  assert.equal(guessExpenseCategory('星巴克拿鐵咖啡'), '喝');
  assert.equal(guessExpenseCategory('五十嵐手搖飲料'), '喝');
  assert.equal(guessExpenseCategory('台灣高鐵購票'), '交通');
  assert.equal(guessExpenseCategory('台灣中油自助加油'), '交通');
  assert.equal(guessExpenseCategory('蝦皮購物網購'), '購物');

  const headers = ['交易日期', '消費明細', '支出金額', '退款金額'];
  const mapping = guessColumnMapping(headers);
  assert.equal(mapping.dateCol, '交易日期');
  assert.equal(mapping.noteCol, '消費明細');
  assert.equal(mapping.expenseCol, '支出金額');
  assert.equal(mapping.incomeCol, '退款金額');

  const preview = buildImportPreviewRows(
    [
      {
        交易日期: '2025/05/28',
        消費明細: '舊資料應過濾',
        支出金額: '500',
        退款金額: '',
      },
      {
        交易日期: '114/06/02',
        消費明細: 'UberEats 晚餐',
        支出金額: 'NT$ 320',
        退款金額: '',
      },
      {
        交易日期: '2025-06-10',
        消費明細: '刷卡現金回饋',
        支出金額: '',
        退款金額: '150',
      },
    ],
    mapping
  );

  assert.equal(preview.skippedBeforeMinDate, 1);
  assert.equal(preview.rows.length, 2);
  assert.equal(preview.rows[0].type, 'expense');
  assert.equal(preview.rows[0].category, '吃');
  assert.equal(preview.rows[0].amount, 320);
  assert.equal(preview.rows[1].type, 'income');
  assert.equal(preview.rows[1].category, '退款回饋');
  assert.equal(preview.rows[1].amount, 150);
});

import { buildCalendarMonthGrid, shiftYearMonth } from './reflectionCalendar';

test('reflectionCalendar builds 7-column grids and shifts year-month across year boundaries', () => {
  assert.equal(shiftYearMonth('2026-01', -1), '2025-12');
  assert.equal(shiftYearMonth('2026-12', 1), '2027-01');

  // 2026-11-01 is Sunday (0 leading blank cells), 30 days => 35 cells total
  const nov2026 = buildCalendarMonthGrid('2026-11');
  assert.equal(nov2026.length, 35);
  assert.equal(nov2026[0].date, '2026-11-01');
  assert.equal(nov2026[29].date, '2026-11-30');
  assert.equal(nov2026[30].date, null);
});

test('computeDraggedSlotRange snaps Y offset to 30-min slots and clamps to 0..48 bounds', () => {
  // 40px per slot, dragging a 2-slot (1h) block
  assert.deepEqual(computeDraggedSlotRange(0, 40, 2), { startSlot: 0, endSlot: 2 });
  assert.deepEqual(computeDraggedSlotRange(-120, 40, 2), { startSlot: 0, endSlot: 2 });
  assert.deepEqual(computeDraggedSlotRange(18 * 40 + 18, 40, 2), { startSlot: 18, endSlot: 20 });
  assert.deepEqual(computeDraggedSlotRange(18 * 40 + 25, 40, 2), { startSlot: 19, endSlot: 21 });
  // Clamps to max start (48 - 3 = 45)
  assert.deepEqual(computeDraggedSlotRange(50 * 40, 40, 3), { startSlot: 45, endSlot: 48 });
});




