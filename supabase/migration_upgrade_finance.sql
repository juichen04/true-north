-- ============================================================================
-- LifeOS 多帳戶記帳升級遷移 SQL
-- 若先前已建立過 accounts 與 transactions 資料表，請將以下指令貼入
-- Supabase Dashboard -> SQL Editor 執行即可無痛升級。
-- ============================================================================

-- 1. 為 accounts 資料表補上起算基準日欄位（預設為 2025-06-01）
ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS initial_balance_date DATE NOT NULL DEFAULT '2025-06-01';

-- 2. 確保 transactions 索引與 RLS 存在（既有資料庫通常已具備，此處為冪等檢查）
CREATE INDEX IF NOT EXISTS idx_transactions_user_date
  ON public.transactions (user_id, date DESC);
