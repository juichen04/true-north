import type { LifeOSData } from '../types/lifeos';
import { slotToTime } from './timeSlots';

function csvEscape(value: string | number | boolean | undefined | null): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates a complete JSON backup payload containing all LifeOS modules.
 */
export function buildJsonBackup(data: LifeOSData, exportedAt = new Date().toISOString()): string {
  return JSON.stringify(
    {
      version: '1.0',
      app: 'True North',
      exportedAt,
      data: {
        accounts: data.accounts,
        transactions: data.transactions,
        schedules: data.timeBlocks,
        inboxTasks: data.inboxTasks,
        stocks: data.stockTrades,
        stockPrices: data.stockPrices,
        reflections: Object.values(data.reflections),
      },
    },
    null,
    2
  );
}

/**
 * Generates a UTF-8 BOM CSV spreadsheet export combining accounts, transactions,
 * schedules, stock trades, and reflections in cleanly sectioned CSV tables.
 */
export function buildCsvBackup(data: LifeOSData): string {
  const lines: string[] = [];

  lines.push('[記帳與轉帳明細 Transactions]');
  lines.push('日期,類型,分類,金額,手續費,來源帳戶ID,目標帳戶ID,備註');
  for (const tx of data.transactions) {
    const typeLabel =
      tx.type === 'expense' ? '支出' : tx.type === 'income' ? '收入' : '帳戶互轉';
    lines.push(
      [
        tx.date,
        typeLabel,
        tx.category,
        tx.amount,
        tx.fee ?? 0,
        tx.accountId,
        tx.toAccountId ?? '',
        tx.note ?? '',
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  lines.push('');
  lines.push('[資金帳戶 Accounts]');
  lines.push('帳戶ID,名稱,類型,目前餘額,幣別,備註');
  for (const acc of data.accounts) {
    lines.push(
      [acc.id, acc.name, acc.type, acc.balance, acc.currency, acc.note ?? '']
        .map(csvEscape)
        .join(',')
    );
  }

  lines.push('');
  lines.push('[30分鐘時間軸 Schedules]');
  lines.push('日期,狀態,開始時間,結束時間,分類,標題,備註');
  for (const blk of data.timeBlocks) {
    lines.push(
      [
        blk.date,
        blk.kind === 'plan' ? '計畫中' : '已完成紀錄',
        slotToTime(blk.startSlot),
        slotToTime(blk.endSlot),
        blk.category,
        blk.title,
        blk.description ?? '',
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  lines.push('');
  lines.push('[股票買賣紀錄 Stocks]');
  lines.push('日期,買賣別,代號,名稱,股數,單價,手續費,交易稅,備註');
  for (const st of data.stockTrades) {
    lines.push(
      [
        st.date,
        st.side === 'buy' ? '買入' : '賣出',
        st.symbol,
        st.name,
        st.shares,
        st.price,
        st.fee,
        st.tax,
        st.note ?? '',
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  lines.push('');
  lines.push('[每日省思 Reflections]');
  lines.push('日期,心情,專注評分,成就感三件事,落差檢討,明日最重要任務');
  for (const ref of Object.values(data.reflections)) {
    lines.push(
      [
        ref.date,
        ref.mood,
        ref.focusScore,
        ref.highlights,
        ref.timeReview,
        ref.tomorrowMit,
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  // Prefix UTF-8 BOM (\uFEFF) so Excel on Windows/Mac opens Traditional Chinese cleanly
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function triggerDownloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
