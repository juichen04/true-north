import type { Transaction, TransactionType } from '../types/lifeos';
import { RESERVED_CATEGORIES } from './financeMath';

export const SIMILARITY_THRESHOLD = 0.6;
export const MERCHANT_DOMINANCE_THRESHOLD = 0.6;
export const MAX_CATEGORY_MEMORY_RECORDS = 5000;
export const SIMILAR_TOP_K = 5;

export type CategorySuggestionSource =
  | 'history-exact'
  | 'history-merchant'
  | 'history-similar'
  | 'keyword'
  | 'fallback';

export type CategoryConfidence = 'high' | 'medium' | 'low';

export interface CategoryEvidence {
  sampleNote?: string;
  matchCount?: number;
  merchantKey?: string;
  similarity?: number;
  ratio?: number;
}

export interface CategorySuggestion {
  category: string;
  source: CategorySuggestionSource;
  confidence: CategoryConfidence;
  evidence: CategoryEvidence;
}

export interface CategoryStatBucket {
  category: string;
  count: number;
  latestDate: string;
  latestCreatedAt: string;
  amounts: number[];
  sampleNote: string;
}

export interface ExactNoteEntry {
  normalizedNote: string;
  totalCount: number;
  latestDate: string;
  sampleNote: string;
  byCategory: Map<string, CategoryStatBucket>;
  topCategory: string;
  topCategoryCount: number;
  bigrams: Set<string>;
}

export interface MerchantEntry {
  merchantKey: string;
  totalCount: number;
  sampleNote: string;
  byCategory: Map<string, CategoryStatBucket>;
}

export interface TemporaryMerchantOverride {
  merchantKey: string;
  category: string;
  sampleNote: string;
  count: number;
}

export interface CategoryMemoryIndex {
  type: Extract<TransactionType, 'expense' | 'income'>;
  allowedSet: Set<string>;
  exactMap: Map<string, ExactNoteEntry>;
  merchantMap: Map<string, MerchantEntry>;
  bigramEntries: ExactNoteEntry[];
  temporaryOverrides: TemporaryMerchantOverride[];
}

const RESERVED_SET = new Set<string>(RESERVED_CATEGORIES);
const COMPANY_SUFFIX_RE = /(?:股份有限公司|有限公司|股份|公司|股)$/;

function stripDateAndInstallments(input: string): string {
  return input
    // 完整日期：2026-10-24 / 2026/10/24 / 114/06/15 / 2026年10月24日
    .replace(/(?<!\d)\d{2,4}\s*[\/\-年.]\s*\d{1,2}\s*[\/\-月.]\s*\d{1,2}\s*日?(?!\d)/g, ' ')
    // 分期標記：第3期 / 第 3/12 期 / 3/12 期 / 分期
    .replace(/第\s*\d+(?:\s*\/\s*\d+)?\s*期/g, ' ')
    .replace(/(?<!\d)\d+\s*\/\s*\d+\s*期/g, ' ')
    .replace(/分期(?:付款|零利率)?/g, ' ')
    // 短日期：03/03、02/03、6/15（避免誤刪 7-11）
    .replace(/(?<![\da-z])\d{1,2}\/\d{1,2}(?![\da-z])/g, ' ')
    .replace(/(?<=^|\s)\d{2}-\d{2}(?=$|\s)/g, ' ');
}

/**
 * 將交易備註做 NFKC 正規化（全形轉半形）、轉小寫，
 * 移除日期、分期標記、括號、標點與多餘空白。
 */
export function normalizeNote(text: string): string {
  const nfkc = String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-');

  const withoutDates = stripDateAndInstallments(nfkc);

  return withoutDates
    .replace(/[()[\]{}【】「」『』〈〉《》]/g, ' ')
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 取得正規化後第一個分隔符號（- ＊ * ／ / _ 以及空白）之前的片段作為商家鍵，
 * 並移除結尾「股份有限公司、有限公司、股份、公司、股」等字樣。
 */
export function merchantKey(text: string): string {
  const nfkc = String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-');

  const withoutDates = stripDateAndInstallments(nfkc)
    .replace(/[()[\]{}【】「」『』〈〉《》]/g, '')
    .replace(/^[\s\-＊*／/_.,:;!?@#$%^&+=~`'"]+/, '');

  const firstSegment = (withoutDates.split(/[-＊*／/_\s]+/)[0] ?? '')
    .replace(/[\p{P}\p{S}]+/gu, '')
    .trim();

  let key = firstSegment;
  let prev = '';
  while (prev !== key) {
    prev = key;
    key = key.replace(COMPANY_SUFFIX_RE, '').trim();
  }

  return key;
}

/**
 * 商家鍵相等判定；長度至少 3 個字的商家鍵，若互為前綴也視為同一商家。
 */
export function isSameMerchantKey(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 3 && b.length >= 3) {
    return a.startsWith(b) || b.startsWith(a);
  }
  return false;
}

/**
 * 計算字元 bigram 集合（忽略空白，避免空白差異幹擾相似度）。
 */
export function toCharBigrams(normalizedText: string): Set<string> {
  const compact = normalizedText.replace(/\s+/g, '');
  const set = new Set<string>();
  if (compact.length < 2) return set;
  for (let i = 0; i < compact.length - 1; i += 1) {
    set.add(compact.slice(i, i + 2));
  }
  return set;
}

export function diceCoefficient(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const gram of smaller) {
    if (larger.has(gram)) intersection += 1;
  }
  return (2 * intersection) / (a.size + b.size);
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function compareBucketsByPriority(
  a: CategoryStatBucket,
  b: CategoryStatBucket,
  targetAmount: number
): number {
  if (b.count !== a.count) return b.count - a.count;
  if (b.latestDate !== a.latestDate) {
    return b.latestDate.localeCompare(a.latestDate);
  }
  if (b.latestCreatedAt !== a.latestCreatedAt) {
    return b.latestCreatedAt.localeCompare(a.latestCreatedAt);
  }
  const diffA = Math.abs(computeMedian(a.amounts) - targetAmount);
  const diffB = Math.abs(computeMedian(b.amounts) - targetAmount);
  return diffA - diffB;
}

function minAmountDistance(amounts: number[], targetAmount: number): number {
  if (amounts.length === 0) return Number.POSITIVE_INFINITY;
  let best = Number.POSITIVE_INFINITY;
  for (const a of amounts) {
    const d = Math.abs(a - targetAmount);
    if (d < best) best = d;
  }
  return best;
}

function resolveDefaultFallback(
  type: Extract<TransactionType, 'expense' | 'income'>,
  allowedSet: Set<string>
): string {
  if (type === 'income') {
    if (allowedSet.size === 0 || allowedSet.has('其他收入')) {
      return '其他收入';
    }
    return '其他';
  }
  return '其他';
}

function sanitizeAllowedCategory(
  candidate: string,
  type: Extract<TransactionType, 'expense' | 'income'>,
  allowedSet: Set<string>
): string {
  if (allowedSet.size === 0) return candidate;
  if (allowedSet.has(candidate)) return candidate;
  return resolveDefaultFallback(type, allowedSet) === '其他收入' &&
    allowedSet.has('其他收入') &&
    candidate === '其他收入'
    ? '其他收入'
    : '其他';
}

function upsertStatBucket(
  map: Map<string, CategoryStatBucket>,
  category: string,
  amount: number,
  date: string,
  createdAt: string,
  rawNote: string
): void {
  const existing = map.get(category);
  if (!existing) {
    map.set(category, {
      category,
      count: 1,
      latestDate: date,
      latestCreatedAt: createdAt,
      amounts: Number.isFinite(amount) ? [amount] : [],
      sampleNote: rawNote,
    });
    return;
  }
  existing.count += 1;
  if (Number.isFinite(amount)) {
    existing.amounts.push(amount);
  }
  if (
    date > existing.latestDate ||
    (date === existing.latestDate && createdAt > existing.latestCreatedAt)
  ) {
    existing.latestDate = date;
    existing.latestCreatedAt = createdAt;
    existing.sampleNote = rawNote;
  }
}

/**
 * 從歷史交易建立單一類型（expense 或 income）的分類記憶索引。
 * 只納入同類型、備註不為空、分類存在於 allowedCategories 且非系統保留分類的最近 5000 筆紀錄。
 */
export function buildCategoryMemory(
  history: Array<
    Pick<Transaction, 'type' | 'note' | 'category' | 'amount' | 'date' | 'createdAt'>
  >,
  options: {
    type: Extract<TransactionType, 'expense' | 'income'>;
    allowedCategories: string[];
  }
): CategoryMemoryIndex {
  const allowedSet = new Set(
    options.allowedCategories.map((c) => c.trim()).filter(Boolean)
  );

  const eligible = history
    .filter((tx) => {
      if (tx.type !== options.type) return false;
      const rawNote = (tx.note ?? '').trim();
      if (!rawNote) return false;
      if (!tx.category || RESERVED_SET.has(tx.category)) return false;
      if (allowedSet.size > 0 && !allowedSet.has(tx.category)) return false;
      return normalizeNote(rawNote).length > 0;
    })
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
    })
    .slice(0, MAX_CATEGORY_MEMORY_RECORDS);

  const exactMap = new Map<string, ExactNoteEntry>();
  const merchantMap = new Map<string, MerchantEntry>();

  for (const tx of eligible) {
    const rawNote = (tx.note ?? '').trim();
    const norm = normalizeNote(rawNote);
    if (!norm) continue;
    const date = tx.date ?? '';
    const createdAt = tx.createdAt ?? '';

    let exactEntry = exactMap.get(norm);
    if (!exactEntry) {
      exactEntry = {
        normalizedNote: norm,
        totalCount: 0,
        latestDate: date,
        sampleNote: rawNote,
        byCategory: new Map<string, CategoryStatBucket>(),
        topCategory: tx.category,
        topCategoryCount: 0,
        bigrams: toCharBigrams(norm),
      };
      exactMap.set(norm, exactEntry);
    }
    exactEntry.totalCount += 1;
    if (date > exactEntry.latestDate) {
      exactEntry.latestDate = date;
      exactEntry.sampleNote = rawNote;
    }
    upsertStatBucket(
      exactEntry.byCategory,
      tx.category,
      tx.amount,
      date,
      createdAt,
      rawNote
    );

    const mKey = merchantKey(rawNote);
    if (mKey) {
      let mEntry = merchantMap.get(mKey);
      if (!mEntry) {
        mEntry = {
          merchantKey: mKey,
          totalCount: 0,
          sampleNote: rawNote,
          byCategory: new Map<string, CategoryStatBucket>(),
        };
        merchantMap.set(mKey, mEntry);
      }
      mEntry.totalCount += 1;
      upsertStatBucket(
        mEntry.byCategory,
        tx.category,
        tx.amount,
        date,
        createdAt,
        rawNote
      );
    }
  }

  const bigramEntries: ExactNoteEntry[] = [];
  for (const entry of exactMap.values()) {
    const buckets = Array.from(entry.byCategory.values()).sort((a, b) =>
      compareBucketsByPriority(a, b, 0)
    );
    if (buckets.length > 0) {
      entry.topCategory = buckets[0].category;
      entry.topCategoryCount = buckets[0].count;
    }
    if (entry.bigrams.size > 0) {
      bigramEntries.push(entry);
    }
  }

  return {
    type: options.type,
    allowedSet,
    exactMap,
    merchantMap,
    bigramEntries,
    temporaryOverrides: [],
  };
}

/**
 * 將當批手動修正的商家分類加入暫時記憶（不突變原索引）。
 */
export function withTemporaryMerchantOverride(
  memory: CategoryMemoryIndex,
  override: TemporaryMerchantOverride
): CategoryMemoryIndex {
  if (!override.merchantKey || !override.category) return memory;
  const filtered = memory.temporaryOverrides.filter(
    (item) => !isSameMerchantKey(item.merchantKey, override.merchantKey)
  );
  return {
    ...memory,
    temporaryOverrides: [override, ...filtered],
  };
}

/**
 * 依序嘗試：
 * a. 暫時手動商家記憶 / 完整正規化備註完全相同 (history-exact)
 * b. 商家鍵相同 (history-merchant：>=60% 採用，否則金額最接近且標低信心)
 * c. Bigram Dice 相似度 >= 0.6 前 5 名加權投票 (history-similar)
 * d. 內建關鍵字 (keyword)
 * e. 預設未分類 (fallback：「其他」或「其他收入」)
 */
export function suggestCategory(
  note: string,
  amount: number,
  memory: CategoryMemoryIndex,
  keywordFallback?: (note: string) => string
): CategorySuggestion {
  const rawNote = String(note ?? '').trim();
  const norm = normalizeNote(rawNote);
  const mKey = merchantKey(rawNote);
  const fallbackName = resolveDefaultFallback(memory.type, memory.allowedSet);

  const finalize = (
    candidate: string,
    source: CategorySuggestionSource,
    confidence: CategoryConfidence,
    evidence: CategoryEvidence
  ): CategorySuggestion => {
    const safeCategory = sanitizeAllowedCategory(
      candidate,
      memory.type,
      memory.allowedSet
    );
    return {
      category: safeCategory,
      source,
      confidence,
      evidence,
    };
  };

  // 若當批使用者已手動指定過同商家，優先採用暫時記憶
  if (mKey && memory.temporaryOverrides.length > 0) {
    const tempMatch = memory.temporaryOverrides.find((ov) =>
      isSameMerchantKey(ov.merchantKey, mKey)
    );
    if (tempMatch && (memory.allowedSet.size === 0 || memory.allowedSet.has(tempMatch.category))) {
      return finalize(tempMatch.category, 'history-merchant', 'high', {
        merchantKey: mKey,
        sampleNote: tempMatch.sampleNote,
        matchCount: tempMatch.count,
      });
    }
  }

  // a. 完整正規化備註完全相同
  if (norm) {
    const exact = memory.exactMap.get(norm);
    if (exact && exact.byCategory.size > 0) {
      const ranked = Array.from(exact.byCategory.values()).sort((a, b) =>
        compareBucketsByPriority(a, b, amount)
      );
      const winner = ranked[0];
      return finalize(winner.category, 'history-exact', 'high', {
        sampleNote: winner.sampleNote,
        matchCount: winner.count,
      });
    }
  }

  // b. 商家鍵相同（含長度 >= 3 前綴相符）
  if (mKey) {
    const mergedByCategory = new Map<string, CategoryStatBucket>();
    let totalMerchantCount = 0;

    for (const [key, entry] of memory.merchantMap.entries()) {
      if (!isSameMerchantKey(key, mKey)) continue;
      totalMerchantCount += entry.totalCount;
      for (const bucket of entry.byCategory.values()) {
        const existing = mergedByCategory.get(bucket.category);
        if (!existing) {
          mergedByCategory.set(bucket.category, {
            category: bucket.category,
            count: bucket.count,
            latestDate: bucket.latestDate,
            latestCreatedAt: bucket.latestCreatedAt,
            amounts: bucket.amounts.slice(),
            sampleNote: bucket.sampleNote,
          });
        } else {
          existing.count += bucket.count;
          existing.amounts.push(...bucket.amounts);
          if (
            bucket.latestDate > existing.latestDate ||
            (bucket.latestDate === existing.latestDate &&
              bucket.latestCreatedAt > existing.latestCreatedAt)
          ) {
            existing.latestDate = bucket.latestDate;
            existing.latestCreatedAt = bucket.latestCreatedAt;
            existing.sampleNote = bucket.sampleNote;
          }
        }
      }
    }

    if (totalMerchantCount > 0 && mergedByCategory.size > 0) {
      const buckets = Array.from(mergedByCategory.values()).sort((a, b) =>
        compareBucketsByPriority(a, b, amount)
      );
      const dominant = buckets[0];
      const ratio = dominant.count / totalMerchantCount;

      if (ratio >= MERCHANT_DOMINANCE_THRESHOLD) {
        return finalize(dominant.category, 'history-merchant', 'high', {
          merchantKey: mKey,
          sampleNote: dominant.sampleNote,
          matchCount: dominant.count,
          ratio,
        });
      }

      // 無任何分類達 60%：改取歷史金額最接近者並標記低信心
      const closest = buckets.slice().sort((a, b) => {
        const distA = minAmountDistance(a.amounts, amount);
        const distB = minAmountDistance(b.amounts, amount);
        if (distA !== distB) return distA - distB;
        return compareBucketsByPriority(a, b, amount);
      })[0];

      return finalize(closest.category, 'history-merchant', 'low', {
        merchantKey: mKey,
        sampleNote: closest.sampleNote,
        matchCount: closest.count,
        ratio: closest.count / totalMerchantCount,
      });
    }
  }

  // c. 字元 bigram Dice 相似度 >= 0.6，取前 5 名加權投票
  if (norm) {
    const queryBigrams = toCharBigrams(norm);
    if (queryBigrams.size > 0 && memory.bigramEntries.length > 0) {
      const candidates: Array<{ entry: ExactNoteEntry; sim: number }> = [];
      for (const entry of memory.bigramEntries) {
        const maxPossible =
          (2 * Math.min(queryBigrams.size, entry.bigrams.size)) /
          (queryBigrams.size + entry.bigrams.size);
        if (maxPossible < SIMILARITY_THRESHOLD) continue;

        const sim = diceCoefficient(queryBigrams, entry.bigrams);
        if (sim >= SIMILARITY_THRESHOLD) {
          candidates.push({ entry, sim });
        }
      }

      if (candidates.length > 0) {
        candidates.sort((a, b) => {
          if (b.sim !== a.sim) return b.sim - a.sim;
          if (b.entry.totalCount !== a.entry.totalCount) {
            return b.entry.totalCount - a.entry.totalCount;
          }
          return b.entry.latestDate.localeCompare(a.entry.latestDate);
        });

        const topCandidates = candidates.slice(0, SIMILAR_TOP_K);
        const scoreMap = new Map<
          string,
          {
            weight: number;
            maxSim: number;
            sampleNote: string;
            matchCount: number;
            latestDate: string;
          }
        >();

        for (const item of topCandidates) {
          const cat = item.entry.topCategory;
          const prev = scoreMap.get(cat);
          if (!prev) {
            scoreMap.set(cat, {
              weight: item.sim,
              maxSim: item.sim,
              sampleNote: item.entry.sampleNote,
              matchCount: item.entry.topCategoryCount,
              latestDate: item.entry.latestDate,
            });
          } else {
            prev.weight += item.sim;
            prev.matchCount += item.entry.topCategoryCount;
            if (item.sim > prev.maxSim) {
              prev.maxSim = item.sim;
              prev.sampleNote = item.entry.sampleNote;
            }
            if (item.entry.latestDate > prev.latestDate) {
              prev.latestDate = item.entry.latestDate;
            }
          }
        }

        const sortedVotes = Array.from(scoreMap.entries()).sort((a, b) => {
          if (b[1].weight !== a[1].weight) return b[1].weight - a[1].weight;
          if (b[1].maxSim !== a[1].maxSim) return b[1].maxSim - a[1].maxSim;
          return b[1].latestDate.localeCompare(a[1].latestDate);
        });

        if (sortedVotes.length > 0) {
          const [winnerCategory, info] = sortedVotes[0];
          return finalize(winnerCategory, 'history-similar', 'medium', {
            sampleNote: info.sampleNote,
            matchCount: info.matchCount,
            similarity: info.maxSim,
          });
        }
      }
    }
  }

  // d. 退回內建關鍵字
  if (keywordFallback) {
    const kwCategory = String(keywordFallback(rawNote) ?? '').trim();
    if (
      kwCategory &&
      kwCategory !== '其他' &&
      kwCategory !== '其他收入' &&
      (memory.allowedSet.size === 0 || memory.allowedSet.has(kwCategory))
    ) {
      return finalize(kwCategory, 'keyword', 'medium', {});
    }
  }

  // e. 仍然沒有：預設「其他」或「其他收入」
  return finalize(fallbackName, 'fallback', 'low', {});
}
