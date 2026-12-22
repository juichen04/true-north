const DEFAULT_ERROR_MESSAGE = '發生未知錯誤，請稍後再試';

/**
 * Extracts a human-readable error message from Error instances, Supabase PostgrestError
 * objects ({ message, details, hint, code }), strings, or arbitrary thrown values.
 */
export function getErrorMessage(
  err: unknown,
  fallback: string = DEFAULT_ERROR_MESSAGE
): string {
  if (typeof err === 'string') {
    const trimmed = err.trim();
    return trimmed || fallback;
  }

  if (err instanceof Error) {
    const trimmed = err.message.trim();
    return trimmed || fallback;
  }

  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const candidateKeys = ['message', 'details', 'hint', 'code'] as const;
    for (const key of candidateKeys) {
      const value = rec[key];
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
      if (typeof value === 'number' && Number.isFinite(value)) {
        return String(value);
      }
    }

    try {
      const serialized = JSON.stringify(err);
      if (serialized && serialized !== '{}' && serialized !== '[]') {
        return serialized;
      }
    } catch {
      // Ignore circular serialization failures and fall through to generic text
    }
  }

  return fallback;
}
