import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { useMemo, useState, type ChangeEvent } from 'react';
import type { Account, Transaction } from '../types/lifeos';
import { formatCurrency } from '../utils/financeMath';
import {
  buildImportPreviewRows,
  guessColumnMapping,
  MIN_IMPORT_DATE,
  type ColumnMapping,
  type ParsedPreviewRow,
} from '../utils/statementImport';

interface StatementImportModalProps {
  isOpen: boolean;
  accounts: Account[];
  expenseCategories: string[];
  onClose: () => void;
  onBatchImport: (
    accountId: string,
    transactions: Array<Omit<Transaction, 'id' | 'createdAt'>>
  ) => Promise<void>;
}

type ImportStep = 'upload' | 'mapping' | 'preview';

export function StatementImportModal({
  isOpen,
  accounts,
  expenseCategories,
  onClose,
  onBatchImport,
}: StatementImportModalProps) {
  const [step, setStep] = useState<ImportStep>('upload');
  const [targetAccountId, setTargetAccountId] = useState<string>(
    accounts[0]?.id ?? ''
  );
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Array<Record<string, unknown>>>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({
    dateCol: '',
    noteCol: '',
    expenseCol: '',
    incomeCol: '',
  });
  const [previewRows, setPreviewRows] = useState<ParsedPreviewRow[]>([]);
  const [skippedOld, setSkippedOld] = useState(0);
  const [skippedInvalid, setSkippedInvalid] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [importing, setImporting] = useState(false);

  const effectiveAccountId =
    accounts.some((a) => a.id === targetAccountId)
      ? targetAccountId
      : accounts[0]?.id ?? '';

  const allCategoryOptions = useMemo(() => {
    const set = new Set([
      ...expenseCategories,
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
    return Array.from(set);
  }, [expenseCategories]);

  const incomeCategoryOptions = [
    '退款回饋',
    '薪資收入',
    '獎金紅利',
    '股息配息',
    '其他收入',
  ];

  const selectedRows = useMemo(
    () => previewRows.filter((r) => r.selected),
    [previewRows]
  );

  const previewTotals = useMemo(() => {
    let expense = 0;
    let income = 0;
    for (const row of selectedRows) {
      if (row.type === 'expense') expense += row.amount;
      else income += row.amount;
    }
    return { expense, income };
  }, [selectedRows]);

  if (!isOpen) return null;

  const resetModalState = () => {
    setStep('upload');
    setFileName('');
    setHeaders([]);
    setRawRows([]);
    setMapping({ dateCol: '', noteCol: '', expenseCol: '', incomeCol: '' });
    setPreviewRows([]);
    setSkippedOld(0);
    setSkippedInvalid(0);
    setErrorMsg('');
    setImporting(false);
  };

  const handleClose = () => {
    resetModalState();
    onClose();
  };

  const decodeCsvText = async (file: File): Promise<string> => {
    const buffer = await file.arrayBuffer();
    try {
      const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
      return utf8.replace(/^\uFEFF/, '');
    } catch {
      // 台灣銀行與信用卡對帳單常見 Big5 編碼
      return new TextDecoder('big5').decode(buffer);
    }
  };

  const normalizeTableMatrix = (
    matrix: unknown[][]
  ): { cols: string[]; objects: Array<Record<string, unknown>> } => {
    // 尋找第一個非空、且至少有 2 個非空欄位的標題列（跳過銀行 CSV 常見的前置帳戶資訊列）
    let headerIdx = matrix.findIndex(
      (row) =>
        Array.isArray(row) &&
        row.filter((cell) => String(cell ?? '').trim() !== '').length >= 2
    );
    if (headerIdx < 0) headerIdx = 0;

    const rawHeaderRow = matrix[headerIdx] ?? [];
    const cols: string[] = [];
    const seen = new Map<string, number>();

    rawHeaderRow.forEach((cell, idx) => {
      const base = String(cell ?? '').trim() || `欄位_${idx + 1}`;
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      cols.push(count === 0 ? base : `${base}_${count + 1}`);
    });

    const objects: Array<Record<string, unknown>> = [];
    for (let r = headerIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!Array.isArray(row)) continue;
      const hasAnyValue = row.some((c) => String(c ?? '').trim() !== '');
      if (!hasAnyValue) continue;
      const obj: Record<string, unknown> = {};
      cols.forEach((col, cIdx) => {
        obj[col] = row[cIdx] ?? '';
      });
      objects.push(obj);
    }

    return { cols, objects };
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');

    if (!effectiveAccountId) {
      setErrorMsg('請先建立至少一個資金帳戶後再匯入帳單。');
      return;
    }

    try {
      const lowerName = file.name.toLowerCase();
      let parsed: { cols: string[]; objects: Array<Record<string, unknown>> };

      if (lowerName.endsWith('.csv') || lowerName.endsWith('.txt')) {
        const text = await decodeCsvText(file);
        const result = Papa.parse<unknown[]>(text, {
          skipEmptyLines: true,
        });
        parsed = normalizeTableMatrix(result.data ?? []);
      } else if (lowerName.endsWith('.xlsx')) {
        const buffer = await file.arrayBuffer();
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer);
        const worksheet = workbook.worksheets[0];
        if (!worksheet) throw new Error('試算表內找不到工作表');

        const extractCellValue = (val: unknown): unknown => {
          if (val === null || val === undefined) return '';
          if (val instanceof Date || typeof val !== 'object') return val;
          const obj = val as Record<string, unknown>;
          if ('result' in obj) return extractCellValue(obj.result);
          if (Array.isArray(obj.richText)) {
            return obj.richText
              .map((part) => (part && typeof part === 'object' ? String((part as Record<string, unknown>).text ?? '') : ''))
              .join('');
          }
          if ('text' in obj) return String(obj.text ?? '');
          return '';
        };

        const matrix: unknown[][] = [];
        worksheet.eachRow({ includeEmpty: false }, (row) => {
          const rowArr: unknown[] = [];
          row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            rowArr[colNumber - 1] = extractCellValue(cell.value);
          });
          matrix.push(rowArr);
        });
        parsed = normalizeTableMatrix(matrix);
      } else if (lowerName.endsWith('.xls')) {
        setErrorMsg('為確保解析安全性，舊版二進位 .xls 檔案請先另存為 .xlsx 或 .csv 格式後再匯入。');
        return;
      } else {
        setErrorMsg('僅支援 .csv 或 .xlsx 格式的對帳單檔案。');
        return;
      }

      if (parsed.cols.length < 2 || parsed.objects.length === 0) {
        setErrorMsg('檔案中找不到可匯入的明細列，請確認試算表內容是否完整。');
        return;
      }

      setFileName(file.name);
      setHeaders(parsed.cols);
      setRawRows(parsed.objects);
      setMapping(guessColumnMapping(parsed.cols));
      setStep('mapping');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '解析試算表失敗，請確認檔案格式正確。'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleGoToPreview = () => {
    setErrorMsg('');
    if (!mapping.dateCol) {
      setErrorMsg('請指定「交易日期」對應欄位');
      return;
    }
    if (!mapping.noteCol) {
      setErrorMsg('請指定「項目 / 摘要備註」對應欄位');
      return;
    }
    if (!mapping.expenseCol && !mapping.incomeCol) {
      setErrorMsg('請至少指定「支出金額」或「收入/退款金額」其中一個欄位');
      return;
    }

    const result = buildImportPreviewRows(rawRows, mapping, MIN_IMPORT_DATE);
    if (result.rows.length === 0) {
      setErrorMsg(
        `找不到符合條件的明細（已略過 ${result.skippedBeforeMinDate} 筆早於 ${MIN_IMPORT_DATE} 的紀錄，以及 ${result.skippedInvalid} 筆無效列）。請確認欄位對應是否正確。`
      );
      return;
    }

    setPreviewRows(result.rows);
    setSkippedOld(result.skippedBeforeMinDate);
    setSkippedInvalid(result.skippedInvalid);
    setStep('preview');
  };

  const handleUpdatePreviewRow = (
    rowId: string,
    patch: Partial<ParsedPreviewRow>
  ) => {
    setPreviewRows((prev) =>
      prev.map((row) => (row.rowId === rowId ? { ...row, ...patch } : row))
    );
  };

  const handleToggleAll = (checked: boolean) => {
    setPreviewRows((prev) => prev.map((r) => ({ ...r, selected: checked })));
  };

  const handleConfirmBatchImport = async () => {
    if (!effectiveAccountId || selectedRows.length === 0) return;
    setImporting(true);
    setErrorMsg('');
    try {
      const targetAccName = accounts.find((a) => a.id === effectiveAccountId)?.name;
      const payload: Array<Omit<Transaction, 'id' | 'createdAt'>> =
        selectedRows.map((row) => ({
          date: row.date,
          type: row.type,
          amount: row.amount,
          fee: 0,
          accountId: effectiveAccountId,
          ...(targetAccName ? { accountName: targetAccName } : {}),
          category: row.category,
          note: row.note,
        }));
      await onBatchImport(effectiveAccountId, payload);
      handleClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '批次寫入 Supabase 失敗，請稍後再試。'
      );
      setImporting(false);
    }
  };

  const sampleFirstRow = rawRows[0] ?? {};

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-wizard-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <FileSpreadsheet
              className="h-5 w-5 text-blue-700"
              aria-hidden="true"
            />
            <div>
              <h2
                id="import-wizard-title"
                className="text-base font-semibold text-slate-900"
              >
                試算表帳單匯入精靈（CSV / Excel）
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                支援信用卡帳單與銀行對帳單 · 自動過濾 {MIN_IMPORT_DATE} 以前舊資料並智慧推測分類
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="關閉匯入精靈"
            className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 text-xs font-medium">
          {(
            [
              { id: 'upload', num: '1', label: '選擇帳戶與上傳檔案' },
              { id: 'mapping', num: '2', label: '欄位對應與日期過濾' },
              { id: 'preview', num: '3', label: '分類確認與批次匯入' },
            ] as const
          ).map((item) => {
            const active = step === item.id;
            return (
              <div
                key={item.id}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 border-b-2 transition-colors ${
                  active
                    ? 'border-btn bg-white text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500'
                }`}
              >
                <span className="font-mono">{item.num}.</span>
                <span className="truncate">{item.label}</span>
              </div>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STEP A */}
          {step === 'upload' && (
            <div className="space-y-5">
              <div>
                <label
                  htmlFor="import-target-account"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  步驟 1：選擇此帳單所屬的資金帳戶
                </label>
                <select
                  id="import-target-account"
                  value={effectiveAccountId}
                  onChange={(e) => setTargetAccountId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}（{acc.type}）
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  步驟 2：上傳對帳單檔案（.csv / .xlsx）
                </span>
                <label
                  htmlFor="statement-file-input"
                  className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/60 px-6 py-10 text-center hover:border-btn hover:bg-blue-50/40 cursor-pointer transition-colors"
                >
                  <Upload className="h-8 w-8 text-slate-400 mb-2.5" aria-hidden="true" />
                  <span className="text-sm font-semibold text-slate-900">
                    點擊選擇或拖曳帳單試算表至此
                  </span>
                  <span className="mt-1 text-xs text-slate-500">
                    支援 UTF-8 / Big5 編碼 CSV，以及 Excel (.xlsx) 活頁簿
                  </span>
                  <input
                    id="statement-file-input"
                    type="file"
                    accept=".csv,.xlsx"
                    onChange={handleFileUpload}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          )}

          {/* STEP B */}
          {step === 'mapping' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
                <span>
                  已讀取檔案：<strong className="text-slate-900">{fileName}</strong>（共{' '}
                  <span className="font-mono tabular-nums">{rawRows.length}</span> 列資料）
                </span>
                <span>
                  目標帳戶：
                  <strong className="text-slate-900">
                    {accounts.find((a) => a.id === effectiveAccountId)?.name}
                  </strong>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="map-date-col"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    交易日期欄位 *
                  </label>
                  <select
                    id="map-date-col"
                    value={mapping.dateCol}
                    onChange={(e) =>
                      setMapping((m) => ({ ...m, dateCol: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">-- 請選擇欄位 --</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                  {mapping.dateCol && (
                    <p className="mt-1 text-xs text-slate-500 font-mono truncate">
                      首列範例：{String(sampleFirstRow[mapping.dateCol] ?? '')}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="map-note-col"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    項目 / 摘要備註欄位 *
                  </label>
                  <select
                    id="map-note-col"
                    value={mapping.noteCol}
                    onChange={(e) =>
                      setMapping((m) => ({ ...m, noteCol: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">-- 請選擇欄位 --</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                  {mapping.noteCol && (
                    <p className="mt-1 text-xs text-slate-500 truncate">
                      首列範例：{String(sampleFirstRow[mapping.noteCol] ?? '')}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="map-expense-col"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    支出金額欄位
                  </label>
                  <select
                    id="map-expense-col"
                    value={mapping.expenseCol}
                    onChange={(e) =>
                      setMapping((m) => ({ ...m, expenseCol: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">（無對應欄位）</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                  {mapping.expenseCol && (
                    <p className="mt-1 text-xs text-slate-500 font-mono truncate">
                      首列範例：{String(sampleFirstRow[mapping.expenseCol] ?? '')}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="map-income-col"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    收入 / 退款金額欄位（選填）
                  </label>
                  <select
                    id="map-income-col"
                    value={mapping.incomeCol}
                    onChange={(e) =>
                      setMapping((m) => ({ ...m, incomeCol: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">（無對應欄位）</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                  {mapping.incomeCol && (
                    <p className="mt-1 text-xs text-slate-500 font-mono truncate">
                      首列範例：{String(sampleFirstRow[mapping.incomeCol] ?? '')}
                    </p>
                  )}
                </div>
              </div>

              <p className="text-xs text-slate-500">
                系統會自動略過日期早於 <span className="font-mono">{MIN_IMPORT_DATE}</span> 的歷史資料，並支援民國年（如 114/06/15）與西元年格式。
              </p>
            </div>
          )}

          {/* STEP C */}
          {step === 'preview' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
                <span>
                  預計匯入{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {selectedRows.length}
                  </strong>{' '}
                  / {previewRows.length} 筆（已自動略過{' '}
                  <span className="font-mono tabular-nums">{skippedOld}</span> 筆{' '}
                  {MIN_IMPORT_DATE} 以前紀錄
                  {skippedInvalid > 0 ? `、${skippedInvalid} 筆空白/無效列` : ''}）
                </span>
                <div className="flex items-center gap-3 font-mono tabular-nums">
                  <span className="text-rose-600">
                    支出 -{formatCurrency(previewTotals.expense)}
                  </span>
                  <span className="text-emerald-700">
                    收入 {formatCurrency(previewTotals.income, true)}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 max-h-[380px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 w-10">
                        <input
                          type="checkbox"
                          aria-label="全選或取消全選"
                          checked={
                            previewRows.length > 0 &&
                            selectedRows.length === previewRows.length
                          }
                          onChange={(e) => handleToggleAll(e.target.checked)}
                        />
                      </th>
                      <th className="px-3 py-2 whitespace-nowrap">日期</th>
                      <th className="px-3 py-2 whitespace-nowrap">類型</th>
                      <th className="px-3 py-2 whitespace-nowrap">自動分類</th>
                      <th className="px-3 py-2 whitespace-nowrap">摘要備註</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">金額</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {previewRows.map((row) => {
                      const catList =
                        row.type === 'income'
                          ? incomeCategoryOptions
                          : allCategoryOptions;
                      return (
                        <tr
                          key={row.rowId}
                          className={row.selected ? '' : 'opacity-45 bg-slate-50'}
                        >
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              aria-label={`選取 ${row.date} ${row.note}`}
                              checked={row.selected}
                              onChange={(e) =>
                                handleUpdatePreviewRow(row.rowId, {
                                  selected: e.target.checked,
                                })
                              }
                            />
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {row.date}
                          </td>
                          <td className="px-3 py-2 font-semibold whitespace-nowrap">
                            <span
                              className={
                                row.type === 'income'
                                  ? 'text-emerald-600'
                                  : 'text-rose-600'
                              }
                            >
                              {row.type === 'income' ? '收入/退款' : '支出'}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              aria-label={`調整 ${row.note} 分類`}
                              value={row.category}
                              onChange={(e) =>
                                handleUpdatePreviewRow(row.rowId, {
                                  category: e.target.value,
                                })
                              }
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                            >
                              {catList.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="text"
                              aria-label={`編輯 ${row.date} 備註`}
                              value={row.note}
                              onChange={(e) =>
                                handleUpdatePreviewRow(row.rowId, {
                                  note: e.target.value,
                                })
                              }
                              className="w-full min-w-[160px] rounded border border-slate-200 px-2 py-1 text-xs text-slate-900"
                            />
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                              row.type === 'income'
                                ? 'text-emerald-600'
                                : 'text-rose-600'
                            }`}
                          >
                            {row.type === 'income'
                              ? formatCurrency(row.amount, true)
                              : `-${formatCurrency(row.amount)}`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <div>
            {step === 'mapping' && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setStep('upload');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                重新上傳檔案
              </button>
            )}
            {step === 'preview' && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setStep('mapping');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                調整欄位對應
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              取消
            </button>

            {step === 'mapping' && (
              <button
                type="button"
                onClick={handleGoToPreview}
                className="inline-flex items-center gap-1.5 rounded-lg bg-btn px-4 py-2 text-xs font-medium text-white hover:bg-btn-hover transition-colors"
              >
                下一步：預覽明細
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            {step === 'preview' && (
              <button
                type="button"
                disabled={selectedRows.length === 0 || importing}
                onClick={handleConfirmBatchImport}
                className="inline-flex items-center gap-1.5 rounded-lg bg-btn px-4 py-2 text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-40 transition-colors"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {importing
                  ? '正在寫入雲端...'
                  : `確認批次匯入（${selectedRows.length} 筆）`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
