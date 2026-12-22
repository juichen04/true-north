import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import type {
  Account,
  CategoryKind,
  FinanceCategory,
  Transaction,
} from '../types/lifeos';
import {
  buildCategoryMemory,
  merchantKey,
  withTemporaryMerchantOverride,
  type TemporaryMerchantOverride,
} from '../utils/categoryMemory';
import {
  ADD_CATEGORY_OPTION_VALUE,
  buildCategoryDropdownOptions,
  validateCategoryNameForList,
} from '../utils/financeMath';
import {
  applyMerchantCategoryToPreviewRows,
  buildImportPreviewRows,
  canMergeStatementTables,
  detectHeaderRowIndex,
  findSameMerchantUneditedRowIds,
  formatDecimalCurrency,
  guessColumnMapping,
  matrixToTableData,
  mergeStatementTables,
  needsCategoryReview,
  parseMarkdownTables,
  recalculatePreviewRowsCategories,
  roundCurrency2,
  SKIP_REASON_LABELS,
  type ColumnMapping,
  type ParsedPreviewRow,
  type ReconciliationSummary,
  type SingleAmountPolarity,
  type SkipReason,
  type StatementTableSource,
} from '../utils/statementImport';
import { DatePickerField } from './ui/DatePickerField';

interface StatementImportModalProps {
  isOpen: boolean;
  accounts: Account[];
  transactions: Transaction[];
  expenseCategories: string[];
  incomeCategories: string[];
  onAddCategory: (
    kind: CategoryKind,
    name: string
  ) => Promise<FinanceCategory>;
  onClose: () => void;
  onBatchImport: (
    accountId: string,
    transactions: Array<Omit<Transaction, 'id' | 'createdAt'>>
  ) => Promise<void>;
}

type ImportStep = 'upload' | 'mapping' | 'preview';

const ALL_MERGED_KEY = '__ALL_MERGED__';
const SKIP_REASON_ORDER: SkipReason[] = [
  'invalid_date',
  'before_min_date',
  'zero_or_empty',
  'subtotal',
];

function formatRawCellForDisplay(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val).trim();
}

function summarizeRawRow(rawRow: Record<string, unknown>): string {
  const parts = Object.entries(rawRow)
    .map(([k, v]) => {
      const text = formatRawCellForDisplay(v);
      return text ? `${k}: ${text}` : '';
    })
    .filter(Boolean);
  return parts.join(' | ') || '（空白列）';
}

function countNonEmptyDataRows(
  matrix: unknown[][],
  headerRowIndex: number
): number {
  let count = 0;
  for (let r = headerRowIndex + 1; r < matrix.length; r += 1) {
    const row = matrix[r];
    if (
      Array.isArray(row) &&
      row.some((c) => String(c ?? '').trim() !== '')
    ) {
      count += 1;
    }
  }
  return count;
}

export function StatementImportModal({
  isOpen,
  accounts,
  transactions,
  expenseCategories,
  incomeCategories,
  onAddCategory,
  onClose,
  onBatchImport,
}: StatementImportModalProps) {
  const [step, setStep] = useState<ImportStep>('upload');
  const [targetAccountId, setTargetAccountId] = useState<string>(
    accounts[0]?.id ?? ''
  );
  const [fileName, setFileName] = useState('');
  const [tables, setTables] = useState<StatementTableSource[]>([]);
  const [selectedTableId, setSelectedTableId] = useState<string>('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Array<Record<string, unknown>>>([]);
  const [rowLabels, setRowLabels] = useState<string[]>([]);
  const [previewMatrix, setPreviewMatrix] = useState<unknown[][]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({
    dateCol: '',
    noteCol: '',
    expenseCol: '',
    incomeCol: '',
  });
  const [defaultYear, setDefaultYear] = useState<number>(
    () => new Date().getFullYear()
  );
  const [minDate, setMinDate] = useState<string>('');
  const [singlePositiveAs, setSinglePositiveAs] =
    useState<SingleAmountPolarity>('expense');
  const [previewRows, setPreviewRows] = useState<ParsedPreviewRow[]>([]);
  const [reconciliation, setReconciliation] =
    useState<ReconciliationSummary | null>(null);
  const [expandedReasons, setExpandedReasons] = useState<
    Record<SkipReason, boolean>
  >({
    invalid_date: false,
    before_min_date: false,
    zero_or_empty: false,
    subtotal: false,
  });
  const [errorMsg, setErrorMsg] = useState('');
  const [importing, setImporting] = useState(false);
  const [useHistoryCategory, setUseHistoryCategory] = useState(true);
  const [previewFilter, setPreviewFilter] = useState<'all' | 'review'>('all');
  const [tempExpenseOverrides, setTempExpenseOverrides] = useState<
    TemporaryMerchantOverride[]
  >([]);
  const [tempIncomeOverrides, setTempIncomeOverrides] = useState<
    TemporaryMerchantOverride[]
  >([]);
  const [merchantPrompt, setMerchantPrompt] = useState<{
    editedRowId: string;
    type: 'expense' | 'income';
    merchantKey: string;
    category: string;
    sampleNote: string;
    count: number;
  } | null>(null);
  const [inlineAddRowId, setInlineAddRowId] = useState<string | null>(null);
  const [inlineAddName, setInlineAddName] = useState('');
  const [inlineAddError, setInlineAddError] = useState('');
  const [inlineAddSaving, setInlineAddSaving] = useState(false);

  const effectiveAccountId =
    accounts.some((a) => a.id === targetAccountId)
      ? targetAccountId
      : accounts[0]?.id ?? '';

  const allCategoryOptions = useMemo(
    () => (expenseCategories.length > 0 ? expenseCategories : ['其他']),
    [expenseCategories]
  );

  const incomeCategoryOptions = useMemo(
    () => (incomeCategories.length > 0 ? incomeCategories : ['其他收入']),
    [incomeCategories]
  );

  const baseExpenseMemory = useMemo(() => {
    if (!isOpen) return undefined;
    return buildCategoryMemory(transactions, {
      type: 'expense',
      allowedCategories: allCategoryOptions,
    });
  }, [isOpen, transactions, allCategoryOptions]);

  const baseIncomeMemory = useMemo(() => {
    if (!isOpen) return undefined;
    return buildCategoryMemory(transactions, {
      type: 'income',
      allowedCategories: incomeCategoryOptions,
    });
  }, [isOpen, transactions, incomeCategoryOptions]);

  const activeExpenseMemory = useMemo(() => {
    if (!baseExpenseMemory) return undefined;
    let mem = baseExpenseMemory;
    for (const ov of tempExpenseOverrides) {
      mem = withTemporaryMerchantOverride(mem, ov);
    }
    return mem;
  }, [baseExpenseMemory, tempExpenseOverrides]);

  const activeIncomeMemory = useMemo(() => {
    if (!baseIncomeMemory) return undefined;
    let mem = baseIncomeMemory;
    for (const ov of tempIncomeOverrides) {
      mem = withTemporaryMerchantOverride(mem, ov);
    }
    return mem;
  }, [baseIncomeMemory, tempIncomeOverrides]);

  useEffect(() => {
    if (!isOpen || step !== 'preview') return;
    setPreviewRows((prev) =>
      prev.length === 0
        ? prev
        : recalculatePreviewRowsCategories(prev, {
            expenseCategories: allCategoryOptions,
            incomeCategories: incomeCategoryOptions,
            expenseMemory: activeExpenseMemory,
            incomeMemory: activeIncomeMemory,
            useHistoryCategory,
          })
    );
  }, [
    isOpen,
    step,
    allCategoryOptions,
    incomeCategoryOptions,
    activeExpenseMemory,
    activeIncomeMemory,
    useHistoryCategory,
  ]);

  const canMergeAll = useMemo(
    () => canMergeStatementTables(tables),
    [tables]
  );

  const isSingleAmountColumn = useMemo(
    () => Boolean(mapping.expenseCol) !== Boolean(mapping.incomeCol),
    [mapping.expenseCol, mapping.incomeCol]
  );

  const selectedRows = useMemo(
    () => previewRows.filter((r) => r.selected),
    [previewRows]
  );

  const reviewCount = useMemo(
    () => previewRows.filter((r) => needsCategoryReview(r)).length,
    [previewRows]
  );

  const displayedPreviewRows = useMemo(
    () =>
      previewFilter === 'review'
        ? previewRows.filter((r) => needsCategoryReview(r))
        : previewRows,
    [previewRows, previewFilter]
  );

  const uncheckedStats = useMemo(() => {
    let count = 0;
    let expense = 0;
    let income = 0;
    for (const row of previewRows) {
      if (!row.selected) {
        count += 1;
        if (row.type === 'expense') expense = roundCurrency2(expense + row.amount);
        else income = roundCurrency2(income + row.amount);
      }
    }
    return { count, expense, income };
  }, [previewRows]);

  const previewTotals = useMemo(() => {
    let expense = 0;
    let income = 0;
    for (const row of selectedRows) {
      if (row.type === 'expense') expense = roundCurrency2(expense + row.amount);
      else income = roundCurrency2(income + row.amount);
    }
    return { expense, income };
  }, [selectedRows]);

  if (!isOpen) return null;

  const resetModalState = () => {
    setStep('upload');
    setFileName('');
    setTables([]);
    setSelectedTableId('');
    setHeaders([]);
    setRawRows([]);
    setRowLabels([]);
    setPreviewMatrix([]);
    setMapping({ dateCol: '', noteCol: '', expenseCol: '', incomeCol: '' });
    setDefaultYear(new Date().getFullYear());
    setMinDate('');
    setSinglePositiveAs('expense');
    setPreviewRows([]);
    setReconciliation(null);
    setExpandedReasons({
      invalid_date: false,
      before_min_date: false,
      zero_or_empty: false,
      subtotal: false,
    });
    setErrorMsg('');
    setImporting(false);
    setUseHistoryCategory(true);
    setPreviewFilter('all');
    setTempExpenseOverrides([]);
    setTempIncomeOverrides([]);
    setMerchantPrompt(null);
    setInlineAddRowId(null);
    setInlineAddName('');
    setInlineAddError('');
    setInlineAddSaving(false);
  };

  const handleClose = () => {
    resetModalState();
    onClose();
  };

  const applySelectedTableState = (
    tableList: StatementTableSource[],
    tableId: string
  ) => {
    if (tableId === ALL_MERGED_KEY && canMergeStatementTables(tableList)) {
      const merged = mergeStatementTables(tableList);
      const nextMapping = guessColumnMapping(merged.cols, merged.objects);
      setSelectedTableId(ALL_MERGED_KEY);
      setHeaders(merged.cols);
      setRawRows(merged.objects);
      setRowLabels(merged.rowLabels);
      setPreviewMatrix(merged.previewMatrix.slice(0, 5));
      setMapping(nextMapping);
      if (Boolean(nextMapping.expenseCol) !== Boolean(nextMapping.incomeCol)) {
        setSinglePositiveAs(nextMapping.expenseCol ? 'expense' : 'income');
      }
      return;
    }

    const tbl =
      tableList.find((t) => t.id === tableId) ?? tableList[0];
    if (!tbl) return;

    const { cols, objects, rowNumbers } = matrixToTableData(
      tbl.matrix,
      tbl.detectedHeaderRowIndex
    );
    const nextMapping = guessColumnMapping(cols, objects);
    const useSheetPrefix = tableList.length > 1;
    const labels = rowNumbers.map((num) =>
      useSheetPrefix ? `${tbl.name} 第 ${num} 列` : `第 ${num} 列`
    );

    setSelectedTableId(tbl.id);
    setHeaders(cols);
    setRawRows(objects);
    setRowLabels(labels);
    setPreviewMatrix(tbl.matrix.slice(0, 5));
    setMapping(nextMapping);
    if (Boolean(nextMapping.expenseCol) !== Boolean(nextMapping.incomeCol)) {
      setSinglePositiveAs(nextMapping.expenseCol ? 'expense' : 'income');
    }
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
      let loadedTables: StatementTableSource[] = [];

      if (lowerName.endsWith('.csv') || lowerName.endsWith('.txt')) {
        const text = await decodeCsvText(file);
        const result = Papa.parse<unknown[]>(text, {
          skipEmptyLines: true,
        });
        const matrix = (result.data ?? []) as unknown[][];
        loadedTables = [
          {
            id: 'csv-1',
            name: 'CSV 資料表',
            matrix,
            detectedHeaderRowIndex: detectHeaderRowIndex(matrix),
          },
        ];
      } else if (lowerName.endsWith('.xlsx')) {
        const buffer = await file.arrayBuffer();
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer);
        if (workbook.worksheets.length === 0) {
          throw new Error('試算表內找不到工作表');
        }

        const extractCellValue = (val: unknown): unknown => {
          if (val === null || val === undefined) return '';
          if (val instanceof Date || typeof val !== 'object') return val;
          const obj = val as Record<string, unknown>;
          if ('result' in obj) return extractCellValue(obj.result);
          if (Array.isArray(obj.richText)) {
            return obj.richText
              .map((part) =>
                part && typeof part === 'object'
                  ? String((part as Record<string, unknown>).text ?? '')
                  : ''
              )
              .join('');
          }
          if ('text' in obj) return String(obj.text ?? '');
          return '';
        };

        loadedTables = workbook.worksheets.map((ws, idx) => {
          const matrix: unknown[][] = [];
          ws.eachRow({ includeEmpty: false }, (row) => {
            const rowArr: unknown[] = [];
            row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
              rowArr[colNumber - 1] = extractCellValue(cell.value);
            });
            matrix.push(rowArr);
          });
          return {
            id: `sheet-${idx}`,
            name: ws.name || `工作表 ${idx + 1}`,
            matrix,
            detectedHeaderRowIndex: detectHeaderRowIndex(matrix),
          };
        });
      } else if (
        lowerName.endsWith('.md') ||
        lowerName.endsWith('.markdown')
      ) {
        const text = await decodeCsvText(file);
        loadedTables = parseMarkdownTables(text);
        if (loadedTables.length === 0) {
          setErrorMsg('Markdown 檔案中沒有找到表格');
          return;
        }
      } else if (lowerName.endsWith('.xls')) {
        setErrorMsg(
          '為確保解析安全性，舊版二進位 .xls 檔案請先另存為 .xlsx 或 .csv 格式後再匯入。'
        );
        return;
      } else {
        setErrorMsg('僅支援 .csv、.xlsx 或 .md / .markdown 格式的對帳單檔案。');
        return;
      }

      if (loadedTables.length === 0) {
        setErrorMsg('檔案中找不到可匯入的工作表或資料表。');
        return;
      }

      const firstWithData =
        loadedTables.find(
          (t) => countNonEmptyDataRows(t.matrix, t.detectedHeaderRowIndex) > 0
        ) ?? loadedTables[0];

      const { cols, objects } = matrixToTableData(
        firstWithData.matrix,
        firstWithData.detectedHeaderRowIndex
      );
      if (cols.length < 2 && objects.length === 0) {
        setErrorMsg('檔案中找不到可匯入的明細列，請確認表格內容是否完整。');
        return;
      }

      setFileName(file.name);
      setTables(loadedTables);
      applySelectedTableState(loadedTables, firstWithData.id);
      setStep('mapping');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : '解析對帳單失敗，請確認檔案格式正確。'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleTableChange = (nextTableId: string) => {
    setErrorMsg('');
    applySelectedTableState(tables, nextTableId);
  };

  const handleColumnMappingChange = (
    key: keyof ColumnMapping,
    value: string
  ) => {
    setMapping((prev) => {
      const next = { ...prev, [key]: value };
      const prevSingle = Boolean(prev.expenseCol) !== Boolean(prev.incomeCol);
      const nextSingle = Boolean(next.expenseCol) !== Boolean(next.incomeCol);
      if (nextSingle && (!prevSingle || key === 'expenseCol' || key === 'incomeCol')) {
        if (key === 'expenseCol' && value && !next.incomeCol) {
          setSinglePositiveAs('expense');
        } else if (key === 'incomeCol' && value && !next.expenseCol) {
          setSinglePositiveAs('income');
        } else if (!prevSingle) {
          setSinglePositiveAs(next.expenseCol ? 'expense' : 'income');
        }
      }
      return next;
    });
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

    const accountExistingTxs = transactions.filter(
      (tx) => tx.accountId === effectiveAccountId
    );

    const result = buildImportPreviewRows(rawRows, mapping, minDate, {
      expenseCategories: allCategoryOptions,
      incomeCategories: incomeCategoryOptions,
      defaultYear,
      singleAmountPositiveAs: isSingleAmountColumn
        ? singlePositiveAs
        : undefined,
      rowLabels,
      existingTransactions: accountExistingTxs,
      historyTransactions: transactions,
      useHistoryCategory,
      expenseMemory: activeExpenseMemory,
      incomeMemory: activeIncomeMemory,
    });

    if (result.rows.length === 0) {
      const parts: string[] = [];
      if (result.summary.skippedByReason.invalid_date.length > 0) {
        parts.push(
          `${result.summary.skippedByReason.invalid_date.length} 筆日期無法辨識`
        );
      }
      if (result.summary.skippedByReason.before_min_date.length > 0) {
        parts.push(
          `${result.summary.skippedByReason.before_min_date.length} 筆早於 ${minDate}`
        );
      }
      if (result.summary.skippedByReason.zero_or_empty.length > 0) {
        parts.push(
          `${result.summary.skippedByReason.zero_or_empty.length} 筆金額為 0 或空白`
        );
      }
      if (result.summary.skippedByReason.subtotal.length > 0) {
        parts.push(
          `${result.summary.skippedByReason.subtotal.length} 筆小計或合計列`
        );
      }
      setErrorMsg(
        `找不到可匯入的明細（已略過 ${result.summary.skippedCount} 列${
          parts.length > 0 ? `：${parts.join('、')}` : ''
        }）。請確認欄位對應、標題列或預設年份是否正確。`
      );
      return;
    }

    setPreviewRows(result.rows);
    setReconciliation(result.summary);
    setPreviewFilter('all');
    setMerchantPrompt(null);
    setInlineAddRowId(null);
    setInlineAddName('');
    setInlineAddError('');
    setInlineAddSaving(false);
    setExpandedReasons({
      invalid_date: false,
      before_min_date: false,
      zero_or_empty: false,
      subtotal: false,
    });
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

  const handleCategoryChange = (row: ParsedPreviewRow, nextCategory: string) => {
    const mKey = row.merchantKey ?? merchantKey(row.note);
    const updatedRows = previewRows.map((item) =>
      item.rowId === row.rowId
        ? {
            ...item,
            category: nextCategory,
            manuallyEditedCategory: true,
            categorySource: 'history-merchant' as const,
            categoryConfidence: 'high' as const,
            categoryEvidence: {
              ...(mKey ? { merchantKey: mKey } : {}),
              sampleNote: item.note,
              matchCount: 1,
            },
          }
        : item
    );
    setPreviewRows(updatedRows);

    if (mKey) {
      const sameIds = findSameMerchantUneditedRowIds(
        updatedRows,
        row.rowId,
        row.type,
        mKey,
        nextCategory
      );
      if (sameIds.length > 0) {
        setMerchantPrompt({
          editedRowId: row.rowId,
          type: row.type,
          merchantKey: mKey,
          category: nextCategory,
          sampleNote: row.note,
          count: sameIds.length,
        });
        return;
      }
    }
    setMerchantPrompt(null);
  };

  const handleOpenInlineAddCategory = (rowId: string) => {
    setInlineAddRowId(rowId);
    setInlineAddName('');
    setInlineAddError('');
  };

  const handleCancelInlineAddCategory = () => {
    if (inlineAddSaving) return;
    setInlineAddRowId(null);
    setInlineAddName('');
    setInlineAddError('');
  };

  const handleConfirmInlineAddCategory = async (row: ParsedPreviewRow) => {
    if (inlineAddSaving) return;
    const baseList =
      row.type === 'income' ? incomeCategoryOptions : allCategoryOptions;
    const check = validateCategoryNameForList(row.type, inlineAddName, baseList);
    if (check.valid === false) {
      setInlineAddError(check.message ?? '分類名稱格式不正確');
      return;
    }

    const validName = check.name ?? inlineAddName.trim();
    setInlineAddSaving(true);
    setInlineAddError('');
    try {
      const created = await onAddCategory(row.type, validName);
      handleCategoryChange(row, created.name);
      setInlineAddRowId(null);
      setInlineAddName('');
      setInlineAddError('');
    } catch (err) {
      setInlineAddError(
        err instanceof Error ? err.message : '新增分類失敗'
      );
    } finally {
      setInlineAddSaving(false);
    }
  };

  const handleApplyMerchantPrompt = () => {
    if (!merchantPrompt) return;
    const applied = applyMerchantCategoryToPreviewRows(
      previewRows,
      merchantPrompt.editedRowId,
      merchantPrompt.type,
      merchantPrompt.merchantKey,
      merchantPrompt.category,
      merchantPrompt.sampleNote
    );
    setPreviewRows(applied.rows);

    const override: TemporaryMerchantOverride = {
      merchantKey: merchantPrompt.merchantKey,
      category: merchantPrompt.category,
      sampleNote: merchantPrompt.sampleNote,
      count: Math.max(2, applied.updatedCount),
    };
    if (merchantPrompt.type === 'expense') {
      setTempExpenseOverrides((prev) => [...prev, override]);
    } else {
      setTempIncomeOverrides((prev) => [...prev, override]);
    }
    setMerchantPrompt(null);
  };

  const getCategoryBadge = (
    row: ParsedPreviewRow
  ): { label: string; className: string; title: string } => {
    const src = row.categorySource;
    const ev = row.categoryEvidence;
    if (src === 'history-exact' || src === 'history-merchant') {
      const baseTitle = ev?.sampleNote
        ? `依歷史紀錄：${ev.sampleNote} → ${row.category}（共 ${ev.matchCount ?? 1} 筆）`
        : `依歷史紀錄歸類為「${row.category}」`;
      return {
        label: '歷史',
        className: 'border border-blue-200 bg-blue-50 text-blue-700',
        title:
          row.categoryConfidence === 'low'
            ? `${baseTitle}（同商家歷史分類分散，已依最接近金額推薦）`
            : baseTitle,
      };
    }
    if (src === 'history-similar') {
      const pct = ev?.similarity ? `${Math.round(ev.similarity * 100)}%` : '';
      return {
        label: '相似',
        className: 'border border-slate-300 bg-slate-100 text-slate-700',
        title: ev?.sampleNote
          ? `依相似歷史紀錄：${ev.sampleNote} → ${row.category}（相似度 ${pct || '≥60%'}，共 ${ev.matchCount ?? 1} 筆）`
          : `依相似歷史紀錄推薦「${row.category}」`,
      };
    }
    if (src === 'keyword') {
      return {
        label: '關鍵字',
        className: 'border border-slate-200 bg-slate-50 text-slate-600',
        title: `依內建關鍵字歸類為「${row.category}」`,
      };
    }
    return {
      label: '未分類',
      className: 'border border-slate-200 bg-white text-slate-500',
      title: `無相符歷史紀錄或關鍵字，暫歸類為「${row.category}」`,
    };
  };

  const handleToggleAll = (checked: boolean) => {
    setPreviewRows((prev) => prev.map((r) => ({ ...r, selected: checked })));
  };

  const toggleReasonExpand = (reason: SkipReason) => {
    setExpandedReasons((prev) => ({ ...prev, [reason]: !prev[reason] }));
  };

  const handleConfirmBatchImport = async () => {
    if (!effectiveAccountId || selectedRows.length === 0) return;
    setImporting(true);
    setErrorMsg('');
    try {
      const targetAccName = accounts.find(
        (a) => a.id === effectiveAccountId
      )?.name;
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
        err instanceof Error
          ? err.message
          : '批次寫入資料失敗，請稍後再試。'
      );
      setImporting(false);
    }
  };

  const sampleFirstRow = rawRows[0] ?? {};
  const activeTable =
    tables.find((t) => t.id === selectedTableId) ?? tables[0];
  const maxPreviewCols = previewMatrix.reduce(
    (max, r) => (Array.isArray(r) ? Math.max(max, r.length) : max),
    0
  );

  const rawExpenseDiff = reconciliation
    ? roundCurrency2(reconciliation.rawExpenseTotal - previewTotals.expense)
    : 0;
  const rawIncomeDiff = reconciliation
    ? roundCurrency2(reconciliation.rawIncomeTotal - previewTotals.income)
    : 0;
  const hasReconciliationDiff =
    Math.abs(rawExpenseDiff) > 0.005 || Math.abs(rawIncomeDiff) > 0.005;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-wizard-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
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
                對帳單匯入精靈
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                支援信用卡帳單、銀行對帳單與 Markdown 表格 · 提供完整金額核對與重複檢查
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
              { id: 'mapping', num: '2', label: '工作表與欄位對應' },
              { id: 'preview', num: '3', label: '核對摘要與批次匯入' },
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
              <AlertCircle
                className="h-4 w-4 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STEP A: UPLOAD */}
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
                  步驟 2：上傳對帳單檔案（支援 .csv / .xlsx / .md）
                </span>
                <label
                  htmlFor="statement-file-input"
                  className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/60 px-6 py-10 text-center hover:border-btn hover:bg-blue-50/40 cursor-pointer transition-colors"
                >
                  <Upload
                    className="h-8 w-8 text-slate-400 mb-2.5"
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-slate-900">
                    點擊選擇或拖曳對帳單檔案至此
                  </span>
                  <span className="mt-1 text-xs text-slate-500">
                    支援 .csv（UTF-8 / Big5）、.xlsx 活頁簿（可選工作表或合併），以及 .md / .markdown 表格
                  </span>
                  <input
                    id="statement-file-input"
                    type="file"
                    accept=".csv,.xlsx,.md,.markdown"
                    onChange={handleFileUpload}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          )}

          {/* STEP B: MAPPING */}
          {step === 'mapping' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
                <span>
                  已讀取檔案：<strong className="text-slate-900">{fileName}</strong>
                  （共 <span className="font-mono tabular-nums">{rawRows.length}</span> 列資料）
                </span>
                <span>
                  目標帳戶：
                  <strong className="text-slate-900">
                    {accounts.find((a) => a.id === effectiveAccountId)?.name}
                  </strong>
                </span>
              </div>

              {/* Sheet / Table selector when multiple sheets/tables exist */}
              {tables.length > 1 && (
                <div>
                  <label
                    htmlFor="import-table-select"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    選擇工作表 / 表格
                  </label>
                  <select
                    id="import-table-select"
                    value={selectedTableId}
                    onChange={(e) => handleTableChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {tables.map((t) => {
                      const dataCount = countNonEmptyDataRows(
                        t.matrix,
                        t.detectedHeaderRowIndex
                      );
                      return (
                        <option key={t.id} value={t.id}>
                          {t.name}（{dataCount} 列資料）
                        </option>
                      );
                    })}
                    {canMergeAll && (
                      <option value={ALL_MERGED_KEY}>
                        全部工作表合併（共{' '}
                        {tables.reduce(
                          (sum, t) =>
                            sum +
                            countNonEmptyDataRows(
                              t.matrix,
                              t.detectedHeaderRowIndex
                            ),
                          0
                        )}{' '}
                        列資料）
                      </option>
                    )}
                  </select>
                  {!canMergeAll && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      各表標題欄位不完全相同，已停用「全部工作表合併」。
                    </p>
                  )}
                </div>
              )}

              {/* First 5 raw rows preview */}
              {previewMatrix.length > 0 && (
                <div>
                  <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                    檔案前 5 列原始內容
                  </span>
                  <div className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <tbody>
                        {previewMatrix.map((row, idx) => {
                          const rowNum = idx + 1;
                          const detectedIdx =
                            activeTable?.detectedHeaderRowIndex ?? -1;
                          const isHeader =
                            selectedTableId === ALL_MERGED_KEY
                              ? detectedIdx >= 0 && rowNum === 1
                              : detectedIdx >= 0 && idx === detectedIdx;
                          return (
                            <tr
                              key={rowNum}
                              className={`border-b border-slate-200 last:border-b-0 ${
                                isHeader
                                  ? 'bg-blue-50/80 font-semibold text-slate-900'
                                  : 'bg-white text-slate-600'
                              }`}
                            >
                              <td className="px-2.5 py-1.5 font-mono whitespace-nowrap border-r border-slate-200 bg-slate-50 text-slate-500 w-16">
                                第 {rowNum} 列{isHeader ? ' ★' : ''}
                              </td>
                              {Array.from(
                                { length: Math.max(1, maxPreviewCols) },
                                (_, colIdx) => (
                                  <td
                                    key={colIdx}
                                    className="px-2.5 py-1.5 whitespace-nowrap max-w-[180px] truncate border-r border-slate-100 last:border-r-0"
                                  >
                                    {formatRawCellForDisplay(
                                      Array.isArray(row) ? row[colIdx] : ''
                                    )}
                                  </td>
                                )
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Column mapping selectors */}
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
                      handleColumnMappingChange('dateCol', e.target.value)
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
                      首列範例：
                      {formatRawCellForDisplay(sampleFirstRow[mapping.dateCol])}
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
                      handleColumnMappingChange('noteCol', e.target.value)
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
                      首列範例：
                      {formatRawCellForDisplay(sampleFirstRow[mapping.noteCol])}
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
                      handleColumnMappingChange('expenseCol', e.target.value)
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
                      首列範例：
                      {formatRawCellForDisplay(
                        sampleFirstRow[mapping.expenseCol]
                      )}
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
                      handleColumnMappingChange('incomeCol', e.target.value)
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
                      首列範例：
                      {formatRawCellForDisplay(
                        sampleFirstRow[mapping.incomeCol]
                      )}
                    </p>
                  )}
                </div>
              </div>

              {/* Single amount column polarity */}
              {isSingleAmountColumn && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                  <span className="block text-xs font-semibold text-slate-800 mb-2">
                    此欄位正數代表：
                  </span>
                  <div className="flex flex-wrap items-center gap-5 text-xs text-slate-700">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="single-amount-polarity"
                        value="expense"
                        checked={singlePositiveAs === 'expense'}
                        onChange={() => setSinglePositiveAs('expense')}
                      />
                      <span>支出（正數＝支出、負數＝收入／退款）</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="single-amount-polarity"
                        value="income"
                        checked={singlePositiveAs === 'income'}
                        onChange={() => setSinglePositiveAs('income')}
                      />
                      <span>收入（正數＝收入、負數＝支出／提款）</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Date parsing options: default year + optional minDate cutoff */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="import-default-year"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    預設年份（供「6/15」「06-15」等無年份日期補齊）
                  </label>
                  <input
                    id="import-default-year"
                    type="number"
                    min={1990}
                    max={2100}
                    value={defaultYear}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) setDefaultYear(val);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
                  />
                </div>

                <div>
                  <label
                    htmlFor="import-min-date"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    只匯入此日期之後（選填，留空代表全部匯入）
                  </label>
                  <div className="flex items-center gap-2">
                    <DatePickerField
                      id="import-min-date"
                      ariaLabel="只匯入此日期之後"
                      value={minDate}
                      onChange={setMinDate}
                      allowEmpty
                      placeholder="不限制"
                      className="w-full py-2"
                    />
                    {minDate && (
                      <button
                        type="button"
                        onClick={() => setMinDate('')}
                        className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-100"
                      >
                        清除
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP C: PREVIEW & RECONCILIATION */}
          {step === 'preview' && reconciliation && (
            <div className="space-y-4">
              {/* Reconciliation Summary */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
                    <span>
                      檔案資料總列數：
                      <strong className="font-mono tabular-nums text-slate-900">
                        {reconciliation.totalSourceRows}
                      </strong>{' '}
                      列
                    </span>
                    <span>
                      可匯入筆數：
                      <strong className="font-mono tabular-nums text-slate-900">
                        {reconciliation.importableCount}
                      </strong>{' '}
                      筆
                    </span>
                    <span>
                      被略過列數：
                      <strong className="font-mono tabular-nums text-slate-900">
                        {reconciliation.skippedCount}
                      </strong>{' '}
                      列
                    </span>
                    {reconciliation.duplicateCount > 0 && (
                      <span className="text-amber-700 font-medium">
                        可能重複（預設不勾選）：
                        <strong className="font-mono tabular-nums">
                          {reconciliation.duplicateCount}
                        </strong>{' '}
                        筆
                      </span>
                    )}
                  </div>
                </div>

                {/* Expandable skipped breakdown */}
                {reconciliation.skippedCount > 0 && (
                  <div className="space-y-1.5 border-t border-slate-200 pt-2.5">
                    <div className="text-[11px] font-semibold text-slate-600">
                      略過原因明細（點擊可展開查看列號與原始內容）：
                    </div>
                    <div className="space-y-1.5">
                      {SKIP_REASON_ORDER.map((reason) => {
                        const list = reconciliation.skippedByReason[reason];
                        if (list.length === 0) return null;
                        const expanded = expandedReasons[reason];
                        const skipExp =
                          reconciliation.skippedExpenseByReason[reason];
                        const skipInc =
                          reconciliation.skippedIncomeByReason[reason];

                        return (
                          <div
                            key={reason}
                            className="rounded border border-slate-200 bg-white overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => toggleReasonExpand(reason)}
                              className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-slate-50"
                            >
                              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                                {expanded ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                                )}
                                {SKIP_REASON_LABELS[reason]}：
                                <span className="font-mono tabular-nums">
                                  {list.length}
                                </span>{' '}
                                列
                              </span>
                              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                                {skipExp > 0
                                  ? `支出 ${formatDecimalCurrency(skipExp)}`
                                  : ''}
                                {skipExp > 0 && skipInc > 0 ? ' · ' : ''}
                                {skipInc > 0
                                  ? `收入 ${formatDecimalCurrency(skipInc)}`
                                  : ''}
                              </span>
                            </button>

                            {expanded && (
                              <div className="border-t border-slate-100 bg-slate-50/70 px-3 py-2 max-h-40 overflow-y-auto space-y-1 text-[11px]">
                                {list.map((item, idx) => (
                                  <div
                                    key={`${item.rowLabel}-${idx}`}
                                    className="flex items-start gap-2 text-slate-600"
                                  >
                                    <span className="shrink-0 font-mono font-semibold text-slate-700">
                                      {item.rowLabel}
                                    </span>
                                    <span className="break-all">
                                      {summarizeRawRow(item.rawRow)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Raw vs Selected Totals Comparison */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-200 pt-2.5 text-xs">
                  <div className="rounded border border-slate-200 bg-white px-3 py-2">
                    <div className="text-[11px] font-medium text-slate-500 mb-1">
                      檔案原始欄位合計
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums font-semibold">
                      <span className="text-rose-600">
                        支出 -{formatDecimalCurrency(reconciliation.rawExpenseTotal)}
                      </span>
                      <span className="text-emerald-700">
                        收入 {formatDecimalCurrency(reconciliation.rawIncomeTotal, true)}
                      </span>
                    </div>
                  </div>

                  <div
                    className={`rounded border px-3 py-2 ${
                      hasReconciliationDiff
                        ? 'border-amber-300 bg-amber-50'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="text-[11px] font-medium text-slate-600 mb-1">
                      預覽已勾選合計（{selectedRows.length} / {previewRows.length} 筆）
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums font-semibold">
                      <span className="text-rose-600">
                        支出 -{formatDecimalCurrency(previewTotals.expense)}
                      </span>
                      <span className="text-emerald-700">
                        收入 {formatDecimalCurrency(previewTotals.income, true)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Difference Explanation */}
                {hasReconciliationDiff && (
                  <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-1">
                    <div className="font-semibold">
                      金額差異提醒：原始合計與已勾選合計不一致（支出差{' '}
                      <span className="font-mono tabular-nums">
                        {formatDecimalCurrency(rawExpenseDiff)}
                      </span>
                      、收入差{' '}
                      <span className="font-mono tabular-nums">
                        {formatDecimalCurrency(rawIncomeDiff)}
                      </span>
                      ）
                    </div>
                    <div className="text-[11px] text-amber-800">
                      差異來源：
                      {[
                        ...SKIP_REASON_ORDER.flatMap((reason) => {
                          const exp = reconciliation.skippedExpenseByReason[reason];
                          const inc = reconciliation.skippedIncomeByReason[reason];
                          const cnt = reconciliation.skippedByReason[reason].length;
                          if (cnt === 0 && exp === 0 && inc === 0) return [];
                          const amtParts: string[] = [];
                          if (exp > 0) amtParts.push(`支出 ${formatDecimalCurrency(exp)}`);
                          if (inc > 0) amtParts.push(`收入 ${formatDecimalCurrency(inc)}`);
                          return [
                            `${SKIP_REASON_LABELS[reason]}（${cnt} 列${
                              amtParts.length > 0 ? `：${amtParts.join('、')}` : ''
                            }）`,
                          ];
                        }),
                        ...(uncheckedStats.count > 0
                          ? [
                              `預覽中未勾選 / 可能重複（${uncheckedStats.count} 筆：${
                                [
                                  uncheckedStats.expense > 0
                                    ? `支出 ${formatDecimalCurrency(uncheckedStats.expense)}`
                                    : '',
                                  uncheckedStats.income > 0
                                    ? `收入 ${formatDecimalCurrency(uncheckedStats.income)}`
                                    : '',
                                ]
                                  .filter(Boolean)
                                  .join('、') || '$0'
                              }）`,
                            ]
                          : []),
                      ].join('；')}
                    </div>
                  </div>
                )}
              </div>

              {/* Preview Filter, History Toggle & Same-Merchant Prompt */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setPreviewFilter('all')}
                    className={`rounded-md px-3 py-1 font-medium transition-colors whitespace-nowrap ${
                      previewFilter === 'all'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    全部（<span className="font-mono tabular-nums">{previewRows.length}</span>）
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFilter('review')}
                    className={`rounded-md px-3 py-1 font-medium transition-colors whitespace-nowrap ${
                      previewFilter === 'review'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    需確認（<span className="font-mono tabular-nums">{reviewCount}</span>）
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={useHistoryCategory}
                    onChange={(e) => setUseHistoryCategory(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300"
                  />
                  <span>優先使用歷史紀錄分類</span>
                </label>
              </div>

              {merchantPrompt && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs text-slate-800">
                  <span>
                    將相同商家「<strong>{merchantPrompt.merchantKey}</strong>」的其他{' '}
                    <strong className="font-mono tabular-nums">
                      {merchantPrompt.count}
                    </strong>{' '}
                    筆也改成「<strong>{merchantPrompt.category}</strong>」？
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleApplyMerchantPrompt}
                      className="rounded-md bg-btn px-2.5 py-1 text-xs font-medium text-white hover:bg-btn-hover transition-colors whitespace-nowrap"
                    >
                      套用
                    </button>
                    <button
                      type="button"
                      onClick={() => setMerchantPrompt(null)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      略過
                    </button>
                  </div>
                </div>
              )}

              {/* Preview Table + Fixed Footer Bar */}
              <div className="rounded-lg border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto max-h-[340px]">
                  <table className="w-full text-left border-separate border-spacing-0 text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 text-slate-600">
                      <tr>
                        <th className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 px-3 py-2 w-10">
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
                        <th className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 px-3 py-2 whitespace-nowrap">日期</th>
                        <th className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 px-3 py-2 whitespace-nowrap">類型</th>
                        <th className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 px-3 py-2 whitespace-nowrap">自動分類</th>
                        <th className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 px-3 py-2 whitespace-nowrap">摘要備註</th>
                        <th className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 px-3 py-2 text-right whitespace-nowrap">
                          金額
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {displayedPreviewRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="px-4 py-8 text-center text-xs text-slate-500"
                          >
                            目前沒有需要確認的明細。
                          </td>
                        </tr>
                      ) : (
                        displayedPreviewRows.map((row) => {
                          const baseCatList =
                            row.type === 'income'
                              ? incomeCategoryOptions
                              : allCategoryOptions;
                          const catList = buildCategoryDropdownOptions(
                            baseCatList,
                            row.category
                          );
                          const isInlineAddOpen = inlineAddRowId === row.rowId;
                          const badge = getCategoryBadge(row);
                          return (
                            <tr
                              key={row.rowId}
                              className={row.selected ? '' : 'opacity-55 bg-slate-50'}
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
                                <div className="flex items-center gap-1.5">
                                  <span>{row.date}</span>
                                  {row.possibleDuplicate && (
                                    <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-700">
                                      可能重複
                                    </span>
                                  )}
                                </div>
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
                              <td className="px-3 py-2 whitespace-nowrap align-top">
                                <div className="flex items-center gap-1.5 whitespace-nowrap">
                                  <select
                                    aria-label={`調整 ${row.note} 分類`}
                                    value={row.category}
                                    onChange={(e) => {
                                      if (
                                        e.target.value ===
                                        ADD_CATEGORY_OPTION_VALUE
                                      ) {
                                        handleOpenInlineAddCategory(row.rowId);
                                        return;
                                      }
                                      if (inlineAddRowId === row.rowId) {
                                        setInlineAddRowId(null);
                                        setInlineAddName('');
                                        setInlineAddError('');
                                      }
                                      handleCategoryChange(row, e.target.value);
                                    }}
                                    className="min-w-[140px] w-auto shrink-0 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                                  >
                                    {catList.map((cat) => (
                                      <option key={cat} value={cat}>
                                        {cat}
                                      </option>
                                    ))}
                                    <option value={ADD_CATEGORY_OPTION_VALUE}>
                                      ＋ 新增分類…
                                    </option>
                                  </select>
                                  <span
                                    title={badge.title}
                                    className={`inline-block shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap ${badge.className}`}
                                  >
                                    {badge.label}
                                  </span>
                                </div>

                                {isInlineAddOpen && (
                                  <div className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1.5">
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="text"
                                        aria-label="輸入新分類名稱"
                                        value={inlineAddName}
                                        onChange={(e) => {
                                          setInlineAddName(e.target.value);
                                          if (inlineAddError) setInlineAddError('');
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            void handleConfirmInlineAddCategory(row);
                                          } else if (e.key === 'Escape') {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            handleCancelInlineAddCategory();
                                          }
                                        }}
                                        placeholder="輸入新分類名稱"
                                        disabled={inlineAddSaving}
                                        autoFocus
                                        className="w-36 min-w-0 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                                      />
                                      <button
                                        type="button"
                                        disabled={inlineAddSaving}
                                        onClick={() =>
                                          void handleConfirmInlineAddCategory(row)
                                        }
                                        className="rounded bg-btn px-2 py-1 text-xs font-medium text-white hover:bg-btn-hover disabled:opacity-50 whitespace-nowrap"
                                      >
                                        {inlineAddSaving ? '新增中' : '新增'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={inlineAddSaving}
                                        onClick={handleCancelInlineAddCategory}
                                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
                                      >
                                        取消
                                      </button>
                                    </div>
                                    {inlineAddError && (
                                      <p
                                        role="alert"
                                        className="text-[11px] font-medium text-rose-600 whitespace-normal"
                                      >
                                        {inlineAddError}
                                      </p>
                                    )}
                                  </div>
                                )}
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
                                  ? formatDecimalCurrency(row.amount, true)
                                  : `-${formatDecimalCurrency(row.amount)}`}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Fixed bottom footer row for checked totals */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-medium text-slate-700">
                    已勾選{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {selectedRows.length}
                    </strong>{' '}
                    / {previewRows.length} 筆明細
                  </span>
                  <div className="flex items-center gap-4 font-mono tabular-nums font-semibold">
                    <span className="text-rose-600">
                      勾選支出 -{formatDecimalCurrency(previewTotals.expense)}
                    </span>
                    <span className="text-emerald-700">
                      勾選收入 {formatDecimalCurrency(previewTotals.income, true)}
                    </span>
                  </div>
                </div>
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
