import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CategoryDetailRowActions,
  triggerDetailRowEdit,
} from '../components/ExpenseDonutCard';
import { AccountDetailView } from '../components/AccountDetailView';
import { FinanceView } from '../components/FinanceView';
import { SettingsView } from '../components/SettingsView';
import { StocksView } from '../components/StocksView';
import { TimeBlockModal } from '../components/TimeBlockModal';
import { TimeboxingView } from '../components/TimeboxingView';
import {
  createHolidaysHandler,
  parseJpxHolidays,
  parseNyseHolidays,
  parseTwseHolidays,
} from '../../api/holidays.js';
import {
  slotToTime,
  formatSlotRange,
  hasSlotOverlap,
  findNextAvailableSlot,
  computeDailyTimeStats,
  computeDraggedSlotRange,
  computePasteRange,
  TIME_BLOCK_KIND_STYLES,
} from './timeSlots';
import {
  escapeIcsText,
  foldIcsLine,
  formatTaipeiDateTime,
  generateIcsCalendar,
} from './icsGenerator';
import {
  buildDayTradeAvailableMonths,
  buildMonthlyDayTradeBars,
  computeDayTradePnL,
  computeDayTradePnLByCurrency,
  formatDayTradeIntCurrency,
} from './dayTradeMath';
import {
  addBusinessDays,
  buildEffectiveCashflows,
  buildHolidayDateMap,
  buildStockTradeMap,
  computeSettleDate,
  getPostingDate,
  getTaipeiToday,
  isMarketHoliday,
  resolveTradeSettleDate,
} from './postingDate';
import {
  ADD_CATEGORY_OPTION_VALUE,
  addCategoryLocal,
  addDayTradePairWithLinkedLocal,
  addStockTradeWithLinkedLocal,
  ALL_STOCK_MONTHS,
  applyTransactionsBatchToAccounts,
  applyTransactionToAccounts,
  BALANCE_ADJUSTMENT_CATEGORY,
  buildCategoryDropdownOptions,
  buildDayTradePairPayloads,
  buildDayTradeRemainderTxIds,
  buildStockPriceKey,
  buildStockTradeAvailableMonths,
  buildTransactionDisplayRows,
  compareStockTradesChronologically,
  computeAccountMonthlyStats,
  computeAccountPostingBalance,
  computeAccountPostingBalances,
  computeDayTradeExclusions,
  computeDayTradePairPreview,
  computeExpenseBreakdown,
  computeFinanceSummary,
  computeFinanceSummaryByCurrency,
  computeIncomeBreakdown,
  computeSettlementDate,
  computeStockPortfolio,
  computeStockPortfolioByCurrency,
  computeStockTradePeriodStats,
  createBalanceAdjustmentPayload,
  createDayTradePairLinkedTransactionPayloads,
  createDefaultCategories,
  DAY_TRADE_PNL_CATEGORY,
  DEFAULT_EXPENSE_CATEGORY_NAMES,
  DEFAULT_INCOME_CATEGORY_NAMES,
  DEFAULT_TIMEBLOCK_CATEGORY_NAMES,
  createInitialBalancePayload,
  createLinkedStockTransactionPayload,
  deleteAccountWithModeLocal,
  deleteCategoryWithModeLocal,
  deleteDayTradePairWithLinkedLocal,
  deleteStockTradeWithLinkedLocal,
  deleteTimeBlockCategoryLocal,
  ensureDefaultCategories,
  ensureDefaultTimeBlockCategories,
  filterStockTradesByMonthAndSearch,
  findDayTradePair,
  formatCurrency,
  formatMoney,
  formatStockFeeTaxInput,
  getCategoryChartColor,
  getDayTradeExcludedAmount,
  getEffectiveTransactionAmount,
  getLinkedStockDateInfo,
  getMarketDefaults,
  getSortedCategoriesByKind,
  getTimeBlockCategoryColor,
  getTransferCashflowStatusLabel,
  groupPairedTradesForDisplay,
  INITIAL_BALANCE_CATEGORY,
  isBalanceSystemCategory,
  isDeletedAccountTransaction,
  isJpNonLotWarning,
  isReservedCategory,
  isValidCurrencyCode,
  parseOptionalStockFee,
  parseStockFeeAndTax,
  renameCategoryWithTimeBlocksLocal,
  renameCategoryWithTransactionsLocal,
  reorderCategoryLocal,
  resolveTransferCountsAsCashflow,
  roundMoney2,
  stepStockTradeMonth,
  STOCK_FEE_TAX_FORMAT_ERROR,
  STOCK_TRADE_CATEGORY,
  TRANSFER_IN_CATEGORY,
  TRANSFER_OUT_CATEGORY,
  updateDayTradePairWithLinkedLocal,
  updateStockTradeWithLinkedLocal,
  validateCategoryName,
  validateCategoryNameForList,
  validateDayTradePairInventory,
  validateDeleteDayTradePair,
  validateStockShares,
  validateStockTradesChronology,
  validateStockUnitPrice,
} from './financeMath';
import type {
  Account,
  DayTradeReflection,
  MarketHoliday,
  StockTrade,
  TimeBlock,
  Transaction,
} from '../types/lifeos';
import {
  buildDayList,
  buildMonthList,
  buildYearList,
  clampDate,
  daysInMonth,
  formatDateLabel,
  formatMonthPickerLabel,
  reconcileDateParts,
  reconcileMonthParts,
} from './datePicker';
import {
  areDayTradeReflectionsEqual,
  buildDayTradeCalendarCells,
  cleanSymbolNotes,
  formatDayTradeCompactPnL,
  getDefaultDayTradeReflectionDate,
  getMonthlyDayTradeReflections,
  getOrphanSymbolNoteKeys,
  getPendingDayTradeReflectionDates,
  isDayTradeReflectionBlank,
} from './dayTradeReflection';
import { getErrorMessage } from './errorMessage';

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
  assert.ok(ics.includes('X-APPLE-CALENDAR-COLOR:#2563EB\r\n'));
  assert.ok(ics.includes('DTSTART;TZID=Asia/Taipei:20261130T090000\r\n'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Taipei:20261130T103000\r\n'));
  assert.ok(ics.includes('SUMMARY:系統設計\\, 會議\\; 檢視\r\n'));
  assert.ok(!ics.includes('[計畫]'));
  assert.ok(!ics.includes('[紀錄]'));
  assert.ok(!ics.includes('狀態：'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));

  const mixedBlocks: TimeBlock[] = [
    ...blocks,
    {
      id: 'evt-2',
      date: '2026-11-30',
      kind: 'log',
      title: '實際執行複盤',
      category: '深度工作',
      startSlot: 22,
      endSlot: 24,
      createdAt: '2026-11-30T00:00:00Z',
    },
  ];
  const planIcs = generateIcsCalendar(mixedBlocks, { filter: 'plan', now: new Date('2026-11-30T01:00:00Z') });
  const logIcs = generateIcsCalendar(mixedBlocks, { filter: 'log', now: new Date('2026-11-30T01:00:00Z') });
  assert.ok(planIcs.includes('X-APPLE-CALENDAR-COLOR:#2563EB\r\n'));
  assert.ok(logIcs.includes('X-APPLE-CALENDAR-COLOR:#F97316\r\n'));
  assert.ok(logIcs.includes('SUMMARY:實際執行複盤\r\n'));
  assert.ok(!logIcs.includes('[紀錄]'));
  assert.ok(!logIcs.includes('狀態：'));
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
  assert.equal(summary.monthlyIncome, 15000); // 10000 salary + 5000 transfer in
  assert.equal(summary.monthlyExpense, 5315); // 300 expense + 5000 transfer out + 15 fee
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

import {
  buildCsvBackup,
  buildJsonBackup,
  formatUserAccountLabel,
  parseJsonBackup,
} from './exportBackup';
import ExcelJS from 'exceljs';
import type { LifeOSData } from '../types/lifeos';

test('buildCsvBackup and buildJsonBackup serialize all LifeOS modules safely', () => {
  const sample: LifeOSData = {
    theme: 'light',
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
  createCalendarHandler,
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

  assert.ok(ics.includes('X-WR-CALNAME:True North 時間箱行程\r\n'));
  assert.ok(ics.includes('X-APPLE-CALENDAR-COLOR:#2563EB\r\n'));
  assert.ok(ics.includes('PRODID:-//True North//Timeboxing Calendar 1.0//ZH\r\n'));
  assert.ok(ics.includes('UID:row-slot@lifeos.app\r\n'));
  assert.ok(ics.includes('SUMMARY:架構設計\r\n'));
  assert.ok(ics.includes('SUMMARY:夜間回顧\r\n'));
  assert.ok(!ics.includes('[計畫]'));
  assert.ok(!ics.includes('[紀錄]'));
  assert.ok(!ics.includes('狀態：'));
  assert.ok(ics.includes('DTSTART;TZID=Asia/Taipei:20261130T090000\r\n'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Taipei:20261130T100000\r\n'));
  assert.ok(ics.includes('DTSTART;TZID=Asia/Taipei:20261130T230000\r\n'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Taipei:20261201T000000\r\n'));

  const planOnlyIcs = buildIcsFromSchedules(
    [{ id: 'p1', date: '2026-11-30', status: 'plan', title: '規劃', start_slot: 18, end_slot: 20 }],
    { filter: 'plan', now: new Date('2026-11-30T00:00:00Z') }
  );
  const logOnlyIcs = buildIcsFromSchedules(
    [{ id: 'l1', date: '2026-11-30', status: 'log', title: '實錄', start_slot: 18, end_slot: 20 }],
    { filter: 'log', now: new Date('2026-11-30T00:00:00Z') }
  );
  assert.ok(planOnlyIcs.includes('X-APPLE-CALENDAR-COLOR:#2563EB\r\n'));
  assert.ok(logOnlyIcs.includes('X-APPLE-CALENDAR-COLOR:#F97316\r\n'));
});

test('api/calendar.js handler enforces per-user token auth, isolates user schedules, returns 503 without Supabase env, and hides DB errors', async () => {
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

  const prevUrl = process.env.SUPABASE_URL;
  const prevServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    // Missing Supabase env -> 503 (never return demo schedules)
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const missingEnvRes = createMockRes();
    await calendarHandler({ method: 'GET', query: { token: 'any-token' } }, missingEnvRes);
    assert.equal(missingEnvRes.statusCode, 503);
    assert.ok(!String(missingEnvRes.body).includes('BEGIN:VCALENDAR'));

    // With Supabase env configured
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-secret';

    const feedRows: Record<string, string> = {
      'user-a-token-123': 'user-a-uuid',
      'user-b-token-456': 'user-b-uuid',
    };
    const allSchedules = [
      {
        id: 'a-plan',
        user_id: 'user-a-uuid',
        date: '2026-11-30',
        status: 'plan',
        title: 'User A 專屬計畫',
        description: '',
        category: '深度工作',
        start_slot: 18,
        end_slot: 20,
      },
      {
        id: 'a-log',
        user_id: 'user-a-uuid',
        date: '2026-11-30',
        status: 'log',
        title: 'User A 專屬紀錄',
        description: '',
        category: '學習成長',
        start_slot: 20,
        end_slot: 21,
      },
      {
        id: 'b-plan',
        user_id: 'user-b-uuid',
        date: '2026-11-30',
        status: 'plan',
        title: 'User B 機密行程',
        description: '',
        category: '深度工作',
        start_slot: 18,
        end_slot: 20,
      },
    ];

    let forceDbError = false;
    const mockHandler = createCalendarHandler({
      createSupabaseClient: () => ({
        from(table: string) {
          if (table === 'calendar_feeds') {
            let queriedToken = '';
            return {
              select() {
                return this;
              },
              eq(col: string, val: string) {
                if (col === 'token') queriedToken = val;
                return this;
              },
              async maybeSingle() {
                if (forceDbError) {
                  return {
                    data: null,
                    error: { message: 'SENSITIVE_POSTGRES_DETAILS_SHOULD_NOT_LEAK' },
                  };
                }
                const uid = feedRows[queriedToken];
                return { data: uid ? { user_id: uid } : null, error: null };
              },
            };
          }

          if (table === 'schedules') {
            const filters: Record<string, string> = {};
            const builder = {
              select() {
                return builder;
              },
              eq(col: string, val: string) {
                filters[col] = val;
                return builder;
              },
              order() {
                return builder;
              },
              then(resolve: (val: { data: typeof allSchedules; error: null }) => void) {
                const matched = allSchedules.filter((row) => {
                  if (filters.user_id && row.user_id !== filters.user_id) return false;
                  if (filters.status && row.status !== filters.status) return false;
                  return true;
                });
                resolve({ data: matched, error: null });
              },
            };
            return builder;
          }

          throw new Error(`Unexpected table: ${table}`);
        },
      }),
    });

    // Missing token -> 401
    const noTokenRes = createMockRes();
    await mockHandler({ method: 'GET', query: {} }, noTokenRes);
    assert.equal(noTokenRes.statusCode, 401);

    // Invalid / unknown token -> 401
    const badTokenRes = createMockRes();
    await mockHandler(
      { method: 'GET', query: { token: 'invalid-token', uid: 'user-a-uuid' } },
      badTokenRes
    );
    assert.equal(badTokenRes.statusCode, 401);

    // Valid token for user A with spoofed uid=user-b-uuid -> ignores uid and only returns user A's plan items
    const authorizedRes = createMockRes();
    await mockHandler(
      {
        method: 'GET',
        query: { filter: 'plan', token: 'user-a-token-123', uid: 'user-b-uuid' },
      },
      authorizedRes
    );
    assert.equal(authorizedRes.statusCode, 200);
    assert.equal(
      authorizedRes.headers['content-type'],
      'text/calendar; charset=utf-8'
    );
    const text = String(authorizedRes.body);
    assert.ok(text.includes('BEGIN:VCALENDAR\r\n'));
    assert.ok(text.includes('X-WR-CALNAME:True North 計畫時間箱\r\n'));
    assert.ok(text.includes('PRODID:-//True North//Timeboxing Calendar 1.0//ZH\r\n'));
    assert.ok(text.includes('UID:a-plan@lifeos.app\r\n'));
    assert.ok(text.includes('User A 專屬計畫'));
    assert.ok(!text.includes('User A 專屬紀錄'));
    assert.ok(!text.includes('User B 機密行程'));

    // Supabase error -> 500 generic message without leaking Supabase details
    forceDbError = true;
    const errorRes = createMockRes();
    await mockHandler(
      { method: 'GET', query: { token: 'user-a-token-123' } },
      errorRes
    );
    assert.equal(errorRes.statusCode, 500);
    assert.ok(!String(errorRes.body).includes('SENSITIVE_POSTGRES_DETAILS_SHOULD_NOT_LEAK'));
  } finally {
    if (prevUrl === undefined) {
      delete process.env.SUPABASE_URL;
    } else {
      process.env.SUPABASE_URL = prevUrl;
    }
    if (prevServiceKey === undefined) {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    } else {
      process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceKey;
    }
  }
});

import {
  buildAvailableMonths,
  clampFinanceMonth,
  formatMonthLabel,
} from './financeMath';
import {
  applyMerchantCategoryToPreviewRows,
  buildImportPreviewRows,
  canMergeStatementTables,
  detectHeaderRowIndex,
  findSameMerchantUneditedRowIds,
  formatDecimalCurrency,
  guessColumnMapping,
  guessExpenseCategory,
  matrixToTableData,
  mergeStatementTables,
  needsCategoryReview,
  parseAmountValue,
  parseMarkdownTables,
  parseSpreadsheetDate,
  recalculatePreviewRowsCategories,
} from './statementImport';
import {
  buildCategoryMemory,
  diceCoefficient,
  isSameMerchantKey,
  merchantKey,
  normalizeNote,
  SIMILARITY_THRESHOLD,
  suggestCategory,
  toCharBigrams,
  withTemporaryMerchantOverride,
} from './categoryMemory';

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

test('computeExpenseBreakdown and computeFinanceSummary exclude 餘額校正 and 初始餘額 adjustments from totals', () => {
  const accounts: Account[] = [
    { id: 'a1', name: '活存', type: '銀行活存', balance: 50000, currency: 'TWD' },
  ];
  const txs: Transaction[] = [
    {
      id: 'init-inc',
      date: '2025-08-01',
      type: 'income',
      amount: 30000,
      accountId: 'a1',
      category: INITIAL_BALANCE_CATEGORY,
      note: '開戶初始餘額',
      createdAt: '',
    },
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
  assert.equal(breakdown.totalExpense, 11000); // 1000 expenses + 10000 transfer out
  assert.equal(breakdown.slices.length, 3);
  assert.equal(breakdown.slices[0].category, TRANSFER_OUT_CATEGORY);
  assert.equal(breakdown.slices[1].category, '吃');
  assert.equal(breakdown.slices[2].category, '交通');

  const summary = computeFinanceSummary(accounts, txs, '2025-08');
  assert.equal(summary.monthlyIncome, 60000); // 50000 income + 10000 transfer in
  assert.equal(summary.monthlyExpense, 11015); // 1000 expenses + 10000 transfer out + 15 fee
  assert.equal(summary.monthlyNet, 48985);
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
    mapping,
    '2025-06-01'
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

test('computeDraggedSlotRange snaps Y offset to 30-min slots (56px/slot) and clamps to 0..48 bounds', () => {
  // 56px per slot, dragging a 2-slot (1h) block
  assert.deepEqual(computeDraggedSlotRange(0, 56, 2), { startSlot: 0, endSlot: 2 });
  assert.deepEqual(computeDraggedSlotRange(-120, 56, 2), { startSlot: 0, endSlot: 2 });
  assert.deepEqual(computeDraggedSlotRange(18 * 56 + 20, 56, 2), { startSlot: 18, endSlot: 20 });
  assert.deepEqual(computeDraggedSlotRange(18 * 56 + 34, 56, 2), { startSlot: 19, endSlot: 21 });
  // Clamps to max start (48 - 3 = 45)
  assert.deepEqual(computeDraggedSlotRange(50 * 56, 56, 3), { startSlot: 45, endSlot: 48 });

  // Card backgrounds must remain opaque (no /95 or /60) so grid lines do not bleed through text
  assert.ok(!TIME_BLOCK_KIND_STYLES.plan.card.includes('/95'));
  assert.ok(!TIME_BLOCK_KIND_STYLES.plan.card.includes('/60'));
  assert.ok(!TIME_BLOCK_KIND_STYLES.log.card.includes('/95'));
  assert.ok(!TIME_BLOCK_KIND_STYLES.log.card.includes('/60'));
});

test('createInitialBalancePayload creates income/expense opening balance transactions and skips zero or non-finite values', () => {
  assert.deepEqual(createInitialBalancePayload('acc-1', 25000, '2026-12-08'), {
    date: '2026-12-08',
    type: 'income',
    amount: 25000,
    fee: 0,
    accountId: 'acc-1',
    category: INITIAL_BALANCE_CATEGORY,
    note: '開戶初始餘額',
  });

  assert.deepEqual(createInitialBalancePayload('acc-card', -4200.556, '2026-12-08'), {
    date: '2026-12-08',
    type: 'expense',
    amount: 4200.56,
    fee: 0,
    accountId: 'acc-card',
    category: INITIAL_BALANCE_CATEGORY,
    note: '開戶初始餘額（負債）',
  });

  assert.equal(createInitialBalancePayload('acc-1', 0, '2026-12-08'), null);
  assert.equal(createInitialBalancePayload('acc-1', Number.NaN, '2026-12-08'), null);
  assert.equal(createInitialBalancePayload('acc-1', Number.POSITIVE_INFINITY, '2026-12-08'), null);
});

test('applyTransactionsBatchToAccounts handles empty list, self-transfers with fee, unknown accounts, and negative adjustment payloads', () => {
  const accounts: Account[] = [
    { id: 'a1', name: '主帳戶', type: '銀行活存', balance: 10000, currency: 'TWD' },
    { id: 'a2', name: '備用帳戶', type: '現金', balance: 2000, currency: 'TWD' },
  ];

  // Empty txList returns accounts unchanged
  assert.equal(applyTransactionsBatchToAccounts(accounts, [], 1), accounts);

  // Self-transfer deducts only the fee, unknown accountId is safely ignored
  const afterSelfTransfer = applyTransactionsBatchToAccounts(
    accounts,
    [
      {
        type: 'transfer',
        amount: 3000,
        fee: 15,
        accountId: 'a1',
        toAccountId: 'a1',
      },
      {
        type: 'expense',
        amount: 500,
        accountId: 'missing-id',
      },
    ],
    1
  );
  assert.equal(afterSelfTransfer.find((a) => a.id === 'a1')!.balance, 9985);
  assert.equal(afterSelfTransfer.find((a) => a.id === 'a2')!.balance, 2000);

  // Reversing restores exact initial balance
  const reversed = applyTransactionsBatchToAccounts(
    afterSelfTransfer,
    [
      {
        type: 'transfer',
        amount: 3000,
        fee: 15,
        accountId: 'a1',
        toAccountId: 'a1',
      },
    ],
    -1
  );
  assert.equal(reversed.find((a) => a.id === 'a1')!.balance, 10000);

  // Negative-to-negative balance adjustments & decimal precision
  const negToLessNeg = createBalanceAdjustmentPayload('a2', -5000, -3200.25, '2026-12-08');
  assert.deepEqual(negToLessNeg, {
    date: '2026-12-08',
    type: 'income',
    amount: 1799.75,
    fee: 0,
    accountId: 'a2',
    category: BALANCE_ADJUSTMENT_CATEGORY,
    note: '修改金額 +1799.75',
  });
  assert.equal(
    createBalanceAdjustmentPayload('a2', Number.POSITIVE_INFINITY, 100, '2026-12-08'),
    null
  );
});

test('computeExpenseBreakdown, computeStockPortfolio full sell, and formatCurrency handle edge cases', () => {
  const txs: Transaction[] = [
    {
      id: 'x1',
      date: '2026-10-01',
      type: 'expense',
      amount: 300,
      accountId: 'a1',
      category: '  ',
      createdAt: '',
    },
    {
      id: 'x2',
      date: '2026-10-02',
      type: 'expense',
      amount: 700,
      accountId: 'a1',
      category: '吃',
      createdAt: '',
    },
    {
      id: 'x3',
      date: '2026-10-03',
      type: 'transfer',
      amount: 5000,
      fee: 15,
      accountId: 'a1',
      toAccountId: 'a2',
      category: '帳戶互轉',
      createdAt: '',
    },
  ];
  const breakdown = computeExpenseBreakdown(txs, '2026-10');
  assert.equal(breakdown.totalExpense, 6000); // 700 + 300 + 5000 transfer out
  assert.equal(breakdown.slices.length, 3);
  assert.equal(breakdown.slices[0].category, TRANSFER_OUT_CATEGORY);
  assert.equal(breakdown.slices[1].category, '吃');
  assert.equal(breakdown.slices[1].amount, 700);
  assert.equal(breakdown.slices[2].category, '其他');
  assert.equal(breakdown.slices[2].amount, 300);

  const portfolio = computeStockPortfolio(
    [
      {
        id: 'b1',
        symbol: '0050',
        name: '元大台灣50',
        date: '2026-10-01',
        side: 'buy',
        shares: 100,
        price: 180,
        fee: 25,
        tax: 0,
        createdAt: '2026-10-01T09:00:00Z',
      },
      {
        id: 's1',
        symbol: '0050',
        name: '元大台灣50',
        date: '2026-10-15',
        side: 'sell',
        shares: 100,
        price: 195,
        fee: 27,
        tax: 58,
        createdAt: '2026-10-15T09:00:00Z',
      },
      {
        id: 'b2',
        symbol: '2317',
        name: '鴻海',
        date: '2026-10-20',
        side: 'buy',
        shares: 50,
        price: 200,
        fee: 20,
        tax: 0,
        createdAt: '2026-10-20T09:00:00Z',
      },
    ],
    {} // empty currentPrices falls back to lastPrice
  );
  assert.equal(portfolio.holdings.length, 1);
  assert.equal(portfolio.holdings[0].symbol, '2317');
  assert.equal(portfolio.holdings[0].currentPrice, 200);
  // 0050 realized: (19500 - 27 - 58) - (18000 + 25) = 19415 - 18025 = 1390
  assert.equal(portfolio.totalRealizedPnL, 1390);

  assert.equal(formatCurrency(12500), '$12,500');
  assert.equal(formatCurrency(12500, true), '+$12,500');
  assert.equal(formatCurrency(-420.4), '-$420');
  assert.equal(formatCurrency(0, true), '$0');
});

test('stock price allows arbitrary decimals up to 4 places, blank fee defaults to 0, and legacy trades with tax compute P&L accurately', () => {
  assert.deepEqual(validateStockUnitPrice('2330', 'buy'), { valid: true, price: 2330 });
  assert.deepEqual(validateStockUnitPrice('2330.01', 'buy'), { valid: true, price: 2330.01 });
  assert.deepEqual(validateStockUnitPrice('12.3456', 'dividend'), { valid: true, price: 12.3456 });
  assert.equal(validateStockUnitPrice('12.34567', 'buy').valid, false);
  assert.equal(validateStockUnitPrice('0', 'buy').valid, false);
  assert.equal(validateStockUnitPrice('-10', 'sell').valid, false);
  assert.equal(validateStockUnitPrice('', 'dividend').valid, false);

  assert.deepEqual(parseOptionalStockFee(''), { valid: true, fee: 0 });
  assert.deepEqual(parseOptionalStockFee('   '), { valid: true, fee: 0 });
  assert.deepEqual(parseOptionalStockFee('28.5'), { valid: true, fee: 28.5 });
  assert.equal(parseOptionalStockFee('-1').valid, false);

  // Legacy trades with tax > 0 still factor tax into realized P&L and linked settlement
  const legacyTrades: StockTrade[] = [
    {
      id: 'legacy-b',
      symbol: '2330',
      name: '台積電',
      date: '2026-06-01',
      side: 'buy',
      shares: 1000,
      price: 1000,
      fee: 855,
      tax: 0,
      createdAt: '2026-06-01T09:00:00Z',
    },
    {
      id: 'legacy-s',
      symbol: '2330',
      name: '台積電',
      date: '2026-06-10',
      side: 'sell',
      shares: 1000,
      price: 1100.05,
      fee: 940,
      tax: 3300,
      createdAt: '2026-06-10T09:00:00Z',
    },
  ];

  const portfolio = computeStockPortfolio(legacyTrades, {});
  // Buy cost: 1,000,855; Sell proceeds: 1,100,050 - 940 - 3300 = 1,095,810; Realized = 94,955
  assert.equal(portfolio.totalRealizedPnL, 94955);

  const linkedSell = createLinkedStockTransactionPayload(legacyTrades[1], 'sec');
  assert.ok(linkedSell);
  assert.equal(linkedSell.amount, 1095810);
});

test('computeStockPortfolio includes cash dividends in realized P&L and totalReturn without changing cost basis or lastPrice', () => {
  const trades: StockTrade[] = [
    {
      id: 'b1',
      symbol: '0056',
      name: '元大高股息',
      date: '2026-08-01',
      side: 'buy',
      shares: 1000,
      price: 36,
      fee: 30,
      tax: 0,
      createdAt: '2026-08-01T09:00:00Z',
    },
    {
      id: 'd1',
      symbol: '0056',
      name: '元大高股息',
      date: '2026-10-15',
      side: 'dividend',
      shares: 1000,
      price: 1.07, // 每股股利 1.07 元 => 1070
      fee: 10, // 匯費
      tax: 0,
      createdAt: '2026-10-15T09:00:00Z',
    },
  ];

  // Without explicit currentPrices entry, lastPrice must remain 36 (NOT 1.07)
  const portfolio = computeStockPortfolio(trades, {});
  assert.equal(portfolio.holdings.length, 1);
  const pos = portfolio.holdings[0];
  assert.equal(pos.shares, 1000);
  assert.equal(pos.totalInvested, 36030);
  assert.equal(pos.avgCost, 36.03);
  assert.equal(pos.currentPrice, 36);
  assert.equal(pos.marketValue, 36000);
  assert.equal(pos.unrealizedPnL, -30);
  assert.equal(pos.realizedPnL, 1060);
  assert.equal(portfolio.totalRealizedPnL, 1060);
  assert.equal(portfolio.totalReturn, 1030);
  assert.deepEqual(portfolio.warnings, []);
});

test('computeStockPortfolio caps oversold sell proceeds to held shares and emits anomaly warning', () => {
  const trades: StockTrade[] = [
    {
      id: 'b1',
      symbol: '2330',
      name: '台積電',
      date: '2026-11-01',
      side: 'buy',
      shares: 100,
      price: 1000,
      fee: 100,
      tax: 0,
      createdAt: '2026-11-01T09:00:00Z',
    },
    {
      id: 's-over',
      symbol: '2330',
      name: '台積電',
      date: '2026-11-05',
      side: 'sell',
      shares: 150, // oversell by 50 shares
      price: 1100,
      fee: 140,
      tax: 330,
      createdAt: '2026-11-05T09:00:00Z',
    },
    {
      id: 's-zero',
      symbol: '2317',
      name: '鴻海',
      date: '2026-11-06',
      side: 'sell',
      shares: 50, // sold with 0 held shares
      price: 200,
      fee: 20,
      tax: 30,
      createdAt: '2026-11-06T09:00:00Z',
    },
  ];

  const portfolio = computeStockPortfolio(trades, {});
  assert.equal(portfolio.holdings.length, 0);
  // 2330 capped to 100 shares: (100 * 1100 - 140 - 330) - (100 * 1000 + 100) = 109530 - 100100 = 9430
  // 2317 has 0 available shares => netProceeds = 0, realizedPnL = 0
  assert.equal(portfolio.totalRealizedPnL, 9430);
  assert.deepEqual(portfolio.warnings, [
    '資料異常：2330 賣出超過庫存',
    '資料異常：2317 賣出超過庫存',
  ]);
});

test('validateStockTradesChronology blocks edits/deletes causing negative inventory and respects targetSymbols', () => {
  const baseTrades: StockTrade[] = [
    {
      id: 'b1',
      symbol: '2330',
      name: '台積電',
      date: '2026-11-01',
      side: 'buy',
      shares: 100,
      price: 1000,
      fee: 85,
      tax: 0,
      createdAt: '2026-11-01T09:00:00Z',
    },
    {
      id: 's1',
      symbol: '2330',
      name: '台積電',
      date: '2026-11-10',
      side: 'sell',
      shares: 80,
      price: 1050,
      fee: 71,
      tax: 252,
      createdAt: '2026-11-10T09:00:00Z',
    },
    {
      // Unrelated symbol with historical oversell anomaly
      id: 'legacy-over',
      symbol: '9999',
      name: '異常股',
      date: '2026-11-02',
      side: 'sell',
      shares: 10,
      price: 50,
      fee: 20,
      tax: 1,
      createdAt: '2026-11-02T09:00:00Z',
    },
  ];

  // Deleting b1 would leave 2330 at -80 on 2026-11-10
  const afterDeleteBuy = validateStockTradesChronology(
    baseTrades.filter((t) => t.id !== 'b1'),
    ['2330']
  );
  assert.equal(afterDeleteBuy.valid, false);
  assert.equal(afterDeleteBuy.symbol, '2330');
  assert.equal(afterDeleteBuy.shortfall, 80);

  // Editing b1 shares down to 50 would also leave 2330 short by 30
  const afterShrinkBuy = validateStockTradesChronology(
    baseTrades.map((t) => (t.id === 'b1' ? { ...t, shares: 50 } : t)),
    ['2330']
  );
  assert.equal(afterShrinkBuy.valid, false);
  assert.equal(afterShrinkBuy.shortfall, 30);

  // Deleting s1 is valid and unaffected by legacy 9999 oversell when targetSymbols=['2330']
  const afterDeleteSell = validateStockTradesChronology(
    baseTrades.filter((t) => t.id !== 's1'),
    ['2330']
  );
  assert.equal(afterDeleteSell.valid, true);
});

test('createLinkedStockTransactionPayload calculates gross +/- fees & tax and respects opt-out', () => {
  assert.equal(
    createLinkedStockTransactionPayload(
      {
        symbol: '2330',
        name: '台積電',
        date: '2026-12-01',
        side: 'buy',
        shares: 100,
        price: 1000,
        fee: 85,
        tax: 0,
      },
      ''
    ),
    null
  );

  assert.deepEqual(
    createLinkedStockTransactionPayload(
      {
        symbol: '2330',
        name: '台積電',
        date: '2026-12-01',
        side: 'buy',
        shares: 100,
        price: 1000,
        fee: 85,
        tax: 0,
      },
      'sec-acc'
    ),
    {
      date: '2026-12-03', // 2026-12-01 (Tue) + T+2 business days
      type: 'expense',
      amount: 100085,
      fee: 0,
      accountId: 'sec-acc',
      category: '投資交易',
      note: '2330 台積電 買入 100 股 @ 1000（含手續費 85）',
    }
  );

  assert.deepEqual(
    createLinkedStockTransactionPayload(
      {
        symbol: '0050',
        name: '元大台灣50',
        date: '2026-12-05',
        side: 'sell',
        shares: 1000,
        price: 190,
        fee: 162,
        tax: 190,
      },
      'sec-acc'
    ),
    {
      date: '2026-12-08', // 2026-12-05 (Sat) + T+2 business days -> Tue
      type: 'income',
      amount: 189648,
      fee: 0,
      accountId: 'sec-acc',
      category: '投資交易',
      note: '0050 元大台灣50 賣出 1000 股 @ 190（扣手續費 162、稅 190）',
    }
  );

  assert.deepEqual(
    createLinkedStockTransactionPayload(
      {
        symbol: '0056',
        name: '元大高股息',
        date: '2026-12-08',
        side: 'dividend',
        shares: 2000,
        price: 1.07,
        fee: 10,
        tax: 0,
      },
      'sec-acc'
    ),
    {
      date: '2026-12-08',
      type: 'income',
      amount: 2130,
      fee: 0,
      accountId: 'sec-acc',
      category: '股息配息',
      note: '0056 元大高股息 現金股利（2000 股 × 1.07）',
    }
  );
});

test('parseStockFeeAndTax and formatStockFeeTaxInput handle single values, a+b, fullwidth plus, blanks, and invalid formats', () => {
  assert.deepEqual(parseStockFeeAndTax('20', 'buy'), { valid: true, fee: 20, tax: 0 });
  assert.deepEqual(parseStockFeeAndTax('20+5', 'sell'), { valid: true, fee: 20, tax: 5 });
  assert.deepEqual(parseStockFeeAndTax('20＋5', 'sell'), { valid: true, fee: 20, tax: 5 });
  assert.deepEqual(parseStockFeeAndTax('  20 ＋  5  ', 'buy'), { valid: true, fee: 20, tax: 5 });
  assert.deepEqual(parseStockFeeAndTax('', 'buy'), { valid: true, fee: 0, tax: 0 });
  assert.deepEqual(parseStockFeeAndTax('   ', 'sell'), { valid: true, fee: 0, tax: 0 });

  assert.deepEqual(parseStockFeeAndTax('20+5+1', 'buy'), {
    valid: false,
    message: STOCK_FEE_TAX_FORMAT_ERROR,
  });
  assert.deepEqual(parseStockFeeAndTax('-1', 'buy'), {
    valid: false,
    message: STOCK_FEE_TAX_FORMAT_ERROR,
  });
  assert.deepEqual(parseStockFeeAndTax('20+-5', 'sell'), {
    valid: false,
    message: STOCK_FEE_TAX_FORMAT_ERROR,
  });
  assert.deepEqual(parseStockFeeAndTax('20+', 'buy'), {
    valid: false,
    message: STOCK_FEE_TAX_FORMAT_ERROR,
  });
  assert.deepEqual(parseStockFeeAndTax('+5', 'sell'), {
    valid: false,
    message: STOCK_FEE_TAX_FORMAT_ERROR,
  });
  assert.deepEqual(parseStockFeeAndTax('abc', 'buy'), {
    valid: false,
    message: STOCK_FEE_TAX_FORMAT_ERROR,
  });

  // Dividend accepts single non-negative number only
  assert.deepEqual(parseStockFeeAndTax('10', 'dividend'), { valid: true, fee: 10, tax: 0 });
  assert.equal(parseStockFeeAndTax('10+5', 'dividend').valid, false);
  assert.equal(parseStockFeeAndTax('-1', 'dividend').valid, false);

  // Legacy edit formatting
  assert.equal(formatStockFeeTaxInput(20, 5, 'sell'), '20+5');
  assert.equal(formatStockFeeTaxInput(20, 0, 'buy'), '20');
  assert.equal(formatStockFeeTaxInput(0, 5, 'sell'), '0+5');
  assert.equal(formatStockFeeTaxInput(0, 0, 'buy'), '');
  assert.equal(formatStockFeeTaxInput(10, 0, 'dividend'), '10');
});

test('computeSettlementDate skips only weekends and linked transactions sync date on settleDays or trade date update', () => {
  // Friday 2026-12-25
  assert.equal(computeSettlementDate('2026-12-25', 1), '2026-12-28'); // Monday
  assert.equal(computeSettlementDate('2026-12-25', 2), '2026-12-29'); // Tuesday
  // Saturday 2026-12-26
  assert.equal(computeSettlementDate('2026-12-26', 1), '2026-12-28'); // Monday
  assert.equal(computeSettlementDate('2026-12-26', 2), '2026-12-29'); // Tuesday
  // Sunday 2026-12-27
  assert.equal(computeSettlementDate('2026-12-27', 1), '2026-12-28'); // Monday
  assert.equal(computeSettlementDate('2026-12-27', 2), '2026-12-29'); // Tuesday

  // Linked transaction date syncing without duplication
  const initialAccounts: Account[] = [
    { id: 'sec', name: '投資證券', type: '投資證券', balance: 500000, currency: 'TWD' },
  ];
  const trade: StockTrade = {
    id: 'st-settle',
    symbol: '2330',
    name: '台積電',
    date: '2026-12-25', // Friday
    side: 'buy',
    shares: 10,
    price: 1000,
    fee: 20,
    tax: 5,
    settleDays: 2,
    createdAt: '2026-12-25T09:00:00Z',
  };
  const payload = createLinkedStockTransactionPayload(trade, 'sec');
  assert.ok(payload);
  assert.equal(payload.date, '2026-12-29');
  assert.equal(payload.amount, 10025);
  assert.equal(payload.note, '2330 台積電 買入 10 股 @ 1000（含手續費 20、稅 5）');

  const initialTx: Transaction = {
    ...payload,
    id: 'tx-settle-1',
    stockTradeId: 'st-settle',
    createdAt: '2026-12-25T09:00:01Z',
  };
  let state = addStockTradeWithLinkedLocal(
    { accounts: initialAccounts, transactions: [], stockTrades: [] },
    trade,
    initialTx
  );
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].date, '2026-12-29');

  // Switch settleDays 2 -> 1 (in-place update, no duplicate)
  state = updateStockTradeWithLinkedLocal(state, { ...trade, settleDays: 1 }, 'sec');
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].id, 'tx-settle-1');
  assert.equal(state.transactions[0].date, '2026-12-28');

  // Change trade date to Saturday 2026-12-26 with T+2 -> Tuesday 2026-12-29
  state = updateStockTradeWithLinkedLocal(
    state,
    { ...trade, date: '2026-12-26', settleDays: 2 },
    'sec'
  );
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].id, 'tx-settle-1');
  assert.equal(state.transactions[0].date, '2026-12-29');
  assert.equal(state.accounts[0].balance, 489975);
});

test('editing a transaction in local mode accurately reverses old impact and applies updated account/type/amount', () => {
  const initialAccounts: Account[] = [
    { id: 'cash', name: '現金', type: '現金', balance: 5000, currency: 'TWD' },
    { id: 'bank', name: '銀行', type: '銀行活存', balance: 10000, currency: 'TWD' },
  ];
  const oldTx: Transaction = {
    id: 'tx-edit',
    date: '2026-12-01',
    type: 'expense',
    amount: 400,
    fee: 0,
    accountId: 'cash',
    category: '吃',
    createdAt: '',
  };
  const afterOld = applyTransactionToAccounts(initialAccounts, oldTx, 1);
  assert.equal(afterOld.find((a) => a.id === 'cash')!.balance, 4600);

  // Edit to transfer 1000 + fee 15 from bank -> cash
  const newTx: Transaction = {
    id: 'tx-edit',
    date: '2026-12-01',
    type: 'transfer',
    amount: 1000,
    fee: 15,
    accountId: 'bank',
    toAccountId: 'cash',
    category: '帳戶互轉',
    createdAt: '',
  };
  const afterEdit = applyTransactionToAccounts(
    applyTransactionToAccounts(afterOld, oldTx, -1),
    newTx,
    1
  );
  assert.equal(afterEdit.find((a) => a.id === 'cash')!.balance, 6000);
  assert.equal(afterEdit.find((a) => a.id === 'bank')!.balance, 8985);
});

test('parseJsonBackup round-trips buildJsonBackup and rejects malformed payloads', () => {
  const sample: LifeOSData = {
    theme: 'light',
    timeBlocks: [
      {
        id: 'b1',
        date: '2026-12-01',
        kind: 'plan',
        title: '規劃',
        category: '深度工作',
        startSlot: 18,
        endSlot: 20,
        createdAt: '2026-12-01T00:00:00Z',
      },
    ],
    accounts: [
      { id: 'a1', name: '銀行', type: '銀行活存', balance: 50000, currency: 'TWD' },
    ],
    transactions: [
      {
        id: 'tx1',
        date: '2026-12-01',
        type: 'expense',
        amount: 250,
        accountId: 'a1',
        category: '吃',
        createdAt: '2026-12-01T01:00:00Z',
      },
    ],
    stockTrades: [
      {
        id: 'st1',
        symbol: '0056',
        name: '元大高股息',
        date: '2026-12-02',
        side: 'dividend',
        shares: 1000,
        price: 1.07,
        fee: 10,
        tax: 0,
        createdAt: '2026-12-02T01:00:00Z',
      },
    ],
    stockPrices: { '0056': 37.5 },
    reflections: {
      '2026-12-01': {
        date: '2026-12-01',
        mood: '極佳',
        focusScore: 5,
        highlights: '順利完成',
        timeReview: '穩定',
        tomorrowMit: '繼續推進',
        updatedAt: '2026-12-01T10:00:00Z',
      },
    },
  };

  const json = buildJsonBackup(sample, '2026-12-02T12:00:00Z');
  const parsed = parseJsonBackup(json);
  assert.equal(parsed.accounts.length, 1);
  assert.equal(parsed.transactions.length, 1);
  assert.equal(parsed.timeBlocks.length, 1);
  assert.equal(parsed.stockTrades.length, 1);
  assert.equal(parsed.stockTrades[0].side, 'dividend');
  assert.equal(parsed.stockPrices['0056'], 37.5);
  assert.equal(parsed.reflections.length, 1);

  const csv = buildCsvBackup(sample);
  assert.ok(csv.includes('現金股利'));

  assert.throws(() => parseJsonBackup('not-json'), /JSON 格式無效/);
  assert.throws(() => parseJsonBackup('{"foo": 123}'), /找不到可識別/);
});

test('ExcelJS parses .xlsx statement workbook rows cleanly for StatementImportModal', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('對帳單');
  ws.addRow(['交易日期', '消費明細', '支出金額', '退款金額']);
  ws.addRow(['114/06/15', '星巴克咖啡', 165, '']);
  ws.addRow([new Date('2025-07-02T00:00:00Z'), '刷卡現金回饋', '', 88]);

  const buffer = await wb.xlsx.writeBuffer();
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(buffer);
  const sheet = loaded.worksheets[0];
  assert.ok(sheet);
  assert.equal(sheet.rowCount, 3);
  assert.equal(sheet.getRow(2).getCell(2).value, '星巴克咖啡');
  assert.equal(sheet.getRow(2).getCell(3).value, 165);
});

test('linked stock trade lifecycle keeps account balances accurate across add, edit, unlink, and delete', () => {
  const initialAccounts: Account[] = [
    { id: 'sec', name: '投資證券', type: '投資證券', balance: 500000, currency: 'TWD' },
    { id: 'bank', name: '銀行活存', type: '銀行活存', balance: 100000, currency: 'TWD' },
  ];

  // 1. 新增連動買入：2330 100 股 @ 1000 + fee 85 => 扣款 100,085
  const trade1: StockTrade = {
    id: 'st1',
    symbol: '2330',
    name: '台積電',
    date: '2026-12-01',
    side: 'buy',
    shares: 100,
    price: 1000,
    fee: 85,
    tax: 0,
    createdAt: '2026-12-01T09:00:00Z',
  };
  const payload1 = createLinkedStockTransactionPayload(trade1, 'sec');
  assert.ok(payload1);
  assert.equal(payload1.stockTradeId, 'st1');
  const linkedTx1: Transaction = {
    ...payload1,
    id: 'tx_link_1',
    createdAt: '2026-12-01T09:00:01Z',
  };

  let state = addStockTradeWithLinkedLocal(
    { accounts: initialAccounts, transactions: [], stockTrades: [] },
    trade1,
    linkedTx1
  );
  assert.equal(state.accounts.find((a) => a.id === 'sec')!.balance, 399915);
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].stockTradeId, 'st1');

  // 2a. 編輯已連動的股票交易（改價格 1050、手續費 90，並更換為 bank 帳戶）：不可新增第二筆，應原地更新並同步兩帳戶餘額
  const editedTrade1: StockTrade = {
    ...trade1,
    price: 1050,
    fee: 90,
  };
  state = updateStockTradeWithLinkedLocal(state, editedTrade1, 'bank');
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].id, 'tx_link_1');
  assert.equal(state.transactions[0].accountId, 'bank');
  assert.equal(state.transactions[0].amount, 105090);
  // sec 應完全還原回 500,000；bank 應扣款 105,090 => -5,090
  assert.equal(state.accounts.find((a) => a.id === 'sec')!.balance, 500000);
  assert.equal(state.accounts.find((a) => a.id === 'bank')!.balance, -5090);

  // 3. 取消連動（編輯時取消勾選）：應刪除該筆連動交易並完全還原 bank 餘額
  state = updateStockTradeWithLinkedLocal(state, editedTrade1, undefined);
  assert.equal(state.transactions.length, 0);
  assert.equal(state.stockTrades.length, 1);
  assert.equal(state.accounts.find((a) => a.id === 'sec')!.balance, 500000);
  assert.equal(state.accounts.find((a) => a.id === 'bank')!.balance, 100000);

  // 2b. 原本沒連動，編輯時重新勾選連動 sec 帳戶：應新增一筆連動交易並扣款
  const reLinkedPayload = createLinkedStockTransactionPayload(editedTrade1, 'sec');
  assert.ok(reLinkedPayload);
  const reLinkedTx: Transaction = {
    ...reLinkedPayload,
    id: 'tx_link_2',
    createdAt: '2026-12-01T10:00:00Z',
  };
  state = updateStockTradeWithLinkedLocal(state, editedTrade1, 'sec', reLinkedTx);
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].stockTradeId, 'st1');
  assert.equal(state.accounts.find((a) => a.id === 'sec')!.balance, 394910);

  // 4. 刪除股票交易：連動交易一併刪除，帳戶餘額還原至初始值 500,000
  state = deleteStockTradeWithLinkedLocal(state, 'st1');
  assert.equal(state.stockTrades.length, 0);
  assert.equal(state.transactions.length, 0);
  assert.equal(state.accounts.find((a) => a.id === 'sec')!.balance, 500000);
  assert.equal(state.accounts.find((a) => a.id === 'bank')!.balance, 100000);
});

test('parseJsonBackup preserves stockTradeId on linked transactions', () => {
  const sample: LifeOSData = {
    theme: 'light',
    timeBlocks: [],
    accounts: [{ id: 'sec', name: '投資證券', type: '投資證券', balance: 400000, currency: 'TWD' }],
    transactions: [
      {
        id: 'tx_stock_1',
        date: '2026-12-01',
        type: 'expense',
        amount: 100085,
        fee: 0,
        accountId: 'sec',
        stockTradeId: 'st_linked_1',
        category: '投資交易',
        note: '2330 買入',
        createdAt: '2026-12-01T01:00:00Z',
      },
    ],
    stockTrades: [
      {
        id: 'st_linked_1',
        symbol: '2330',
        name: '台積電',
        date: '2026-12-01',
        side: 'buy',
        shares: 100,
        price: 1000,
        fee: 85,
        tax: 0,
        createdAt: '2026-12-01T01:00:00Z',
      },
    ],
    stockPrices: {},
    reflections: {},
  };

  const json = buildJsonBackup(sample, '2026-12-02T12:00:00Z');
  const parsed = parseJsonBackup(json);
  assert.equal(parsed.transactions[0].stockTradeId, 'st_linked_1');
});

test('deleteAccountWithModeLocal purge handles normal transactions and restores counterparty transfer balances', () => {
  const accounts: Account[] = [
    { id: 'bank', name: '國泰活存', type: '銀行活存', balance: 50000, currency: 'TWD' },
    { id: 'cash', name: '隨身錢包', type: '現金', balance: 3000, currency: 'TWD' },
    { id: 'savings', name: '台新儲蓄', type: '銀行活存', balance: 20000, currency: 'TWD' },
  ];

  // bank 薪資 +50000、bank->cash 轉帳 5000 (fee 15)、savings->bank 轉帳 10000 (fee 10)、cash 餐費 -500
  const transactions: Transaction[] = [
    {
      id: 'tx-inc',
      date: '2026-12-01',
      type: 'income',
      amount: 50000,
      accountId: 'bank',
      category: '薪資收入',
      createdAt: '2026-12-01T01:00:00Z',
    },
    {
      id: 'tx-t1',
      date: '2026-12-02',
      type: 'transfer',
      amount: 5000,
      fee: 15,
      accountId: 'bank',
      toAccountId: 'cash',
      category: '帳戶互轉',
      createdAt: '2026-12-02T01:00:00Z',
    },
    {
      id: 'tx-t2',
      date: '2026-12-03',
      type: 'transfer',
      amount: 10000,
      fee: 10,
      accountId: 'savings',
      toAccountId: 'bank',
      category: '帳戶互轉',
      createdAt: '2026-12-03T01:00:00Z',
    },
    {
      id: 'tx-exp',
      date: '2026-12-04',
      type: 'expense',
      amount: 500,
      accountId: 'cash',
      category: '吃',
      createdAt: '2026-12-04T01:00:00Z',
    },
  ];

  // Purge 國泰活存 (bank)
  const purged = deleteAccountWithModeLocal(accounts, transactions, 'bank', 'purge');
  assert.equal(purged.accounts.length, 2);
  assert.equal(purged.accounts.some((a) => a.id === 'bank'), false);

  // cash 原 3000 收到來自 bank 的 5000 被撤銷 => -2000
  assert.equal(purged.accounts.find((a) => a.id === 'cash')!.balance, 3000 - 5000);
  // savings 原 20000 轉給 bank 的 10000 + 手續費 10 被還原 => 30010
  assert.equal(purged.accounts.find((a) => a.id === 'savings')!.balance, 30010);

  // 僅剩與 bank 無關的 tx-exp
  assert.deepEqual(
    purged.transactions.map((t) => t.id),
    ['tx-exp']
  );

  // 統計同步更新（netWorth = -2000 + 30010 = 28010；monthlyIncome = 0；monthlyExpense = 500）
  const summary = computeFinanceSummary(purged.accounts, purged.transactions, '2026-12');
  assert.equal(summary.netWorth, 28010);
  assert.equal(summary.monthlyIncome, 0);
  assert.equal(summary.monthlyExpense, 500);
});

test('deleteAccountWithModeLocal keep preserves transactions with accountName snapshots, keeps counterparty balances unchanged, and updates netWorth & exports', () => {
  const accounts: Account[] = [
    { id: 'bank', name: '國泰活存', type: '銀行活存', balance: 50000, currency: 'TWD' },
    { id: 'cash', name: '隨身錢包', type: '現金', balance: 8000, currency: 'TWD' },
    { id: 'savings', name: '台新儲蓄', type: '銀行活存', balance: 20000, currency: 'TWD' },
  ];

  const transactions: Transaction[] = [
    {
      id: 'tx-inc',
      date: '2026-12-01',
      type: 'income',
      amount: 50000,
      accountId: 'bank',
      category: '薪資收入',
      createdAt: '2026-12-01T01:00:00Z',
    },
    {
      id: 'tx-exp-bank',
      date: '2026-12-02',
      type: 'expense',
      amount: 1200,
      accountId: 'bank',
      category: '購物',
      createdAt: '2026-12-02T01:00:00Z',
    },
    {
      id: 'tx-t1',
      date: '2026-12-03',
      type: 'transfer',
      amount: 5000,
      fee: 15,
      accountId: 'bank',
      toAccountId: 'cash',
      category: '帳戶互轉',
      createdAt: '2026-12-03T01:00:00Z',
    },
    {
      id: 'tx-t2',
      date: '2026-12-04',
      type: 'transfer',
      amount: 10000,
      fee: 10,
      accountId: 'savings',
      toAccountId: 'bank',
      category: '帳戶互轉',
      createdAt: '2026-12-04T01:00:00Z',
    },
  ];

  const kept = deleteAccountWithModeLocal(accounts, transactions, 'bank', 'keep');

  // 帳戶移除，但另一邊帳戶餘額完全不變
  assert.equal(kept.accounts.length, 2);
  assert.equal(kept.accounts.find((a) => a.id === 'cash')!.balance, 8000);
  assert.equal(kept.accounts.find((a) => a.id === 'savings')!.balance, 20000);

  // 交易全數保留，並設定 null 與快照名稱
  assert.equal(kept.transactions.length, 4);
  const keptInc = kept.transactions.find((t) => t.id === 'tx-inc')!;
  assert.equal(keptInc.accountId, null);
  assert.equal(keptInc.accountName, '國泰活存');
  assert.equal(isDeletedAccountTransaction(keptInc), true);

  const keptTransferOut = kept.transactions.find((t) => t.id === 'tx-t1')!;
  assert.equal(keptTransferOut.accountId, null);
  assert.equal(keptTransferOut.accountName, '國泰活存');
  assert.equal(keptTransferOut.toAccountId, 'cash');
  assert.equal(isDeletedAccountTransaction(keptTransferOut), true);

  const keptTransferIn = kept.transactions.find((t) => t.id === 'tx-t2')!;
  assert.equal(keptTransferIn.accountId, 'savings');
  assert.equal(keptTransferIn.toAccountId, null);
  assert.equal(keptTransferIn.toAccountName, '國泰活存');
  assert.equal(isDeletedAccountTransaction(keptTransferIn), true);

  // 統計：淨資產扣除已刪除帳戶餘額 (8000 + 20000 = 28000)，收支與支出分類仍保留該月所有紀錄（含帳戶互轉）
  const summary = computeFinanceSummary(kept.accounts, kept.transactions, '2026-12');
  assert.equal(summary.netWorth, 28000);
  assert.equal(summary.monthlyIncome, 50000 + 5000 + 10000);
  assert.equal(summary.monthlyExpense, 1200 + 15 + 10 + 5000 + 10000);

  // CSV 與 JSON 匯出匯入皆保留帳戶名稱快照與 accountId=null
  const lifeosAfterKeep: LifeOSData = {
    theme: 'light',
    timeBlocks: [],
    accounts: kept.accounts,
    transactions: kept.transactions,
    stockTrades: [],
    stockPrices: {},
    reflections: {},
  };

  const csv = buildCsvBackup(lifeosAfterKeep);
  assert.ok(csv.includes('國泰活存(已刪除)'));
  assert.ok(csv.includes('隨身錢包'));
  assert.ok(csv.includes('台新儲蓄'));

  const json = buildJsonBackup(lifeosAfterKeep, '2026-12-05T00:00:00Z');
  const parsed = parseJsonBackup(json);
  assert.equal(parsed.transactions.length, 4);
  const parsedInc = parsed.transactions.find((t) => t.id === 'tx-inc')!;
  assert.equal(parsedInc.accountId, null);
  assert.equal(parsedInc.accountName, '國泰活存');
  const parsedT2 = parsed.transactions.find((t) => t.id === 'tx-t2')!;
  assert.equal(parsedT2.accountId, 'savings');
  assert.equal(parsedT2.accountName, '台新儲蓄');
  assert.equal(parsedT2.toAccountId, null);
  assert.equal(parsedT2.toAccountName, '國泰活存');
});

test('editing transfer amount after deleting counterparty account (keep mode) updates surviving account balance accurately', () => {
  // 1. 初始帳戶與轉帳：從 台新儲蓄 ($20,000) 轉帳 $3,000（手續費 $15）到 國泰活存 ($10,000)
  const initialAccounts: Account[] = [
    { id: 'savings', name: '台新儲蓄', type: '銀行活存', balance: 20000, currency: 'TWD' },
    { id: 'bank', name: '國泰活存', type: '銀行活存', balance: 10000, currency: 'TWD' },
  ];
  const initialTransfer: Transaction = {
    id: 'tx-transfer-1',
    date: '2026-12-09',
    type: 'transfer',
    amount: 3000,
    fee: 15,
    accountId: 'savings',
    accountName: '台新儲蓄',
    toAccountId: 'bank',
    toAccountName: '國泰活存',
    category: '帳戶互轉',
    createdAt: '2026-12-09T01:00:00Z',
  };

  const afterTransferAccounts = applyTransactionToAccounts(initialAccounts, initialTransfer, 1);
  assert.equal(afterTransferAccounts.find((a) => a.id === 'savings')!.balance, 16985);
  assert.equal(afterTransferAccounts.find((a) => a.id === 'bank')!.balance, 13000);

  // 2. 刪除對方帳戶「國泰活存」（保留紀錄）：toAccountId 變為 null，來源帳戶餘額不變 ($16,985)
  const kept = deleteAccountWithModeLocal(afterTransferAccounts, [initialTransfer], 'bank', 'keep');
  assert.equal(kept.accounts.length, 1);
  assert.equal(kept.accounts[0].balance, 16985);
  const keptTx = kept.transactions[0];
  assert.equal(keptTx.accountId, 'savings');
  assert.equal(keptTx.toAccountId, null);
  assert.equal(keptTx.toAccountName, '國泰活存');

  // 3. 修改轉帳金額由 $3,000 改為 $5,000（手續費仍為 $15）：
  //    撤銷舊交易（加回 $3,015）並套用新交易（扣除 $5,015），僅更新尚存的來源帳戶 => $20,000 - $5,015 = $14,985
  const editedTx: Transaction = {
    ...keptTx,
    amount: 5000,
  };
  const afterUndo = applyTransactionToAccounts(kept.accounts, keptTx, -1);
  const afterEdit = applyTransactionToAccounts(afterUndo, editedTx, 1);
  assert.equal(afterEdit.find((a) => a.id === 'savings')!.balance, 14985);

  // 4. 反向情境：若刪除來源帳戶（accountId 變為 null）、保留入帳帳戶「國泰活存」，修改金額 $3,000 -> $4,500
  const keptSource = deleteAccountWithModeLocal(afterTransferAccounts, [initialTransfer], 'savings', 'keep');
  const keptInTx = keptSource.transactions[0];
  assert.equal(keptInTx.accountId, null);
  assert.equal(keptInTx.toAccountId, 'bank');
  const editedInTx: Transaction = { ...keptInTx, amount: 4500 };
  const afterInEdit = applyTransactionToAccounts(
    applyTransactionToAccounts(keptSource.accounts, keptInTx, -1),
    editedInTx,
    1
  );
  assert.equal(afterInEdit.find((a) => a.id === 'bank')!.balance, 14500);
});

test('computePasteRange handles normal paste, end-of-day clamping, overlap rejection, no-hover fallback, cross-track, and cross-date', () => {
  const blocks: TimeBlock[] = [
    {
      id: 'b-plan-morning',
      date: '2026-12-07',
      kind: 'plan',
      title: '深度開發',
      category: '深度工作',
      startSlot: 18, // 09:00 - 11:00 (4 slots)
      endSlot: 22,
      createdAt: '2026-12-07T00:00:00Z',
    },
    {
      id: 'b-plan-afternoon',
      date: '2026-12-07',
      kind: 'plan',
      title: '會議',
      category: '會議溝通',
      startSlot: 28, // 14:00 - 15:00 (2 slots)
      endSlot: 30,
      createdAt: '2026-12-07T00:00:00Z',
    },
  ];

  // 1. 一般貼上：滑鼠停在 12:00 (slot 24) 貼上 4 格 (2 小時) 計畫區塊
  const normalPaste = computePasteRange(
    blocks,
    '2026-12-07',
    'plan',
    24,
    { kind: 'plan', startSlot: 18 },
    4
  );
  assert.deepEqual(normalPaste, {
    kind: 'plan',
    range: { startSlot: 24, endSlot: 28 },
    previewRange: { startSlot: 24, endSlot: 28 },
    reason: null,
  });

  // 2. 貼齊結尾：滑鼠在 slot 46 (23:00)，貼上 4 格 (2 小時) 超過 48，起點往前調整至 44 (22:00 - 24:00)
  const clampEndPaste = computePasteRange(
    blocks,
    '2026-12-07',
    'plan',
    46,
    { kind: 'plan', startSlot: 18 },
    4
  );
  assert.deepEqual(clampEndPaste, {
    kind: 'plan',
    range: { startSlot: 44, endSlot: 48 },
    previewRange: { startSlot: 44, endSlot: 48 },
    reason: null,
  });

  // 3. 與既有區塊重疊被拒絕（不自動移位）
  const overlapPaste = computePasteRange(
    blocks,
    '2026-12-07',
    'plan',
    26, // 26..30 與 b-plan-afternoon (28..30) 重疊
    { kind: 'plan', startSlot: 18 },
    4
  );
  assert.equal(overlapPaste.kind, 'plan');
  assert.equal(overlapPaste.range, null);
  assert.deepEqual(overlapPaste.previewRange, { startSlot: 26, endSlot: 30 });
  assert.ok(overlapPaste.reason && overlapPaste.reason.includes('重疊'));

  // 4. 無滑鼠位置（hoverSlot = null）：原位置已被佔用時，使用 findNextAvailableSlot 找最近空檔；若整軌滿檔則失敗
  const noHoverFallback = computePasteRange(
    blocks,
    '2026-12-07',
    null,
    null,
    { kind: 'plan', startSlot: 18 },
    4
  );
  assert.deepEqual(noHoverFallback, {
    kind: 'plan',
    range: { startSlot: 22, endSlot: 26 },
    previewRange: { startSlot: 22, endSlot: 26 },
    reason: null,
  });

  const fullDayBlocks: TimeBlock[] = [
    {
      id: 'b-full',
      date: '2026-12-09',
      kind: 'plan',
      title: '全天佔滿',
      category: '深度工作',
      startSlot: 0,
      endSlot: 48,
      createdAt: '2026-12-09T00:00:00Z',
    },
  ];
  const noSpacePaste = computePasteRange(
    fullDayBlocks,
    '2026-12-09',
    null,
    null,
    { kind: 'plan', startSlot: 18 },
    2
  );
  assert.equal(noSpacePaste.range, null);
  assert.equal(noSpacePaste.previewRange, null);
  assert.ok(noSpacePaste.reason && noSpacePaste.reason.includes('空檔'));

  // 5. 跨軌道（計畫貼成紀錄）：即便 plan 軌 18..22 已有行程，貼到 log 軌 18 仍成功
  const crossTrackPaste = computePasteRange(
    blocks,
    '2026-12-07',
    'log',
    18,
    { kind: 'plan', startSlot: 18 },
    4
  );
  assert.deepEqual(crossTrackPaste, {
    kind: 'log',
    range: { startSlot: 18, endSlot: 22 },
    previewRange: { startSlot: 18, endSlot: 22 },
    reason: null,
  });

  // 6. 跨日期貼上：複製 2026-12-07 的 18..22，切換到 2026-12-08 後無滑鼠位置時直接貼在原起點 18..22
  const crossDatePaste = computePasteRange(
    blocks,
    '2026-12-08',
    null,
    null,
    { kind: 'plan', startSlot: 18 },
    4
  );
  assert.deepEqual(crossDatePaste, {
    kind: 'plan',
    range: { startSlot: 18, endSlot: 22 },
    previewRange: { startSlot: 18, endSlot: 22 },
    reason: null,
  });
});

test('credit card creditLimit is excluded from netWorth, initial balances are excluded from monthly income/expense, and backups preserve creditLimit', () => {
  // 1. 建立信用卡帳戶：信用額度 100,000，已刷未繳 3,500（以負數 balance = -3,500 建帳）
  const bankInitial = createInitialBalancePayload('bank-1', 20000, '2026-12-01');
  const cardInitial = createInitialBalancePayload('cc-1', -3500, '2026-12-01');
  assert.ok(bankInitial);
  assert.ok(cardInitial);
  assert.equal(bankInitial.category, INITIAL_BALANCE_CATEGORY);
  assert.equal(cardInitial.category, INITIAL_BALANCE_CATEGORY);
  assert.equal(cardInitial.type, 'expense');
  assert.equal(cardInitial.amount, 3500);

  let accounts: Account[] = [
    { id: 'bank-1', name: '國泰活存', type: '銀行活存', balance: 0, currency: 'TWD' },
    { id: 'cc-1', name: '玉山信用卡', type: '信用卡', balance: 0, creditLimit: 100000, currency: 'TWD' },
  ];
  const initialTxs: Transaction[] = [
    { ...bankInitial, id: 'tx-init-bank', createdAt: '2026-12-01T00:00:00Z' },
    { ...cardInitial, id: 'tx-init-cc', createdAt: '2026-12-01T00:00:01Z' },
  ];
  accounts = applyTransactionsBatchToAccounts(accounts, initialTxs, 1);

  assert.equal(accounts.find((a) => a.id === 'bank-1')!.balance, 20000);
  assert.equal(accounts.find((a) => a.id === 'cc-1')!.balance, -3500);
  // 可用額度 = creditLimit + balance = 100000 + (-3500) = 96500
  const cc = accounts.find((a) => a.id === 'cc-1')!;
  assert.equal((cc.creditLimit ?? 0) + cc.balance, 96500);

  // 再刷一筆一般消費 1,200
  const spendTx: Transaction = {
    id: 'tx-cc-spend',
    date: '2026-12-05',
    type: 'expense',
    amount: 1200,
    accountId: 'cc-1',
    category: '吃',
    note: '餐廳聚餐',
    createdAt: '2026-12-05T12:00:00Z',
  };
  accounts = applyTransactionToAccounts(accounts, spendTx, 1);
  assert.equal(accounts.find((a) => a.id === 'cc-1')!.balance, -4700);

  const allTxs = [...initialTxs, spendTx];
  const summary = computeFinanceSummary(accounts, allTxs, '2026-12');
  // 2. 驗證信用額度 100,000 不進總淨資產（僅 20,000 - 4,700 = 15,300）
  assert.equal(summary.netWorth, 15300);
  // 3. 驗證「初始餘額」不進每月收入與支出（僅一般消費 1,200 計入支出）
  assert.equal(summary.monthlyIncome, 0);
  assert.equal(summary.monthlyExpense, 1200);
  assert.equal(summary.monthlyNet, -1200);

  const breakdown = computeExpenseBreakdown(allTxs, '2026-12');
  assert.equal(breakdown.totalExpense, 1200);
  assert.equal(breakdown.slices.length, 1);
  assert.equal(breakdown.slices[0].category, '吃');

  // 4. JSON / CSV 備份保留 creditLimit
  const snapshot: LifeOSData = {
    theme: 'light',
    timeBlocks: [],
    accounts,
    transactions: allTxs,
    stockTrades: [],
    stockPrices: {},
    reflections: {},
  };
  const parsed = parseJsonBackup(buildJsonBackup(snapshot, '2026-12-08T00:00:00Z'));
  assert.equal(parsed.accounts.find((a) => a.id === 'cc-1')!.creditLimit, 100000);
  const csv = buildCsvBackup(snapshot);
  assert.ok(csv.includes('信用額度'));
  assert.ok(csv.includes('100000'));

  assert.equal(formatUserAccountLabel('alice@gmail.com'), 'alice');
  assert.equal(formatUserAccountLabel('  bob@lifeos.local  '), 'bob');
  assert.equal(formatUserAccountLabel('charlie'), 'charlie');
});

test('custom categories: default seeding excludes reserved names and validation enforces rules', () => {
  const seeded = ensureDefaultCategories(undefined);
  const expenseNames = getSortedCategoriesByKind(seeded, 'expense').map((c) => c.name);
  const incomeNames = getSortedCategoriesByKind(seeded, 'income').map((c) => c.name);

  assert.deepEqual(expenseNames, [
    '吃',
    '喝',
    '交通',
    '購物',
    '居住',
    '娛樂',
    '投資手續費',
    '軟體訂閱',
    '醫療健康',
    '其他',
  ]);
  assert.deepEqual(incomeNames, [
    '薪資收入',
    '獎金紅利',
    '股息配息',
    '接案收入',
    '退款回饋',
    '其他收入',
  ]);
  assert.ok(!expenseNames.includes(STOCK_TRADE_CATEGORY));
  assert.ok(!incomeNames.includes(STOCK_TRADE_CATEGORY));
  assert.ok(!expenseNames.includes(INITIAL_BALANCE_CATEGORY));
  assert.ok(!expenseNames.includes(BALANCE_ADJUSTMENT_CATEGORY));

  // Existing non-empty categories are preserved without re-seeding
  const customOnly = [seeded[0]];
  assert.equal(ensureDefaultCategories(customOnly), customOnly);

  // Validation checks
  assert.equal(validateCategoryName('expense', '   ', seeded).valid, false);
  assert.equal(validateCategoryName('expense', '1234567890123', seeded).valid, false);
  assert.equal(validateCategoryName('expense', '吃', seeded).valid, false);
  assert.equal(validateCategoryName('expense', '初始餘額', seeded).valid, false);
  assert.equal(validateCategoryName('expense', '餘額校正', seeded).valid, false);
  assert.equal(validateCategoryName('income', '投資交易', seeded).valid, false);

  // Same name allowed across different kinds ('expense' vs 'income')
  const addedExp = addCategoryLocal(seeded, 'expense', '  寵物  ', 'cat-pet');
  assert.equal(addedExp.created.name, '寵物');
  const addedInc = addCategoryLocal(addedExp.categories, 'income', '寵物', 'cat-pet-inc');
  assert.equal(addedInc.created.kind, 'income');
  assert.equal(addedInc.created.name, '寵物');
});

test('custom categories: rename syncs matching transactions by kind and delete supports keep vs reassign modes while protecting fallback', () => {
  const categories = createDefaultCategories();
  const transactions: Transaction[] = [
    {
      id: 't1',
      date: '2026-12-01',
      type: 'expense',
      amount: 120,
      accountId: 'a1',
      category: '喝',
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 't2',
      date: '2026-12-02',
      type: 'expense',
      amount: 85,
      accountId: 'a1',
      category: '喝',
      createdAt: '2026-12-02T00:00:00Z',
    },
    {
      id: 't3',
      date: '2026-12-03',
      type: 'income',
      amount: 500,
      accountId: 'a1',
      category: '退款回饋',
      createdAt: '2026-12-03T00:00:00Z',
    },
  ];

  const drinkCat = categories.find((c) => c.kind === 'expense' && c.name === '喝')!;
  const renamed = renameCategoryWithTransactionsLocal(
    categories,
    transactions,
    drinkCat.id,
    ' 飲品咖啡 '
  );
  assert.equal(renamed.affectedCount, 2);
  assert.equal(
    renamed.categories.find((c) => c.id === drinkCat.id)!.name,
    '飲品咖啡'
  );
  assert.equal(renamed.transactions.find((t) => t.id === 't1')!.category, '飲品咖啡');
  assert.equal(renamed.transactions.find((t) => t.id === 't2')!.category, '飲品咖啡');
  assert.equal(renamed.transactions.find((t) => t.id === 't3')!.category, '退款回饋');

  // Reorder moves '飲品咖啡' up to index 0
  const reordered = reorderCategoryLocal(renamed.categories, drinkCat.id, 'up');
  const sortedExpenseAfterMove = getSortedCategoriesByKind(reordered.categories, 'expense');
  assert.equal(sortedExpenseAfterMove[0].id, drinkCat.id);
  assert.equal(sortedExpenseAfterMove[0].sortOrder, 0);
  assert.equal(sortedExpenseAfterMove[1].sortOrder, 1);

  // Delete with 'keep' preserves old transaction category string
  const deletedKeep = deleteCategoryWithModeLocal(
    reordered.categories,
    renamed.transactions,
    drinkCat.id,
    'keep'
  );
  assert.ok(!deletedKeep.categories.some((c) => c.id === drinkCat.id));
  assert.equal(deletedKeep.transactions.find((t) => t.id === 't1')!.category, '飲品咖啡');

  // Delete with 'reassign' moves old transactions to '其他' / '其他收入'
  const refundCat = categories.find((c) => c.kind === 'income' && c.name === '退款回饋')!;
  const deletedReassign = deleteCategoryWithModeLocal(
    renamed.categories,
    renamed.transactions,
    refundCat.id,
    'reassign'
  );
  assert.equal(deletedReassign.transactions.find((t) => t.id === 't3')!.category, '其他收入');

  // Protected fallback categories ('其他', '其他收入') cannot be deleted
  const otherExp = categories.find((c) => c.kind === 'expense' && c.name === '其他')!;
  const otherInc = categories.find((c) => c.kind === 'income' && c.name === '其他收入')!;
  assert.throws(() =>
    deleteCategoryWithModeLocal(categories, transactions, otherExp.id, 'keep')
  );
  assert.throws(() =>
    deleteCategoryWithModeLocal(categories, transactions, otherInc.id, 'keep')
  );
});

test('guessExpenseCategory falls back to 其他 when category is absent, chart colors are deterministic by name, and JSON backup preserves categories', () => {
  // Statement guess falls back when guessed category was deleted/renamed by user
  assert.equal(guessExpenseCategory('STARBUCKS 咖啡', ['吃', '喝', '其他']), '喝');
  assert.equal(guessExpenseCategory('STARBUCKS 咖啡', ['吃', '交通', '其他']), '其他');

  const preview = buildImportPreviewRows(
    [
      {
        日期: '2026-12-01',
        摘要: '星巴克拿鐵',
        支出: '150',
        收入: '',
      },
    ],
    {
      dateCol: '日期',
      noteCol: '摘要',
      expenseCol: '支出',
      incomeCol: '收入',
    },
    '2025-06-01',
    {
      expenseCategories: ['飲食', '其他'],
      incomeCategories: ['薪資收入', '其他收入'],
    }
  );
  assert.equal(preview.rows.length, 1);
  assert.equal(preview.rows[0].category, '其他');

  // Chart color for a given category stays identical regardless of slice ranking/order
  const txsA: Transaction[] = [
    { id: '1', date: '2026-12-01', type: 'expense', amount: 1000, accountId: 'a1', category: '美食', createdAt: '' },
    { id: '2', date: '2026-12-02', type: 'expense', amount: 200, accountId: 'a1', category: '咖啡', createdAt: '' },
  ];
  const txsB: Transaction[] = [
    { id: '1', date: '2026-12-01', type: 'expense', amount: 100, accountId: 'a1', category: '美食', createdAt: '' },
    { id: '2', date: '2026-12-02', type: 'expense', amount: 5000, accountId: 'a1', category: '咖啡', createdAt: '' },
  ];
  const bdA = computeExpenseBreakdown(txsA, '2026-12');
  const bdB = computeExpenseBreakdown(txsB, '2026-12');
  assert.equal(
    bdA.slices.find((s) => s.category === '咖啡')!.color,
    bdB.slices.find((s) => s.category === '咖啡')!.color
  );
  assert.equal(
    bdA.slices.find((s) => s.category === '美食')!.color,
    getCategoryChartColor('美食')
  );

  // JSON backup preserves categories and ignores reserved names if malformed
  const customCats = addCategoryLocal(createDefaultCategories(), 'expense', '毛孩支出', 'cat-pet').categories;
  const snapshot: LifeOSData = {
    theme: 'light',
    timeBlocks: [],
    accounts: [],
    transactions: [],
    categories: customCats,
    stockTrades: [],
    stockPrices: {},
    reflections: {},
  };
  const parsed = parseJsonBackup(buildJsonBackup(snapshot, '2026-12-08T00:00:00Z'));
  assert.equal(parsed.categories.length, customCats.length);
  assert.ok(parsed.categories.some((c) => c.kind === 'expense' && c.name === '毛孩支出'));
});

test('parseMarkdownTables extracts tables, strips formatting, unescapes pipes, and ignores non-table text', () => {
  const md = [
    '# 6 月對帳單摘要',
    '這段是一般說明文字，不應該被當成表格。',
    '',
    '| 日期 | 摘要 | 支出 | 收入 |',
    '| :--- | --- | ---: | ---: |',
    '| 6/15 | **星巴克** [門市](https://example.com) \\| 拿鐵 | `NT$ 165.50` | 0 |',
    '| 06-18 | 退款 \\| 回饋金 | | 88.25 |',
    '',
    '中間文字段落 | 只有一個管線',
    '',
    '| 日期 | 摘要 | 支出 | 收入 |',
    '| --- | --- | --- | --- |',
    '| 2025年6月20日 (五) 14:30 | 全聯購物 | 450.75 | |',
  ].join('\n');

  const tables = parseMarkdownTables(md);
  assert.equal(tables.length, 2);
  assert.equal(canMergeStatementTables(tables), true);

  const merged = mergeStatementTables(tables);
  assert.deepEqual(merged.cols, ['日期', '摘要', '支出', '收入']);
  assert.equal(merged.objects.length, 3);
  assert.equal(merged.objects[0]['摘要'], '星巴克 門市 | 拿鐵');
  assert.equal(merged.objects[0]['支出'], 'NT$ 165.50');
  assert.equal(merged.objects[1]['摘要'], '退款 | 回饋金');
  assert.equal(merged.objects[2]['日期'], '2025年6月20日 (五) 14:30');

  assert.deepEqual(parseMarkdownTables('# 純文字檔案\n沒有任何表格'), []);
});

test('statementImport parses yearless/2-digit/Chinese/weekday dates and preserves 2-decimal amounts', () => {
  assert.equal(parseSpreadsheetDate('6/15', 2026), '2026-06-15');
  assert.equal(parseSpreadsheetDate('06-15', 2025), '2025-06-15');
  assert.equal(parseSpreadsheetDate('6月5日', 2026), '2026-06-05');
  assert.equal(parseSpreadsheetDate('25/06/15'), '2025-06-15');
  assert.equal(parseSpreadsheetDate('2025年6月5日'), '2025-06-05');
  assert.equal(parseSpreadsheetDate('2025/06/05 (四) 14:20'), '2025-06-05');
  assert.equal(parseSpreadsheetDate('無法辨識日期'), null);

  assert.equal(parseAmountValue('125.75'), 125.75);
  assert.equal(parseAmountValue('NT$ 1,234.50'), 1234.5);
  assert.equal(parseAmountValue('(88.25)'), -88.25);
  assert.equal(formatDecimalCurrency(125.5), '$125.5');
  assert.equal(formatDecimalCurrency(1234.75, true), '+$1,234.75');
});

test('statementImport handles default blank minDate, dual-column splitting, single-column polarity, duplicates, and reconciliation summary', () => {
  const mapping = {
    dateCol: '日期',
    noteCol: '明細',
    expenseCol: '支出',
    incomeCol: '收入',
  };

  // No cutoff by default, dual-column > 0 splits into 2 rows, skips subtotal/invalid/zero, detects duplicate
  const result = buildImportPreviewRows(
    [
      { 日期: '2024/12/20', 明細: '早年帳單明細', 支出: '100.50', 收入: '' },
      { 日期: '6/15', 明細: '同列雙欄測試', 支出: '200.25', 收入: '50.75' },
      { 日期: '6/16', 明細: '已知重複消費', 支出: '150', 收入: '' },
      { 日期: '壞日期', 明細: '異常日期列', 支出: '99', 收入: '' },
      { 日期: '6/17', 明細: '零金額列', 支出: '0', 收入: '' },
      { 日期: '', 明細: '本期合計', 支出: '450.75', 收入: '50.75' },
    ],
    mapping,
    '',
    {
      defaultYear: 2026,
      existingTransactions: [
        { date: '2026-06-16', type: 'expense', amount: 150, note: '已知重複消費' },
      ],
    }
  );

  assert.equal(result.rows.length, 4);
  assert.equal(result.rows[0].date, '2024-12-20');
  assert.equal(result.rows[0].amount, 100.5);
  // Dual-column row split into expense + income
  assert.equal(result.rows[1].type, 'expense');
  assert.equal(result.rows[1].amount, 200.25);
  assert.equal(result.rows[2].type, 'income');
  assert.equal(result.rows[2].amount, 50.75);
  // Duplicate defaults to unchecked
  assert.equal(result.rows[3].possibleDuplicate, true);
  assert.equal(result.rows[3].selected, false);

  assert.equal(result.summary.totalSourceRows, 6);
  assert.equal(result.summary.importableCount, 4);
  assert.equal(result.summary.skippedCount, 3);
  assert.equal(result.summary.duplicateCount, 1);
  assert.equal(result.summary.skippedByReason.invalid_date.length, 1);
  assert.equal(result.summary.skippedByReason.zero_or_empty.length, 1);
  assert.equal(result.summary.skippedByReason.subtotal.length, 1);
  assert.equal(result.summary.rawExpenseTotal, 1000.5);
  assert.equal(result.summary.rawIncomeTotal, 101.5);
  assert.equal(result.summary.selectedExpenseTotal, 300.75);
  assert.equal(result.summary.selectedIncomeTotal, 50.75);

  // Single-column polarity: positive as income (withdrawals negative => expense)
  const singleColMapping = {
    dateCol: '日期',
    noteCol: '明細',
    expenseCol: '金額',
    incomeCol: '',
  };
  const singleInc = buildImportPreviewRows(
    [
      { 日期: '6/10', 明細: '薪資存入', 金額: '50000.50' },
      { 日期: '6/11', 明細: 'ATM提款', 金額: '-1000.25' },
    ],
    singleColMapping,
    '',
    { defaultYear: 2026, singleAmountPositiveAs: 'income' }
  );
  assert.equal(singleInc.rows[0].type, 'income');
  assert.equal(singleInc.rows[0].amount, 50000.5);
  assert.equal(singleInc.rows[1].type, 'expense');
  assert.equal(singleInc.rows[1].amount, 1000.25);

  // Header row extraction from matrix with preamble
  const { cols, objects, rowNumbers } = matrixToTableData(
    [
      ['銀行對帳單匯出'],
      ['日期', '摘要', '支出'],
      ['2026/06/01', '咖啡', '120'],
    ],
    1
  );
  assert.deepEqual(cols, ['日期', '摘要', '支出']);
  assert.equal(objects.length, 1);
  assert.deepEqual(rowNumbers, [3]);

  // Headerless matrix: preserves first row as data and infers columns from values
  const headerlessMatrix = [
    ['2026/06/01', '星巴克拿鐵', '165', ''],
    ['2026/06/02', '刷卡回饋', '', '50'],
  ];
  const headerlessIdx = detectHeaderRowIndex(headerlessMatrix);
  assert.equal(headerlessIdx, -1);
  const hlData = matrixToTableData(headerlessMatrix, headerlessIdx);
  assert.deepEqual(hlData.cols, ['欄位 1', '欄位 2', '欄位 3', '欄位 4']);
  assert.equal(hlData.objects.length, 2);
  assert.deepEqual(hlData.rowNumbers, [1, 2]);
  const hlMapping = guessColumnMapping(hlData.cols, hlData.objects);
  assert.equal(hlMapping.dateCol, '欄位 1');
  assert.equal(hlMapping.noteCol, '欄位 2');
  assert.equal(hlMapping.expenseCol, '欄位 3');
});

test('computeDayTradePnL handles single/multiple trades, partial match fee proration, multi-symbol, month filter, dividends, losses, legacy tax, and unmatched trades', () => {
  // 1. No buy/sell pair on same day (cross-day swing trade + dividend only) => empty
  const noMatch = computeDayTradePnL([
    {
      id: 'sw1',
      symbol: '2330',
      name: '台積電',
      date: '2026-12-01',
      side: 'buy',
      shares: 1000,
      price: 1000,
      fee: 855,
      tax: 0,
      createdAt: '2026-12-01T09:00:00Z',
    },
    {
      id: 'sw2',
      symbol: '2330',
      name: '台積電',
      date: '2026-12-02',
      side: 'sell',
      shares: 1000,
      price: 1050,
      fee: 900,
      tax: 0,
      createdAt: '2026-12-02T09:00:00Z',
    },
    {
      id: 'div1',
      symbol: '2330',
      name: '台積電',
      date: '2026-12-01',
      side: 'dividend',
      shares: 1000,
      price: 4,
      fee: 0,
      tax: 0,
      createdAt: '2026-12-01T10:00:00Z',
    },
  ]);
  assert.equal(noMatch.days.length, 0);
  assert.equal(noMatch.bySymbol.length, 0);
  assert.equal(noMatch.summary.tradingDays, 0);
  assert.equal(noMatch.summary.netPnL, 0);

  // 2. Comprehensive multi-day, multi-symbol, partial-match, weighted-average, dividend-ignored, legacy-tax dataset
  const trades: StockTrade[] = [
    // Day 2026-12-05 (2330): Buy 1000 @ 1000 (fee 855) + Buy 2000 @ 1030 (fee 1755) => B=3000, avgBuy=1020, buyFee=2610
    // Sell 1000 @ 1050 (fee 900, legacy tax 1500) => S=1000, avgSell=1050
    // M = min(3000, 1000) = 1000
    // Prorated buyFee = 2610 * (1000/3000) = 870; sellFee = 900; sellTax = 1500 => feesAndTax = 3270
    // Gross diff = 1000 * (1050 - 1020) = 30000 => PnL = 30000 - 3270 = 26730
    {
      id: 'd1-s1',
      symbol: '2330',
      name: '台積電',
      date: '2026-12-05',
      side: 'sell', // intentionally placed before buys to verify order-independence
      shares: 1000,
      price: 1050,
      fee: 900,
      tax: 1500,
      createdAt: '2026-12-05T09:05:00Z',
    },
    {
      id: 'd1-b1',
      symbol: '2330',
      name: '台積電',
      date: '2026-12-05',
      side: 'buy',
      shares: 1000,
      price: 1000,
      fee: 855,
      tax: 0,
      createdAt: '2026-12-05T09:10:00Z',
    },
    {
      id: 'd1-b2',
      symbol: '2330',
      name: '台積電',
      date: '2026-12-05',
      side: 'buy',
      shares: 2000,
      price: 1030,
      fee: 1755,
      tax: 0,
      createdAt: '2026-12-05T10:00:00Z',
    },
    // Dividend on same day must be ignored
    {
      id: 'd1-div',
      symbol: '2330',
      name: '台積電',
      date: '2026-12-05',
      side: 'dividend',
      shares: 1000,
      price: 4,
      fee: 10,
      tax: 0,
      createdAt: '2026-12-05T11:00:00Z',
    },
    // Day 2026-12-05 (2317): multiple sells & buys, losing trade
    // Buy 2000 @ 200 (fee 340); Sell 1000 @ 195 (fee 165, tax 0) + Sell 1000 @ 197 (fee 168, tax 0)
    // B=2000, avgBuy=200; S=2000, avgSell=196; M=2000
    // Gross diff = 2000 * (196 - 200) = -8000; feesAndTax = 340 + 165 + 168 = 673 => PnL = -8673
    {
      id: 'd1-2317-b',
      symbol: '2317',
      name: '鴻海',
      date: '2026-12-05',
      side: 'buy',
      shares: 2000,
      price: 200,
      fee: 340,
      tax: 0,
      createdAt: '2026-12-05T09:30:00Z',
    },
    {
      id: 'd1-2317-s1',
      symbol: '2317',
      name: '鴻海',
      date: '2026-12-05',
      side: 'sell',
      shares: 1000,
      price: 195,
      fee: 165,
      tax: 0,
      createdAt: '2026-12-05T11:30:00Z',
    },
    {
      id: 'd1-2317-s2',
      symbol: '2317',
      name: '鴻海',
      date: '2026-12-05',
      side: 'sell',
      shares: 1000,
      price: 197,
      fee: 168,
      tax: 0,
      createdAt: '2026-12-05T12:00:00Z',
    },
    // Day 2026-12-08 (2317): another losing day (partial sell match: B=1000, S=2000 => M=1000)
    // Buy 1000 @ 210 (fee 180); Sell 2000 @ 205 (fee 350, legacy tax 600)
    // Prorated sellFee = 350 * 0.5 = 175; prorated sellTax = 600 * 0.5 = 300; buyFee = 180 => feesAndTax = 655
    // Gross diff = 1000 * (205 - 210) = -5000 => PnL = -5655
    {
      id: 'd2-2317-b',
      symbol: '2317',
      name: '鴻海',
      date: '2026-12-08',
      side: 'buy',
      shares: 1000,
      price: 210,
      fee: 180,
      tax: 0,
      createdAt: '2026-12-08T09:00:00Z',
    },
    {
      id: 'd2-2317-s',
      symbol: '2317',
      name: '鴻海',
      date: '2026-12-08',
      side: 'sell',
      shares: 2000,
      price: 205,
      fee: 350,
      tax: 600,
      createdAt: '2026-12-08T13:00:00Z',
    },
    // Previous month 2026-11-20 (2454): should be excluded when monthFilter='2026-12'
    // Buy 100 @ 1000 (fee 85); Sell 100 @ 1020 (fee 87, tax 0) => Gross +2000 - 172 = +1828
    {
      id: 'nov-b',
      symbol: '2454',
      name: '聯發科',
      date: '2026-11-20',
      side: 'buy',
      shares: 100,
      price: 1000,
      fee: 85,
      tax: 0,
      createdAt: '2026-11-20T09:00:00Z',
    },
    {
      id: 'nov-s',
      symbol: '2454',
      name: '聯發科',
      date: '2026-11-20',
      side: 'sell',
      shares: 100,
      price: 1020,
      fee: 87,
      tax: 0,
      createdAt: '2026-11-20T10:00:00Z',
    },
  ];

  // Filter to 2026-12
  const dec = computeDayTradePnL(trades, '2026-12');
  assert.equal(dec.days.length, 2);
  // Sorted newest to oldest
  assert.equal(dec.days[0].date, '2026-12-08');
  assert.equal(dec.days[0].stockCount, 1);
  assert.equal(dec.days[0].totalPnL, -5655);
  assert.equal(dec.days[0].items[0].feesAndTax, 655);

  assert.equal(dec.days[1].date, '2026-12-05');
  assert.equal(dec.days[1].stockCount, 2);
  // 2330 (+26730) + 2317 (-8673) = +18057
  assert.equal(dec.days[1].totalPnL, 18057);
  const item2330 = dec.days[1].items.find((it) => it.symbol === '2330')!;
  assert.equal(item2330.matchedShares, 1000);
  assert.equal(item2330.avgBuyPrice, 1020);
  assert.equal(item2330.avgSellPrice, 1050);
  assert.equal(item2330.feesAndTax, 3270);
  assert.equal(item2330.pnl, 26730);

  const item2317 = dec.days[1].items.find((it) => it.symbol === '2317')!;
  assert.equal(item2317.matchedShares, 2000);
  assert.equal(item2317.avgBuyPrice, 200);
  assert.equal(item2317.avgSellPrice, 196);
  assert.equal(item2317.feesAndTax, 673);
  assert.equal(item2317.pnl, -8673);

  // Summary: 1 win day (18057), 1 loss day (-5655), net = 12402, winRate = 50%
  assert.equal(dec.summary.tradingDays, 2);
  assert.equal(dec.summary.winDays, 1);
  assert.equal(dec.summary.lossDays, 1);
  assert.equal(dec.summary.winRate, 50);
  assert.equal(dec.summary.totalProfit, 18057);
  assert.equal(dec.summary.totalLoss, 5655);
  assert.equal(dec.summary.netPnL, 12402);

  // By symbol: 2330 (+26730, 1 day), 2317 (-8673 + -5655 = -14328, 2 days)
  const sym2330 = dec.bySymbol.find((s) => s.symbol === '2330')!;
  const sym2317 = dec.bySymbol.find((s) => s.symbol === '2317')!;
  assert.equal(sym2330.totalPnL, 26730);
  assert.equal(sym2330.dayCount, 1);
  assert.equal(sym2317.totalPnL, -14328);
  assert.equal(sym2317.dayCount, 2);

  // Filter to 2026-11
  const nov = computeDayTradePnL(trades, '2026-11');
  assert.equal(nov.days.length, 1);
  assert.equal(nov.summary.netPnL, 1828);
  assert.equal(nov.summary.winRate, 100);

  // Available months + monthly bar points + display formatting
  assert.deepEqual(buildDayTradeAvailableMonths(trades, '2026-12'), [
    '2026-12',
    '2026-11',
  ]);
  const decBars = buildMonthlyDayTradeBars(dec.days, '2026-12');
  assert.equal(decBars.length, 31);
  assert.equal(decBars[0].pnl, null); // 2026-12-01 has no day trade
  assert.equal(decBars[4].pnl, 18057); // 2026-12-05
  assert.equal(decBars[7].pnl, -5655); // 2026-12-08

  assert.equal(formatDayTradeIntCurrency(12402.4), '+$12,402');
  assert.equal(formatDayTradeIntCurrency(-5655.6), '-$5,656');
  assert.equal(formatDayTradeIntCurrency(0.2), '$0');
});

import { loadLocalData, storageService } from '../services/storageService';

test('computeStockPortfolio handles long-term holdings at cost, excludes them from unrealized P&L and return denominator, and avoids NaN when all are long-term', () => {
  const trades: StockTrade[] = [
    {
      id: 'lt-1',
      symbol: '2330',
      name: '台積電',
      date: '2026-10-01',
      side: 'buy',
      shares: 100,
      price: 1000,
      fee: 100, // totalCost = 100100
      tax: 0,
      createdAt: '2026-10-01T09:00:00Z',
    },
    {
      id: 'lt-div',
      symbol: '2330',
      name: '台積電',
      date: '2026-10-15',
      side: 'dividend',
      shares: 100,
      price: 4, // net dividend = 400
      fee: 0,
      tax: 0,
      createdAt: '2026-10-15T09:00:00Z',
    },
    {
      id: 'st-1',
      symbol: '2317',
      name: '鴻海',
      date: '2026-10-05',
      side: 'buy',
      shares: 200,
      price: 200,
      fee: 50, // totalCost = 40050
      tax: 0,
      createdAt: '2026-10-05T09:00:00Z',
    },
  ];
  const prices = { '2330': 1200, '2317': 250 }; // 2317 MV = 50000 => unrealized +9950

  // 1. None marked long-term => matches baseline calculation identically
  const baseline = computeStockPortfolio(trades, prices);
  const emptySetResult = computeStockPortfolio(trades, prices, new Set());
  assert.deepEqual(emptySetResult, baseline);
  assert.equal(baseline.longTermCount, 0);
  assert.equal(baseline.totalInvested, 140150);
  assert.equal(baseline.totalMarketValue, 120000 + 50000);
  assert.equal(baseline.totalUnrealizedPnL, 19900 + 9950);
  assert.equal(baseline.totalRealizedPnL, 400);
  assert.equal(baseline.totalReturn, 29850 + 400);

  // 2. Mark 2330 as long-term => MV at cost (100100), excluded from unrealized P&L & denominator
  const oneLongTerm = computeStockPortfolio(trades, prices, new Set(['2330']));
  assert.equal(oneLongTerm.longTermCount, 1);
  assert.equal(oneLongTerm.totalInvested, 140150);
  assert.equal(oneLongTerm.totalMarketValue, 100100 + 50000);
  assert.equal(oneLongTerm.totalUnrealizedPnL, 9950);
  assert.equal(oneLongTerm.unrealizedInvested, 40050);
  assert.ok(Math.abs(oneLongTerm.totalUnrealizedReturnPct - (9950 / 40050) * 100) < 1e-9);
  assert.equal(oneLongTerm.totalRealizedPnL, 400);
  assert.equal(oneLongTerm.totalReturn, 9950 + 400);

  const tsmcHolding = oneLongTerm.holdings.find((h) => h.symbol === '2330')!;
  assert.equal(tsmcHolding.isLongTerm, true);
  assert.equal(tsmcHolding.marketValue, 100100);
  assert.equal(tsmcHolding.unrealizedPnL, 0);
  assert.equal(tsmcHolding.unrealizedReturnPct, 0);
  // Existing custom price is still preserved on holding / prices map
  assert.equal(tsmcHolding.currentPrice, 1200);

  const honhaiHolding = oneLongTerm.holdings.find((h) => h.symbol === '2317')!;
  assert.equal(honhaiHolding.isLongTerm, false);
  assert.equal(honhaiHolding.marketValue, 50000);
  assert.equal(honhaiHolding.unrealizedPnL, 9950);

  // 3. All holdings marked long-term => unrealizedPnL=0, returnPct=0, no NaN
  const allLongTerm = computeStockPortfolio(trades, prices, new Set(['2330', '2317']));
  assert.equal(allLongTerm.longTermCount, 2);
  assert.equal(allLongTerm.totalInvested, 140150);
  assert.equal(allLongTerm.totalMarketValue, 140150);
  assert.equal(allLongTerm.totalUnrealizedPnL, 0);
  assert.equal(allLongTerm.unrealizedInvested, 0);
  assert.equal(allLongTerm.totalUnrealizedReturnPct, 0);
  assert.equal(Number.isNaN(allLongTerm.totalUnrealizedReturnPct), false);
  assert.equal(allLongTerm.totalRealizedPnL, 400);
  assert.equal(allLongTerm.totalReturn, 400);
});

test('stockSettings supports legacy data without stockSettings field, local upsert, and JSON backup round-trip', async () => {
  // 1. Legacy JSON backup missing stockSettings parses cleanly with []
  const legacyBackupJson = JSON.stringify({
    version: '1.0',
    data: {
      accounts: [],
      transactions: [],
      schedules: [],
      stocks: [],
      stockPrices: { '2330': 1050 },
      reflections: [],
    },
  });
  const parsedLegacy = parseJsonBackup(legacyBackupJson);
  assert.deepEqual(parsedLegacy.stockSettings, []);

  // 2. Backup round-trip preserves stockSettings
  const sampleWithSettings: LifeOSData = {
    theme: 'light',
    timeBlocks: [],
    accounts: [],
    transactions: [],
    stockTrades: [],
    stockPrices: { '2330': 1065, '0050': 194.2 },
    stockSettings: [
      { symbol: '0050', isLongTerm: true },
      { symbol: '2330', isLongTerm: false },
    ],
    reflections: {},
  };
  const roundTrip = parseJsonBackup(buildJsonBackup(sampleWithSettings));
  assert.deepEqual(roundTrip.stockSettings, [
    { symbol: '0050', isLongTerm: true },
    { symbol: '2330', isLongTerm: false },
  ]);

  // 3. Legacy localStorage payload missing stockSettings loads safely as [] and supports upsertStockSetting
  const store = new Map<string, string>();
  const legacyLocalPayload = {
    theme: 'light',
    timeBlocks: [],
    accounts: [],
    transactions: [],
    stockTrades: [],
    stockPrices: { '2330': 1000 },
    reflections: {},
  };
  store.set('lifeos_v1_data', JSON.stringify(legacyLocalPayload));

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
    },
  };

  try {
    const loadedLegacy = loadLocalData();
    assert.deepEqual(loadedLegacy.stockSettings, []);

    await storageService.upsertStockSetting('0050', true, null);
    await storageService.upsertStockSetting('2330', false, null);
    await storageService.upsertStockSetting('0050', false, null);

    const fetched = await storageService.fetchStockSettings(null);
    assert.deepEqual(fetched, [
      { symbol: '0050', isLongTerm: false },
      { symbol: '2330', isLongTerm: false },
    ]);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('datePicker daysInMonth handles standard months and leap years (400-year & 100-year rules)', () => {
  assert.equal(daysInMonth(2026, 1), 31);
  assert.equal(daysInMonth(2026, 4), 30);
  assert.equal(daysInMonth(2025, 2), 28);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2000, 2), 29);
  assert.equal(daysInMonth(1900, 2), 28);
});

test('datePicker reconcileDateParts clamps overflowing days (e.g. 1/31 -> Feb 28/29, 3/31 -> Apr 30)', () => {
  assert.equal(reconcileDateParts(2025, 2, 31), '2025-02-28');
  assert.equal(reconcileDateParts(2024, 2, 31), '2024-02-29');
  assert.equal(reconcileDateParts(2026, 4, 31), '2026-04-30');
  assert.equal(clampDate('2025-02-31'), '2025-02-28');
  assert.equal(clampDate('2024-02-30'), '2024-02-29');
});

test('datePicker buildMonthList, buildDayList, and reconcile respect min/max bounds', () => {
  assert.deepEqual(
    buildMonthList(2025, '2025-06', '2026-03'),
    [6, 7, 8, 9, 10, 11, 12]
  );
  assert.deepEqual(buildMonthList(2026, '2025-06', '2026-03'), [1, 2, 3]);
  assert.deepEqual(buildMonthList(2024, '2025-06', '2026-03'), []);

  assert.deepEqual(
    buildDayList(2025, 6, '2025-06-15', '2025-06-20'),
    [15, 16, 17, 18, 19, 20]
  );
  assert.deepEqual(
    buildDayList(2024, 2, '2024-02-26', '2024-03-05'),
    [26, 27, 28, 29]
  );

  // Switching year to min year clamps out-of-range month/day to nearest legal bound
  assert.equal(reconcileMonthParts(2025, 3, '2025-06', '2026-12'), '2025-06');
  assert.equal(
    reconcileDateParts(2025, 6, 5, '2025-06-15', '2026-12-31'),
    '2025-06-15'
  );
  assert.equal(
    reconcileDateParts(2026, 12, 31, '2025-06-15', '2026-12-20'),
    '2026-12-20'
  );
});

test('datePicker buildYearList uses [current-10..current+5], auto-expands, and respects min/max', () => {
  const defaultYears = buildYearList(2026);
  assert.equal(defaultYears[0], 2016);
  assert.equal(defaultYears[defaultYears.length - 1], 2031);

  const expandedForValue = buildYearList(2026, undefined, undefined, '2005-03-10');
  assert.equal(expandedForValue[0], 2005);
  assert.equal(expandedForValue[expandedForValue.length - 1], 2031);

  const expandedFuture = buildYearList(2026, undefined, undefined, '2040-01-01');
  assert.equal(expandedFuture[0], 2016);
  assert.equal(expandedFuture[expandedFuture.length - 1], 2040);

  const bounded = buildYearList(2026, '2025-06', '2026-12', '2026-08');
  assert.deepEqual(bounded, [2025, 2026]);

  const expandedMin = buildYearList(2026, '2010-01-01', undefined, '2026-12-08');
  assert.equal(expandedMin[0], 2010);
  assert.equal(expandedMin[expandedMin.length - 1], 2031);
});

test('datePicker formatDateLabel and formatMonthPickerLabel format labels and weekdays accurately', () => {
  assert.equal(formatDateLabel('2026-12-08'), '2026/12/08 週二');
  assert.equal(formatDateLabel('2024-02-29'), '2024/02/29 週四');
  assert.equal(formatDateLabel('2026-12-06'), '2026/12/06 週日');
  assert.equal(formatMonthPickerLabel('2026-12'), '2026 年 12 月');
});

test('dayTradeReflection helpers format compact P&L, pick default dates, build calendar cells, and track pending/orphan notes', () => {
  assert.equal(formatDayTradeCompactPnL(0), '0');
  assert.equal(formatDayTradeCompactPnL(4960), '+4,960');
  assert.equal(formatDayTradeCompactPnL(-4960), '-4,960');
  assert.equal(formatDayTradeCompactPnL(12400), '+1.2萬');
  assert.equal(formatDayTradeCompactPnL(-34500), '-3.5萬');

  const monthDays = [
    {
      date: '2026-12-03',
      stockCount: 1,
      totalPnL: 4960,
      items: [
        {
          date: '2026-12-03',
          symbol: '2330',
          name: '台積電',
          buyShares: 1000,
          sellShares: 1000,
          matchedShares: 1000,
          avgBuyPrice: 1000,
          avgSellPrice: 1006,
          feesAndTax: 1040,
          pnl: 4960,
        },
      ],
    },
    {
      date: '2026-12-10',
      stockCount: 1,
      totalPnL: -12400,
      items: [
        {
          date: '2026-12-10',
          symbol: '2317',
          name: '鴻海',
          buyShares: 2000,
          sellShares: 2000,
          matchedShares: 2000,
          avgBuyPrice: 200,
          avgSellPrice: 194,
          feesAndTax: 400,
          pnl: -12400,
        },
      ],
    },
  ];

  // Default date selection priority: today in month -> latest day-trade date -> 1st of month
  assert.equal(
    getDefaultDayTradeReflectionDate('2026-12', '2026-12-09', monthDays),
    '2026-12-09'
  );
  assert.equal(
    getDefaultDayTradeReflectionDate('2026-12', '2027-01-05', monthDays),
    '2026-12-10'
  );
  assert.equal(
    getDefaultDayTradeReflectionDate('2026-11', '2027-01-05', []),
    '2026-11-01'
  );

  const reflections: Record<string, DayTradeReflection> = {
    '2026-12-03': {
      date: '2026-12-03',
      mood: '極佳',
      disciplineScore: 5,
      why: '早盤突破開盤高點順勢做多',
      symbolNotes: {
        '2330': '量縮回測均價進場',
        '2603': '舊的紀錄（後來刪除該筆當沖）',
      },
      review: '停利點執行到位',
      improvement: '維持相同節奏',
      updatedAt: '2026-12-03T14:00:00Z',
    },
    '2026-11-28': {
      date: '2026-11-28',
      mood: '平穩',
      disciplineScore: 3,
      why: '十一月紀錄',
      symbolNotes: {},
      review: '',
      improvement: '',
      updatedAt: '2026-11-28T14:00:00Z',
    },
  };

  // Calendar cells combine P&L and reflection marker
  const cells = buildDayTradeCalendarCells('2026-12', monthDays, reflections);
  const dec03 = cells.find((c) => c.date === '2026-12-03')!;
  const dec10 = cells.find((c) => c.date === '2026-12-10')!;
  const dec15 = cells.find((c) => c.date === '2026-12-15')!;
  assert.equal(dec03.hasDayTrade, true);
  assert.equal(dec03.pnlLabel, '+4,960');
  assert.equal(dec03.hasReflection, true);
  assert.equal(dec10.hasDayTrade, true);
  assert.equal(dec10.pnlLabel, '-1.2萬');
  assert.equal(dec10.hasReflection, false);
  assert.equal(dec15.hasDayTrade, false);
  assert.equal(dec15.pnlLabel, '·');
  assert.equal(dec15.hasReflection, false);

  // Pending & monthly lists
  const pending = getPendingDayTradeReflectionDates(monthDays, reflections);
  assert.deepEqual(
    pending.map((d) => d.date),
    ['2026-12-10']
  );
  const monthly = getMonthlyDayTradeReflections('2026-12', reflections);
  assert.deepEqual(
    monthly.map((r) => r.date),
    ['2026-12-03']
  );

  // Orphan symbolNotes keys preserved when trade deleted
  assert.deepEqual(
    getOrphanSymbolNoteKeys(reflections['2026-12-03'].symbolNotes, ['2330']),
    ['2603']
  );
  assert.deepEqual(cleanSymbolNotes({ ' 2330 ': ' 測試 ', '2317': '   ' }), {
    '2330': '測試',
  });

  // Blank & equality checks for dirty-state guard
  assert.equal(
    isDayTradeReflectionBlank({
      mood: '平穩',
      disciplineScore: 3,
      why: '   ',
      symbolNotes: { '2330': '  ' },
      review: '',
      improvement: '',
    }),
    true
  );
  assert.equal(
    isDayTradeReflectionBlank({
      mood: '平穩',
      disciplineScore: 4,
      why: '',
      symbolNotes: {},
      review: '',
      improvement: '',
    }),
    false
  );
  assert.equal(
    areDayTradeReflectionsEqual(
      {
        mood: '平穩',
        disciplineScore: 3,
        why: '測試',
        symbolNotes: { '2330': '筆記', '2317': '' },
        review: '',
        improvement: '',
      },
      {
        mood: '平穩',
        disciplineScore: 3,
        why: ' 測試 ',
        symbolNotes: { '2330': '筆記' },
        review: '  ',
        improvement: '',
      }
    ),
    true
  );
});

test('dayTradeReflections supports legacy data without field, local upsert/delete, and JSON/CSV backup round-trip', async () => {
  // 1. Legacy JSON backup missing dayTradeReflections parses cleanly as []
  const legacyBackupJson = JSON.stringify({
    version: '1.0',
    data: {
      accounts: [],
      transactions: [],
      schedules: [],
      stocks: [],
      stockPrices: {},
      reflections: [],
    },
  });
  const parsedLegacy = parseJsonBackup(legacyBackupJson);
  assert.deepEqual(parsedLegacy.dayTradeReflections, []);

  // 2. JSON & CSV backup round-trip preserves dayTradeReflections & symbolNotes
  const sampleReflection: DayTradeReflection = {
    date: '2026-12-05',
    mood: '焦慮',
    disciplineScore: 2,
    why: '追高搶反彈',
    symbolNotes: { '2330': '追在開高瞬間，未等回踩' },
    review: '情緒化下單導致停損擴大',
    improvement: '跌破五分K低點立刻停損，不攤平',
    updatedAt: '2026-12-05T14:30:00Z',
  };
  const sampleData: LifeOSData = {
    theme: 'light',
    timeBlocks: [],
    accounts: [],
    transactions: [],
    stockTrades: [],
    stockPrices: {},
    stockSettings: [],
    reflections: {},
    dayTradeReflections: { '2026-12-05': sampleReflection },
  };
  const parsedRoundTrip = parseJsonBackup(buildJsonBackup(sampleData));
  assert.equal(parsedRoundTrip.dayTradeReflections.length, 1);
  assert.deepEqual(parsedRoundTrip.dayTradeReflections[0], sampleReflection);

  const csv = buildCsvBackup(sampleData);
  assert.ok(csv.includes('當沖反思 DayTradeReflections'));
  assert.ok(csv.includes('追高搶反彈'));

  // 3. Legacy localStorage missing dayTradeReflections loads safely as {} and supports upsert/delete
  const store = new Map<string, string>();
  store.set(
    'lifeos_v1_data',
    JSON.stringify({
      theme: 'light',
      timeBlocks: [],
      accounts: [],
      transactions: [],
      stockTrades: [],
      stockPrices: {},
      reflections: {},
    })
  );

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
    },
  };

  try {
    const loadedLegacy = loadLocalData();
    assert.deepEqual(loadedLegacy.dayTradeReflections, {});

    await storageService.upsertDayTradeReflection(sampleReflection, null);
    const fetched = await storageService.fetchDayTradeReflections(null);
    assert.equal(fetched['2026-12-05']?.why, '追高搶反彈');
    assert.equal(
      fetched['2026-12-05']?.symbolNotes['2330'],
      '追在開高瞬間，未等回踩'
    );

    await storageService.deleteDayTradeReflection('2026-12-05', null);
    const afterDelete = await storageService.fetchDayTradeReflections(null);
    assert.equal(afterDelete['2026-12-05'], undefined);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('categoryMemory normalizeNote and merchantKey handle Shopee variants, fullwidth/halfwidth, dates, and installments', () => {
  const shopeeNotes = [
    '樂購蝦皮－lech 03/03',
    '樂購蝦皮－sunn 03/06',
    '樂購蝦皮股＊xue 03/03',
    '樂購蝦皮股＊台灣彪 02/03',
  ];
  for (const n of shopeeNotes) {
    assert.equal(merchantKey(n), '樂購蝦皮');
  }

  // Fullwidth/halfwidth NFKC, dates, and installments stripped cleanly
  assert.equal(
    normalizeNote('ＰＣｈｏｍｅ　２０２６－１０－２４　（第3期）　3/12 期　分期'),
    'pchome'
  );
  assert.equal(merchantKey('樂購蝦皮股份有限公司／訂單123'), '樂購蝦皮');
  assert.equal(merchantKey('星巴克有限公司_台北門市 2026-10-24'), '星巴克');

  // Prefix rule for merchant keys >= 3 chars
  assert.equal(isSameMerchantKey('星巴克', '星巴克信義'), true);
  assert.equal(isSameMerchantKey('星巴克信義', '星巴克'), true);
  assert.equal(isSameMerchantKey('7', '711'), false);
});

test('categoryMemory exact match picks majority, then most recent, then closest median amount', () => {
  const allowed = ['吃', '喝', '購物', '交通', '其他'];

  // Majority wins
  const memMajority = buildCategoryMemory(
    [
      { type: 'expense', note: '台鐵車票 01/02', category: '交通', amount: 200, date: '2026-10-01', createdAt: '2026-10-01T00:00:00Z' },
      { type: 'expense', note: '台鐵車票 01/03', category: '交通', amount: 220, date: '2026-10-02', createdAt: '2026-10-02T00:00:00Z' },
      { type: 'expense', note: '台鐵車票 01/04', category: '吃', amount: 180, date: '2026-11-01', createdAt: '2026-11-01T00:00:00Z' },
    ],
    { type: 'expense', allowedCategories: allowed }
  );
  const resMajority = suggestCategory('台鐵車票 03/03', 190, memMajority);
  assert.equal(resMajority.category, '交通');
  assert.equal(resMajority.source, 'history-exact');
  assert.equal(resMajority.evidence.matchCount, 2);

  // Tie count -> most recent date wins
  const memRecent = buildCategoryMemory(
    [
      { type: 'expense', note: '便利商店', category: '喝', amount: 50, date: '2026-09-01', createdAt: '2026-09-01T00:00:00Z' },
      { type: 'expense', note: '便利商店', category: '吃', amount: 100, date: '2026-11-15', createdAt: '2026-11-15T00:00:00Z' },
    ],
    { type: 'expense', allowedCategories: allowed }
  );
  const resRecent = suggestCategory('便利商店', 55, memRecent);
  assert.equal(resRecent.category, '吃');
  assert.equal(resRecent.source, 'history-exact');

  // Tie count & same date -> closest median amount wins
  const memMedian = buildCategoryMemory(
    [
      { type: 'expense', note: '百貨專櫃', category: '吃', amount: 180, date: '2026-11-20', createdAt: '2026-11-20T00:00:00Z' },
      { type: 'expense', note: '百貨專櫃', category: '吃', amount: 220, date: '2026-11-20', createdAt: '2026-11-20T00:00:00Z' },
      { type: 'expense', note: '百貨專櫃', category: '購物', amount: 2800, date: '2026-11-20', createdAt: '2026-11-20T00:00:00Z' },
      { type: 'expense', note: '百貨專櫃', category: '購物', amount: 3200, date: '2026-11-20', createdAt: '2026-11-20T00:00:00Z' },
    ],
    { type: 'expense', allowedCategories: allowed }
  );
  assert.equal(suggestCategory('百貨專櫃', 2950, memMedian).category, '購物');
  assert.equal(suggestCategory('百貨專櫃', 210, memMedian).category, '吃');
});

test('categoryMemory merchantKey applies 60% dominance rule and marks split merchants low confidence', () => {
  const allowed = ['吃', '購物', '居家', '其他'];

  // 3/4 (75% >= 60%) => high confidence history-merchant
  const memDominant = buildCategoryMemory(
    [
      { type: 'expense', note: '樂購蝦皮－aaa 01/01', category: '購物', amount: 500, date: '2026-10-01', createdAt: '' },
      { type: 'expense', note: '樂購蝦皮－bbb 01/02', category: '購物', amount: 600, date: '2026-10-02', createdAt: '' },
      { type: 'expense', note: '樂購蝦皮股＊ccc 01/03', category: '購物', amount: 700, date: '2026-10-03', createdAt: '' },
      { type: 'expense', note: '樂購蝦皮－ddd 01/04', category: '吃', amount: 120, date: '2026-10-04', createdAt: '' },
    ],
    { type: 'expense', allowedCategories: allowed }
  );
  const resDom = suggestCategory('樂購蝦皮股＊新賣家 03/03', 130, memDominant);
  assert.equal(resDom.category, '購物');
  assert.equal(resDom.source, 'history-merchant');
  assert.equal(resDom.confidence, 'high');

  // 2/4 (50% < 60%) => closest amount + low confidence
  const memSplit = buildCategoryMemory(
    [
      { type: 'expense', note: '樂購蝦皮－aaa', category: '購物', amount: 1500, date: '2026-10-01', createdAt: '' },
      { type: 'expense', note: '樂購蝦皮－bbb', category: '購物', amount: 1600, date: '2026-10-02', createdAt: '' },
      { type: 'expense', note: '樂購蝦皮－ccc', category: '吃', amount: 120, date: '2026-10-03', createdAt: '' },
      { type: 'expense', note: '樂購蝦皮－ddd', category: '吃', amount: 140, date: '2026-10-04', createdAt: '' },
    ],
    { type: 'expense', allowedCategories: allowed }
  );
  const resSplitLowAmt = suggestCategory('樂購蝦皮－new', 135, memSplit);
  assert.equal(resSplitLowAmt.category, '吃');
  assert.equal(resSplitLowAmt.source, 'history-merchant');
  assert.equal(resSplitLowAmt.confidence, 'low');
  assert.equal(needsCategoryReview({ categorySource: resSplitLowAmt.source, categoryConfidence: resSplitLowAmt.confidence }), true);
});

test('categoryMemory bigram similarity enforces 0.6 threshold cleanly', () => {
  const allowed = ['吃', '購物', '其他'];
  const mem = buildCategoryMemory(
    [
      { type: 'expense', note: '一蘭拉麵台北本店', category: '吃', amount: 350, date: '2026-11-01', createdAt: '' },
    ],
    { type: 'expense', allowedCategories: allowed }
  );

  // Above threshold: 一蘭拉麵台北信義 vs 一蘭拉麵台北本店 => bigrams overlap >= 0.6
  const simHigh = diceCoefficient(
    toCharBigrams(normalizeNote('一蘭拉麵台北信義')),
    toCharBigrams(normalizeNote('一蘭拉麵台北本店'))
  );
  assert.ok(simHigh >= SIMILARITY_THRESHOLD);
  const resHigh = suggestCategory('一蘭拉麵台北信義', 360, mem, () => '其他');
  assert.equal(resHigh.category, '吃');
  assert.equal(resHigh.source, 'history-similar');

  // Below threshold: 一蘭居酒屋台中 => overlap well below 0.6
  const simLow = diceCoefficient(
    toCharBigrams(normalizeNote('一蘭居酒屋台中')),
    toCharBigrams(normalizeNote('一蘭拉麵台北本店'))
  );
  assert.ok(simLow < SIMILARITY_THRESHOLD);
  const resLow = suggestCategory('一蘭居酒屋台中', 360, mem, () => '其他');
  assert.equal(resLow.category, '其他');
  assert.equal(resLow.source, 'fallback');
});

test('categoryMemory excludes deleted/disallowed/reserved categories and isolates income vs expense history', () => {
  const history = [
    { type: 'expense' as const, note: '神秘商店', category: '已刪除分類', amount: 200, date: '2026-11-01', createdAt: '' },
    { type: 'expense' as const, note: '券商扣款', category: '投資交易', amount: 10000, date: '2026-11-02', createdAt: '' },
    { type: 'expense' as const, note: '調整金額', category: '餘額校正', amount: 50, date: '2026-11-03', createdAt: '' },
    { type: 'expense' as const, note: '初始金額', category: '初始餘額', amount: 5000, date: '2026-11-04', createdAt: '' },
    { type: 'income' as const, note: '蝦皮賣場貨款', category: '接案收入', amount: 3000, date: '2026-11-05', createdAt: '' },
  ];

  const expMem = buildCategoryMemory(history, {
    type: 'expense',
    allowedCategories: ['吃', '購物', '其他'],
  });
  const incMem = buildCategoryMemory(history, {
    type: 'income',
    allowedCategories: ['接案收入', '退款回饋', '其他收入'],
  });

  // Deleted & reserved categories were ignored during indexing
  assert.equal(suggestCategory('神秘商店', 200, expMem).source, 'fallback');
  assert.equal(suggestCategory('神秘商店', 200, expMem).category, '其他');
  assert.equal(suggestCategory('券商扣款', 10000, expMem).category, '其他');
  assert.equal(suggestCategory('調整金額', 50, expMem).category, '其他');
  assert.equal(suggestCategory('初始金額', 5000, expMem).category, '其他');

  // Income history does NOT bleed into expense memory, and works cleanly for income
  assert.equal(suggestCategory('蝦皮賣場貨款', 3000, expMem).category, '其他');
  const incRes = suggestCategory('蝦皮賣場貨款', 3000, incMem);
  assert.equal(incRes.category, '接案收入');
  assert.equal(incRes.source, 'history-exact');

  // When candidate is somehow outside allowedCategories, sanitize to 其他
  const strictMem = buildCategoryMemory([], {
    type: 'expense',
    allowedCategories: ['吃', '交通'],
  });
  assert.equal(
    suggestCategory('百貨公司', 500, strictMem, () => '購物').category,
    '其他'
  );
});

test('buildImportPreviewRows falls back to built-in keywords without history and supports batch merchant apply without overwriting manual edits', () => {
  const mapping = {
    dateCol: '日期',
    noteCol: '摘要',
    expenseCol: '支出',
    incomeCol: '收入',
  };
  const rawRows = [
    { 日期: '2026-12-01', 摘要: '星巴克拿鐵', 支出: '150', 收入: '' },
    { 日期: '2026-12-02', 摘要: '樂購蝦皮－aaa 03/03', 支出: '300', 收入: '' },
    { 日期: '2026-12-03', 摘要: '樂購蝦皮－bbb 03/04', 支出: '400', 收入: '' },
    { 日期: '2026-12-04', 摘要: '樂購蝦皮股＊ccc 03/05', 支出: '500', 收入: '' },
    { 日期: '2026-12-05', 摘要: '未知消費項目', 支出: '250', 收入: '' },
  ];

  // 1. Without history -> identical to built-in keyword behavior
  const noHist = buildImportPreviewRows(rawRows, mapping, '', {
    expenseCategories: ['吃', '喝', '購物', '送禮', '其他'],
    incomeCategories: ['退款回饋', '其他收入'],
  });
  assert.equal(noHist.rows[0].category, '喝');
  assert.equal(noHist.rows[0].categorySource, 'keyword');
  assert.equal(noHist.rows[1].category, '購物');
  assert.equal(noHist.rows[4].category, '其他');
  assert.equal(noHist.rows[4].categorySource, 'fallback');

  // 2. Simulate user manually editing row[3] -> '送禮' (manuallyEditedCategory = true),
  //    then manually editing row[1] -> '生活用品' and applying to same-merchant unedited rows
  let rows = noHist.rows.map((r, idx) =>
    idx === 3 ? { ...r, category: '送禮', manuallyEditedCategory: true } : r
  );
  rows = rows.map((r, idx) =>
    idx === 1
      ? {
          ...r,
          category: '生活用品',
          manuallyEditedCategory: true,
          categorySource: 'history-merchant',
          categoryConfidence: 'high',
        }
      : r
  );

  const applied = applyMerchantCategoryToPreviewRows(
    rows,
    rows[1].rowId,
    'expense',
    '樂購蝦皮',
    '生活用品',
    rows[1].note
  );
  // Only row[2] should update; row[3] (already manually edited) MUST NOT be overwritten
  assert.equal(applied.rows[2].category, '生活用品');
  assert.equal(applied.rows[2].categorySource, 'history-merchant');
  assert.equal(applied.rows[3].category, '送禮');

  // 3. Recalculating with temporary override preserves manual edits and prioritizes temporary override
  let tempMem = buildCategoryMemory([], {
    type: 'expense',
    allowedCategories: ['吃', '喝', '購物', '生活用品', '送禮', '其他'],
  });
  tempMem = withTemporaryMerchantOverride(tempMem, {
    merchantKey: '樂購蝦皮',
    category: '生活用品',
    sampleNote: rows[1].note,
    count: 2,
  });
  const recalced = recalculatePreviewRowsCategories(applied.rows, {
    expenseCategories: ['吃', '喝', '購物', '生活用品', '送禮', '其他'],
    expenseMemory: tempMem,
    useHistoryCategory: true,
  });
  assert.equal(recalced[2].category, '生活用品');
  assert.equal(recalced[2].categorySource, 'history-merchant');
  assert.equal(recalced[3].category, '送禮'); // manual edit protected!

  // Disabling history category reverts unedited rows to keyword while protecting manually edited rows
  const disabledHist = recalculatePreviewRowsCategories(recalced, {
    expenseCategories: ['吃', '喝', '購物', '生活用品', '送禮', '其他'],
    expenseMemory: tempMem,
    useHistoryCategory: false,
  });
  assert.equal(disabledHist[2].category, '購物');
  assert.equal(disabledHist[2].categorySource, 'keyword');
  assert.equal(disabledHist[1].category, '生活用品');
  assert.equal(disabledHist[3].category, '送禮');
});

test('computeIncomeBreakdown aggregates income categories, excludes system/expense/transfer, and keeps pie colors highly distinct', () => {
  const txs: Transaction[] = [
    { id: 'i1', date: '2026-12-05', type: 'income', amount: 65000, accountId: 'a1', category: '薪資收入', createdAt: '' },
    { id: 'i2', date: '2026-12-10', type: 'income', amount: 15000, accountId: 'a1', category: '股息配息', createdAt: '' },
    { id: 'i3', date: '2026-12-12', type: 'income', amount: 20000, accountId: 'a1', category: '獎金紅利', createdAt: '' },
    { id: 'i4', date: '2026-12-15', type: 'income', amount: 5000, accountId: 'a1', category: '', createdAt: '' }, // fallback 其他收入
    { id: 'i-init', date: '2026-12-01', type: 'income', amount: 100000, accountId: 'a1', category: INITIAL_BALANCE_CATEGORY, createdAt: '' },
    { id: 'i-adj', date: '2026-12-02', type: 'income', amount: 500, accountId: 'a1', category: BALANCE_ADJUSTMENT_CATEGORY, createdAt: '' },
    { id: 'e1', date: '2026-12-03', type: 'expense', amount: 1200, accountId: 'a1', category: '吃', createdAt: '' },
    { id: 't1', date: '2026-12-04', type: 'transfer', amount: 3000, accountId: 'a1', toAccountId: 'a2', category: '帳戶互轉', createdAt: '' },
    { id: 'prev', date: '2026-11-28', type: 'income', amount: 90000, accountId: 'a1', category: '薪資收入', createdAt: '' },
  ];

  const incomeBd = computeIncomeBreakdown(txs, '2026-12');
  assert.equal(incomeBd.totalIncome, 108000); // 105000 regular + 3000 transfer in
  assert.deepEqual(
    incomeBd.slices.map((s) => s.category),
    ['薪資收入', '獎金紅利', '股息配息', '其他收入', TRANSFER_IN_CATEGORY]
  );
  assert.equal(incomeBd.slices[0].percentage, (65000 / 108000) * 100);
  assert.equal(new Set(incomeBd.slices.map((s) => s.color)).size, 5);

  // All 10 default expense categories and all 6 default income categories each have unique colors
  const expenseColors = DEFAULT_EXPENSE_CATEGORY_NAMES.map((c) => getCategoryChartColor(c));
  assert.equal(new Set(expenseColors).size, DEFAULT_EXPENSE_CATEGORY_NAMES.length);

  const incomeColors = DEFAULT_INCOME_CATEGORY_NAMES.map((c) => getCategoryChartColor(c));
  assert.equal(new Set(incomeColors).size, DEFAULT_INCOME_CATEGORY_NAMES.length);
});

test('formatMoney formats TWD, USD, JPY, HKD, CNY, EUR, and custom currencies accurately', () => {
  assert.equal(formatMoney(12500, 'TWD'), '$12,500');
  assert.equal(formatMoney(12500, 'TWD', true), '+$12,500');
  assert.equal(formatMoney(-420.6, 'TWD'), '-$421');

  assert.equal(formatMoney(1250, 'USD'), 'US$1,250');
  assert.equal(formatMoney(125.5, 'USD'), 'US$125.50');
  assert.equal(formatMoney(98.76, 'USD', true), '+US$98.76');
  assert.equal(formatMoney(-12.3, 'USD'), '-US$12.30');

  assert.equal(formatMoney(35000, 'JPY'), '¥35,000');
  assert.equal(formatMoney(-1200.4, 'JPY'), '-¥1,200');
  assert.equal(formatMoney(500, 'JPY', true), '+¥500');

  assert.equal(formatMoney(880, 'HKD'), 'HKD 880');
  assert.equal(formatMoney(880.5, 'CNY', true), '+CNY 880.50');
  assert.equal(formatMoney(-42.25, 'EUR'), '-EUR 42.25');
  assert.equal(formatMoney(100, 'sgd'), 'SGD 100');

  assert.equal(isValidCurrencyCode('USD'), true);
  assert.equal(isValidCurrencyCode('sgd'), true);
  assert.equal(isValidCurrencyCode('US'), false);
  assert.equal(isValidCurrencyCode('12A'), false);

  assert.equal(formatCurrency(12500), formatMoney(12500, 'TWD'));
  assert.equal(formatDayTradeIntCurrency(12.5, 'USD'), '+US$12.50');
  assert.equal(formatDayTradeIntCurrency(500, 'JPY'), '+¥500');
});

test('finance, stock, and day-trade summaries group strictly by currency without cross-currency summing', () => {
  const accounts: Account[] = [
    { id: 'tw1', name: '台幣活存', type: '銀行活存', balance: 100000, currency: 'TWD' },
    { id: 'us1', name: '美金帳戶', type: '銀行活存', balance: 2000, currency: 'USD' },
    { id: 'jp1', name: '日圓帳戶', type: '現金', balance: 50000, currency: 'JPY' },
  ];
  const txs: Transaction[] = [
    { id: 't1', date: '2026-12-01', type: 'income', amount: 50000, accountId: 'tw1', category: '薪資收入', createdAt: '' },
    { id: 't2', date: '2026-12-02', type: 'expense', amount: 1000, accountId: 'tw1', category: '吃', createdAt: '' },
    { id: 't3', date: '2026-12-03', type: 'income', amount: 300, accountId: 'us1', category: '股息配息', createdAt: '' },
    { id: 't4', date: '2026-12-04', type: 'expense', amount: 45.5, accountId: 'us1', category: '軟體訂閱', createdAt: '' },
    { id: 't5', date: '2026-12-05', type: 'expense', amount: 3500, accountId: 'jp1', category: '吃', createdAt: '' },
  ];

  const finGroups = computeFinanceSummaryByCurrency(accounts, txs, '2026-12');
  assert.deepEqual(finGroups.map((g) => g.currency), ['TWD', 'USD', 'JPY']);
  assert.deepEqual(finGroups[0], {
    currency: 'TWD',
    netWorth: 100000,
    monthlyIncome: 50000,
    monthlyExpense: 1000,
    monthlyNet: 49000,
  });
  assert.deepEqual(finGroups[1], {
    currency: 'USD',
    netWorth: 2000,
    monthlyIncome: 300,
    monthlyExpense: 45.5,
    monthlyNet: 254.5,
  });
  assert.deepEqual(finGroups[2], {
    currency: 'JPY',
    netWorth: 50000,
    monthlyIncome: 0,
    monthlyExpense: 3500,
    monthlyNet: -3500,
  });

  // Donut breakdown filters strictly by currency when accountCurrencyMap is supplied
  const curMap = new Map(accounts.map((a) => [a.id, a.currency]));
  const twIncome = computeIncomeBreakdown(txs, '2026-12', 'TWD', curMap);
  assert.equal(twIncome.totalIncome, 50000);
  const usIncome = computeIncomeBreakdown(txs, '2026-12', 'USD', curMap);
  assert.equal(usIncome.totalIncome, 300);

  // Stock portfolio & day-trade grouped strictly by currency
  const multiTrades: StockTrade[] = [
    {
      id: 'tw-b',
      symbol: '2330',
      name: '台積電',
      date: '2026-12-10',
      side: 'buy',
      shares: 100,
      price: 1000,
      fee: 100,
      tax: 0,
      market: 'TW',
      currency: 'TWD',
      createdAt: '2026-12-10T01:00:00Z',
    },
    {
      id: 'tw-s',
      symbol: '2330',
      name: '台積電',
      date: '2026-12-10',
      side: 'sell',
      shares: 100,
      price: 1010,
      fee: 100,
      tax: 150,
      market: 'TW',
      currency: 'TWD',
      createdAt: '2026-12-10T02:00:00Z',
    },
    {
      id: 'us-b',
      symbol: 'AAPL',
      name: 'Apple',
      date: '2026-12-10',
      side: 'buy',
      shares: 2,
      price: 200,
      fee: 1,
      tax: 0,
      market: 'US',
      currency: 'USD',
      createdAt: '2026-12-10T03:00:00Z',
    },
    {
      id: 'us-s',
      symbol: 'AAPL',
      name: 'Apple',
      date: '2026-12-10',
      side: 'sell',
      shares: 1,
      price: 210,
      fee: 1,
      tax: 0,
      market: 'US',
      currency: 'USD',
      createdAt: '2026-12-10T04:00:00Z',
    },
  ];

  const stockGroups = computeStockPortfolioByCurrency(multiTrades, {
    [buildStockPriceKey('AAPL', 'USD')]: 220,
  });
  assert.deepEqual(stockGroups.groups.map((g) => g.currency), ['TWD', 'USD']);
  assert.equal(stockGroups.groups[0].totalRealizedPnL, 650); // (101000-250)-(100000+100)
  assert.equal(stockGroups.groups[0].totalInvested, 0);
  // AAPL remaining 1 share: avgCost = 401/2 = 200.5; marketValue = 220; unrealized = 19.5; realized = (210-1)-200.5 = 8.5
  assert.equal(stockGroups.groups[1].totalInvested, 200.5);
  assert.equal(stockGroups.groups[1].totalMarketValue, 220);
  assert.equal(stockGroups.groups[1].totalUnrealizedPnL, 19.5);
  assert.equal(stockGroups.groups[1].totalRealizedPnL, 8.5);

  const dtGroups = computeDayTradePnLByCurrency(multiTrades, '2026-12');
  assert.deepEqual(dtGroups.currencies, ['TWD', 'USD']);
  assert.equal(dtGroups.byCurrency.TWD.summary.netPnL, 650);
  // AAPL day trade matched 1 share: (210-200) - (1 * 1/2) - 1 = 8.5
  assert.equal(dtGroups.byCurrency.USD.summary.netPnL, 8.5);
});

test('cross-currency transfers credit toAmount and reverse cleanly, and same-currency transfers need no fxRate', () => {
  const accounts: Account[] = [
    { id: 'usd', name: '美金戶', type: '銀行活存', balance: 1000, currency: 'USD' },
    { id: 'twd', name: '台幣戶', type: '銀行活存', balance: 50000, currency: 'TWD' },
    { id: 'twd2', name: '台幣戶2', type: '銀行活存', balance: 10000, currency: 'TWD' },
  ];

  // Cross-currency transfer USD -> TWD at 32.155
  const amount = 100;
  const fxRate = 32.155;
  const toAmount = roundMoney2(amount * fxRate);
  assert.equal(toAmount, 3215.5);

  const crossTx: Transaction = {
    id: 'fx-1',
    date: '2026-12-12',
    type: 'transfer',
    amount,
    toAmount,
    fxRate,
    fee: 2,
    accountId: 'usd',
    toAccountId: 'twd',
    category: '帳戶互轉',
    createdAt: '',
  };

  const afterCross = applyTransactionsBatchToAccounts(accounts, [crossTx], 1);
  assert.equal(afterCross.find((a) => a.id === 'usd')!.balance, 898); // 1000 - (100 + 2)
  assert.equal(afterCross.find((a) => a.id === 'twd')!.balance, 53215.5);

  const revertedCross = applyTransactionsBatchToAccounts(afterCross, [crossTx], -1);
  assert.equal(revertedCross.find((a) => a.id === 'usd')!.balance, 1000);
  assert.equal(revertedCross.find((a) => a.id === 'twd')!.balance, 50000);

  // Same-currency transfer needs no toAmount or fxRate
  const sameTx: Transaction = {
    id: 'same-1',
    date: '2026-12-13',
    type: 'transfer',
    amount: 3000,
    fee: 15,
    accountId: 'twd',
    toAccountId: 'twd2',
    category: '帳戶互轉',
    createdAt: '',
  };
  const afterSame = applyTransactionToAccounts(accounts, sameTx, 1);
  assert.equal(afterSame.find((a) => a.id === 'twd')!.balance, 46985);
  assert.equal(afterSame.find((a) => a.id === 'twd2')!.balance, 13000);
});

test('US fractional shares, TW integer validation, JP lot warning, and market defaults work correctly', () => {
  assert.deepEqual(getMarketDefaults('TW'), { currency: 'TWD', settleDays: 2 });
  assert.deepEqual(getMarketDefaults('US'), { currency: 'USD', settleDays: 1 });
  assert.deepEqual(getMarketDefaults('JP'), { currency: 'JPY', settleDays: 2 });

  assert.equal(validateStockShares('0.5', 'TW').valid, false);
  assert.deepEqual(validateStockShares('150', 'TW'), { valid: true, shares: 150 });
  assert.deepEqual(validateStockShares('0.5', 'US'), { valid: true, shares: 0.5 });
  assert.deepEqual(validateStockShares('1.25', 'JP'), { valid: true, shares: 1.25 });
  assert.equal(validateStockShares('0', 'US').valid, false);

  assert.equal(isJpNonLotWarning('JP', 50), true);
  assert.equal(isJpNonLotWarning('JP', 150), true);
  assert.equal(isJpNonLotWarning('JP', 100), false);
  assert.equal(isJpNonLotWarning('JP', 300), false);
  assert.equal(isJpNonLotWarning('US', 0.5), false);
  assert.equal(isJpNonLotWarning('TW', 50), false);

  const fracTrades: StockTrade[] = [
    {
      id: 'f1',
      symbol: 'NVDA',
      name: 'NVIDIA',
      date: '2026-12-01',
      side: 'buy',
      shares: 1.25,
      price: 120,
      fee: 0.5,
      tax: 0,
      market: 'US',
      currency: 'USD',
      settleDays: 1,
      createdAt: '2026-12-01T14:30:00Z',
    },
    {
      id: 'f2',
      symbol: 'NVDA',
      name: 'NVIDIA',
      date: '2026-12-05',
      side: 'sell',
      shares: 0.5,
      price: 140,
      fee: 0.2,
      tax: 0,
      market: 'US',
      currency: 'USD',
      settleDays: 1,
      createdAt: '2026-12-05T14:30:00Z',
    },
  ];
  const res = computeStockPortfolio(fracTrades, { [buildStockPriceKey('NVDA', 'USD')]: 150 });
  assert.equal(res.holdings.length, 1);
  // buyCost = 1.25*120 + 0.5 = 150.5; avgCost = 150.5/1.25 = 120.4
  // sell 0.5: costBasisSold = 60.2; netProceeds = 70 - 0.2 = 69.8; realized = 9.6
  // remaining: 0.75 shares, totalCost = 90.3; marketValue = 112.5; unrealized = 22.2
  assert.equal(roundMoney2(res.holdings[0].shares), 0.75);
  assert.equal(roundMoney2(res.holdings[0].avgCost), 120.4);
  assert.equal(roundMoney2(res.holdings[0].totalInvested), 90.3);
  assert.equal(roundMoney2(res.holdings[0].marketValue), 112.5);
  assert.equal(roundMoney2(res.holdings[0].unrealizedPnL), 22.2);
  assert.equal(roundMoney2(res.totalRealizedPnL), 9.6);
});

test('createLinkedStockTransactionPayload converts cross-currency trades rounded to 2 decimals and rejects missing fxRate', () => {
  // Missing fxRate on USD trade -> TWD account returns null
  assert.equal(
    createLinkedStockTransactionPayload(
      {
        symbol: 'AAPL',
        name: 'Apple',
        date: '2026-12-01',
        side: 'buy',
        shares: 1.5,
        price: 200.1,
        fee: 1,
        tax: 0,
        currency: 'USD',
        settleDays: 1,
      },
      'twd-sec',
      'TWD'
    ),
    null
  );

  // fxRate <= 0 returns null
  assert.equal(
    createLinkedStockTransactionPayload(
      {
        symbol: 'AAPL',
        name: 'Apple',
        date: '2026-12-01',
        side: 'buy',
        shares: 1,
        price: 200,
        fee: 1,
        tax: 0,
        currency: 'USD',
        fxRate: 0,
        settleDays: 1,
      },
      'twd-sec',
      'TWD'
    ),
    null
  );

  // Valid cross-currency FX conversion: (1.5 * 200.1 + 1) * 32.125 = 301.15 * 32.125 = 9674.44375 -> 9674.44
  const linkedBuy = createLinkedStockTransactionPayload(
    {
      symbol: 'AAPL',
      name: 'Apple',
      date: '2026-12-01',
      side: 'buy',
      shares: 1.5,
      price: 200.1,
      fee: 1,
      tax: 0,
      currency: 'USD',
      fxRate: 32.125,
      settleDays: 1,
    },
    'twd-sec',
    'TWD'
  );
  assert.ok(linkedBuy);
  assert.equal(linkedBuy.amount, 9674.44);
  assert.equal(linkedBuy.date, '2026-12-02');
});

test('compareStockTradesChronologically sorts regular before night and honors tradeTime on the same day, and legacy records default cleanly', () => {
  const sameDay = [
    { id: 'n2', date: '2026-12-10', session: 'night' as const, tradeTime: '22:30', createdAt: '2026-12-10T01:00:00Z' },
    { id: 'r-notime', date: '2026-12-10', session: 'regular' as const, tradeTime: undefined, createdAt: '2026-12-10T02:00:00Z' },
    { id: 'r2', date: '2026-12-10', session: 'regular' as const, tradeTime: '13:15', createdAt: '2026-12-10T03:00:00Z' },
    { id: 'n1', date: '2026-12-10', session: 'night' as const, tradeTime: '20:00', createdAt: '2026-12-10T04:00:00Z' },
    { id: 'r1', date: '2026-12-10', session: 'regular' as const, tradeTime: '09:05', createdAt: '2026-12-10T05:00:00Z' },
  ];
  const orderedIds = sameDay.slice().sort(compareStockTradesChronologically).map((t) => t.id);
  assert.deepEqual(orderedIds, ['r1', 'r2', 'r-notime', 'n1', 'n2']);

  // Legacy stock trades missing market/currency/fxRate/session/tradeTime default to TW/TWD/1/regular
  const legacyTrade: StockTrade = {
    id: 'leg-1',
    symbol: '2330',
    name: '台積電',
    date: '2025-11-01',
    side: 'buy',
    shares: 100,
    price: 950,
    fee: 80,
    tax: 0,
    createdAt: '2025-11-01T09:00:00Z',
  };
  const legacyPortfolio = computeStockPortfolioByCurrency([legacyTrade], {});
  assert.equal(legacyPortfolio.groups.length, 1);
  assert.equal(legacyPortfolio.groups[0].currency, 'TWD');
  assert.equal(legacyPortfolio.holdings[0].market, 'TW');
  assert.equal(legacyPortfolio.holdings[0].currency, 'TWD');
  assert.equal(legacyPortfolio.holdings[0].totalInvested, 95080);
});

test('computeDayTradeExclusions and finance statistics exclude day-trade portions while preserving balances, regular trades, dividends, and system exclusions', () => {
  const baseAccounts: Account[] = [
    { id: 'sec', name: '交割帳戶', type: '銀行活存', balance: 500000, currency: 'TWD' },
    { id: 'usd-sec', name: '美股帳戶', type: '銀行活存', balance: 10000, currency: 'USD' },
  ];

  // 1) Buy only (no sell on same day) => fully counted as expense
  const buyOnly: StockTrade = {
    id: 'st-buy-only',
    symbol: '0050',
    name: '元大台灣50',
    date: '2026-12-01',
    side: 'buy',
    shares: 1000,
    price: 180,
    fee: 0,
    tax: 0,
    market: 'TW',
    currency: 'TWD',
    createdAt: '2026-12-01T01:00:00Z',
  };

  // 2) Same-day buy 3000, sell 1000 => buy excluded ratio 1000/3000, sell excluded ratio 1
  const partialBuy: StockTrade = {
    id: 'st-part-buy',
    symbol: '2330',
    name: '台積電',
    date: '2026-12-02',
    side: 'buy',
    shares: 3000,
    price: 100,
    fee: 0,
    tax: 0,
    market: 'TW',
    currency: 'TWD',
    createdAt: '2026-12-02T01:00:00Z',
  };
  const partialSell: StockTrade = {
    id: 'st-part-sell',
    symbol: '2330',
    name: '台積電',
    date: '2026-12-02',
    side: 'sell',
    shares: 1000,
    price: 105,
    fee: 0,
    tax: 0,
    market: 'TW',
    currency: 'TWD',
    createdAt: '2026-12-02T02:00:00Z',
  };

  // 3) Same-day equal buy & sell => both excluded ratio 1 (not counted in sum or count)
  const fullDtBuy: StockTrade = {
    id: 'st-dt-buy',
    symbol: '2603',
    name: '長榮',
    date: '2026-12-03',
    side: 'buy',
    shares: 1000,
    price: 200,
    fee: 0,
    tax: 0,
    market: 'TW',
    currency: 'TWD',
    createdAt: '2026-12-03T01:00:00Z',
  };
  const fullDtSell: StockTrade = {
    id: 'st-dt-sell',
    symbol: '2603',
    name: '長榮',
    date: '2026-12-03',
    side: 'sell',
    shares: 1000,
    price: 210,
    fee: 0,
    tax: 0,
    market: 'TW',
    currency: 'TWD',
    createdAt: '2026-12-03T02:00:00Z',
  };

  // 4) Cross-day buy & sell (swing / non-day-trade) => both fully counted
  const swingBuy: StockTrade = {
    id: 'st-swing-buy',
    symbol: '2454',
    name: '聯發科',
    date: '2026-12-04',
    side: 'buy',
    shares: 100,
    price: 1000,
    fee: 0,
    tax: 0,
    market: 'TW',
    currency: 'TWD',
    createdAt: '2026-12-04T01:00:00Z',
  };
  const swingSell: StockTrade = {
    id: 'st-swing-sell',
    symbol: '2454',
    name: '聯發科',
    date: '2026-12-08',
    side: 'sell',
    shares: 100,
    price: 1100,
    fee: 0,
    tax: 0,
    market: 'TW',
    currency: 'TWD',
    createdAt: '2026-12-08T01:00:00Z',
  };

  // 5) Cash dividend => always counted as income
  const dividend: StockTrade = {
    id: 'st-div',
    symbol: '0050',
    name: '元大台灣50',
    date: '2026-12-09',
    side: 'dividend',
    shares: 1000,
    price: 2,
    fee: 0,
    tax: 0,
    market: 'TW',
    currency: 'TWD',
    createdAt: '2026-12-09T01:00:00Z',
  };

  // 6) Same date + symbol in different currency should NOT pair (matches computeDayTradePnL)
  const crossCurBuy: StockTrade = {
    id: 'st-cur-twd',
    symbol: 'TEST',
    name: 'Test TWD',
    date: '2026-12-10',
    side: 'buy',
    shares: 100,
    price: 10,
    fee: 0,
    tax: 0,
    market: 'TW',
    currency: 'TWD',
    createdAt: '2026-12-10T01:00:00Z',
  };
  const crossCurSell: StockTrade = {
    id: 'st-cur-usd',
    symbol: 'TEST',
    name: 'Test USD',
    date: '2026-12-10',
    side: 'sell',
    shares: 100,
    price: 10,
    fee: 0,
    tax: 0,
    market: 'US',
    currency: 'USD',
    createdAt: '2026-12-10T02:00:00Z',
  };

  const allTrades = [
    buyOnly,
    partialBuy,
    partialSell,
    fullDtBuy,
    fullDtSell,
    swingBuy,
    swingSell,
    dividend,
    crossCurBuy,
    crossCurSell,
  ];
  const exclusions = computeDayTradeExclusions(allTrades);
  const dtResult = computeDayTradePnL(allTrades, '2026-12');

  // Matched items in computeDayTradePnL match exactly the buckets in exclusions
  assert.equal(dtResult.days.length, 2); // 2026-12-02 (2330) and 2026-12-03 (2603)
  assert.equal(exclusions.has('st-buy-only'), false);
  assert.equal(exclusions.get('st-part-buy'), 1000 / 3000);
  assert.equal(exclusions.get('st-part-sell'), 1);
  assert.equal(exclusions.get('st-dt-buy'), 1);
  assert.equal(exclusions.get('st-dt-sell'), 1);
  assert.equal(exclusions.has('st-swing-buy'), false);
  assert.equal(exclusions.has('st-swing-sell'), false);
  assert.equal(exclusions.has('st-div'), false);
  assert.equal(exclusions.has('st-cur-twd'), false);
  assert.equal(exclusions.has('st-cur-usd'), false);

  const txs: Transaction[] = [
    { id: 'tx-buy-only', date: '2026-12-03', type: 'expense', amount: 180000, accountId: 'sec', stockTradeId: 'st-buy-only', category: STOCK_TRADE_CATEGORY, createdAt: '' },
    { id: 'tx-part-buy', date: '2026-12-04', type: 'expense', amount: 300000, accountId: 'sec', stockTradeId: 'st-part-buy', category: STOCK_TRADE_CATEGORY, createdAt: '' },
    { id: 'tx-part-sell', date: '2026-12-04', type: 'income', amount: 105000, accountId: 'sec', stockTradeId: 'st-part-sell', category: STOCK_TRADE_CATEGORY, createdAt: '' },
    { id: 'tx-dt-buy', date: '2026-12-05', type: 'expense', amount: 200000, accountId: 'sec', stockTradeId: 'st-dt-buy', category: STOCK_TRADE_CATEGORY, createdAt: '' },
    { id: 'tx-dt-sell', date: '2026-12-05', type: 'income', amount: 210000, accountId: 'sec', stockTradeId: 'st-dt-sell', category: STOCK_TRADE_CATEGORY, createdAt: '' },
    { id: 'tx-swing-buy', date: '2026-12-08', type: 'expense', amount: 100000, accountId: 'sec', stockTradeId: 'st-swing-buy', category: STOCK_TRADE_CATEGORY, createdAt: '' },
    { id: 'tx-swing-sell', date: '2026-12-10', type: 'income', amount: 110000, accountId: 'sec', stockTradeId: 'st-swing-sell', category: STOCK_TRADE_CATEGORY, createdAt: '' },
    { id: 'tx-div', date: '2026-12-09', type: 'income', amount: 2000, accountId: 'sec', stockTradeId: 'st-div', category: '股息配息', createdAt: '' },
    { id: 'tx-init', date: '2026-12-01', type: 'income', amount: 500000, accountId: 'sec', category: INITIAL_BALANCE_CATEGORY, createdAt: '' },
    { id: 'tx-adj', date: '2026-12-02', type: 'expense', amount: 1234, accountId: 'sec', category: BALANCE_ADJUSTMENT_CATEGORY, createdAt: '' },
    { id: 'tx-food', date: '2026-12-11', type: 'expense', amount: 500, accountId: 'sec', category: '吃', createdAt: '' },
  ];

  // Verify helper amounts for partial & full exclusions
  assert.equal(getDayTradeExcludedAmount(txs[1], exclusions), 100000);
  assert.equal(getEffectiveTransactionAmount(txs[1], exclusions), 200000);
  assert.equal(getEffectiveTransactionAmount(txs[2], exclusions), 0);

  // Expected TWD monthly expense:
  //   tx-buy-only 180000 + tx-part-buy (300000 * 2/3 = 200000) + tx-swing-buy 100000 + tx-food 500 = 480500
  //   (tx-dt-buy 200000 and tx-adj 1234 excluded)
  // Expected TWD monthly income:
  //   tx-swing-sell 110000 + tx-div 2000 = 112000
  //   (tx-part-sell 105000, tx-dt-sell 210000, tx-init 500000 excluded)
  const summary = computeFinanceSummary(baseAccounts, txs, '2026-12', exclusions);
  assert.equal(summary.monthlyExpense, 480500);
  assert.equal(summary.monthlyIncome, 112000);
  assert.equal(summary.monthlyNet, 112000 - 480500);

  const curMap = new Map(baseAccounts.map((a) => [a.id, a.currency]));
  const byCur = computeFinanceSummaryByCurrency(baseAccounts, txs, '2026-12', exclusions);
  assert.equal(byCur[0].currency, 'TWD');
  assert.equal(byCur[0].monthlyExpense, 480500);
  assert.equal(byCur[0].monthlyIncome, 112000);

  const expenseBd = computeExpenseBreakdown(txs, '2026-12', 'TWD', curMap, exclusions);
  assert.equal(expenseBd.totalExpense, 480500);
  const invExpSlice = expenseBd.slices.find((s) => s.category === STOCK_TRADE_CATEGORY);
  assert.ok(invExpSlice);
  assert.equal(invExpSlice.amount, 480000); // 180000 + 200000 + 100000
  assert.equal(invExpSlice.count, 3); // tx-dt-buy (effective 0) not counted

  const incomeBd = computeIncomeBreakdown(txs, '2026-12', 'TWD', curMap, exclusions);
  assert.equal(incomeBd.totalIncome, 112000);
  const invIncSlice = incomeBd.slices.find((s) => s.category === STOCK_TRADE_CATEGORY);
  assert.ok(invIncSlice);
  assert.equal(invIncSlice.amount, 110000);
  assert.equal(invIncSlice.count, 1); // tx-part-sell & tx-dt-sell (effective 0) not counted

  // Fully matched same-day-only set yields empty investment slices
  const pureDtExcl = computeDayTradeExclusions([fullDtBuy, fullDtSell]);
  const pureDtTxs: Transaction[] = [
    { id: 'p-b', date: '2026-12-03', type: 'expense', amount: 200000, accountId: 'sec', stockTradeId: 'st-dt-buy', category: STOCK_TRADE_CATEGORY, createdAt: '' },
    { id: 'p-s', date: '2026-12-03', type: 'income', amount: 210000, accountId: 'sec', stockTradeId: 'st-dt-sell', category: STOCK_TRADE_CATEGORY, createdAt: '' },
  ];
  assert.equal(computeExpenseBreakdown(pureDtTxs, '2026-12', 'TWD', curMap, pureDtExcl).slices.length, 0);
  assert.equal(computeIncomeBreakdown(pureDtTxs, '2026-12', 'TWD', curMap, pureDtExcl).slices.length, 0);

  // Account balances remain completely untouched by day-trade statistical exclusion
  const accountsAfterTxs = applyTransactionsBatchToAccounts(baseAccounts, txs, 1);
  const expectedRawBalance =
    500000 -
    180000 -
    300000 +
    105000 -
    200000 +
    210000 -
    100000 +
    110000 +
    2000 +
    500000 -
    1234 -
    500;
  assert.equal(accountsAfterTxs.find((a) => a.id === 'sec')!.balance, expectedRawBalance);
  assert.equal(
    computeFinanceSummary(accountsAfterTxs, txs, '2026-12', exclusions).netWorth,
    expectedRawBalance + 10000
  );
  assert.equal(
    computeFinanceSummary(accountsAfterTxs, txs, '2026-12').netWorth,
    expectedRawBalance + 10000
  );
});

test('StatementImport inline category helpers validate names, keep orphaned categories, isolate expense vs income lists, and preserve manual edit with merchant prompt', () => {
  assert.equal(ADD_CATEGORY_OPTION_VALUE, '__ADD_CATEGORY__');

  const initialCats = createDefaultCategories();
  const expenseNames = getSortedCategoriesByKind(initialCats, 'expense').map((c) => c.name);
  const incomeNames = getSortedCategoriesByKind(initialCats, 'income').map((c) => c.name);

  // Validation errors match validateCategoryName messages exactly
  assert.deepEqual(validateCategoryNameForList('expense', '   ', expenseNames), {
    valid: false,
    message: '分類名稱不可為空白',
  });
  assert.deepEqual(
    validateCategoryNameForList('expense', '一二三四五六七八九十甲乙丙', expenseNames),
    {
      valid: false,
      message: '分類名稱不可超過 12 個字元',
    }
  );
  assert.deepEqual(validateCategoryNameForList('expense', INITIAL_BALANCE_CATEGORY, expenseNames), {
    valid: false,
    message: `「${INITIAL_BALANCE_CATEGORY}」為系統保留分類，不可新增或使用`,
  });
  assert.deepEqual(validateCategoryNameForList('income', BALANCE_ADJUSTMENT_CATEGORY, incomeNames), {
    valid: false,
    message: `「${BALANCE_ADJUSTMENT_CATEGORY}」為系統保留分類，不可新增或使用`,
  });
  assert.deepEqual(validateCategoryNameForList('expense', STOCK_TRADE_CATEGORY, expenseNames), {
    valid: false,
    message: `「${STOCK_TRADE_CATEGORY}」為系統保留分類，不可新增或使用`,
  });
  assert.deepEqual(validateCategoryNameForList('expense', '吃', expenseNames), {
    valid: false,
    message: '支出分類中已存在「吃」',
  });
  assert.deepEqual(validateCategoryNameForList('income', '薪資收入', incomeNames), {
    valid: false,
    message: '收入分類中已存在「薪資收入」',
  });

  // Same name in the opposite kind is allowed (expense vs income do not mix)
  assert.deepEqual(validateCategoryNameForList('income', '吃', incomeNames), {
    valid: true,
    name: '吃',
  });

  // Adding a new expense category only updates expense list and not income list
  const addedExp = addCategoryLocal(initialCats, 'expense', '寵物用品', 'cat-exp-new');
  const nextExpenseNames = getSortedCategoriesByKind(addedExp.categories, 'expense').map((c) => c.name);
  const nextIncomeNames = getSortedCategoriesByKind(addedExp.categories, 'income').map((c) => c.name);
  assert.ok(nextExpenseNames.includes('寵物用品'));
  assert.ok(!nextIncomeNames.includes('寵物用品'));

  // Adding a new income category only updates income list and not expense list
  const addedBoth = addCategoryLocal(addedExp.categories, 'income', '租金收入', 'cat-inc-new');
  const finalExpenseNames = getSortedCategoriesByKind(addedBoth.categories, 'expense').map((c) => c.name);
  const finalIncomeNames = getSortedCategoriesByKind(addedBoth.categories, 'income').map((c) => c.name);
  assert.ok(finalIncomeNames.includes('租金收入'));
  assert.ok(!finalExpenseNames.includes('租金收入'));

  // Orphaned / deleted category stays visible in dropdown without duplication
  assert.deepEqual(
    buildCategoryDropdownOptions(['吃', '喝'], '舊分類'),
    ['舊分類', '吃', '喝']
  );
  assert.deepEqual(
    buildCategoryDropdownOptions(['吃', '喝'], '吃'),
    ['吃', '喝']
  );

  // Preview row assigned a newly added category is marked manual, survives recalculation,
  // and detects same-merchant unedited sibling rows for the existing batch prompt
  const preview = buildImportPreviewRows(
    [
      { 日期: '2026-12-01', 摘要: '樂購蝦皮－lech 01/03', 支出: '1200' },
      { 日期: '2026-12-02', 摘要: '樂購蝦皮－sunn 02/03', 支出: '800' },
      { 日期: '2026-12-03', 摘要: '租金入帳', 收入: '15000' },
    ],
    { dateCol: '日期', noteCol: '摘要', expenseCol: '支出', incomeCol: '收入' },
    '',
    { expenseCategories: expenseNames, incomeCategories: incomeNames }
  );
  assert.equal(preview.rows.length, 3);

  const editedRowId = preview.rows[0].rowId;
  const mKey = preview.rows[0].merchantKey ?? merchantKey(preview.rows[0].note);
  const afterManualAdd = preview.rows.map((item) =>
    item.rowId === editedRowId
      ? {
          ...item,
          category: addedExp.created.name,
          manuallyEditedCategory: true,
          categorySource: 'history-merchant' as const,
          categoryConfidence: 'high' as const,
        }
      : item
  );

  const recalculated = recalculatePreviewRowsCategories(afterManualAdd, {
    expenseCategories: finalExpenseNames,
    incomeCategories: finalIncomeNames,
  });
  assert.equal(recalculated[0].category, '寵物用品');
  assert.equal(recalculated[0].manuallyEditedCategory, true);

  const sameIds = findSameMerchantUneditedRowIds(
    recalculated,
    editedRowId,
    'expense',
    mKey,
    '寵物用品'
  );
  assert.deepEqual(sameIds, [preview.rows[1].rowId]);
});

test('ExpenseDonutCard detail row actions show pencil only outside batch mode, keep pencil left of trash, close detail before editing, and pass exact transaction', () => {
  const sampleTx: Transaction = {
    id: 'tx-edit-1',
    date: '2026-12-15',
    type: 'expense',
    amount: 240,
    accountId: 'acc-1',
    category: '吃',
    note: '牛肉麵晚餐',
    createdAt: '2026-12-15T12:00:00Z',
  };

  // Non-batch mode: pencil appears left of trash with expected aria-label and hover classes; no checkbox
  const nonBatchHtml = renderToStaticMarkup(
    createElement(CategoryDetailRowActions, {
      tx: sampleTx,
      fallbackLabel: '吃',
      isEditMode: false,
      isChecked: false,
      onToggleRow: () => {},
      onEditClick: () => {},
      onDeleteTransaction: () => {},
    })
  );
  const editIdx = nonBatchHtml.indexOf('aria-label="編輯 2026-12-15 牛肉麵晚餐"');
  const deleteIdx = nonBatchHtml.indexOf('aria-label="刪除 2026-12-15 牛肉麵晚餐"');
  assert.ok(editIdx !== -1, 'pencil button should render in non-batch mode');
  assert.ok(deleteIdx !== -1, 'delete button should render in non-batch mode');
  assert.ok(editIdx < deleteIdx, 'pencil button should appear to the left of trash button');
  assert.ok(nonBatchHtml.includes('text-slate-400'));
  assert.ok(nonBatchHtml.includes('hover:bg-slate-900'));
  assert.ok(!nonBatchHtml.includes('type="checkbox"'));

  // Non-batch mode without note falls back to category label in aria-label
  const noNoteTx: Transaction = { ...sampleTx, id: 'tx-edit-2', note: '' };
  const noNoteHtml = renderToStaticMarkup(
    createElement(CategoryDetailRowActions, {
      tx: noNoteTx,
      fallbackLabel: '吃',
      isEditMode: false,
      isChecked: false,
      onToggleRow: () => {},
      onEditClick: () => {},
      onDeleteTransaction: () => {},
    })
  );
  assert.ok(noNoteHtml.includes('aria-label="編輯 2026-12-15 吃"'));

  // Batch mode: checkbox renders, neither pencil nor trash renders
  const batchHtml = renderToStaticMarkup(
    createElement(CategoryDetailRowActions, {
      tx: sampleTx,
      fallbackLabel: '吃',
      isEditMode: true,
      isChecked: false,
      onToggleRow: () => {},
      onEditClick: () => {},
      onDeleteTransaction: () => {},
    })
  );
  assert.ok(batchHtml.includes('type="checkbox"'));
  assert.ok(batchHtml.includes('aria-label="勾選 2026-12-15 牛肉麵晚餐"'));
  assert.ok(!batchHtml.includes('aria-label="編輯 2026-12-15 牛肉麵晚餐"'));
  assert.ok(!batchHtml.includes('aria-label="刪除 2026-12-15 牛肉麵晚餐"'));

  // Clicking pencil closes detail modal first and forwards the exact transaction object
  const events: Array<{ step: 'close' } | { step: 'edit'; tx: Transaction }> = [];
  let editedTx: Transaction | undefined;
  const rowElement = CategoryDetailRowActions({
    tx: sampleTx,
    fallbackLabel: '吃',
    isEditMode: false,
    isChecked: false,
    onToggleRow: () => {},
    onEditClick: (tx) =>
      triggerDetailRowEdit(
        tx,
        () => events.push({ step: 'close' }),
        (received) => {
          editedTx = received;
          events.push({ step: 'edit', tx: received });
        }
      ),
    onDeleteTransaction: () => {},
  });
  assert.ok(isValidElement(rowElement));
  const containerProps = (rowElement as ReactElement<{ children: ReactElement[] }>).props;
  const editButton = containerProps.children[0] as ReactElement<{ onClick: () => void }>;
  editButton.props.onClick();

  assert.equal(events.length, 2);
  assert.equal(events[0].step, 'close');
  assert.equal(events[1].step, 'edit');
  assert.equal(editedTx, sampleTx);
});

test('day-trade pair payloads, a+b fee parsing, preview PnL, zero-share rejection, and grouping work accurately', () => {
  // Valid pair with a+b fees on both legs and separate times
  const built = buildDayTradePairPayloads({
    pairId: 'pair-uuid-1',
    symbol: '2330',
    name: '台積電',
    date: '2026-12-22',
    market: 'TW',
    currency: 'TWD',
    session: 'regular',
    settleDays: 2,
    buyShares: '1000',
    sellShares: '1000',
    buyPrice: '1000',
    buyFee: '142+0',
    buyTradeTime: '09:05',
    sellPrice: '1010',
    sellFee: '144＋1515',
    sellTradeTime: '10:30',
    note: '早盤突破當沖',
  });
  assert.equal(built.valid, true);
  if (!built.valid) return;
  assert.equal(built.buy.pairId, 'pair-uuid-1');
  assert.equal(built.sell.pairId, 'pair-uuid-1');
  assert.equal(built.buy.side, 'buy');
  assert.equal(built.sell.side, 'sell');
  assert.equal(built.buy.shares, 1000);
  assert.equal(built.sell.shares, 1000);
  assert.equal(built.buy.fee, 142);
  assert.equal(built.buy.tax, 0);
  assert.equal(built.buy.tradeTime, '09:05');
  assert.equal(built.sell.fee, 144);
  assert.equal(built.sell.tax, 1515);
  assert.equal(built.sell.tradeTime, '10:30');

  // Preview gross & net PnL (profit case)
  const profitPreview = computeDayTradePairPreview({
    buyShares: 1000,
    sellShares: 1000,
    buyPrice: 1000,
    buyFee: 142,
    buyTax: 0,
    sellPrice: 1010,
    sellFee: 144,
    sellTax: 1515,
  });
  assert.equal(profitPreview.matchedShares, 1000);
  assert.equal(profitPreview.buyGross, 1000000);
  assert.equal(profitPreview.buyCost, 142);
  assert.equal(profitPreview.buyTotal, 1000142);
  assert.equal(profitPreview.sellGross, 1010000);
  assert.equal(profitPreview.sellCost, 1659);
  assert.equal(profitPreview.sellTotal, 1008341);
  assert.equal(profitPreview.grossPnL, 10000);
  assert.equal(profitPreview.dayTradeFee, 1801);
  assert.equal(profitPreview.netPnL, 8199);
  assert.equal(profitPreview.excessBuyShares, 0);
  assert.equal(profitPreview.excessSellShares, 0);

  // Preview loss case
  const lossPreview = computeDayTradePairPreview({
    buyShares: 1000,
    sellShares: 1000,
    buyPrice: 1005,
    buyFee: 143,
    buyTax: 0,
    sellPrice: 1000,
    sellFee: 142,
    sellTax: 1500,
  });
  assert.equal(lossPreview.grossPnL, -5000);
  assert.equal(lossPreview.netPnL, -6785);

  // Reject shares = 0 and TW fractional shares and bad fee format
  const zeroShares = buildDayTradePairPayloads({
    symbol: '2330',
    name: '台積電',
    date: '2026-12-22',
    market: 'TW',
    currency: 'TWD',
    session: 'regular',
    settleDays: 2,
    buyShares: '0',
    sellShares: '1000',
    buyPrice: '1000',
    buyFee: '20',
    sellPrice: '1010',
    sellFee: '20+5',
  });
  assert.equal(zeroShares.valid, false);

  const zeroSellShares = buildDayTradePairPayloads({
    symbol: '2330',
    name: '台積電',
    date: '2026-12-22',
    market: 'TW',
    currency: 'TWD',
    session: 'regular',
    settleDays: 2,
    buyShares: '1000',
    sellShares: '0',
    buyPrice: '1000',
    buyFee: '20',
    sellPrice: '1010',
    sellFee: '20+5',
  });
  assert.equal(zeroSellShares.valid, false);

  const fracTwShares = buildDayTradePairPayloads({
    symbol: '2330',
    name: '台積電',
    date: '2026-12-22',
    market: 'TW',
    currency: 'TWD',
    session: 'regular',
    settleDays: 2,
    buyShares: '100.5',
    sellShares: '100',
    buyPrice: '1000',
    buyFee: '20',
    sellPrice: '1010',
    sellFee: '20+5',
  });
  assert.equal(fracTwShares.valid, false);

  const badFee = buildDayTradePairPayloads({
    symbol: '2330',
    name: '台積電',
    date: '2026-12-22',
    market: 'TW',
    currency: 'TWD',
    session: 'regular',
    settleDays: 2,
    buyShares: '1000',
    sellShares: '1000',
    buyPrice: '1000',
    buyFee: '20+5+1',
    sellPrice: '1010',
    sellFee: '20+5',
  });
  assert.equal(badFee.valid, false);
  if (!badFee.valid) {
    assert.ok(badFee.message.includes(STOCK_FEE_TAX_FORMAT_ERROR));
  }

  // Cross-currency day-trade without fxRate rejected when linked
  const missingFx = buildDayTradePairPayloads({
    symbol: 'AAPL',
    name: 'Apple',
    date: '2026-12-22',
    market: 'US',
    currency: 'USD',
    session: 'regular',
    settleDays: 1,
    buyShares: '10',
    sellShares: '10',
    buyPrice: '200',
    buyFee: '1',
    sellPrice: '205',
    sellFee: '1',
    linkAccount: true,
    linkedAccountId: 'acc-twd',
    linkedAccountCurrency: 'TWD',
    fxRateInput: '',
  });
  assert.equal(missingFx.valid, false);

  // Grouping keeps paired legs adjacent even when another trade occurred between them
  const grouped = groupPairedTradesForDisplay([
    { id: 's1', pairId: 'p1', symbol: '2330', name: '台積電', date: '2026-12-22', side: 'sell', shares: 1000, price: 1010, fee: 144, tax: 1515, tradeTime: '10:30', createdAt: '2026-12-22T02:30:00Z' },
    { id: 'other', symbol: '2317', name: '鴻海', date: '2026-12-22', side: 'buy', shares: 1000, price: 200, fee: 20, tax: 0, tradeTime: '09:30', createdAt: '2026-12-22T01:30:00Z' },
    { id: 'b1', pairId: 'p1', symbol: '2330', name: '台積電', date: '2026-12-22', side: 'buy', shares: 1000, price: 1000, fee: 142, tax: 0, tradeTime: '09:05', createdAt: '2026-12-22T01:05:00Z' },
  ]);
  assert.deepEqual(
    grouped.map((g) => [g.trade.id, g.pairPosition]),
    [
      ['s1', 'first'],
      ['b1', 'last'],
      ['other', 'none'],
    ]
  );
});

test('day-trade pair atomic create/update/delete/rollback with linked transactions, backup round-trip, and legacy trade compatibility', async () => {
  const baseAccounts: Account[] = [
    {
      id: 'acc-sec',
      name: '證券交割戶',
      type: '投資證券',
      balance: 2000000,
      currency: 'TWD',
    },
  ];
  const legacyTrade: StockTrade = {
    id: 'legacy-buy-1',
    symbol: '0050',
    name: '元大台灣50',
    date: '2026-12-01',
    side: 'buy',
    shares: 1000,
    price: 190,
    fee: 270,
    tax: 0,
    createdAt: '2026-12-01T01:00:00Z',
  };

  let state = {
    accounts: baseAccounts,
    transactions: [] as Transaction[],
    stockTrades: [legacyTrade],
  };

  // 1. Create a day-trade pair via storageService (local mode) with linked account => 2 trades sharing pairId + 2 linked txs
  const buyPayload: Omit<StockTrade, 'id' | 'createdAt'> = {
    symbol: '2330',
    name: '台積電',
    date: '2026-12-22',
    side: 'buy',
    shares: 1000,
    price: 1000,
    fee: 142,
    tax: 0,
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    fxRate: 1,
    session: 'regular',
    tradeTime: '09:05',
  };
  const sellPayload: Omit<StockTrade, 'id' | 'createdAt'> = {
    ...buyPayload,
    side: 'sell',
    price: 1010,
    fee: 144,
    tax: 1515,
    tradeTime: '10:15',
  };

  const linkedPayloads = createDayTradePairLinkedTransactionPayloads(
    buyPayload,
    sellPayload,
    'acc-sec',
    'TWD'
  );
  assert.ok(linkedPayloads && linkedPayloads.netTx);
  assert.equal(linkedPayloads.netTx.category, DAY_TRADE_PNL_CATEGORY);
  assert.equal(linkedPayloads.netTx.type, 'income');
  assert.equal(linkedPayloads.netTx.amount, 8199);
  assert.equal(linkedPayloads.excessTx, null);

  const createdPair = await storageService.createDayTradePair(
    buyPayload,
    sellPayload,
    linkedPayloads.netTx,
    linkedPayloads.excessTx,
    linkedPayloads.excessLeg,
    null
  );
  assert.ok(createdPair.pairId);
  assert.equal(createdPair.buy.pairId, createdPair.pairId);
  assert.equal(createdPair.sell.pairId, createdPair.pairId);
  assert.equal(createdPair.netTx?.stockTradeId, createdPair.buy.id);
  assert.equal(createdPair.netTx?.category, DAY_TRADE_PNL_CATEGORY);
  assert.equal(createdPair.excessTx, null);

  state = addDayTradePairWithLinkedLocal(
    state,
    createdPair.buy,
    createdPair.sell,
    createdPair.netTx,
    createdPair.excessTx
  );
  assert.equal(state.stockTrades.length, 3); // 1 legacy + 2 paired
  assert.equal(state.transactions.length, 1); // only 1 當沖損益 net tx
  // Balance = 2000000 + 8199 = 2008199
  assert.equal(state.accounts[0].balance, 2008199);

  // Day-trade PnL & legacy holdings remain completely accurate (0050 untouched, 2330 net 0 shares)
  const dayPnl = computeDayTradePnL(state.stockTrades, '2026-12');
  assert.equal(dayPnl.summary.netPnL, 8199);
  const portfolio = computeStockPortfolio(state.stockTrades, { '0050': 200 });
  assert.equal(portfolio.holdings.length, 1);
  assert.equal(portfolio.holdings[0].symbol, '0050');
  assert.equal(portfolio.holdings[0].shares, 1000);

  // 2. Atomic rollback: mismatched pairId / missing stockTradeId throws and leaves state completely unchanged
  const snapshotBeforeFail = structuredClone(state);
  assert.throws(() =>
    addDayTradePairWithLinkedLocal(
      state,
      { ...createdPair.buy, id: 'bad-b', pairId: 'pair-a' },
      { ...createdPair.sell, id: 'bad-s', pairId: 'pair-b' },
      null,
      null
    )
  );
  assert.throws(() =>
    addDayTradePairWithLinkedLocal(
      state,
      { ...createdPair.buy, id: 'bad-b2', pairId: 'pair-same' },
      { ...createdPair.sell, id: 'bad-s2', pairId: 'pair-same' },
      { ...createdPair.netTx!, stockTradeId: 'wrong-id' },
      null
    )
  );
  assert.deepEqual(state, snapshotBeforeFail);

  // 3. Edit pair simultaneously updates BOTH legs, replaces linked net tx, and updates account balance
  const updatedBuy: StockTrade = {
    ...createdPair.buy,
    price: 1000,
    fee: 100,
    tax: 0,
  };
  const updatedSell: StockTrade = {
    ...createdPair.sell,
    price: 1015,
    fee: 100,
    tax: 1522,
  };
  state = updateDayTradePairWithLinkedLocal(
    state,
    updatedBuy,
    updatedSell,
    'acc-sec'
  );
  const foundAfterUpdate = findDayTradePair(state.stockTrades, createdPair.pairId);
  assert.ok(foundAfterUpdate);
  assert.equal(foundAfterUpdate.buy.fee, 100);
  assert.equal(foundAfterUpdate.sell.price, 1015);
  assert.equal(foundAfterUpdate.sell.tax, 1522);
  // New net PnL = (1015000 - 1000000) - 100 - (100 + 1522) = 15000 - 1722 = 13278
  assert.equal(state.accounts[0].balance, 2000000 + 13278);
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].amount, 13278);
  assert.equal(state.transactions[0].category, DAY_TRADE_PNL_CATEGORY);

  // 4. Backup JSON & CSV round-trip preserves pairId and keeps legacy trade pairId undefined
  const backupData: LifeOSData = {
    theme: 'light',
    timeBlocks: [],
    accounts: state.accounts,
    transactions: state.transactions,
    stockTrades: state.stockTrades,
    stockPrices: {},
    reflections: {},
  };
  const parsedBackup = parseJsonBackup(buildJsonBackup(backupData));
  const restoredPair = findDayTradePair(parsedBackup.stockTrades, createdPair.pairId);
  assert.ok(restoredPair);
  const restoredLegacy = parsedBackup.stockTrades.find((t) => t.id === 'legacy-buy-1');
  assert.ok(restoredLegacy);
  assert.equal(restoredLegacy.pairId, undefined);
  const csv = buildCsvBackup(backupData);
  assert.ok(csv.includes('當沖配對ID'));
  assert.ok(csv.includes(createdPair.pairId));

  // 5. Delete pair removes BOTH stock legs, ALL linked transactions, and restores balance while leaving legacy trade untouched
  state = deleteDayTradePairWithLinkedLocal(state, createdPair.pairId);
  assert.equal(state.stockTrades.length, 1);
  assert.equal(state.stockTrades[0].id, 'legacy-buy-1');
  assert.equal(state.transactions.length, 0);
  assert.equal(state.accounts[0].balance, 2000000);
});

test('asymmetric day-trade pairs support independent buy/sell shares, fee proration, inventory checks, and deletion guards', async () => {
  // 1. Buy 4000 @ 100 (fee 400), Sell 3000 @ 105 (fee 450 + tax 450 = 900)
  //    Matched M = 3000, gross = 3000 * (105 - 100) = 15000
  //    dayTradeFee = 400 * (3000/4000) + 900 * (3000/3000) = 300 + 900 = 1200
  //    netPnL = 15000 - 1200 = 13800
  //    excessBuy = 1000, excessBuyCost = (400000 + 400) * (1000/4000) = 100100
  const buyMorePreview = computeDayTradePairPreview({
    buyShares: 4000,
    sellShares: 3000,
    buyPrice: 100,
    buyFee: 400,
    buyTax: 0,
    sellPrice: 105,
    sellFee: 450,
    sellTax: 450,
  });
  assert.equal(buyMorePreview.matchedShares, 3000);
  assert.equal(buyMorePreview.grossPnL, 15000);
  assert.equal(buyMorePreview.dayTradeFee, 1200);
  assert.equal(buyMorePreview.netPnL, 13800);
  assert.equal(buyMorePreview.excessBuyShares, 1000);
  assert.equal(buyMorePreview.excessBuyCost, 100100);
  assert.equal(buyMorePreview.excessSellShares, 0);

  // Build payloads preserve distinct buy/sell shares
  const builtBuyMore = buildDayTradePairPayloads({
    symbol: '2317',
    name: '鴻海',
    date: '2026-12-22',
    market: 'TW',
    currency: 'TWD',
    session: 'regular',
    settleDays: 2,
    buyShares: '4000',
    sellShares: '3000',
    buyPrice: '100',
    buyFee: '400',
    sellPrice: '105',
    sellFee: '450+450',
  });
  assert.equal(builtBuyMore.valid, true);
  if (!builtBuyMore.valid) return;
  assert.equal(builtBuyMore.buy.shares, 4000);
  assert.equal(builtBuyMore.sell.shares, 3000);

  // Persist via storageService & local helper => two legs keep distinct shares, remaining 1000 shares become holding
  const createdBuyMore = await storageService.createDayTradePair(
    builtBuyMore.buy,
    builtBuyMore.sell,
    null,
    null,
    null,
    null
  );
  assert.equal(createdBuyMore.buy.shares, 4000);
  assert.equal(createdBuyMore.sell.shares, 3000);
  assert.equal(createdBuyMore.buy.pairId, createdBuyMore.sell.pairId);

  let state = addDayTradePairWithLinkedLocal(
    { accounts: [], transactions: [], stockTrades: [] },
    createdBuyMore.buy,
    createdBuyMore.sell,
    null,
    null
  );
  const holdingsAfterBuyMore = computeStockPortfolio(state.stockTrades, { '2317': 105 });
  assert.equal(holdingsAfterBuyMore.holdings.length, 1);
  assert.equal(holdingsAfterBuyMore.holdings[0].shares, 1000);
  assert.equal(roundMoney2(holdingsAfterBuyMore.holdings[0].totalInvested), 100100);

  const dayTradeAfterBuyMore = computeDayTradePnL(state.stockTrades, '2026-12');
  assert.equal(dayTradeAfterBuyMore.summary.netPnL, 13800);

  // 2. Buy 1000, Sell 3000 with NO prior inventory (and a FUTURE buy of 5000 on 2026-12-25) => MUST REJECT
  const futureOnlyTrades: StockTrade[] = [
    {
      id: 'future-buy',
      symbol: '2603',
      name: '長榮',
      date: '2026-12-25',
      side: 'buy',
      shares: 5000,
      price: 200,
      fee: 100,
      tax: 0,
      currency: 'TWD',
      createdAt: '2026-12-25T01:00:00Z',
    },
  ];
  const insufficientCheck = validateDayTradePairInventory(futureOnlyTrades, {
    symbol: '2603',
    currency: 'TWD',
    date: '2026-12-22',
    buyShares: 1000,
    sellShares: 3000,
  });
  assert.equal(insufficientCheck.valid, false);
  assert.equal(insufficientCheck.availableShares, 1000);
  assert.equal(insufficientCheck.message, '賣出股數超過可賣庫存:目前可賣 1,000 股');

  // Preview for sell > buy shows excessSellShares = 2000 and fee proration accurately
  // Buy 1000 @ 200 (cost 200), Sell 3000 @ 210 (cost 1500) => M = 1000, gross = 10000
  // dayTradeFee = 200 * (1000/1000) + 1500 * (1000/3000) = 200 + 500 = 700, net = 9300
  const sellMorePreview = computeDayTradePairPreview({
    buyShares: 1000,
    sellShares: 3000,
    buyPrice: 200,
    buyFee: 200,
    buyTax: 0,
    sellPrice: 210,
    sellFee: 600,
    sellTax: 900,
  });
  assert.equal(sellMorePreview.matchedShares, 1000);
  assert.equal(sellMorePreview.grossPnL, 10000);
  assert.equal(sellMorePreview.dayTradeFee, 700);
  assert.equal(sellMorePreview.netPnL, 9300);
  assert.equal(sellMorePreview.excessBuyShares, 0);
  assert.equal(sellMorePreview.excessSellShares, 2000);

  // addDayTradePairWithLinkedLocal also throws and leaves state unchanged when overselling
  const snapshot = structuredClone(state);
  assert.throws(
    () =>
      addDayTradePairWithLinkedLocal(
        { ...state, stockTrades: futureOnlyTrades },
        {
          id: 'bad-b',
          pairId: 'bad-pair',
          symbol: '2603',
          name: '長榮',
          date: '2026-12-22',
          side: 'buy',
          shares: 1000,
          price: 200,
          fee: 200,
          tax: 0,
          currency: 'TWD',
          createdAt: '2026-12-22T01:00:00Z',
        },
        {
          id: 'bad-s',
          pairId: 'bad-pair',
          symbol: '2603',
          name: '長榮',
          date: '2026-12-22',
          side: 'sell',
          shares: 3000,
          price: 210,
          fee: 600,
          tax: 900,
          currency: 'TWD',
          createdAt: '2026-12-22T01:00:00Z',
        },
        null,
        null
      ),
    /賣出股數超過可賣庫存:目前可賣 1,000 股/
  );
  assert.deepEqual(state, snapshot);

  // 3. Buy 1000, Sell 3000 WITH existing inventory 2000 prior to trade date => ALLOWED (own buy counted before sell)
  const priorInventoryTrades: StockTrade[] = [
    {
      id: 'prior-buy',
      symbol: '2603',
      name: '長榮',
      date: '2026-12-20',
      side: 'buy',
      shares: 2000,
      price: 195,
      fee: 200,
      tax: 0,
      currency: 'TWD',
      createdAt: '2026-12-20T01:00:00Z',
    },
  ];
  const allowedCheck = validateDayTradePairInventory(priorInventoryTrades, {
    symbol: '2603',
    currency: 'TWD',
    date: '2026-12-22',
    buyShares: 1000,
    sellShares: 3000,
  });
  assert.equal(allowedCheck.valid, true);
  assert.equal(allowedCheck.availableShares, 3000);

  const afterSellMore = addDayTradePairWithLinkedLocal(
    { accounts: [], transactions: [], stockTrades: priorInventoryTrades },
    {
      id: 'ok-b',
      pairId: 'ok-pair',
      symbol: '2603',
      name: '長榮',
      date: '2026-12-22',
      side: 'buy',
      shares: 1000,
      price: 200,
      fee: 200,
      tax: 0,
      currency: 'TWD',
      createdAt: '2026-12-22T01:00:00Z',
    },
    {
      id: 'ok-s',
      pairId: 'ok-pair',
      symbol: '2603',
      name: '長榮',
      date: '2026-12-22',
      side: 'sell',
      shares: 3000,
      price: 210,
      fee: 600,
      tax: 900,
      currency: 'TWD',
      createdAt: '2026-12-22T01:00:00Z',
    },
    null,
    null
  );
  const holdingsAfterSellMore = computeStockPortfolio(afterSellMore.stockTrades, {});
  assert.equal(holdingsAfterSellMore.holdings.length, 0);
  assert.equal(holdingsAfterSellMore.warnings.length, 0);

  // 4. Editing pair downward to violate later sell is rejected; deleting pair when later sell depends on excess buy is rejected
  const laterSellTrade: StockTrade = {
    id: 'later-sell-2317',
    symbol: '2317',
    name: '鴻海',
    date: '2026-12-25',
    side: 'sell',
    shares: 1000,
    price: 110,
    fee: 100,
    tax: 300,
    currency: 'TWD',
    createdAt: '2026-12-25T01:00:00Z',
  };
  state = {
    ...state,
    stockTrades: [...state.stockTrades, laterSellTrade],
  };
  const editShrinkCheck = validateDayTradePairInventory(state.stockTrades, {
    symbol: '2317',
    currency: 'TWD',
    date: '2026-12-22',
    buyShares: 3000,
    sellShares: 3000,
    excludePairId: createdBuyMore.pairId,
  });
  assert.equal(editShrinkCheck.valid, false);
  assert.ok(editShrinkCheck.message?.includes('庫存為負'));

  const deleteCheck = validateDeleteDayTradePair(state.stockTrades, createdBuyMore.pairId);
  assert.equal(deleteCheck.valid, false);
  assert.ok(deleteCheck.message?.includes('2317'));
  assert.ok(deleteCheck.message?.includes('庫存為負'));
});

test('day-trade net PnL linked tx rules, exclusion from stats, remainder tx preservation, and account detail stats', async () => {
  assert.equal(isBalanceSystemCategory(DAY_TRADE_PNL_CATEGORY), true);

  const accMain: Account = {
    id: 'acc-main',
    name: '交割帳戶',
    type: '銀行活存',
    balance: 500000,
    currency: 'TWD',
  };
  const accOther: Account = {
    id: 'acc-other',
    name: '生活帳戶',
    type: '銀行活存',
    balance: 20000,
    currency: 'TWD',
  };

  // 1. Same-day buy 1000 / sell 1000 LOSS => expense 當沖損益 tx
  const lossBuy: Omit<StockTrade, 'id' | 'createdAt'> = {
    symbol: '2330',
    name: '台積電',
    date: '2026-12-10',
    side: 'buy',
    shares: 1000,
    price: 1000,
    fee: 142,
    tax: 0,
    settleDays: 2,
    currency: 'TWD',
  };
  const lossSell: Omit<StockTrade, 'id' | 'createdAt'> = {
    ...lossBuy,
    side: 'sell',
    price: 990,
    fee: 141,
    tax: 1485,
  };
  const lossPayloads = createDayTradePairLinkedTransactionPayloads(lossBuy, lossSell, 'acc-main', 'TWD');
  assert.ok(lossPayloads?.netTx);
  assert.equal(lossPayloads.netTx.category, DAY_TRADE_PNL_CATEGORY);
  assert.equal(lossPayloads.netTx.type, 'expense');
  // gross = -10000, fees = 142 + 141 + 1485 = 1768 => net = -11768
  assert.equal(lossPayloads.netTx.amount, 11768);
  assert.equal(lossPayloads.netTx.note, '2330 台積電 當沖淨損益 1000 股 · 買 1000 賣 1000');
  assert.equal(lossPayloads.excessTx, null);

  // 2. Same-day buy 1000 / sell 1000 with net PnL === 0 => NO 當沖損益 tx written
  const breakEvenBuy: Omit<StockTrade, 'id' | 'createdAt'> = {
    symbol: '2454',
    name: '聯發科',
    date: '2026-12-11',
    side: 'buy',
    shares: 1000,
    price: 1000,
    fee: 100,
    tax: 0,
    settleDays: 2,
    currency: 'TWD',
  };
  const breakEvenSell: Omit<StockTrade, 'id' | 'createdAt'> = {
    ...breakEvenBuy,
    side: 'sell',
    price: 1001,
    fee: 100,
    tax: 800,
  };
  const breakEvenPayloads = createDayTradePairLinkedTransactionPayloads(breakEvenBuy, breakEvenSell, 'acc-main', 'TWD');
  assert.ok(breakEvenPayloads);
  assert.equal(breakEvenPayloads.netTx, null);
  assert.equal(breakEvenPayloads.excessTx, null);

  // 3. Asymmetric buy 4000 / sell 3000 => M=3000 當沖損益 tx + 1000-share normal buy tx
  const asymBuy: Omit<StockTrade, 'id' | 'createdAt'> = {
    symbol: '2317',
    name: '鴻海',
    date: '2026-12-15',
    side: 'buy',
    shares: 4000,
    price: 100,
    fee: 400,
    tax: 0,
    settleDays: 2,
    currency: 'TWD',
  };
  const asymSell: Omit<StockTrade, 'id' | 'createdAt'> = {
    ...asymBuy,
    side: 'sell',
    shares: 3000,
    price: 105,
    fee: 450,
    tax: 450,
  };
  const asymPayloads = createDayTradePairLinkedTransactionPayloads(asymBuy, asymSell, 'acc-main', 'TWD');
  assert.ok(asymPayloads?.netTx && asymPayloads?.excessTx);
  assert.equal(asymPayloads.netTx.category, DAY_TRADE_PNL_CATEGORY);
  assert.equal(asymPayloads.netTx.type, 'income');
  assert.equal(asymPayloads.netTx.amount, 13800);
  assert.equal(asymPayloads.netTx.note, '2317 鴻海 當沖淨損益 3000 股 · 買 4000 賣 3000');
  assert.equal(asymPayloads.excessLeg, 'buy');
  assert.equal(asymPayloads.excessTx.category, STOCK_TRADE_CATEGORY);
  assert.equal(asymPayloads.excessTx.type, 'expense');
  assert.equal(asymPayloads.excessTx.amount, 100100);

  const createdAsym = await storageService.createDayTradePair(
    asymBuy,
    asymSell,
    asymPayloads.netTx,
    asymPayloads.excessTx,
    asymPayloads.excessLeg,
    null
  );
  let state = addDayTradePairWithLinkedLocal(
    { accounts: [accMain, accOther], transactions: [], stockTrades: [] },
    createdAsym.buy,
    createdAsym.sell,
    createdAsym.netTx,
    createdAsym.excessTx
  );
  assert.equal(state.transactions.length, 2);
  // Balance = 500000 + 13800 - 100100 = 413700
  assert.equal(state.accounts[0].balance, 413700);

  // Add normal income, expense, transfer, and previous-month tx for stats & account detail verification
  const normalTxs: Transaction[] = [
    {
      id: 'tx-salary',
      date: '2026-12-05',
      type: 'income',
      amount: 50000,
      fee: 0,
      accountId: 'acc-main',
      category: '薪資',
      note: '12月薪資',
      createdAt: '2026-12-05T01:00:00Z',
    },
    {
      id: 'tx-transfer',
      date: '2026-12-06',
      type: 'transfer',
      amount: 10000,
      fee: 15,
      accountId: 'acc-main',
      toAccountId: 'acc-other',
      category: '帳戶互轉',
      note: '生活費',
      createdAt: '2026-12-06T01:00:00Z',
    },
    {
      id: 'tx-food-other',
      date: '2026-12-07',
      type: 'expense',
      amount: 300,
      fee: 0,
      accountId: 'acc-other',
      category: '餐飲',
      note: '午餐',
      createdAt: '2026-12-07T01:00:00Z',
    },
    {
      id: 'tx-nov-income',
      date: '2026-11-20',
      type: 'income',
      amount: 45000,
      fee: 0,
      accountId: 'acc-main',
      category: '薪資',
      note: '11月薪資',
      createdAt: '2026-11-20T01:00:00Z',
    },
  ];
  state = {
    ...state,
    transactions: [...state.transactions, ...normalTxs],
  };

  // remainderTxIds protects the 100100 remainder buy tx from being double-excluded
  const exclusions = computeDayTradeExclusions(state.stockTrades);
  const remainderTxIds = buildDayTradeRemainderTxIds(state.transactions, state.stockTrades);
  assert.equal(remainderTxIds.has(createdAsym.excessTx!.id), true);

  // Overall finance summary: income = 50000 + 10000 transfer in (當沖損益 13800 excluded!), expense = 100100 + 10000 transfer out + 15 + 300 = 110415
  const summary = computeFinanceSummary(
    state.accounts,
    state.transactions,
    '2026-12',
    exclusions,
    remainderTxIds
  );
  assert.equal(summary.monthlyIncome, 60000);
  assert.equal(summary.monthlyExpense, 110415);

  const incomeBreakdown = computeIncomeBreakdown(
    state.transactions,
    '2026-12',
    undefined,
    undefined,
    exclusions,
    remainderTxIds
  );
  assert.equal(incomeBreakdown.totalIncome, 60000);
  assert.equal(incomeBreakdown.slices.some((s) => s.category === DAY_TRADE_PNL_CATEGORY), false);
  assert.equal(incomeBreakdown.slices.find((s) => s.category === TRANSFER_IN_CATEGORY)?.amount, 10000);

  const expenseBreakdown = computeExpenseBreakdown(
    state.transactions,
    '2026-12',
    undefined,
    undefined,
    exclusions,
    remainderTxIds
  );
  assert.equal(expenseBreakdown.totalExpense, 110400); // 100100 stock + 300 food + 10000 transfer out
  assert.equal(expenseBreakdown.slices.find((s) => s.category === STOCK_TRADE_CATEGORY)?.amount, 100100);
  assert.equal(expenseBreakdown.slices.find((s) => s.category === TRANSFER_OUT_CATEGORY)?.amount, 10000);

  // AccountDetail stats for acc-main in 2026-12: income 50000, expense 100100 + 10000 transfer out + 15 fee = 110115
  const mainDecStats = computeAccountMonthlyStats(
    'acc-main',
    state.transactions,
    '2026-12',
    exclusions,
    remainderTxIds
  );
  assert.equal(mainDecStats.monthlyIncome, 50000);
  assert.equal(mainDecStats.monthlyExpense, 110115);
  assert.equal(mainDecStats.monthlyNet, -60115);
  assert.equal(mainDecStats.monthlyTransferOut, 10000);
  assert.equal(mainDecStats.monthlyTransferIn, 0);

  // AccountDetail stats for acc-other in 2026-12: income 10000 transfer in, expense 300, transferIn 10000, transferOut 0
  const otherDecStats = computeAccountMonthlyStats(
    'acc-other',
    state.transactions,
    '2026-12',
    exclusions,
    remainderTxIds
  );
  assert.equal(otherDecStats.monthlyIncome, 10000);
  assert.equal(otherDecStats.monthlyExpense, 300);
  assert.equal(otherDecStats.monthlyTransferIn, 10000);
  assert.equal(otherDecStats.monthlyTransferOut, 0);

  // Month switching to 2026-11
  const mainNovStats = computeAccountMonthlyStats(
    'acc-main',
    state.transactions,
    '2026-11',
    exclusions,
    remainderTxIds
  );
  assert.equal(mainNovStats.monthlyIncome, 45000);
  assert.equal(mainNovStats.monthlyExpense, 0);

  // Asymmetric pair with netPnL === 0 STILL protects remainder buy tx via amount fallback
  const zeroNetBuy: StockTrade = {
    id: 'zn-b',
    pairId: 'zn-pair',
    symbol: '2881',
    name: '富邦金',
    date: '2026-12-18',
    side: 'buy',
    shares: 2000,
    price: 100,
    fee: 100,
    tax: 0,
    settleDays: 2,
    currency: 'TWD',
    createdAt: '2026-12-18T01:00:00Z',
  };
  const zeroNetSell: StockTrade = {
    ...zeroNetBuy,
    id: 'zn-s',
    side: 'sell',
    shares: 1000,
    price: 101,
    fee: 100,
    tax: 850,
  };
  const znPayloads = createDayTradePairLinkedTransactionPayloads(zeroNetBuy, zeroNetSell, 'acc-main', 'TWD');
  assert.equal(znPayloads?.netTx, null);
  assert.ok(znPayloads?.excessTx);
  const znExcessTx: Transaction = {
    ...znPayloads.excessTx,
    id: 'zn-rem-tx',
    createdAt: '2026-12-18T01:00:00Z',
  };
  const znRemainderSet = buildDayTradeRemainderTxIds([znExcessTx], [zeroNetBuy, zeroNetSell]);
  assert.equal(znRemainderSet.has('zn-rem-tx'), true);

  // Delete asymmetric pair cleans up BOTH 當沖損益 AND 投資交易 remainder txs and restores balance
  state = deleteDayTradePairWithLinkedLocal(state, createdAsym.pairId);
  assert.equal(state.stockTrades.length, 0);
  assert.equal(
    state.transactions.some((t) => t.id === createdAsym.netTx!.id || t.id === createdAsym.excessTx!.id),
    false
  );
  assert.equal(state.accounts[0].balance, 500000);
});

test('stock trade history month filter, stepping, combined search, stats, empty state, and portfolio isolation', () => {
  const currentMonth = getTaipeiToday().slice(0, 7);
  const sampleTrades: StockTrade[] = [
    {
      id: 't-oct-buy',
      symbol: '2330',
      name: '台積電',
      date: '2026-10-05',
      side: 'buy',
      shares: 1000,
      price: 900,
      fee: 100,
      tax: 0,
      currency: 'TWD',
      createdAt: '2026-10-05T01:00:00Z',
    },
    {
      id: 't-nov-buy',
      symbol: '2317',
      name: '鴻海',
      date: '2026-11-10',
      side: 'buy',
      shares: 2000,
      price: 200,
      fee: 200,
      tax: 0,
      currency: 'TWD',
      createdAt: '2026-11-10T01:00:00Z',
    },
    {
      id: 't-nov-sell',
      symbol: '2317',
      name: '鴻海',
      date: '2026-11-10',
      side: 'sell',
      shares: 1000,
      price: 210,
      fee: 100,
      tax: 300,
      currency: 'TWD',
      tradeTime: '11:00',
      pairId: 'pair-nov-1',
      createdAt: '2026-11-10T03:00:00Z',
    },
    {
      id: 't-nov-pair-buy',
      symbol: '2317',
      name: '鴻海',
      date: '2026-11-10',
      side: 'buy',
      shares: 1000,
      price: 205,
      fee: 100,
      tax: 0,
      currency: 'TWD',
      tradeTime: '09:30',
      pairId: 'pair-nov-1',
      createdAt: '2026-11-10T01:30:00Z',
    },
    {
      id: 't-nov-div',
      symbol: '2330',
      name: '台積電',
      date: '2026-11-20',
      side: 'dividend',
      shares: 1000,
      price: 4,
      fee: 10,
      tax: 0,
      currency: 'TWD',
      createdAt: '2026-11-20T01:00:00Z',
    },
  ];

  // 1. Default available months includes currentMonth even when currentMonth has NO trades, sorted newest-first
  const available = buildStockTradeAvailableMonths(sampleTrades, currentMonth);
  assert.equal(available.includes(currentMonth), true);
  assert.equal(available.includes('2026-11'), true);
  assert.equal(available.includes('2026-10'), true);
  assert.deepEqual(
    available,
    [...available].sort((a, b) => b.localeCompare(a))
  );

  // 2. Empty currentMonth defaults to currentMonth and renders empty state in StocksView SSR
  const emptyCurrentMonthTrades = filterStockTradesByMonthAndSearch(sampleTrades, currentMonth, '');
  if (currentMonth !== '2026-11' && currentMonth !== '2026-10') {
    assert.equal(emptyCurrentMonthTrades.length, 0);
  }
  const ssrHtml = renderToStaticMarkup(
    createElement(StocksView, {
      trades: [
        {
          id: 'old-only',
          symbol: '2330',
          name: '台積電',
          date: '2025-01-10',
          side: 'buy',
          shares: 1000,
          price: 800,
          fee: 100,
          tax: 0,
          currency: 'TWD',
          createdAt: '2025-01-10T01:00:00Z',
        },
      ],
      stockPrices: { '2330': 900 },
      onAddTrade: () => {},
      onDeleteTrade: () => {},
      onUpdatePrice: () => {},
    })
  );
  assert.ok(ssrHtml.includes(`${formatMonthLabel(currentMonth)}沒有股票交易紀錄`));
  assert.ok(ssrHtml.includes('全部月份'));
  // Holdings table still shows 2330 even though currentMonth has no trades!
  assert.ok(ssrHtml.includes('1,000'));

  // 3. Switching months shows ONLY that month's trades; day-trade pair stays together in 2026-11
  const novOnly = filterStockTradesByMonthAndSearch(sampleTrades, '2026-11', '');
  assert.equal(novOnly.length, 4);
  assert.equal(novOnly.filter((t) => t.pairId === 'pair-nov-1').length, 2);
  assert.equal(novOnly.some((t) => t.id === 't-oct-buy'), false);
  // Sorted newest-first: dividend 11-20 before 11-10 trades
  assert.equal(novOnly[0].id, 't-nov-div');

  // 4. Stepping handles bounds and skips empty intermediate months
  const sparseMonths = ['2026-12', '2026-10'];
  assert.equal(stepStockTradeMonth('2026-12', sparseMonths, 1), '2026-12');
  assert.equal(stepStockTradeMonth('2026-12', sparseMonths, -1), '2026-10');
  assert.equal(stepStockTradeMonth('2026-10', sparseMonths, -1), '2026-10');
  assert.equal(stepStockTradeMonth('2026-11', sparseMonths, -1), '2026-10');
  assert.equal(stepStockTradeMonth('2026-11', sparseMonths, 1), '2026-12');
  assert.equal(stepStockTradeMonth(ALL_STOCK_MONTHS, sparseMonths, -1), ALL_STOCK_MONTHS);

  // 5. "全部月份" returns all trades
  const allTrades = filterStockTradesByMonthAndSearch(sampleTrades, ALL_STOCK_MONTHS, '');
  assert.equal(allTrades.length, sampleTrades.length);

  // 6. Month filter AND search keyword apply together (month first, then search)
  const nov2330 = filterStockTradesByMonthAndSearch(sampleTrades, '2026-11', '2330');
  assert.deepEqual(
    nov2330.map((t) => t.id),
    ['t-nov-div']
  );
  const all2330 = filterStockTradesByMonthAndSearch(sampleTrades, ALL_STOCK_MONTHS, '台積電');
  assert.deepEqual(
    all2330.map((t) => t.id),
    ['t-nov-div', 't-oct-buy']
  );

  // 7. Monthly stats & all-months stats match settlement/dividend formulas exactly
  const novStats = computeStockTradePeriodStats(novOnly);
  assert.equal(novStats.count, 4);
  assert.equal(novStats.byCurrency.length, 1);
  // buyTotal = (2000*200 + 200) + (1000*205 + 100) = 400200 + 205100 = 605300
  // sellTotal = 1000*210 - 100 - 300 = 209600
  // dividendTotal = 1000*4 - 10 = 3990
  assert.equal(novStats.byCurrency[0].buyTotal, 605300);
  assert.equal(novStats.byCurrency[0].sellTotal, 209600);
  assert.equal(novStats.byCurrency[0].dividendTotal, 3990);

  const allStats = computeStockTradePeriodStats(allTrades);
  assert.equal(allStats.count, 5);
  assert.equal(allStats.byCurrency[0].buyTotal, 605300 + 900100);
  assert.equal(allStats.byCurrency[0].sellTotal, 209600);
  assert.equal(allStats.byCurrency[0].dividendTotal, 3990);

  // 8. Month filtering does NOT change computeStockPortfolio results
  const fullPortfolio = computeStockPortfolio(sampleTrades, { '2330': 950, '2317': 220 });
  assert.equal(fullPortfolio.holdings.length, 2);
  assert.equal(fullPortfolio.holdings.find((h) => h.symbol === '2330')?.shares, 1000);
  assert.equal(fullPortfolio.holdings.find((h) => h.symbol === '2317')?.shares, 2000);

  // 9. Editing a trade date to another month keeps selected month unchanged
  const selectedMonth = '2026-11';
  const updatedTrades = sampleTrades.map((t) =>
    t.id === 't-nov-div' ? { ...t, date: '2026-09-15' } : t
  );
  const updatedAvailable = buildStockTradeAvailableMonths(updatedTrades, currentMonth);
  assert.equal(updatedAvailable.includes('2026-09'), true);
  // Staying on 2026-11 no longer shows the moved dividend trade, while 2026-09 has it
  const novAfterMove = filterStockTradesByMonthAndSearch(updatedTrades, selectedMonth, '');
  assert.equal(novAfterMove.some((t) => t.id === 't-nov-div'), false);
  const sepAfterMove = filterStockTradesByMonthAndSearch(updatedTrades, '2026-09', '');
  assert.deepEqual(sepAfterMove.map((t) => t.id), ['t-nov-div']);
});

test('custom timeblock tags seed defaults, validate CRUD, preserve colors, expand timeline, and round-trip JSON backup', () => {
  // 1. Empty and legacy (expense/income only) categories receive the 5 default timeblock tags
  const seededEmpty = ensureDefaultTimeBlockCategories([]);
  assert.deepEqual(
    getSortedCategoriesByKind(seededEmpty, 'timeblock').map((c) => c.name),
    [...DEFAULT_TIMEBLOCK_CATEGORY_NAMES]
  );

  const legacyOnly = seededEmpty.filter((c) => c.kind !== 'timeblock');
  assert.equal(legacyOnly.some((c) => c.kind === 'timeblock'), false);
  const seededFromLegacy = ensureDefaultTimeBlockCategories(legacyOnly);
  assert.deepEqual(
    getSortedCategoriesByKind(seededFromLegacy, 'timeblock').map((c) => c.name),
    [...DEFAULT_TIMEBLOCK_CATEGORY_NAMES]
  );
  // Existing expense/income categories untouched
  assert.equal(
    seededFromLegacy.filter((c) => c.kind === 'expense').length,
    legacyOnly.filter((c) => c.kind === 'expense').length
  );

  // 2. Color consistency before and after adding new tags
  const colorMapBefore = new Map(
    DEFAULT_TIMEBLOCK_CATEGORY_NAMES.map((n) => [n, getTimeBlockCategoryColor(n)])
  );

  // 3. Add custom tag with trimming + validation (blank, duplicate, >12 chars)
  assert.equal(validateCategoryName('timeblock', '   ', seededFromLegacy).valid, false);
  assert.equal(validateCategoryName('timeblock', '深度工作', seededFromLegacy).valid, false);
  assert.equal(validateCategoryName('timeblock', '超過十二個字元的自訂時間箱標籤名稱', seededFromLegacy).valid, false);

  const { categories: withCustom, created: customTag } = addCategoryLocal(
    seededFromLegacy,
    'timeblock',
    '  交易覆盤  ',
    'tb-custom-1',
    '2026-12-22T00:00:00Z'
  );
  assert.equal(customTag.name, '交易覆盤');
  for (const name of DEFAULT_TIMEBLOCK_CATEGORY_NAMES) {
    assert.equal(getTimeBlockCategoryColor(name), colorMapBefore.get(name));
  }
  assert.equal(
    getTimeBlockCategoryColor('交易覆盤'),
    getTimeBlockCategoryColor('交易覆盤')
  );

  // 4. Rename syncs all matching timeBlocks
  const initialBlocks: TimeBlock[] = [
    {
      id: 'blk-1',
      date: '2026-12-22',
      kind: 'plan',
      title: '盤後覆盤',
      category: '交易覆盤',
      startSlot: 30,
      endSlot: 32,
      createdAt: '2026-12-22T01:00:00Z',
    },
    {
      id: 'blk-2',
      date: '2026-12-22',
      kind: 'log',
      title: '撰寫筆記',
      category: '學習成長',
      startSlot: 34,
      endSlot: 36,
      createdAt: '2026-12-22T02:00:00Z',
    },
  ];
  const renamed = renameCategoryWithTimeBlocksLocal(
    withCustom,
    initialBlocks,
    customTag.id,
    '投資覆盤'
  );
  assert.equal(renamed.affectedCount, 1);
  assert.equal(renamed.timeBlocks[0].category, '投資覆盤');
  assert.equal(renamed.timeBlocks[1].category, '學習成長');

  // 5. Delete keeps original tag names intact on existing blocks
  const deleted = deleteTimeBlockCategoryLocal(
    renamed.categories,
    renamed.timeBlocks,
    customTag.id
  );
  assert.equal(deleted.affectedCount, 1);
  assert.equal(deleted.categories.some((c) => c.id === customTag.id), false);
  assert.equal(deleted.timeBlocks[0].category, '投資覆盤');

  // 6. SSR: TimeboxingView expands timeline to lg:col-span-12, shows 管理標籤 & custom tag
  const tbHtml = renderToStaticMarkup(
    createElement(TimeboxingView, {
      selectedDate: '2026-12-22',
      onChangeDate: () => {},
      timeBlocks: deleted.timeBlocks,
      categories: renamed.categories,
      copiedBlock: null,
      onCopyTimeBlock: () => {},
      onSaveTimeBlock: () => {},
      onDeleteTimeBlock: () => {},
      onAddCategory: async (_kind, name) => ({
        id: 'new-tag',
        kind: 'timeblock',
        name,
        sortOrder: 99,
        createdAt: '',
      }),
      onOpenAppleCalendar: () => {},
    })
  );
  assert.equal(tbHtml.includes('lg:col-span-12'), true);
  assert.equal(tbHtml.includes('30分鐘時間軸'), true);
  assert.equal(tbHtml.includes('管理標籤'), true);
  assert.equal(tbHtml.includes('投資覆盤'), true);

  // 7. SSR: TimeBlockModal shows custom list, keeps deleted/orphaned tag, and exposes ＋ 新增標籤…
  const modalHtml = renderToStaticMarkup(
    createElement(TimeBlockModal, {
      isOpen: true,
      date: '2026-12-22',
      initialKind: 'plan',
      initialStartSlot: 30,
      initialEndSlot: 32,
      editingBlock: deleted.timeBlocks[0], // orphaned tag '投資覆盤'
      allBlocks: deleted.timeBlocks,
      categories: ['深度工作', '會議溝通'],
      onAddCategory: async (name) => ({
        id: 'm-tag',
        kind: 'timeblock',
        name,
        sortOrder: 2,
        createdAt: '',
      }),
      onClose: () => {},
      onSave: () => {},
      onDelete: () => {},
    })
  );
  assert.equal(modalHtml.includes('投資覆盤'), true);
  assert.equal(modalHtml.includes('深度工作'), true);
  assert.equal(modalHtml.includes('＋ 新增標籤…'), true);
  assert.equal(modalHtml.includes(ADD_CATEGORY_OPTION_VALUE), true);

  // 8. Apple Calendar .ics outputs dynamic custom tag name
  const ics = generateIcsCalendar(deleted.timeBlocks);
  assert.equal(ics.includes('分類：投資覆盤'), true);
  assert.equal(ics.includes('CATEGORIES:投資覆盤'), true);

  // 9. JSON backup round-trip preserves custom timeblock categories and custom block tag names
  const jsonText = buildJsonBackup(
    {
      accounts: [],
      transactions: [],
      categories: renamed.categories,
      timeBlocks: deleted.timeBlocks,
      stockTrades: [],
      stockPrices: {},
      reflections: {},
      theme: 'light',
    },
    '2026-12-22T06:00:00Z'
  );
  const parsed = parseJsonBackup(jsonText);
  assert.equal(parsed.timeBlocks[0].category, '投資覆盤');
  assert.equal(
    parsed.categories.some((c) => c.kind === 'timeblock' && c.name === '投資覆盤'),
    true
  );

  // 10. Importing legacy JSON backup with removed inbox fields ignores them without throwing
  const legacyJson = JSON.stringify({
    version: '1.0',
    data: {
      accounts: [],
      transactions: [],
      ['inbox' + 'Tasks']: [{ id: 'old-1', title: 'legacy' }],
      schedules: [
        {
          id: 'blk-legacy',
          date: '2026-12-22',
          kind: 'plan',
          title: 'Legacy block',
          category: '投資覆盤',
          startSlot: 18,
          endSlot: 20,
          ['source' + 'InboxId']: 'old-1',
        },
      ],
    },
  });
  const parsedLegacy = parseJsonBackup(legacyJson);
  assert.equal(parsedLegacy.timeBlocks.length, 1);
  assert.equal('inbox' + 'Tasks' in parsedLegacy, false);
  assert.equal('source' + 'InboxId' in parsedLegacy.timeBlocks[0], false);
});

test('getErrorMessage extracts Error, PostgrestError fields, strings, and falls back cleanly for empty objects', () => {
  assert.equal(getErrorMessage(new Error('連線逾時')), '連線逾時');
  assert.equal(
    getErrorMessage({ message: 'relation does not exist', code: '42P01' }),
    'relation does not exist'
  );
  assert.equal(
    getErrorMessage({ details: 'Key is missing', hint: 'Check FK', code: '23503' }),
    'Key is missing'
  );
  assert.equal(
    getErrorMessage({ hint: 'Try refreshing', code: 'PGRST301' }),
    'Try refreshing'
  );
  assert.equal(getErrorMessage({ code: '42501' }), '42501');
  assert.equal(getErrorMessage('直接錯誤字串'), '直接錯誤字串');
  assert.equal(getErrorMessage({ foo: 'bar' }), '{"foo":"bar"}');
  assert.equal(getErrorMessage({}, '雲端同步失敗'), '雲端同步失敗');
  assert.equal(getErrorMessage(null, '雲端同步失敗'), '雲端同步失敗');
  assert.equal(getErrorMessage('   ', '雲端同步失敗'), '雲端同步失敗');
});

test('transfer countsAsCashflow rules: bank-to-bank, credit card repayment default/manual toggle, fee, cross-currency, balance isolation, legacy backup, and reserved categories', () => {
  const accounts: Account[] = [
    { id: 'bank-a', name: '國泰活存', type: '銀行活存', balance: 50000, currency: 'TWD' },
    { id: 'bank-b', name: '台新活存', type: '銀行活存', balance: 10000, currency: 'TWD' },
    { id: 'cc-1', name: '玉山信用卡', type: '信用卡', balance: -5000, currency: 'TWD' },
    { id: 'usd-1', name: '美元活存', type: '銀行活存', balance: 1000, currency: 'USD' },
  ];
  const accountTypeMap = new Map(accounts.map((a) => [a.id, a.type]));
  const accountCurrencyMap = new Map(accounts.map((a) => [a.id, a.currency]));

  // 1. Bank-to-bank transfer counts as expense (source) and income (destination), plus fee as source expense
  const bankTransfer: Transaction = {
    id: 'tr-bank',
    date: '2026-12-10',
    type: 'transfer',
    amount: 8000,
    fee: 15,
    accountId: 'bank-a',
    toAccountId: 'bank-b',
    category: '帳戶互轉',
    createdAt: '2026-12-10T01:00:00Z',
  };
  assert.equal(resolveTransferCountsAsCashflow(bankTransfer, accountTypeMap), true);
  assert.equal(getTransferCashflowStatusLabel(bankTransfer, accountTypeMap), '計入收支');

  const bankSummary = computeFinanceSummary(accounts, [bankTransfer], '2026-12');
  assert.equal(bankSummary.monthlyExpense, 8015);
  assert.equal(bankSummary.monthlyIncome, 8000);
  assert.equal(bankSummary.monthlyNet, -15);

  const bankExpBd = computeExpenseBreakdown([bankTransfer], '2026-12', 'TWD', accountCurrencyMap, undefined, undefined, accountTypeMap);
  assert.equal(bankExpBd.totalExpense, 8000);
  assert.equal(bankExpBd.slices[0].category, TRANSFER_OUT_CATEGORY);
  const bankIncBd = computeIncomeBreakdown([bankTransfer], '2026-12', 'TWD', accountCurrencyMap, undefined, undefined, accountTypeMap);
  assert.equal(bankIncBd.totalIncome, 8000);
  assert.equal(bankIncBd.slices[0].category, TRANSFER_IN_CATEGORY);

  // 2. Bank-to-credit-card repayment defaults to NOT counting (countsAsCashflow omitted -> false)
  const ccRepayDefault: Transaction = {
    id: 'tr-cc-default',
    date: '2026-12-11',
    type: 'transfer',
    amount: 3000,
    fee: 10,
    accountId: 'bank-a',
    toAccountId: 'cc-1',
    category: '帳戶互轉',
    createdAt: '2026-12-11T01:00:00Z',
  };
  assert.equal(resolveTransferCountsAsCashflow(ccRepayDefault, accountTypeMap), false);
  assert.equal(getTransferCashflowStatusLabel(ccRepayDefault, accountTypeMap), '還款不計入');

  const ccDefaultSummary = computeFinanceSummary(accounts, [ccRepayDefault], '2026-12');
  assert.equal(ccDefaultSummary.monthlyIncome, 0);
  assert.equal(ccDefaultSummary.monthlyExpense, 0);
  assert.equal(ccDefaultSummary.monthlyNet, 0);
  assert.equal(
    computeExpenseBreakdown([ccRepayDefault], '2026-12', 'TWD', accountCurrencyMap, undefined, undefined, accountTypeMap).slices.length,
    0
  );
  assert.equal(
    computeIncomeBreakdown([ccRepayDefault], '2026-12', 'TWD', accountCurrencyMap, undefined, undefined, accountTypeMap).slices.length,
    0
  );

  // Balances still update identically whether countsAsCashflow is false or true
  const txCountsFalse: Transaction = { ...ccRepayDefault, countsAsCashflow: false };
  const txCountsTrue: Transaction = { ...ccRepayDefault, countsAsCashflow: true };
  const balFalse = applyTransactionToAccounts(accounts, txCountsFalse, 1);
  const balTrue = applyTransactionToAccounts(accounts, txCountsTrue, 1);
  assert.deepEqual(balFalse, balTrue);
  assert.equal(balFalse.find((a) => a.id === 'bank-a')!.balance, 50000 - 3010);
  assert.equal(balFalse.find((a) => a.id === 'cc-1')!.balance, -5000 + 3000);

  // 3. Manually checked credit card repayment (countsAsCashflow: true) counts both sides + fee
  const ccRepayIncluded: Transaction = { ...ccRepayDefault, id: 'tr-cc-inc', countsAsCashflow: true };
  assert.equal(getTransferCashflowStatusLabel(ccRepayIncluded, accountTypeMap), '計入收支');
  const ccIncSummary = computeFinanceSummary(accounts, [ccRepayIncluded], '2026-12');
  assert.equal(ccIncSummary.monthlyIncome, 3000);
  assert.equal(ccIncSummary.monthlyExpense, 3010);

  // Manually unchecked bank-to-bank transfer shows 未計入 and is excluded from stats
  const bankExcluded: Transaction = { ...bankTransfer, id: 'tr-bank-off', countsAsCashflow: false };
  assert.equal(getTransferCashflowStatusLabel(bankExcluded, accountTypeMap), '未計入');
  assert.equal(computeFinanceSummary(accounts, [bankExcluded], '2026-12').monthlyExpense, 0);

  // 4. Cross-currency transfer counts each side in its own native currency without conversion
  const fxTransfer: Transaction = {
    id: 'tr-fx',
    date: '2026-12-12',
    type: 'transfer',
    amount: 32000,
    toAmount: 1000,
    fxRate: 1 / 32,
    fee: 100,
    accountId: 'bank-a',
    toAccountId: 'usd-1',
    category: '帳戶互轉',
    countsAsCashflow: true,
    createdAt: '2026-12-12T01:00:00Z',
  };
  const byCur = computeFinanceSummaryByCurrency(accounts, [fxTransfer], '2026-12');
  const twd = byCur.find((b) => b.currency === 'TWD')!;
  const usd = byCur.find((b) => b.currency === 'USD')!;
  assert.equal(twd.monthlyExpense, 32100);
  assert.equal(twd.monthlyIncome, 0);
  assert.equal(usd.monthlyIncome, 1000);
  assert.equal(usd.monthlyExpense, 0);

  const twdExpBd = computeExpenseBreakdown([fxTransfer], '2026-12', 'TWD', accountCurrencyMap, undefined, undefined, accountTypeMap);
  const usdIncBd = computeIncomeBreakdown([fxTransfer], '2026-12', 'USD', accountCurrencyMap, undefined, undefined, accountTypeMap);
  assert.equal(twdExpBd.totalExpense, 32000);
  assert.equal(usdIncBd.totalIncome, 1000);

  // AccountDetailView scoped stats include incoming transfer on destination account only
  const bankBStats = computeAccountMonthlyStats('bank-b', [bankTransfer], '2026-12', undefined, undefined, accountTypeMap);
  assert.equal(bankBStats.monthlyIncome, 8000);
  assert.equal(bankBStats.monthlyExpense, 0);
  const bankBIncBd = computeIncomeBreakdown([bankTransfer], '2026-12', 'TWD', accountCurrencyMap, undefined, undefined, accountTypeMap, 'bank-b');
  const bankBExpBd = computeExpenseBreakdown([bankTransfer], '2026-12', 'TWD', accountCurrencyMap, undefined, undefined, accountTypeMap, 'bank-b');
  assert.equal(bankBIncBd.totalIncome, 8000);
  assert.equal(bankBExpBd.totalExpense, 0);

  // 5. Legacy backup without countsAsCashflow defaults credit card repayment to false, others to true
  const legacyBackupJson = JSON.stringify({
    version: '1.0',
    data: {
      accounts,
      transactions: [
        { ...bankTransfer, countsAsCashflow: undefined },
        { ...ccRepayDefault, countsAsCashflow: undefined },
        { ...ccRepayIncluded, countsAsCashflow: true },
      ],
    },
  });
  const parsed = parseJsonBackup(legacyBackupJson);
  assert.equal(parsed.transactions.find((t) => t.id === 'tr-bank')!.countsAsCashflow, true);
  assert.equal(parsed.transactions.find((t) => t.id === 'tr-cc-default')!.countsAsCashflow, false);
  assert.equal(parsed.transactions.find((t) => t.id === 'tr-cc-inc')!.countsAsCashflow, true);

  // 6. Reserved system categories: fixed colors & blocked from category management
  assert.equal(isReservedCategory(TRANSFER_OUT_CATEGORY), true);
  assert.equal(isReservedCategory(TRANSFER_IN_CATEGORY), true);
  assert.equal(
    (DEFAULT_EXPENSE_CATEGORY_NAMES as readonly string[]).includes(TRANSFER_OUT_CATEGORY),
    false
  );
  assert.equal(
    (DEFAULT_INCOME_CATEGORY_NAMES as readonly string[]).includes(TRANSFER_IN_CATEGORY),
    false
  );
  assert.equal(validateCategoryName('expense', TRANSFER_OUT_CATEGORY, []).valid, false);
  assert.equal(validateCategoryName('income', TRANSFER_IN_CATEGORY, []).valid, false);

  const outColorAlone = bankExpBd.slices[0].color;
  const inColorAlone = bankIncBd.slices[0].color;
  const withManyExp = computeExpenseBreakdown(
    [
      bankTransfer,
      { id: 'e1', date: '2026-12-01', type: 'expense', amount: 100, accountId: 'bank-a', category: '吃', createdAt: '' },
      { id: 'e2', date: '2026-12-02', type: 'expense', amount: 200, accountId: 'bank-a', category: '交通', createdAt: '' },
    ],
    '2026-12',
    'TWD',
    accountCurrencyMap,
    undefined,
    undefined,
    accountTypeMap
  );
  const withManyInc = computeIncomeBreakdown(
    [
      bankTransfer,
      { id: 'i1', date: '2026-12-01', type: 'income', amount: 50000, accountId: 'bank-a', category: '薪資收入', createdAt: '' },
    ],
    '2026-12',
    'TWD',
    accountCurrencyMap,
    undefined,
    undefined,
    accountTypeMap
  );
  assert.equal(withManyExp.slices.find((s) => s.category === TRANSFER_OUT_CATEGORY)!.color, outColorAlone);
  assert.equal(withManyInc.slices.find((s) => s.category === TRANSFER_IN_CATEGORY)!.color, inColorAlone);
  assert.equal(outColorAlone, getCategoryChartColor(TRANSFER_OUT_CATEGORY));
  assert.equal(inColorAlone, getCategoryChartColor(TRANSFER_IN_CATEGORY));
});

test('stock-linked transaction display merges same-day trades, preserves remainders & balances, and uses posting dates', () => {
  const secAcc: Account = {
    id: 'sec-1',
    name: '永豐證券戶',
    type: '投資證券',
    balance: 100000,
    currency: 'TWD',
  };
  const accountCurrencyMap = new Map<string, string>([['sec-1', 'TWD']]);
  const accountNameMap = new Map<string, string>([['sec-1', '永豐證券戶']]);

  // 1. Same-day buy 1000 @ 50 (fee 71), sell 1000 @ 52 (fee 74 + tax 78 = 152) -> net = 2000 - 223 = +1777
  const dtBuy: StockTrade = {
    id: 'st-dt-b1',
    symbol: '2344',
    name: '華邦電',
    date: '2026-12-10',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'buy',
    shares: 1000,
    price: 50,
    fee: 71,
    tax: 0,
    createdAt: '2026-12-10T01:00:00Z',
  };
  const dtSell: StockTrade = {
    id: 'st-dt-s1',
    symbol: '2344',
    name: '華邦電',
    date: '2026-12-10',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'sell',
    shares: 1000,
    price: 52,
    fee: 74,
    tax: 78,
    createdAt: '2026-12-10T02:00:00Z',
  };
  const dtBuyTx: Transaction = {
    id: 'tx-dt-b1',
    date: '2026-12-14',
    type: 'expense',
    amount: 50071,
    accountId: 'sec-1',
    stockTradeId: 'st-dt-b1',
    category: '投資交易',
    createdAt: '2026-12-10T01:00:01Z',
  };
  const dtSellTx: Transaction = {
    id: 'tx-dt-s1',
    date: '2026-12-14',
    type: 'income',
    amount: 51848,
    accountId: 'sec-1',
    stockTradeId: 'st-dt-s1',
    category: '投資交易',
    createdAt: '2026-12-10T02:00:01Z',
  };

  const rows1 = buildTransactionDisplayRows({
    transactions: [dtBuyTx, dtSellTx],
    stockTrades: [dtBuy, dtSell],
    accountCurrencyMap,
    accountNameMap,
    today: '2026-12-20',
  });
  assert.equal(rows1.length, 1);
  assert.equal(rows1[0].kind, 'merged-daytrade');
  if (rows1[0].kind === 'merged-daytrade') {
    assert.equal(rows1[0].date, '2026-12-14');
    assert.equal(rows1[0].type, 'income');
    assert.equal(rows1[0].signedNetPnL, 1777);
    assert.equal(rows1[0].amount, 1777);
    assert.equal(rows1[0].displayTitle, '2344 華邦電 當沖淨損益 · 配對 1000 股');
    assert.equal(rows1[0].tradeSettleText, '成交 2026-12-10 · 交割 2026-12-14');
    assert.equal(rows1[0].isDefaultSettleDays, false);
    assert.equal(rows1[0].isPendingSettlement, false);
    assert.equal(rows1[0].canEdit, false);
    assert.equal(rows1[0].canDelete, false);
    assert.equal(rows1[0].rawLegs.length, 2);
    assert.equal(
      rows1[0].rawLegs.every(
        (l) =>
          l.readOnly &&
          !l.canEdit &&
          !l.canDelete &&
          l.date === '2026-12-10' &&
          l.isPendingSettlement === false &&
          l.noteText === '當沖成交・不產生現金流'
      ),
      true
    );
  }

  // Same-day losing trade -> expense (red) sign
  const loseSell: StockTrade = {
    ...dtSell,
    id: 'st-lose-s',
    date: '2026-12-11',
    price: 48,
    fee: 68,
    tax: 72,
  };
  const loseBuy: StockTrade = {
    ...dtBuy,
    id: 'st-lose-b',
    date: '2026-12-11',
    price: 50,
    fee: 71,
  };
  const loseRows = buildTransactionDisplayRows({
    transactions: [
      { ...dtBuyTx, id: 'tx-lose-b', stockTradeId: 'st-lose-b', date: '2026-12-15' },
      { ...dtSellTx, id: 'tx-lose-s', stockTradeId: 'st-lose-s', date: '2026-12-15', amount: 47860 },
    ],
    stockTrades: [loseBuy, loseSell],
    accountCurrencyMap,
    accountNameMap,
    today: '2026-12-20',
  });
  assert.equal(loseRows.length, 1);
  if (loseRows[0].kind === 'merged-daytrade') {
    // net = 1000 * (48 - 50) - (71 + 68 + 72) = -2000 - 211 = -2211
    assert.equal(loseRows[0].type, 'expense');
    assert.equal(loseRows[0].signedNetPnL, -2211);
    assert.equal(loseRows[0].amount, 2211);
  }

  // 2. Buy 4000 @ 50 (fee 200), Sell 3000 @ 52 (fee 150, tax 150) -> 3000 merged + 1000 remainder
  const asymBuy: StockTrade = {
    id: 'st-asym-b',
    symbol: '2330',
    name: '台積電',
    date: '2026-12-15',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'buy',
    shares: 4000,
    price: 50,
    fee: 200,
    tax: 0,
    createdAt: '2026-12-15T01:00:00Z',
  };
  const asymSell: StockTrade = {
    id: 'st-asym-s',
    symbol: '2330',
    name: '台積電',
    date: '2026-12-15',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'sell',
    shares: 3000,
    price: 52,
    fee: 150,
    tax: 150,
    createdAt: '2026-12-15T02:00:00Z',
  };
  const asymBuyTx: Transaction = {
    id: 'tx-asym-b',
    date: '2026-12-17',
    type: 'expense',
    amount: 200200,
    accountId: 'sec-1',
    stockTradeId: 'st-asym-b',
    category: '投資交易',
    createdAt: '2026-12-15T01:00:01Z',
  };
  const asymSellTx: Transaction = {
    id: 'tx-asym-s',
    date: '2026-12-17',
    type: 'income',
    amount: 155700,
    accountId: 'sec-1',
    stockTradeId: 'st-asym-s',
    category: '投資交易',
    createdAt: '2026-12-15T02:00:01Z',
  };

  const asymRows = buildTransactionDisplayRows({
    transactions: [asymBuyTx, asymSellTx],
    stockTrades: [asymBuy, asymSell],
    accountCurrencyMap,
    accountNameMap,
    today: '2026-12-20',
  });
  assert.equal(asymRows.length, 2);
  const mergedAsym = asymRows.find((r) => r.kind === 'merged-daytrade');
  const remAsym = asymRows.find((r) => r.kind === 'transaction');
  assert.ok(mergedAsym && mergedAsym.kind === 'merged-daytrade');
  assert.ok(remAsym && remAsym.kind === 'transaction');
  if (mergedAsym && mergedAsym.kind === 'merged-daytrade') {
    assert.equal(mergedAsym.matchedShares, 3000);
    assert.equal(mergedAsym.signedNetPnL, 5550);
    assert.equal(mergedAsym.canEdit, false);
    assert.equal(mergedAsym.canDelete, false);
  }
  if (remAsym && remAsym.kind === 'transaction') {
    assert.equal(remAsym.tx.id, 'tx-asym-b');
    assert.equal(remAsym.displayAmount, 50050);
    assert.equal(remAsym.remainderShares, 1000);
    assert.equal(remAsym.originalShares, 4000);
    assert.equal(remAsym.date, '2026-12-15');
    assert.equal(remAsym.postingDate, '2026-12-17');
    assert.equal(remAsym.stockDateInfo?.tradeSettleText, '交割 2026-12-17');
    assert.equal(remAsym.canEdit, true);
    assert.equal(remAsym.canDelete, true);
  }

  // 3. Zero net PnL on matched shares -> still displays merged row with amount 0
  const zeroBuy: StockTrade = {
    ...dtBuy,
    id: 'st-zero-b',
    symbol: '2884',
    name: '玉山金',
    date: '2026-12-16',
    shares: 1000,
    price: 30,
    fee: 0,
    tax: 0,
  };
  const zeroSell: StockTrade = {
    ...dtSell,
    id: 'st-zero-s',
    symbol: '2884',
    name: '玉山金',
    date: '2026-12-16',
    shares: 1000,
    price: 30,
    fee: 0,
    tax: 0,
  };
  const zeroRows = buildTransactionDisplayRows({
    transactions: [
      { ...dtBuyTx, id: 'tx-z-b', date: '2026-12-18', amount: 30000, stockTradeId: 'st-zero-b' },
      { ...dtSellTx, id: 'tx-z-s', date: '2026-12-18', amount: 30000, stockTradeId: 'st-zero-s' },
    ],
    stockTrades: [zeroBuy, zeroSell],
    accountCurrencyMap,
    accountNameMap,
    today: '2026-12-20',
  });
  assert.equal(zeroRows.length, 1);
  assert.equal(zeroRows[0].kind, 'merged-daytrade');
  if (zeroRows[0].kind === 'merged-daytrade') {
    assert.equal(zeroRows[0].signedNetPnL, 0);
    assert.equal(zeroRows[0].amount, 0);
    assert.equal(zeroRows[0].type, 'income');
  }

  // 4. Cross-day buy & sell -> NOT merged, preserves 2 separate editable rows
  const crossBuy: StockTrade = {
    ...dtBuy,
    id: 'st-cross-b',
    symbol: '2317',
    name: '鴻海',
    date: '2026-12-08',
  };
  const crossSell: StockTrade = {
    ...dtSell,
    id: 'st-cross-s',
    symbol: '2317',
    name: '鴻海',
    date: '2026-12-09',
  };
  const crossRows = buildTransactionDisplayRows({
    transactions: [
      { ...dtBuyTx, id: 'tx-c-b', date: '2026-12-10', stockTradeId: 'st-cross-b' },
      { ...dtSellTx, id: 'tx-c-s', date: '2026-12-11', stockTradeId: 'st-cross-s' },
    ],
    stockTrades: [crossBuy, crossSell],
    accountCurrencyMap,
    accountNameMap,
    today: '2026-12-20',
  });
  assert.equal(crossRows.length, 2);
  assert.equal(crossRows.every((r) => r.kind === 'transaction' && r.canEdit && r.canDelete), true);

  // 5. Account balances remain unchanged before & after display merging
  const balanceBefore = applyTransactionsBatchToAccounts([secAcc], [dtBuyTx, dtSellTx], 1);
  const balanceAfter = applyTransactionsBatchToAccounts([secAcc], [dtBuyTx, dtSellTx], 1);
  assert.equal(balanceBefore[0].balance, 100000 - 50071 + 51848);
  assert.equal(balanceAfter[0].balance, balanceBefore[0].balance);

  // 6. Legacy data: buy tx.date = 2026-12-22, sell tx.date = 2026-12-24, both stocks.date = 2026-12-22
  // Merged row date is sell postingDate ('2026-12-24'), tx.date is never mutated, and NO '舊日期，待校正' badge!
  const legacyBuy: StockTrade = {
    ...dtBuy,
    id: 'st-leg-b',
    symbol: '2603',
    name: '長榮',
    date: '2026-12-22',
    settleDays: 2,
    shares: 1000,
    price: 200,
    fee: 285,
    tax: 0,
  };
  const legacySell: StockTrade = {
    ...dtSell,
    id: 'st-leg-s',
    symbol: '2603',
    name: '長榮',
    date: '2026-12-22',
    settleDays: 2,
    shares: 1000,
    price: 205,
    fee: 292,
    tax: 307,
  };
  const legacyBuyTx: Transaction = {
    id: 'tx-leg-b',
    date: '2026-12-22',
    type: 'expense',
    amount: 200285,
    accountId: 'sec-1',
    stockTradeId: 'st-leg-b',
    category: '投資交易',
    createdAt: '2026-12-22T01:00:00Z',
  };
  const legacySellTx: Transaction = {
    id: 'tx-leg-s',
    date: '2026-12-24',
    type: 'income',
    amount: 204401,
    accountId: 'sec-1',
    stockTradeId: 'st-leg-s',
    category: '投資交易',
    createdAt: '2026-12-22T02:00:00Z',
  };

  const legacyRows = buildTransactionDisplayRows({
    transactions: [legacyBuyTx, legacySellTx],
    stockTrades: [legacyBuy, legacySell],
    accountCurrencyMap,
    accountNameMap,
    today: '2026-12-23',
  });
  assert.equal(legacyRows.length, 1);
  assert.equal(legacyRows[0].kind, 'merged-daytrade');
  if (legacyRows[0].kind === 'merged-daytrade') {
    assert.equal(legacyRows[0].date, '2026-12-24');
    assert.equal(legacyRows[0].postingDate, '2026-12-24');
    assert.equal(legacyRows[0].signedNetPnL, 4116);
    assert.equal(legacyRows[0].tradeSettleText, '成交 2026-12-22 · 交割 2026-12-24');
    assert.equal(legacyRows[0].isPendingSettlement, true);
    assert.equal(legacyRows[0].isDefaultSettleDays, false);
    assert.equal(legacyRows[0].rawLegs[0].date, '2026-12-22');
    assert.equal(legacyRows[0].rawLegs[1].date, '2026-12-22');
    assert.equal(legacyRows[0].rawLegs[0].isPendingSettlement, false);
    assert.equal(legacyRows[0].rawLegs[1].isPendingSettlement, false);
    assert.equal(legacyRows[0].rawLegs[0].noteText, '當沖成交・不產生現金流');
  }
  assert.equal(legacyBuyTx.date, '2026-12-22');

  // Verify standalone date info on non-daytrade cross-day transaction missing settleDays -> defaults T+2
  const legacyNoSettleTrade: StockTrade = {
    ...crossBuy,
    id: 'st-cross-nosettle',
    settleDays: undefined,
  };
  const stockById = new Map<string, StockTrade>([[legacyNoSettleTrade.id, legacyNoSettleTrade]]);
  const staleCrossTx: Transaction = {
    ...dtBuyTx,
    id: 'tx-cross-stale',
    date: '2026-12-08',
    stockTradeId: legacyNoSettleTrade.id,
  };
  const dateInfo = getLinkedStockDateInfo(staleCrossTx, stockById);
  assert.ok(dateInfo);
  assert.equal(dateInfo.postingDate, '2026-12-10');
  assert.equal(dateInfo.tradeSettleText, '交割 2026-12-10');
  assert.equal(dateInfo.isDefaultSettleDays, true);

  // SSR render smoke check: both AccountDetailView and FinanceView render merged row & pending badge, never '舊日期，待校正'
  const noop = () => {};
  const noopAsync = async () => ({ id: 'cat', kind: 'expense' as const, name: 'x', sortOrder: 0, createdAt: '' });
  const financeHtml = renderToStaticMarkup(
    createElement(FinanceView, {
      accounts: [secAcc],
      transactions: [legacyBuyTx, legacySellTx, staleCrossTx],
      stockTrades: [legacyBuy, legacySell, legacyNoSettleTrade],
      categories: [],
      todayOverride: '2026-12-23',
      onSaveAccount: noop,
      onDeleteAccount: noop,
      onAddTransaction: noop,
      onUpdateTransaction: noop,
      onBatchAddTransactions: async () => {},
      onBatchUpdateCategory: noop,
      onBatchDeleteTransactions: noop,
      onDeleteTransaction: noop,
      onAddCategory: noopAsync,
      onRenameCategory: async () => {},
      onDeleteCategory: async () => {},
      onReorderCategory: noop,
    })
  );
  assert.equal(financeHtml.includes('2603 長榮 當沖淨損益 · 配對 1000 股'), true);
  assert.equal(financeHtml.includes('成交 2026-12-22 · 交割 2026-12-24'), true);
  assert.equal(financeHtml.includes('待交割'), true);
  assert.equal(financeHtml.includes('交割日預設 T+2'), true);
  assert.equal(financeHtml.includes('舊日期，待校正'), false);

  const detailHtml = renderToStaticMarkup(
    createElement(AccountDetailView, {
      account: secAcc,
      allAccounts: [secAcc],
      transactions: [legacyBuyTx, legacySellTx, staleCrossTx],
      stockTrades: [legacyBuy, legacySell, legacyNoSettleTrade],
      expenseCategories: ['投資交易'],
      incomeCategories: ['投資交易'],
      dayTradeExclusions: computeDayTradeExclusions([legacyBuy, legacySell, legacyNoSettleTrade]),
      dayTradeRemainderTxIds: new Set<string>(),
      monthFilter: '2026-12',
      availableMonths: ['2026-12'],
      maxMonth: '2026-12',
      currentMonth: '2026-12',
      todayOverride: '2026-12-23',
      onBack: noop,
      onChangeMonth: noop,
      onEditTransaction: noop,
      onDeleteTransaction: noop,
      onBatchUpdateCategory: noop,
      onBatchDeleteTransactions: noop,
    })
  );
  assert.equal(detailHtml.includes('2603 長榮 當沖淨損益 · 配對 1000 股'), true);
  assert.equal(detailHtml.includes('待交割'), true);
  assert.equal(detailHtml.includes('交割日預設 T+2'), true);
  assert.equal(detailHtml.includes('舊日期，待校正'), false);
});

test('postingDate pure functions handle Friday T+1/T+2, Saturday trades, dividends, missing settleDays, and Asia/Taipei today', () => {
  // Friday 2026-12-18: T+1 = Monday 2026-12-21, T+2 = Tuesday 2026-12-22
  assert.equal(addBusinessDays('2026-12-18', 1), '2026-12-21');
  assert.equal(addBusinessDays('2026-12-18', 2), '2026-12-22');

  // Saturday 2026-12-19: T+1 = Monday 2026-12-21, T+2 = Tuesday 2026-12-22
  assert.equal(addBusinessDays('2026-12-19', 1), '2026-12-21');
  assert.equal(addBusinessDays('2026-12-19', 2), '2026-12-22');

  // Sunday 2026-12-20: T+1 = Monday 2026-12-21, T+2 = Tuesday 2026-12-22
  assert.equal(addBusinessDays('2026-12-20', 1), '2026-12-21');
  assert.equal(addBusinessDays('2026-12-20', 2), '2026-12-22');

  // getTaipeiToday respects Asia/Taipei timezone (UTC+8)
  const utcMoment = new Date('2026-12-22T20:00:00.000Z'); // 2026-12-23 04:00 in Asia/Taipei
  assert.equal(getTaipeiToday(utcMoment), '2026-12-23');
  assert.match(getTaipeiToday(), /^\d{4}-\d{2}-\d{2}$/);

  const trades: StockTrade[] = [
    {
      id: 'st-fri-us',
      symbol: 'AAPL',
      name: 'Apple',
      date: '2026-12-18',
      settleDays: 1,
      market: 'US',
      currency: 'USD',
      side: 'buy',
      shares: 10,
      price: 200,
      fee: 0,
      tax: 0,
      createdAt: '',
    },
    {
      id: 'st-fri-tw',
      symbol: '2330',
      name: '台積電',
      date: '2026-12-18',
      settleDays: 2,
      market: 'TW',
      currency: 'TWD',
      side: 'buy',
      shares: 1000,
      price: 1000,
      fee: 0,
      tax: 0,
      createdAt: '',
    },
    {
      id: 'st-sat-legacy',
      symbol: '2317',
      name: '鴻海',
      date: '2026-12-19',
      market: 'TW',
      currency: 'TWD',
      side: 'buy',
      shares: 1000,
      price: 200,
      fee: 0,
      tax: 0,
      createdAt: '',
      // settleDays omitted -> default 2 -> 2026-12-22
    },
    {
      id: 'st-div',
      symbol: '0056',
      name: '元大高股息',
      date: '2026-12-18',
      settleDays: 2,
      market: 'TW',
      currency: 'TWD',
      side: 'dividend',
      shares: 0,
      price: 0,
      fee: 0,
      tax: 0,
      note: '現金股利 5000',
      createdAt: '',
    },
  ];
  const stockById = buildStockTradeMap(trades);

  assert.equal(getPostingDate({ date: '2026-12-18', stockTradeId: 'st-fri-us' }, stockById), '2026-12-21');
  assert.equal(getPostingDate({ date: '2026-12-18', stockTradeId: 'st-fri-tw' }, stockById), '2026-12-22');
  assert.equal(getPostingDate({ date: '2026-12-19', stockTradeId: 'st-sat-legacy' }, stockById), '2026-12-22');
  assert.equal(getPostingDate({ date: '2026-12-18', stockTradeId: 'st-div' }, stockById), '2026-12-18');
  assert.equal(getPostingDate({ date: '2026-12-25', stockTradeId: undefined }, stockById), '2026-12-25');
});

test('settled-only balances, pending settlement (+3,539 on 12/23 vs 12/24), net worth, credit cards, monthly stats, and UI indicators', () => {
  const secAcc: Account = {
    id: 'acc-sec',
    name: '證券交割戶',
    type: '投資證券',
    balance: 999999, // intentionally stale/different DB cache balance: UI & settled math must NEVER display it
    currency: 'TWD',
  };
  const bankAcc: Account = {
    id: 'acc-bank',
    name: '薪轉戶',
    type: '銀行活存',
    balance: 50000,
    currency: 'TWD',
  };
  const ccAcc: Account = {
    id: 'acc-cc',
    name: '日常信用卡',
    type: '信用卡',
    balance: -4500,
    creditLimit: 100000,
    currency: 'TWD',
  };
  const accounts = [secAcc, bankAcc, ccAcc];

  // Stock trades on 12/22 settling 12/24 -> net = +3,539
  const buy1222: StockTrade = {
    id: 'st-1222-b',
    symbol: '2344',
    name: '華邦電',
    date: '2026-12-22',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'buy',
    shares: 1000,
    price: 50,
    fee: 71,
    tax: 0,
    createdAt: '2026-12-22T01:00:00Z',
  };
  const sell1222: StockTrade = {
    id: 'st-1222-s',
    symbol: '2344',
    name: '華邦電',
    date: '2026-12-22',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'sell',
    shares: 1000,
    price: 53.83, // gross 53830 - fee 76 - tax 144 = 53610; net = 53610 - 50071 = +3539
    fee: 76,
    tax: 144,
    createdAt: '2026-12-22T02:00:00Z',
  };
  // Weekend trade on Saturday 2026-12-19 settling Tuesday 2026-12-22 (+1,000)
  const satBuy: StockTrade = {
    id: 'st-1219-s',
    symbol: '2884',
    name: '玉山金',
    date: '2026-12-19',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'sell',
    shares: 1000,
    price: 30,
    fee: 0,
    tax: 0,
    createdAt: '2026-12-19T01:00:00Z',
  };
  // Cross-month trade on 2026-12-31 (Thu) settling 2027-01-04 (Mon) (-20,000)
  const decEndBuy: StockTrade = {
    id: 'st-1231-b',
    symbol: '2317',
    name: '鴻海',
    date: '2026-12-31',
    // missing settleDays -> defaults T+2 -> 2027-01-04
    market: 'TW',
    currency: 'TWD',
    side: 'buy',
    shares: 100,
    price: 200,
    fee: 0,
    tax: 0,
    createdAt: '2026-12-31T01:00:00Z',
  };

  const stockTrades = [buy1222, sell1222, satBuy, decEndBuy];
  const stockById = buildStockTradeMap(stockTrades);

  const transactions: Transaction[] = [
    // Initial balances
    { id: 't-init-sec', date: '2026-12-01', type: 'income', amount: 100000, accountId: 'acc-sec', category: INITIAL_BALANCE_CATEGORY, createdAt: '' },
    { id: 't-init-bank', date: '2026-12-01', type: 'income', amount: 50000, accountId: 'acc-bank', category: INITIAL_BALANCE_CATEGORY, createdAt: '' },
    // Weekend trade settled on 12/22
    { id: 't-sat', date: '2026-12-22', type: 'income', amount: 30000, accountId: 'acc-sec', stockTradeId: 'st-1219-s', category: '投資交易', createdAt: '' },
    // Day trade pair (tx date stored as 12/22 or 12/24, posting date computed as 12/24!) -> net +3,539
    { id: 't-dt-net', date: '2026-12-22', type: 'income', amount: 3539, accountId: 'acc-sec', stockTradeId: 'st-1222-s', category: DAY_TRADE_PNL_CATEGORY, note: '2344 華邦電 當沖淨損益 1000 股 · 買 1000 賣 1000', createdAt: '' },
    // Credit card: 1 settled charge on 12/20 (-1,500) + 1 pending charge on 12/25 (-3,000)
    { id: 't-cc-settled', date: '2026-12-20', type: 'expense', amount: 1500, accountId: 'acc-cc', category: '吃', note: '聚餐', createdAt: '' },
    { id: 't-cc-pending', date: '2026-12-25', type: 'expense', amount: 3000, accountId: 'acc-cc', category: '購物', note: '預購商品', createdAt: '' },
    // Cross-month stock buy on 12/31 settling 2027-01-04
    { id: 't-dec-end', date: '2026-12-31', type: 'expense', amount: 20000, accountId: 'acc-sec', stockTradeId: 'st-1231-b', category: '投資交易', createdAt: '' },
  ];

  // A. Check today = 2026-12-23
  const pbOn1223 = computeAccountPostingBalances(accounts, transactions, stockById, '2026-12-23');
  const sec1223 = pbOn1223.get('acc-sec')!;
  // Settled on 12/23 = 100,000 + 30,000 = 130,000 (excludes 12/24 +3,539 and 01/04 -20,000)
  assert.equal(sec1223.settledBalance, 130000);
  assert.equal(sec1223.pendingSettlement, 3539 - 20000); // -16461 when decEndBuy included

  // Isolate just 12/22 day-trade pair on secAcc with initial 100,000:
  const dtOnlyTxs = [transactions[0], transactions[3]];
  const dtPb1223 = computeAccountPostingBalance(secAcc, dtOnlyTxs, stockById, '2026-12-23');
  assert.equal(dtPb1223.settledBalance, 100000);
  assert.equal(dtPb1223.pendingSettlement, 3539);
  assert.equal(dtPb1223.rawBalance, 999999);
  assert.equal(dtPb1223.balanceDiff, roundMoney2(103539 - 999999));

  // On 12/24, pending +3,539 becomes settled:
  const dtPb1224 = computeAccountPostingBalance(secAcc, dtOnlyTxs, stockById, '2026-12-24');
  assert.equal(dtPb1224.settledBalance, 103539);
  assert.equal(dtPb1224.pendingSettlement, 0);

  // B. Weekend trade (Saturday 12/19 -> settles Tuesday 12/22): pending on 12/21, settled on 12/22
  const satOnlyPb1221 = computeAccountPostingBalance(secAcc, [transactions[0], transactions[2]], stockById, '2026-12-21');
  assert.equal(satOnlyPb1221.settledBalance, 100000);
  assert.equal(satOnlyPb1221.pendingSettlement, 30000);
  const satOnlyPb1222 = computeAccountPostingBalance(secAcc, [transactions[0], transactions[2]], stockById, '2026-12-22');
  assert.equal(satOnlyPb1222.settledBalance, 130000);
  assert.equal(satOnlyPb1222.pendingSettlement, 0);

  // C. Credit card on 12/23: settledBalance = -1,500 (已刷未繳 1,500, 可用額度 98,500), pending = -3,000 (待入帳 -$3,000)
  const cc1223 = pbOn1223.get('acc-cc')!;
  assert.equal(cc1223.settledBalance, -1500);
  assert.equal(cc1223.pendingSettlement, -3000);
  assert.equal(ccAcc.creditLimit! + cc1223.settledBalance, 98500);

  // D. Total net worth = sum of settled account balances
  const summary1223 = computeFinanceSummary(
    accounts,
    transactions,
    '2026-12',
    undefined,
    undefined,
    undefined,
    { stockById, today: '2026-12-23', useSettledBalanceAsNetWorth: true }
  );
  // 130,000 (sec) + 50,000 (bank) + (-1,500) (cc) = 178,500
  assert.equal(summary1223.netWorth, 178500);
  const byCur1223 = computeFinanceSummaryByCurrency(
    accounts,
    transactions,
    '2026-12',
    undefined,
    undefined,
    undefined,
    { stockById, today: '2026-12-23', useSettledBalanceAsNetWorth: true }
  );
  assert.equal(byCur1223[0].netWorth, 178500);

  // E. Monthly cashflow attribution uses postingDate:
  // 12/31 trade settling 2027-01-04 must NOT count in 2026-12; it MUST count in 2027-01!
  const decSummary = computeFinanceSummary(
    accounts,
    transactions,
    '2026-12',
    undefined,
    undefined,
    undefined,
    { stockById, today: '2026-12-23', useSettledBalanceAsNetWorth: true }
  );
  const janSummary = computeFinanceSummary(
    accounts,
    transactions,
    '2027-01',
    undefined,
    undefined,
    undefined,
    { stockById, today: '2026-12-23', useSettledBalanceAsNetWorth: true }
  );
  // In 2026-12: income = 30,000 (sat sell), expense = 1,500 + 3,000 = 4,500 (excluding DAY_TRADE_PNL_CATEGORY & INITIAL_BALANCE & 01/04 buy)
  assert.equal(decSummary.monthlyIncome, 30000);
  assert.equal(decSummary.monthlyExpense, 4500);
  // In 2027-01: expense = 20,000 (from 12/31 trade settling 2027-01-04)
  assert.equal(janSummary.monthlyExpense, 20000);

  const accountCurrencyMap = new Map(accounts.map((a) => [a.id, a.currency]));
  const decExpBd = computeExpenseBreakdown(transactions, '2026-12', 'TWD', accountCurrencyMap, undefined, undefined, undefined, undefined, stockById);
  const janExpBd = computeExpenseBreakdown(transactions, '2027-01', 'TWD', accountCurrencyMap, undefined, undefined, undefined, undefined, stockById);
  assert.equal(decExpBd.totalExpense, 4500);
  assert.equal(janExpBd.totalExpense, 20000);

  // AccountMonthlyStats respects posting date as well:
  const janSecStats = computeAccountMonthlyStats('acc-sec', transactions, '2027-01', undefined, undefined, undefined, stockById);
  assert.equal(janSecStats.monthlyExpense, 20000);

  // F. SSR verify on FinanceView & AccountDetailView with todayOverride 12/23 vs 12/24 on day-trade +3,539 + credit card
  const noop = () => {};
  const noopAsync = async () => ({ id: 'cat', kind: 'expense' as const, name: 'x', sortOrder: 0, createdAt: '' });
  const satLegacyTrade: StockTrade = {
    ...satBuy,
    id: 'st-1219-legacy',
    settleDays: undefined, // missing settleDays -> defaults T+2 (2026-12-22) -> shows '交割日預設 T+2' in 2026-12 table
  };
  const financeHtml1223 = renderToStaticMarkup(
    createElement(FinanceView, {
      accounts: [secAcc, ccAcc],
      transactions: [
        transactions[0],
        { ...transactions[2], stockTradeId: 'st-1219-legacy' },
        transactions[3],
        transactions[4],
        transactions[5],
        transactions[6],
      ],
      stockTrades: [buy1222, sell1222, satLegacyTrade, decEndBuy],
      categories: [],
      todayOverride: '2026-12-23',
      onSaveAccount: noop,
      onDeleteAccount: noop,
      onAddTransaction: noop,
      onUpdateTransaction: noop,
      onBatchAddTransactions: async () => {},
      onBatchUpdateCategory: noop,
      onBatchDeleteTransactions: noop,
      onDeleteTransaction: noop,
      onAddCategory: noopAsync,
      onRenameCategory: async () => {},
      onDeleteCategory: async () => {},
      onReorderCategory: noop,
    })
  );
  // Raw cache balance 999,999 is NEVER displayed
  assert.equal(financeHtml1223.includes('999,999'), false);
  // Pending badges shown on 12/23
  assert.equal(financeHtml1223.includes('待交割'), true);
  assert.equal(financeHtml1223.includes('待入帳'), true);
  assert.equal(financeHtml1223.includes('交割日預設 T+2'), true);
  // Credit card shows settled 1,500 & available 98,500 (not available 95,500; monthly cashflow expense still totals $4,500)
  assert.equal(financeHtml1223.includes('$1,500'), true);
  assert.equal(financeHtml1223.includes('$98,500'), true);
  assert.equal(financeHtml1223.includes('$95,500'), false);

  // Check merged day-trade row removes '待交割' when today advances to 2026-12-24
  const dtOnlyHtml1223 = renderToStaticMarkup(
    createElement(AccountDetailView, {
      account: secAcc,
      allAccounts: [secAcc],
      transactions: [transactions[0], transactions[3]],
      stockTrades: [buy1222, sell1222],
      expenseCategories: ['投資交易'],
      incomeCategories: ['投資交易'],
      dayTradeExclusions: computeDayTradeExclusions([buy1222, sell1222]),
      dayTradeRemainderTxIds: new Set<string>(),
      monthFilter: '2026-12',
      availableMonths: ['2026-12'],
      maxMonth: '2026-12',
      currentMonth: '2026-12',
      todayOverride: '2026-12-23',
      onBack: noop,
      onChangeMonth: noop,
      onEditTransaction: noop,
      onDeleteTransaction: noop,
      onBatchUpdateCategory: noop,
      onBatchDeleteTransactions: noop,
    })
  );
  assert.equal(dtOnlyHtml1223.includes('+$3,539'), true);
  assert.equal(dtOnlyHtml1223.includes('待交割'), true);
  assert.equal(dtOnlyHtml1223.includes('$100,000'), true);

  const dtOnlyHtml1224 = renderToStaticMarkup(
    createElement(AccountDetailView, {
      account: secAcc,
      allAccounts: [secAcc],
      transactions: [transactions[0], transactions[3]],
      stockTrades: [buy1222, sell1222],
      expenseCategories: ['投資交易'],
      incomeCategories: ['投資交易'],
      dayTradeExclusions: computeDayTradeExclusions([buy1222, sell1222]),
      dayTradeRemainderTxIds: new Set<string>(),
      monthFilter: '2026-12',
      availableMonths: ['2026-12'],
      maxMonth: '2026-12',
      currentMonth: '2026-12',
      todayOverride: '2026-12-24',
      onBack: noop,
      onChangeMonth: noop,
      onEditTransaction: noop,
      onDeleteTransaction: noop,
      onBatchUpdateCategory: noop,
      onBatchDeleteTransactions: noop,
    })
  );
  assert.equal(dtOnlyHtml1224.includes('$103,539'), true);
  assert.equal(dtOnlyHtml1224.includes('待交割'), false);
});

test('day-trade matched legs emit zero cashflow while single T+2 net PnL posts settled balance (12/22, Friday, 4000/3000, cross-day, loss, net worth)', () => {
  const secAcc: Account = {
    id: 'sec-main',
    name: '證券交割戶',
    type: '投資證券',
    balance: 100000,
    currency: 'TWD',
  };
  const bankAcc: Account = {
    id: 'bank-main',
    name: '活存帳戶',
    type: '銀行活存',
    balance: 200000,
    currency: 'TWD',
  };
  const ccAcc: Account = {
    id: 'cc-main',
    name: '信用卡',
    type: '信用卡',
    balance: -2000,
    creditLimit: 80000,
    currency: 'TWD',
  };

  const initSecTx: Transaction = {
    id: 'tx-init-sec',
    date: '2026-12-01',
    type: 'income',
    amount: 100000,
    accountId: 'sec-main',
    category: INITIAL_BALANCE_CATEGORY,
    createdAt: '2026-12-01T00:00:00Z',
  };
  const initBankTx: Transaction = {
    id: 'tx-init-bank',
    date: '2026-12-01',
    type: 'income',
    amount: 200000,
    accountId: 'bank-main',
    category: INITIAL_BALANCE_CATEGORY,
    createdAt: '2026-12-01T00:00:00Z',
  };
  const ccSpendTx: Transaction = {
    id: 'tx-cc-spend',
    date: '2026-12-10',
    type: 'expense',
    amount: 2000,
    accountId: 'cc-main',
    category: '購物',
    createdAt: '2026-12-10T01:00:00Z',
  };

  // 1) 12/22 buy 1000 @103.5 (fee 147 = 103,647) & sell 1000 @107.5 (fee 153, tax 161 = 107,186) -> NET = +3,539
  // Tested with legacy full-leg transactions so buildEffectiveCashflows proves buy/sell cashflows are zeroed
  const buy1222: StockTrade = {
    id: 'st-1222-buy',
    symbol: '2344',
    name: '華邦電',
    date: '2026-12-22',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'buy',
    shares: 1000,
    price: 103.5,
    fee: 147,
    tax: 0,
    createdAt: '2026-12-22T09:05:00Z',
  };
  const sell1222: StockTrade = {
    id: 'st-1222-sell',
    symbol: '2344',
    name: '華邦電',
    date: '2026-12-22',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'sell',
    shares: 1000,
    price: 107.5,
    fee: 153,
    tax: 161,
    createdAt: '2026-12-22T10:15:00Z',
  };
  const txBuy1222: Transaction = {
    id: 'tx-1222-buy',
    date: '2026-12-22',
    type: 'expense',
    amount: 103647,
    accountId: 'sec-main',
    stockTradeId: 'st-1222-buy',
    category: STOCK_TRADE_CATEGORY,
    createdAt: '2026-12-22T09:05:01Z',
  };
  const txSell1222: Transaction = {
    id: 'tx-1222-sell',
    date: '2026-12-22',
    type: 'income',
    amount: 107186,
    accountId: 'sec-main',
    stockTradeId: 'st-1222-sell',
    category: STOCK_TRADE_CATEGORY,
    createdAt: '2026-12-22T10:15:01Z',
  };

  const cfs1222 = buildEffectiveCashflows({
    transactions: [initSecTx, txBuy1222, txSell1222],
    stockTrades: [buy1222, sell1222],
  });
  // Only initSecTx (+100000) and ONE virtual 當沖淨損益 (+3539 on 2026-12-24); buy & sell produce 0 cashflow
  assert.equal(cfs1222.length, 2);
  const dtNetCf = cfs1222.find((c) => c.category === DAY_TRADE_PNL_CATEGORY)!;
  assert.ok(dtNetCf);
  assert.equal(dtNetCf.amount, 3539);
  assert.equal(dtNetCf.delta, 3539);
  assert.equal(dtNetCf.postingDate, '2026-12-24');

  const pb1222 = computeAccountPostingBalance(secAcc, [initSecTx, txBuy1222, txSell1222], [buy1222, sell1222], '2026-12-22');
  const pb1223 = computeAccountPostingBalance(secAcc, [initSecTx, txBuy1222, txSell1222], [buy1222, sell1222], '2026-12-23');
  const pb1224 = computeAccountPostingBalance(secAcc, [initSecTx, txBuy1222, txSell1222], [buy1222, sell1222], '2026-12-24');
  assert.equal(pb1222.settledBalance, 100000);
  assert.equal(pb1222.pendingSettlement, 3539);
  assert.equal(pb1222.pendingCount, 1);
  assert.equal(pb1223.settledBalance, 100000);
  assert.equal(pb1223.pendingSettlement, 3539);
  assert.equal(pb1223.pendingCount, 1);
  assert.equal(pb1224.settledBalance, 103539);
  assert.equal(pb1224.pendingSettlement, 0);
  assert.equal(pb1224.pendingCount, 0);

  // Display rows for 12/22 day-trade: legs show 12/22 + 當沖成交・不產生現金流 + no 待交割; net row shows 12/24 + 待交割 until 12/24
  const disp1223 = buildTransactionDisplayRows({
    transactions: [txBuy1222, txSell1222],
    stockTrades: [buy1222, sell1222],
    accountCurrencyMap: new Map([['sec-main', 'TWD']]),
    accountNameMap: new Map([['sec-main', '證券交割戶']]),
    today: '2026-12-23',
  });
  assert.equal(disp1223.length, 1);
  assert.equal(disp1223[0].kind, 'merged-daytrade');
  if (disp1223[0].kind === 'merged-daytrade') {
    assert.equal(disp1223[0].date, '2026-12-24');
    assert.equal(disp1223[0].postingDate, '2026-12-24');
    assert.equal(disp1223[0].signedNetPnL, 3539);
    assert.equal(disp1223[0].isPendingSettlement, true);
    assert.equal(disp1223[0].tradeSettleText, '成交 2026-12-22 · 交割 2026-12-24');
    assert.equal(disp1223[0].rawLegs.length, 2);
    for (const leg of disp1223[0].rawLegs) {
      assert.equal(leg.date, '2026-12-22');
      assert.equal(leg.isPendingSettlement, false);
      assert.equal(leg.noteText, '當沖成交・不產生現金流');
      assert.equal(leg.dateInfo, null);
    }
  }
  const disp1224 = buildTransactionDisplayRows({
    transactions: [txBuy1222, txSell1222],
    stockTrades: [buy1222, sell1222],
    accountCurrencyMap: new Map([['sec-main', 'TWD']]),
    accountNameMap: new Map([['sec-main', '證券交割戶']]),
    today: '2026-12-24',
  });
  assert.equal(disp1224[0].isPendingSettlement, false);

  // 2) Friday day-trade (2026-12-18) -> net PnL settles next Tuesday (2026-12-22)
  const friBuy: StockTrade = { ...buy1222, id: 'st-fri-b', date: '2026-12-18' };
  const friSell: StockTrade = { ...sell1222, id: 'st-fri-s', date: '2026-12-18' };
  const friBuyTx: Transaction = { ...txBuy1222, id: 'tx-fri-b', date: '2026-12-18', stockTradeId: 'st-fri-b' };
  const friSellTx: Transaction = { ...txSell1222, id: 'tx-fri-s', date: '2026-12-18', stockTradeId: 'st-fri-s' };
  assert.equal(computeAccountPostingBalance(secAcc, [initSecTx, friBuyTx, friSellTx], [friBuy, friSell], '2026-12-21').settledBalance, 100000);
  assert.equal(computeAccountPostingBalance(secAcc, [initSecTx, friBuyTx, friSellTx], [friBuy, friSell], '2026-12-21').pendingSettlement, 3539);
  assert.equal(computeAccountPostingBalance(secAcc, [initSecTx, friBuyTx, friSellTx], [friBuy, friSell], '2026-12-22').settledBalance, 103539);
  assert.equal(computeAccountPostingBalance(secAcc, [initSecTx, friBuyTx, friSellTx], [friBuy, friSell], '2026-12-22').pendingSettlement, 0);

  // 3) Asymmetric buy 4000 sell 3000 -> 3000 matched = 1 net PnL (+5,550), 1000 excess buy = -50,050, both T+2
  const asymB: StockTrade = {
    id: 'st-a4-b',
    symbol: '2330',
    name: '台積電',
    date: '2026-12-15',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'buy',
    shares: 4000,
    price: 50,
    fee: 200,
    tax: 0,
    createdAt: '2026-12-15T09:00:00Z',
  };
  const asymS: StockTrade = {
    id: 'st-a3-s',
    symbol: '2330',
    name: '台積電',
    date: '2026-12-15',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'sell',
    shares: 3000,
    price: 52,
    fee: 150,
    tax: 150,
    createdAt: '2026-12-15T10:00:00Z',
  };
  const asymBTx: Transaction = {
    id: 'tx-a4-b',
    date: '2026-12-15',
    type: 'expense',
    amount: 200200,
    accountId: 'sec-main',
    stockTradeId: 'st-a4-b',
    category: STOCK_TRADE_CATEGORY,
    createdAt: '2026-12-15T09:00:01Z',
  };
  const asymSTx: Transaction = {
    id: 'tx-a3-s',
    date: '2026-12-15',
    type: 'income',
    amount: 155700,
    accountId: 'sec-main',
    stockTradeId: 'st-a3-s',
    category: STOCK_TRADE_CATEGORY,
    createdAt: '2026-12-15T10:00:01Z',
  };
  const asymCfs = buildEffectiveCashflows({
    transactions: [initSecTx, asymBTx, asymSTx],
    stockTrades: [asymB, asymS],
  });
  // Expect 3 cashflows: init (+100000), virtual net (+5550 on 12/17), excess 1000 buy (-50050 on 12/17)
  assert.equal(asymCfs.length, 3);
  assert.equal(asymCfs.find((c) => c.category === DAY_TRADE_PNL_CATEGORY)?.delta, 5550);
  assert.equal(asymCfs.find((c) => c.id.endsWith('__remainder'))?.delta, -50050);

  const asymPb1216 = computeAccountPostingBalance(secAcc, [initSecTx, asymBTx, asymSTx], [asymB, asymS], '2026-12-16');
  const asymPb1217 = computeAccountPostingBalance(secAcc, [initSecTx, asymBTx, asymSTx], [asymB, asymS], '2026-12-17');
  assert.equal(asymPb1216.settledBalance, 100000);
  assert.equal(asymPb1216.pendingSettlement, 5550 - 50050);
  assert.equal(asymPb1216.pendingCount, 2);
  assert.equal(asymPb1217.settledBalance, 100000 + 5550 - 50050);
  assert.equal(asymPb1217.pendingSettlement, 0);

  // 4) Cross-day buy & sell -> each posts T+2 independently, display date = tradeDate, sub-note = 交割 X + 待交割
  const crossB: StockTrade = {
    id: 'st-cb',
    symbol: '2317',
    name: '鴻海',
    date: '2026-12-21',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'buy',
    shares: 1000,
    price: 100,
    fee: 0,
    tax: 0,
    createdAt: '2026-12-21T09:00:00Z',
  };
  const crossS: StockTrade = {
    id: 'st-cs',
    symbol: '2317',
    name: '鴻海',
    date: '2026-12-22',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'sell',
    shares: 1000,
    price: 105,
    fee: 0,
    tax: 0,
    createdAt: '2026-12-22T09:00:00Z',
  };
  const crossBTx: Transaction = {
    id: 'tx-cb',
    date: '2026-12-21',
    type: 'expense',
    amount: 100000,
    accountId: 'sec-main',
    stockTradeId: 'st-cb',
    category: STOCK_TRADE_CATEGORY,
    createdAt: '2026-12-21T09:00:01Z',
  };
  const crossSTx: Transaction = {
    id: 'tx-cs',
    date: '2026-12-22',
    type: 'income',
    amount: 105000,
    accountId: 'sec-main',
    stockTradeId: 'st-cs',
    category: STOCK_TRADE_CATEGORY,
    createdAt: '2026-12-22T09:00:01Z',
  };

  assert.equal(computeAccountPostingBalance(secAcc, [initSecTx, crossBTx, crossSTx], [crossB, crossS], '2026-12-22').settledBalance, 100000);
  assert.equal(computeAccountPostingBalance(secAcc, [initSecTx, crossBTx, crossSTx], [crossB, crossS], '2026-12-22').pendingSettlement, 5000);
  assert.equal(computeAccountPostingBalance(secAcc, [initSecTx, crossBTx, crossSTx], [crossB, crossS], '2026-12-23').settledBalance, 0);
  assert.equal(computeAccountPostingBalance(secAcc, [initSecTx, crossBTx, crossSTx], [crossB, crossS], '2026-12-23').pendingSettlement, 105000);
  assert.equal(computeAccountPostingBalance(secAcc, [initSecTx, crossBTx, crossSTx], [crossB, crossS], '2026-12-24').settledBalance, 105000);
  assert.equal(computeAccountPostingBalance(secAcc, [initSecTx, crossBTx, crossSTx], [crossB, crossS], '2026-12-24').pendingSettlement, 0);

  const crossDisp1222 = buildTransactionDisplayRows({
    transactions: [crossBTx, crossSTx],
    stockTrades: [crossB, crossS],
    today: '2026-12-22',
  });
  assert.equal(crossDisp1222.length, 2);
  // Sorted newest postingDate first -> crossSTx (posts 12/24, tradeDate 12/22) then crossBTx (posts 12/23, tradeDate 12/21)
  if (crossDisp1222[0].kind === 'transaction' && crossDisp1222[1].kind === 'transaction') {
    assert.equal(crossDisp1222[0].date, '2026-12-22');
    assert.equal(crossDisp1222[0].postingDate, '2026-12-24');
    assert.equal(crossDisp1222[0].stockDateInfo?.tradeSettleText, '交割 2026-12-24');
    assert.equal(crossDisp1222[0].isPendingSettlement, true);

    assert.equal(crossDisp1222[1].date, '2026-12-21');
    assert.equal(crossDisp1222[1].postingDate, '2026-12-23');
    assert.equal(crossDisp1222[1].stockDateInfo?.tradeSettleText, '交割 2026-12-23');
    assert.equal(crossDisp1222[1].isPendingSettlement, true);
  }

  // 5) Negative NET (-2,211) -> expense deducted on T+2 (2026-12-24)
  const lossB: StockTrade = { ...buy1222, id: 'st-loss-b', price: 50, fee: 71 };
  const lossS: StockTrade = { ...sell1222, id: 'st-loss-s', price: 48, fee: 68, tax: 72 };
  const lossBTx: Transaction = { ...txBuy1222, id: 'tx-loss-b', amount: 50071, stockTradeId: 'st-loss-b' };
  const lossSTx: Transaction = { ...txSell1222, id: 'tx-loss-s', amount: 47860, stockTradeId: 'st-loss-s' };
  const loss1223 = computeAccountPostingBalance(secAcc, [initSecTx, lossBTx, lossSTx], [lossB, lossS], '2026-12-23');
  const loss1224 = computeAccountPostingBalance(secAcc, [initSecTx, lossBTx, lossSTx], [lossB, lossS], '2026-12-24');
  assert.equal(loss1223.settledBalance, 100000);
  assert.equal(loss1223.pendingSettlement, -2211);
  assert.equal(loss1224.settledBalance, 97789);
  assert.equal(loss1224.pendingSettlement, 0);

  // 6) Total net worth equals sum of all accounts' settled balances (cash + securities + credit card)
  const allAccounts = [secAcc, bankAcc, ccAcc];
  const allTxs = [initSecTx, initBankTx, ccSpendTx, txBuy1222, txSell1222];
  const stockByIdAll = buildStockTradeMap([buy1222, sell1222]);
  const summary1223 = computeFinanceSummary(allAccounts, allTxs, '2026-12', undefined, undefined, undefined, {
    stockById: stockByIdAll,
    today: '2026-12-23',
    useSettledBalanceAsNetWorth: true,
  });
  const summary1224 = computeFinanceSummary(allAccounts, allTxs, '2026-12', undefined, undefined, undefined, {
    stockById: stockByIdAll,
    today: '2026-12-24',
    useSettledBalanceAsNetWorth: true,
  });
  // On 12/23: 100,000 + 200,000 - 2,000 = 298,000 (+3,539 pending)
  assert.equal(summary1223.netWorth, 298000);
  assert.equal(summary1223.pendingSettlement, 3539);
  // On 12/24: 103,539 + 200,000 - 2,000 = 301,539 (0 pending)
  assert.equal(summary1224.netWorth, 301539);
  assert.equal(summary1224.pendingSettlement, 0);
});

test('computeSettleDate skips weekends & market holidays and shifts holiday trade dates', () => {
  // Normal Friday T+2 without holidays -> Tuesday
  assert.equal(computeSettleDate('2026-04-03', 2, []), '2026-04-07');

  // TW Tomb-Sweeping & Children's Day: 2026-04-03 (Fri) & 2026-04-06 (Mon) are holidays
  const twHolidays = ['2026-04-03', '2026-04-06'];
  // Thursday 2026-04-02 T+2 -> skip Fri (holiday), Sat, Sun, Mon (holiday) -> +1 is Tue 04-07, +2 is Wed 04-08
  assert.equal(computeSettleDate('2026-04-02', 2, twHolidays), '2026-04-08');

  // Trade date itself is a market holiday (2026-04-03 Fri): shifts to next business day Tue 2026-04-07,
  // then T+2 counts Wed 04-08 (+1) and Thu 04-09 (+2)
  assert.equal(computeSettleDate('2026-04-03', 2, twHolidays), '2026-04-09');
  assert.equal(isMarketHoliday('2026-04-03', twHolidays), true);
  assert.equal(isMarketHoliday('2026-04-02', twHolidays), false);

  // Multi-day Lunar New Year closure: 2026-02-16 ~ 2026-02-20
  const cnyHolidays = [
    '2026-02-16',
    '2026-02-17',
    '2026-02-18',
    '2026-02-19',
    '2026-02-20',
  ];
  // 2026-02-11 (Wed) T+2 -> Thu 02-12 (+1), Fri 02-13 (+2 settlement-only operational days)
  assert.equal(computeSettleDate('2026-02-11', 2, cnyHolidays), '2026-02-13');
  // 2026-02-12 (Thu) T+2 -> Fri 02-13 (+1), skip Sat/Sun/02-16..02-20/Sat/Sun -> Mon 02-23 (+2)
  assert.equal(computeSettleDate('2026-02-12', 2, cnyHolidays), '2026-02-23');

  // Legacy non-holiday Saturday keeps backward-compatible behavior
  assert.equal(computeSettleDate('2026-12-19', 1, []), '2026-12-21');
});

test('market holiday isolation and manual settleDateOverride precedence', () => {
  const holidays: MarketHoliday[] = [
    {
      id: 'h-tw-1',
      market: 'TW',
      holidayDate: '2026-05-01',
      name: '勞動節',
      source: 'auto',
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'h-us-1',
      market: 'US',
      holidayDate: '2026-07-03',
      name: 'Independence Day (Observed)',
      source: 'auto',
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];
  const holidaysByMarket = buildHolidayDateMap(holidays);

  // TW trade on Thu 2026-04-30 T+2 skips TW holiday 2026-05-01 (Fri), Sat, Sun -> Tue 2026-05-05
  const twTradeAuto: StockTrade = {
    id: 'st-tw-auto',
    symbol: '2330',
    name: '台積電',
    date: '2026-04-30',
    settleDays: 2,
    market: 'TW',
    currency: 'TWD',
    side: 'buy',
    shares: 1000,
    price: 900,
    fee: 0,
    tax: 0,
    createdAt: '',
  };
  assert.equal(resolveTradeSettleDate(twTradeAuto, holidaysByMarket), '2026-05-05');

  // US trade on Thu 2026-04-30 T+1 is NOT affected by TW 05-01 holiday -> Fri 2026-05-01
  const usTradeOnTwHoliday: StockTrade = {
    ...twTradeAuto,
    id: 'st-us-0430',
    symbol: 'AAPL',
    name: 'Apple',
    settleDays: 1,
    market: 'US',
    currency: 'USD',
  };
  assert.equal(resolveTradeSettleDate(usTradeOnTwHoliday, holidaysByMarket), '2026-05-01');

  // US trade on Thu 2026-07-02 T+1 skips US 2026-07-03 holiday -> Mon 2026-07-06
  // TW trade on Thu 2026-07-02 T+2 is NOT affected by US 2026-07-03 -> Mon 2026-07-06 (Fri 07-03 counts as +1, Mon 07-06 is +2)
  const usTradeJul2: StockTrade = {
    ...usTradeOnTwHoliday,
    id: 'st-us-0702',
    date: '2026-07-02',
  };
  const twTradeJul2: StockTrade = {
    ...twTradeAuto,
    id: 'st-tw-0702',
    date: '2026-07-02',
    settleDays: 1,
  };
  assert.equal(resolveTradeSettleDate(usTradeJul2, holidaysByMarket), '2026-07-06');
  assert.equal(resolveTradeSettleDate(twTradeJul2, holidaysByMarket), '2026-07-03');

  // Manual override takes precedence over computed date & holidays
  const twManualOverride: StockTrade = {
    ...twTradeAuto,
    id: 'st-tw-manual',
    settleDateOverride: '2026-05-04',
    settleDateSource: 'manual',
  };
  assert.equal(resolveTradeSettleDate(twManualOverride, holidaysByMarket), '2026-05-04');

  // If settleDateSource is explicitly 'auto', even a leftover string does not override
  const twAutoSource: StockTrade = {
    ...twTradeAuto,
    id: 'st-tw-auto-src',
    settleDateOverride: '2026-05-04',
    settleDateSource: 'auto',
  };
  assert.equal(resolveTradeSettleDate(twAutoSource, holidaysByMarket), '2026-05-05');

  // Posting date, linked transaction payload, and account balances honor holidays & manual override
  const stockById = buildStockTradeMap([twTradeAuto, twManualOverride]);
  assert.equal(
    getPostingDate({ date: '2026-04-30', stockTradeId: 'st-tw-auto' }, stockById, holidaysByMarket),
    '2026-05-05'
  );
  assert.equal(
    getPostingDate({ date: '2026-04-30', stockTradeId: 'st-tw-manual' }, stockById, holidaysByMarket),
    '2026-05-04'
  );

  const secAcc: Account = {
    id: 'sec-h',
    name: '證券戶',
    type: '投資證券',
    balance: 0,
    currency: 'TWD',
  };
  const txInit: Transaction = {
    id: 'tx-init-h',
    date: '2026-04-01',
    type: 'income',
    amount: 2000000,
    accountId: 'sec-h',
    category: INITIAL_BALANCE_CATEGORY,
    createdAt: '',
  };
  const txAuto = {
    ...(createLinkedStockTransactionPayload(
      twTradeAuto,
      'sec-h',
      'TWD',
      holidaysByMarket.get('TW')
    ) as Omit<Transaction, 'id' | 'createdAt'>),
    id: 'tx-auto-h',
    createdAt: '',
  };
  assert.equal(txAuto.date, '2026-05-05');

  // On 2026-05-04: txAuto settles 05-05 (still pending!), balance still 2,000,000
  const pb0504 = computeAccountPostingBalances(
    [secAcc],
    [txInit, txAuto],
    [twTradeAuto],
    '2026-05-04',
    undefined,
    holidaysByMarket
  ).get('sec-h');
  assert.equal(pb0504?.settledBalance, 2000000);
  assert.equal(pb0504?.pendingSettlement, -900000);

  // On 2026-05-05: txAuto settles -> balance 1,100,000
  const pb0505 = computeAccountPostingBalances(
    [secAcc],
    [txInit, txAuto],
    [twTradeAuto],
    '2026-05-05',
    undefined,
    holidaysByMarket
  ).get('sec-h');
  assert.equal(pb0505?.settledBalance, 1100000);
  assert.equal(pb0505?.pendingSettlement, 0);
});

test('backup export/import round-trips marketHolidays and StockTrade settleDateOverride/settleDateSource', () => {
  const sampleData = {
    accounts: [],
    transactions: [],
    timeBlocks: [],
    stockTrades: [
      {
        id: 'st-bk-1',
        symbol: '2330',
        name: '台積電',
        date: '2026-04-30',
        settleDays: 2 as const,
        settleDateOverride: '2026-05-04',
        settleDateSource: 'manual' as const,
        market: 'TW' as const,
        currency: 'TWD',
        side: 'buy' as const,
        shares: 1000,
        price: 900,
        fee: 0,
        tax: 0,
        createdAt: '2026-04-30T00:00:00Z',
      },
    ],
    stockPrices: {},
    stockSettings: [],
    dayTradeReflections: {},
    reflections: {},
    categories: [],
    marketHolidays: [
      {
        id: 'mh-1',
        market: 'TW' as const,
        holidayDate: '2026-05-01',
        name: '勞動節',
        source: 'manual' as const,
        createdAt: '2026-01-01T00:00:00Z',
      },
    ],
    theme: 'light' as const,
  };

  const json = buildJsonBackup(sampleData, '2026-12-22T00:00:00Z');
  const parsed = parseJsonBackup(json);
  assert.equal(parsed.marketHolidays?.length, 1);
  assert.equal(parsed.marketHolidays?.[0].holidayDate, '2026-05-01');
  assert.equal(parsed.marketHolidays?.[0].source, 'manual');
  assert.equal(parsed.stockTrades[0].settleDateOverride, '2026-05-04');
  assert.equal(parsed.stockTrades[0].settleDateSource, 'manual');
});

test('/api/holidays parsers handle TWSE, NYSE, and JPX official formats and reject invalid payloads', () => {
  // TWSE parser excludes 開始交易日 / 最後交易日 / 僅辦理結算交割作業
  const twseSample = {
    stat: 'OK',
    data: [
      ['2026-01-01', '中華民國開國紀念日', '週四', '休市一日'],
      ['2026-01-02', '國曆新年開始交易日', '週五', ''],
      ['2026-02-11', '農曆春節前最後交易日', '週三', ''],
      ['2026-02-12', '農曆春節前市場無交易，僅辦理結算交割作業', '週四', ''],
      ['2026-02-16', '農曆除夕', '週一', '休市'],
      ['2026-02-23', '農曆春節後開始交易日', '週一', ''],
    ],
  };
  const twParsed = parseTwseHolidays(twseSample, 2026);
  assert.deepEqual(twParsed, [
    { holidayDate: '2026-01-01', name: '中華民國開國紀念日' },
    { holidayDate: '2026-02-16', name: '農曆除夕' },
  ]);
  assert.throws(() => parseTwseHolidays({ stat: 'OK', data: [] }, 2028));

  // NYSE parser strips <sup> footnotes, ignores '—', and marks (Observed)
  const nyseHtml = `
    <table>
      <thead><tr><th>Holiday</th><th>2025</th><th>2026</th></tr></thead>
      <tbody>
        <tr><th>New Year's Day</th><td>January 1</td><td>January 1<sup>1</sup></td></tr>
        <tr><th>Independence Day</th><td>July 4</td><td>July 3 (Observed)</td></tr>
        <tr><th>Saturday Holiday</th><td>&mdash;</td><td>&mdash;</td></tr>
      </tbody>
    </table>
  `;
  assert.deepEqual(parseNyseHolidays(nyseHtml, 2026), [
    { holidayDate: '2026-01-01', name: "New Year's Day" },
    { holidayDate: '2026-07-03', name: 'Independence Day (Observed)' },
  ]);
  assert.throws(() => parseNyseHolidays(nyseHtml, 2030));

  // JPX parser tolerates JPX's real-world `</td"` HTML typo
  const jpxHtml = `
    <table>
      <tr><td>2026/01/01（木）</td><td>元日</td></tr>
      <tr><td>2026/12/31（木）</td"><td>大晦日</td></tr>
    </table>
  `;
  assert.deepEqual(parseJpxHolidays(jpxHtml, 2026), [
    { holidayDate: '2026-01-01', name: '元日' },
    { holidayDate: '2026-12-31', name: '大晦日' },
  ]);
});

test('/api/holidays handler preserves manual holidays, caches same-day sync, and never wipes DB on upstream failure', async () => {
  type Row = {
    id: string;
    user_id: string;
    market: string;
    holiday_date: string;
    name: string;
    source: string;
    created_at: string;
  };
  let dbRows: Row[] = [
    {
      id: 'm-1',
      user_id: 'u-1',
      market: 'TW',
      holiday_date: '2026-05-01',
      name: '自訂休市',
      source: 'manual',
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'a-old',
      user_id: 'u-1',
      market: 'TW',
      holiday_date: '2026-01-01',
      name: '舊元旦',
      source: 'auto',
      created_at: '2026-01-01T00:00:00Z',
    },
  ];
  let fetchCount = 0;
  let shouldFailUpstream = false;

  const mockSupabase = () => ({
    auth: {
      getUser: async (token: string) =>
        token === 'valid-token'
          ? { data: { user: { id: 'u-1' } }, error: null }
          : { data: { user: null }, error: new Error('unauthorized') },
    },
    from: () => {
      const filters: Array<(r: Row) => boolean> = [];
      let op: 'select' | 'delete' = 'select';
      const builder = {
        select: () => {
          op = 'select';
          return builder;
        },
        delete: () => {
          op = 'delete';
          return builder;
        },
        eq: (col: keyof Row, val: string) => {
          filters.push((r) => r[col] === val);
          if (op === 'delete' && col === 'source') {
            return builder;
          }
          return builder;
        },
        gte: (_col: keyof Row, val: string) => {
          filters.push((r) => r.holiday_date >= val);
          return builder;
        },
        lte: (_col: keyof Row, val: string) => {
          filters.push((r) => r.holiday_date <= val);
          if (op === 'delete') {
            dbRows = dbRows.filter((r) => !filters.every((fn) => fn(r)));
            return Promise.resolve({ error: null });
          }
          return builder;
        },
        order: () => {
          const matched = dbRows
            .filter((r) => filters.every((fn) => fn(r)))
            .slice()
            .sort((a, b) => a.holiday_date.localeCompare(b.holiday_date));
          return Promise.resolve({ data: matched, error: null });
        },
        insert: async (rows: Array<Omit<Row, 'id'>>) => {
          rows.forEach((row, idx) => {
            dbRows.push({
              ...row,
              id: `auto-${dbRows.length + idx + 1}`,
            });
          });
          return { error: null };
        },
      };
      return builder;
    },
  });

  const handler = createHolidaysHandler({
    createSupabaseClient: mockSupabase,
    getNow: () => new Date('2026-12-22T02:00:00Z'), // 2026-12-22 10:00 Asia/Taipei
    fetchImpl: async () => {
      fetchCount += 1;
      if (shouldFailUpstream) {
        return { ok: false, status: 503 };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          stat: 'OK',
          data: [
            ['2026-01-01', '中華民國開國紀念日', '週四'],
            ['2026-05-01', '官方勞動節', '週五'], // collides with manual row -> manual MUST stay untouched!
            ['2026-10-10', '國慶日', '週六'],
          ],
        }),
      };
    },
  });

  const runReq = async (body: Record<string, unknown>, token = 'valid-token') => {
    let statusCode = 0;
    let jsonBody: any = null;
    await handler(
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body,
      },
      {
        status: (code: number) => {
          statusCode = code;
          return {
            json: (payload: unknown) => {
              jsonBody = payload;
            },
          };
        },
      }
    );
    return { statusCode, jsonBody };
  };

  // 1) Upstream failure for US before touching DB -> returns 502 and leaves existing TW rows untouched
  shouldFailUpstream = true;
  const failRes = await runReq({ market: 'US', year: 2026 });
  assert.equal(failRes.statusCode, 502);
  assert.equal(dbRows.length, 2);

  // 2) Successful sync for TW 2026: replaces old 'auto', keeps manual '2026-05-01', inserts 2 auto rows
  shouldFailUpstream = false;
  const okRes = await runReq({ market: 'TW', year: 2026 });
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.jsonBody.ok, true);
  assert.equal(okRes.jsonBody.cached, false);
  assert.equal(fetchCount, 2);
  const manual0501 = dbRows.find((r) => r.holiday_date === '2026-05-01');
  assert.equal(manual0501?.source, 'manual');
  assert.equal(manual0501?.name, '自訂休市');

  // 3) Second call on same Taipei day returns cached without calling upstream fetch again
  const cachedRes = await runReq({ market: 'TW', year: 2026 });
  assert.equal(cachedRes.statusCode, 200);
  assert.equal(cachedRes.jsonBody.cached, true);
  assert.equal(fetchCount, 2);
});

test('SettingsView renders market holiday management controls', () => {
  const html = renderToStaticMarkup(
    createElement(SettingsView, {
      marketHolidays: [
        {
          id: 'mh-1',
          market: 'TW',
          holidayDate: '2026-01-01',
          name: '開國紀念日',
          source: 'auto',
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 'mh-2',
          market: 'TW',
          holidayDate: '2026-08-08',
          name: '颱風假',
          source: 'manual',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      isCloudLoggedIn: true,
      onSyncHolidays: async () => ({
        updatedAt: '2026-12-22T00:00:00Z',
        count: 2,
        cached: false,
      }),
      onAddManualHoliday: async () => {},
      onDeleteHoliday: async () => {},
    })
  );
  assert.equal(html.includes('休市日'), true);
  assert.equal(html.includes('更新休市日'), true);
  assert.equal(html.includes('手動新增休市日'), true);
  assert.equal(html.includes('開國紀念日'), true);
  assert.equal(html.includes('颱風假'), true);
});

