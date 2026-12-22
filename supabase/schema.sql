-- ============================================================================
-- True North 時間箱與生活管理系統 — Supabase PostgreSQL 完整建表、無痛升級與 RLS / GRANT SQL
-- 適用對象：全新建表 或 舊版資料庫升級（完全保留既有資料，不會清空或破壞任何紀錄）
-- 請將整段 SQL 貼入 Supabase Dashboard -> SQL Editor 並點擊 Run 執行
-- ============================================================================

-- 啟用 UUID 產生器
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. 建立資料表 (CREATE TABLE IF NOT EXISTS)
-- ============================================================================

-- 1.1 資金帳戶 (accounts)
CREATE TABLE IF NOT EXISTS public.accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('現金', '銀行活存', '信用卡', '投資證券', '電子票證')),
  balance NUMERIC NOT NULL DEFAULT 0,
  credit_limit NUMERIC(14, 2),
  currency TEXT NOT NULL DEFAULT 'TWD',
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.2 股票買賣交易紀錄 (stocks) — 置於 transactions 之前以供 stock_trade_id 外鍵參照
CREATE TABLE IF NOT EXISTS public.stocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell', 'dividend')),
  date DATE NOT NULL,
  shares NUMERIC NOT NULL CHECK (shares > 0),
  price NUMERIC NOT NULL CHECK (price > 0),
  fee NUMERIC NOT NULL DEFAULT 0 CHECK (fee >= 0),
  tax NUMERIC NOT NULL DEFAULT 0 CHECK (tax >= 0),
  settle_days INTEGER NOT NULL DEFAULT 2 CHECK (settle_days IN (1, 2)),
  market TEXT NOT NULL DEFAULT 'TW' CHECK (market IN ('TW', 'US', 'JP', 'OTHER')),
  currency TEXT NOT NULL DEFAULT 'TWD',
  fx_rate NUMERIC NOT NULL DEFAULT 1 CHECK (fx_rate > 0),
  trade_time TIME,
  session TEXT NOT NULL DEFAULT 'regular' CHECK (session IN ('regular', 'night')),
  pair_id UUID,
  settle_date_override DATE NULL,
  settle_date_source TEXT NOT NULL DEFAULT 'auto' CHECK (settle_date_source IN ('auto', 'manual')),
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.3 記帳與轉帳紀錄 (transactions) — 支援支出/收入/轉帳、「餘額校正」、股票連動外鍵及帳戶名稱快照
CREATE TABLE IF NOT EXISTS public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer')),
  amount NUMERIC NOT NULL CHECK (amount > 0),
  to_amount NUMERIC CHECK (to_amount IS NULL OR to_amount > 0),
  fx_rate NUMERIC DEFAULT 1 CHECK (fx_rate IS NULL OR fx_rate > 0),
  fee NUMERIC NOT NULL DEFAULT 0 CHECK (fee >= 0),
  account_id UUID REFERENCES public.accounts(id) ON DELETE SET NULL,
  account_name TEXT,
  to_account_id UUID REFERENCES public.accounts(id) ON DELETE SET NULL,
  to_account_name TEXT,
  stock_trade_id UUID REFERENCES public.stocks(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  date DATE NOT NULL,
  note TEXT DEFAULT '',
  counts_as_cashflow BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.4 30 分鐘時間軸行程 (schedules)
CREATE TABLE IF NOT EXISTS public.schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  category TEXT NOT NULL DEFAULT '深度工作',
  start_slot INTEGER NOT NULL CHECK (start_slot >= 0 AND start_slot < 48),
  end_slot INTEGER NOT NULL CHECK (end_slot > start_slot AND end_slot <= 48),
  start_time TEXT NOT NULL DEFAULT '09:00',
  end_time TEXT NOT NULL DEFAULT '10:00',
  status TEXT NOT NULL CHECK (status IN ('plan', 'log')),
  source_inbox_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.5 待辦事項池 (inbox_tasks)
CREATE TABLE IF NOT EXISTS public.inbox_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '深度工作',
  estimated_slots INTEGER NOT NULL DEFAULT 2 CHECK (estimated_slots >= 1),
  priority TEXT NOT NULL DEFAULT '中' CHECK (priority IN ('高', '中', '低')),
  scheduled_date DATE,
  completed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.6 股票自訂現價 (stock_prices)
CREATE TABLE IF NOT EXISTS public.stock_prices (
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  current_price NUMERIC NOT NULL CHECK (current_price >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, symbol)
);

-- 1.7 每日省思 (reflections)
CREATE TABLE IF NOT EXISTS public.reflections (
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  mood TEXT NOT NULL DEFAULT '平穩' CHECK (mood IN ('極佳', '平穩', '疲憊', '焦慮')),
  focus_score INTEGER NOT NULL DEFAULT 4 CHECK (focus_score BETWEEN 1 AND 5),
  highlights TEXT NOT NULL DEFAULT '',
  time_review TEXT NOT NULL DEFAULT '',
  tomorrow_mit TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, date)
);

-- 1.8 Apple 日曆私有訂閱金鑰 (calendar_feeds)
CREATE TABLE IF NOT EXISTS public.calendar_feeds (
  user_id UUID PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.9 自訂分類與時間箱標籤 (categories)
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'income', 'timeblock')),
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, name)
);

-- 1.10 股票長期持股設定 (stock_settings)
CREATE TABLE IF NOT EXISTS public.stock_settings (
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  is_long_term BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, symbol)
);

-- 1.11 當沖反思 (daytrade_reflections)
CREATE TABLE IF NOT EXISTS public.daytrade_reflections (
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  mood TEXT NOT NULL DEFAULT '平穩' CHECK (mood IN ('極佳', '平穩', '疲憊', '焦慮')),
  discipline_score INTEGER NOT NULL DEFAULT 3 CHECK (discipline_score BETWEEN 1 AND 5),
  why TEXT NOT NULL DEFAULT '',
  symbol_notes JSONB NOT NULL DEFAULT '{}'::jsonb,
  review TEXT NOT NULL DEFAULT '',
  improvement TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, date)
);

-- 1.12 市場休市日曆 (market_holidays)
CREATE TABLE IF NOT EXISTS public.market_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  market TEXT NOT NULL CHECK (market IN ('TW', 'US', 'JP')),
  holiday_date DATE NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('auto', 'manual')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, market, holiday_date)
);

-- ============================================================================
-- 2. 安全補齊舊版資料庫缺少的欄位 (保留所有既有資料)
-- ============================================================================

-- accounts 補齊欄位與舊欄位相容處理
ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS type TEXT DEFAULT '銀行活存';
ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS balance NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(14, 2);
ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'TWD';
ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS note TEXT DEFAULT '';
ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- 若舊表曾有 current_balance 或 initial_balance：
--   1) 首次新增 balance 欄位時自動將既有 current_balance 同步過來，確保餘額不歸零
--   2) 確保舊的 initial_balance / initial_balance_date 若存在也有預設值，避免新版前端寫入時觸發 NOT NULL 錯誤
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'accounts' AND column_name = 'current_balance'
  ) THEN
    ALTER TABLE public.accounts ALTER COLUMN current_balance SET DEFAULT 0;
    UPDATE public.accounts
    SET balance = COALESCE(current_balance, 0)
    WHERE balance = 0 AND current_balance IS NOT NULL AND current_balance <> 0;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'accounts' AND column_name = 'initial_balance'
  ) THEN
    ALTER TABLE public.accounts ALTER COLUMN initial_balance SET DEFAULT 0;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'accounts' AND column_name = 'initial_balance_date'
  ) THEN
    ALTER TABLE public.accounts ALTER COLUMN initial_balance_date SET DEFAULT '2025-06-01';
  END IF;
END $$;

ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'TWD';
UPDATE public.accounts
SET currency = 'TWD'
WHERE currency IS NULL OR btrim(currency) = '';

-- 將既有「電子支付」帳戶類型升級為「電子票證」並更新 CHECK 約束
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.accounts'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.accounts DROP CONSTRAINT %I', r.conname);
  END LOOP;

  UPDATE public.accounts
  SET type = '電子票證'
  WHERE type = '電子支付';

  ALTER TABLE public.accounts
    ADD CONSTRAINT accounts_type_check
    CHECK (type IN ('現金', '銀行活存', '信用卡', '投資證券', '電子票證'));
END $$;

-- transactions 補齊欄位與帳戶刪除保留快照遷移
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS type TEXT;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS amount NUMERIC;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS to_amount NUMERIC;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS fx_rate NUMERIC DEFAULT 1;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS fee NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS account_id UUID;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS account_name TEXT;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS to_account_id UUID;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS to_account_name TEXT;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS stock_trade_id UUID REFERENCES public.stocks(id) ON DELETE CASCADE;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS date DATE;
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS note TEXT DEFAULT '';
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- 帳戶互轉計入收支統計欄位 (可重複執行；首次遷移時回填既有資料，不影響帳戶餘額 trigger)
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS counts_as_cashflow BOOLEAN;

UPDATE public.transactions t
SET counts_as_cashflow = false
FROM public.accounts a
WHERE t.counts_as_cashflow IS NULL
  AND t.type = 'transfer'
  AND t.to_account_id = a.id
  AND a.type = '信用卡';

UPDATE public.transactions
SET counts_as_cashflow = true
WHERE counts_as_cashflow IS NULL;

ALTER TABLE public.transactions ALTER COLUMN counts_as_cashflow SET DEFAULT true;
ALTER TABLE public.transactions ALTER COLUMN counts_as_cashflow SET NOT NULL;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.transactions'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%to_amount%'
        OR pg_get_constraintdef(oid) ILIKE '%fx_rate%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.transactions DROP CONSTRAINT %I', r.conname);
  END LOOP;

  ALTER TABLE public.transactions
    ADD CONSTRAINT transactions_to_amount_check CHECK (to_amount IS NULL OR to_amount > 0);
  ALTER TABLE public.transactions
    ADD CONSTRAINT transactions_fx_rate_check CHECK (fx_rate IS NULL OR fx_rate > 0);
END $$;

ALTER TABLE public.transactions ALTER COLUMN account_id DROP NOT NULL;

DO $$
DECLARE
  r RECORD;
  has_set_null BOOLEAN := FALSE;
BEGIN
  FOR r IN
    SELECT c.conname, c.confdeltype
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.transactions'::regclass
      AND c.contype = 'f'
      AND a.attname = 'account_id'
  LOOP
    IF r.confdeltype = 'n' AND NOT has_set_null THEN
      has_set_null := TRUE;
    ELSE
      EXECUTE format('ALTER TABLE public.transactions DROP CONSTRAINT %I', r.conname);
    END IF;
  END LOOP;

  IF NOT has_set_null THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_account_id_fkey
      FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE SET NULL;
  END IF;
END $$;

UPDATE public.transactions AS t
SET
  account_name = CASE
    WHEN (t.account_name IS NULL OR t.account_name = '') AND t.account_id IS NOT NULL
    THEN (SELECT a.name FROM public.accounts a WHERE a.id = t.account_id)
    ELSE t.account_name
  END,
  to_account_name = CASE
    WHEN (t.to_account_name IS NULL OR t.to_account_name = '') AND t.to_account_id IS NOT NULL
    THEN (SELECT a.name FROM public.accounts a WHERE a.id = t.to_account_id)
    ELSE t.to_account_name
  END
WHERE ((t.account_name IS NULL OR t.account_name = '') AND t.account_id IS NOT NULL)
   OR ((t.to_account_name IS NULL OR t.to_account_name = '') AND t.to_account_id IS NOT NULL);

-- schedules 補齊欄位
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS date DATE;
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '深度工作';
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS start_slot INTEGER;
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS end_slot INTEGER;
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS start_time TEXT NOT NULL DEFAULT '09:00';
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS end_time TEXT NOT NULL DEFAULT '10:00';
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS status TEXT;
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS source_inbox_id UUID;
ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- inbox_tasks 補齊欄位
ALTER TABLE public.inbox_tasks ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.inbox_tasks ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.inbox_tasks ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '深度工作';
ALTER TABLE public.inbox_tasks ADD COLUMN IF NOT EXISTS estimated_slots INTEGER NOT NULL DEFAULT 2;
ALTER TABLE public.inbox_tasks ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT '中';
ALTER TABLE public.inbox_tasks ADD COLUMN IF NOT EXISTS scheduled_date DATE;
ALTER TABLE public.inbox_tasks ADD COLUMN IF NOT EXISTS completed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.inbox_tasks ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- stocks 補齊欄位
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS symbol TEXT;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS side TEXT;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS date DATE;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS shares NUMERIC;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS price NUMERIC;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS fee NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS tax NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS settle_days INTEGER NOT NULL DEFAULT 2;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS market TEXT NOT NULL DEFAULT 'TW';
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'TWD';
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS fx_rate NUMERIC NOT NULL DEFAULT 1;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS trade_time TIME;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS session TEXT NOT NULL DEFAULT 'regular';
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS pair_id UUID;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS note TEXT DEFAULT '';
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

UPDATE public.stocks
SET settle_days = 2
WHERE settle_days IS NULL OR settle_days NOT IN (1, 2);

UPDATE public.stocks
SET market = 'TW'
WHERE market IS NULL OR market NOT IN ('TW', 'US', 'JP', 'OTHER');

UPDATE public.stocks
SET currency = 'TWD'
WHERE currency IS NULL OR btrim(currency) = '';

UPDATE public.stocks
SET fx_rate = 1
WHERE fx_rate IS NULL OR fx_rate <= 0;

UPDATE public.stocks
SET session = 'regular'
WHERE session IS NULL OR session NOT IN ('regular', 'night');

ALTER TABLE public.stocks ALTER COLUMN settle_days SET DEFAULT 2;
ALTER TABLE public.stocks ALTER COLUMN settle_days SET NOT NULL;
ALTER TABLE public.stocks ALTER COLUMN market SET DEFAULT 'TW';
ALTER TABLE public.stocks ALTER COLUMN market SET NOT NULL;
ALTER TABLE public.stocks ALTER COLUMN currency SET DEFAULT 'TWD';
ALTER TABLE public.stocks ALTER COLUMN currency SET NOT NULL;
ALTER TABLE public.stocks ALTER COLUMN fx_rate SET DEFAULT 1;
ALTER TABLE public.stocks ALTER COLUMN fx_rate SET NOT NULL;
ALTER TABLE public.stocks ALTER COLUMN session SET DEFAULT 'regular';
ALTER TABLE public.stocks ALTER COLUMN session SET NOT NULL;

-- 升級 stocks.side CHECK 約束以支援現金股利 ('dividend')
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.stocks'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%side%'
  LOOP
    EXECUTE format('ALTER TABLE public.stocks DROP CONSTRAINT %I', r.conname);
  END LOOP;

  ALTER TABLE public.stocks
    ADD CONSTRAINT stocks_side_check CHECK (side IN ('buy', 'sell', 'dividend'));
END $$;

-- 升級 stocks.settle_days / market / fx_rate / session CHECK 約束
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.stocks'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%settle_days%'
        OR pg_get_constraintdef(oid) ILIKE '%market%'
        OR pg_get_constraintdef(oid) ILIKE '%fx_rate%'
        OR pg_get_constraintdef(oid) ILIKE '%session%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.stocks DROP CONSTRAINT %I', r.conname);
  END LOOP;

  ALTER TABLE public.stocks
    ADD CONSTRAINT stocks_settle_days_check CHECK (settle_days IN (1, 2));
  ALTER TABLE public.stocks
    ADD CONSTRAINT stocks_market_check CHECK (market IN ('TW', 'US', 'JP', 'OTHER'));
  ALTER TABLE public.stocks
    ADD CONSTRAINT stocks_fx_rate_check CHECK (fx_rate > 0);
  ALTER TABLE public.stocks
    ADD CONSTRAINT stocks_session_check CHECK (session IN ('regular', 'night'));
END $$;

-- stocks 補齊交割日手動覆寫欄位 (settle_date_override, settle_date_source)
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS settle_date_override DATE NULL;
ALTER TABLE public.stocks ADD COLUMN IF NOT EXISTS settle_date_source TEXT;

UPDATE public.stocks
SET settle_date_source = CASE
  WHEN settle_date_override IS NOT NULL THEN 'manual'
  ELSE 'auto'
END
WHERE settle_date_source IS NULL OR settle_date_source NOT IN ('auto', 'manual');

ALTER TABLE public.stocks ALTER COLUMN settle_date_source SET DEFAULT 'auto';
ALTER TABLE public.stocks ALTER COLUMN settle_date_source SET NOT NULL;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.stocks'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%settle_date_source%'
  LOOP
    EXECUTE format('ALTER TABLE public.stocks DROP CONSTRAINT %I', r.conname);
  END LOOP;

  ALTER TABLE public.stocks
    ADD CONSTRAINT stocks_settle_date_source_check CHECK (settle_date_source IN ('auto', 'manual'));
END $$;

-- stock_prices 補齊欄位
ALTER TABLE public.stock_prices ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.stock_prices ADD COLUMN IF NOT EXISTS symbol TEXT;
ALTER TABLE public.stock_prices ADD COLUMN IF NOT EXISTS current_price NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stock_prices ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- reflections 補齊欄位
ALTER TABLE public.reflections ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.reflections ADD COLUMN IF NOT EXISTS date DATE;
ALTER TABLE public.reflections ADD COLUMN IF NOT EXISTS mood TEXT NOT NULL DEFAULT '平穩';
ALTER TABLE public.reflections ADD COLUMN IF NOT EXISTS focus_score INTEGER NOT NULL DEFAULT 4;
ALTER TABLE public.reflections ADD COLUMN IF NOT EXISTS highlights TEXT NOT NULL DEFAULT '';
ALTER TABLE public.reflections ADD COLUMN IF NOT EXISTS time_review TEXT NOT NULL DEFAULT '';
ALTER TABLE public.reflections ADD COLUMN IF NOT EXISTS tomorrow_mit TEXT NOT NULL DEFAULT '';
ALTER TABLE public.reflections ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- calendar_feeds 補齊欄位
ALTER TABLE public.calendar_feeds ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.calendar_feeds ADD COLUMN IF NOT EXISTS token TEXT NOT NULL DEFAULT encode(gen_random_bytes(24), 'hex');
ALTER TABLE public.calendar_feeds ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- categories 補齊欄位與更新 kind CHECK 限制（允許 'timeblock'，可重複執行）
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS kind TEXT;
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
DECLARE
  v_conname TEXT;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'categories'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%kind%'
  LOOP
    EXECUTE format('ALTER TABLE public.categories DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;

  ALTER TABLE public.categories
    ADD CONSTRAINT categories_kind_check
    CHECK (kind IN ('expense', 'income', 'timeblock'));
END;
$$;

-- stock_settings 補齊欄位
ALTER TABLE public.stock_settings ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.stock_settings ADD COLUMN IF NOT EXISTS symbol TEXT;
ALTER TABLE public.stock_settings ADD COLUMN IF NOT EXISTS is_long_term BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.stock_settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- daytrade_reflections 補齊欄位
ALTER TABLE public.daytrade_reflections ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.daytrade_reflections ADD COLUMN IF NOT EXISTS date DATE;
ALTER TABLE public.daytrade_reflections ADD COLUMN IF NOT EXISTS mood TEXT NOT NULL DEFAULT '平穩';
ALTER TABLE public.daytrade_reflections ADD COLUMN IF NOT EXISTS discipline_score INTEGER NOT NULL DEFAULT 3;
ALTER TABLE public.daytrade_reflections ADD COLUMN IF NOT EXISTS why TEXT NOT NULL DEFAULT '';
ALTER TABLE public.daytrade_reflections ADD COLUMN IF NOT EXISTS symbol_notes JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.daytrade_reflections ADD COLUMN IF NOT EXISTS review TEXT NOT NULL DEFAULT '';
ALTER TABLE public.daytrade_reflections ADD COLUMN IF NOT EXISTS improvement TEXT NOT NULL DEFAULT '';
ALTER TABLE public.daytrade_reflections ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- ============================================================================
-- 3. 建立常用查詢索引
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_accounts_user ON public.accounts (user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON public.transactions (user_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_stock_trade ON public.transactions (stock_trade_id) WHERE stock_trade_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_schedules_user_date ON public.schedules (user_id, date, start_slot);
CREATE INDEX IF NOT EXISTS idx_inbox_tasks_user ON public.inbox_tasks (user_id, completed);
CREATE INDEX IF NOT EXISTS idx_stocks_user_date ON public.stocks (user_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_stocks_user_pair ON public.stocks (user_id, pair_id) WHERE pair_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reflections_user_date ON public.reflections (user_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_daytrade_reflections_user_date ON public.daytrade_reflections (user_id, date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_feeds_token ON public.calendar_feeds (token);
CREATE INDEX IF NOT EXISTS idx_categories_user_kind_sort ON public.categories (user_id, kind, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_market_holidays_user_market_date ON public.market_holidays (user_id, market, holiday_date);

-- ============================================================================
-- 4. GRANT 權限設定（避免登入後發生 403 permission denied for table）
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.accounts,
  public.transactions,
  public.schedules,
  public.inbox_tasks,
  public.stocks,
  public.stock_prices,
  public.stock_settings,
  public.reflections,
  public.daytrade_reflections,
  public.calendar_feeds,
  public.categories,
  public.market_holidays
TO authenticated;

GRANT ALL ON TABLE
  public.accounts,
  public.transactions,
  public.schedules,
  public.inbox_tasks,
  public.stocks,
  public.stock_prices,
  public.stock_settings,
  public.reflections,
  public.daytrade_reflections,
  public.calendar_feeds,
  public.categories,
  public.market_holidays
TO service_role;

-- ============================================================================
-- 5. 開啟 Row Level Security (RLS)：僅允許登入者本人讀寫自己的資料
-- ============================================================================
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbox_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reflections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daytrade_reflections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_holidays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "accounts_owner_all" ON public.accounts;
CREATE POLICY "accounts_owner_all" ON public.accounts
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "transactions_owner_all" ON public.transactions;
CREATE POLICY "transactions_owner_all" ON public.transactions
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "schedules_owner_all" ON public.schedules;
CREATE POLICY "schedules_owner_all" ON public.schedules
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "inbox_tasks_owner_all" ON public.inbox_tasks;
CREATE POLICY "inbox_tasks_owner_all" ON public.inbox_tasks
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "stocks_owner_all" ON public.stocks;
CREATE POLICY "stocks_owner_all" ON public.stocks
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "stock_prices_owner_all" ON public.stock_prices;
CREATE POLICY "stock_prices_owner_all" ON public.stock_prices
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "reflections_owner_all" ON public.reflections;
CREATE POLICY "reflections_owner_all" ON public.reflections
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "calendar_feeds_owner_all" ON public.calendar_feeds;
DROP POLICY IF EXISTS "calendar_feeds_select_own" ON public.calendar_feeds;
DROP POLICY IF EXISTS "calendar_feeds_insert_own" ON public.calendar_feeds;
DROP POLICY IF EXISTS "calendar_feeds_update_own" ON public.calendar_feeds;
DROP POLICY IF EXISTS "calendar_feeds_delete_own" ON public.calendar_feeds;

CREATE POLICY "calendar_feeds_select_own" ON public.calendar_feeds
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "calendar_feeds_insert_own" ON public.calendar_feeds
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "calendar_feeds_update_own" ON public.calendar_feeds
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "calendar_feeds_delete_own" ON public.calendar_feeds
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "categories_owner_all" ON public.categories;
CREATE POLICY "categories_owner_all" ON public.categories
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "stock_settings_select_own" ON public.stock_settings;
DROP POLICY IF EXISTS "stock_settings_insert_own" ON public.stock_settings;
DROP POLICY IF EXISTS "stock_settings_update_own" ON public.stock_settings;
DROP POLICY IF EXISTS "stock_settings_delete_own" ON public.stock_settings;

CREATE POLICY "stock_settings_select_own" ON public.stock_settings
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "stock_settings_insert_own" ON public.stock_settings
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "stock_settings_update_own" ON public.stock_settings
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "stock_settings_delete_own" ON public.stock_settings
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "daytrade_reflections_select_own" ON public.daytrade_reflections;
DROP POLICY IF EXISTS "daytrade_reflections_insert_own" ON public.daytrade_reflections;
DROP POLICY IF EXISTS "daytrade_reflections_update_own" ON public.daytrade_reflections;
DROP POLICY IF EXISTS "daytrade_reflections_delete_own" ON public.daytrade_reflections;

CREATE POLICY "daytrade_reflections_select_own" ON public.daytrade_reflections
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "daytrade_reflections_insert_own" ON public.daytrade_reflections
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "daytrade_reflections_update_own" ON public.daytrade_reflections
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "daytrade_reflections_delete_own" ON public.daytrade_reflections
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "market_holidays_select_own" ON public.market_holidays;
DROP POLICY IF EXISTS "market_holidays_insert_own" ON public.market_holidays;
DROP POLICY IF EXISTS "market_holidays_update_own" ON public.market_holidays;
DROP POLICY IF EXISTS "market_holidays_delete_own" ON public.market_holidays;

CREATE POLICY "market_holidays_select_own" ON public.market_holidays
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "market_holidays_insert_own" ON public.market_holidays
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "market_holidays_update_own" ON public.market_holidays
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "market_holidays_delete_own" ON public.market_holidays
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ============================================================================
-- 6. 新增交易自動寫入帳戶名稱快照 Trigger (BEFORE INSERT, SECURITY INVOKER)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.fill_transaction_account_names()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.account_name IS NULL OR NEW.account_name = '') AND NEW.account_id IS NOT NULL THEN
    SELECT a.name INTO NEW.account_name
    FROM public.accounts a
    WHERE a.id = NEW.account_id AND a.user_id = NEW.user_id;
  END IF;

  IF (NEW.to_account_name IS NULL OR NEW.to_account_name = '') AND NEW.to_account_id IS NOT NULL THEN
    SELECT a.name INTO NEW.to_account_name
    FROM public.accounts a
    WHERE a.id = NEW.to_account_id AND a.user_id = NEW.user_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_fill_account_names ON public.transactions;
CREATE TRIGGER trg_transactions_fill_account_names
  BEFORE INSERT ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_transaction_account_names();

-- ============================================================================
-- 7. 交易變動自動原子同步帳戶餘額 Trigger (SECURITY INVOKER)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.sync_account_balance_from_transaction()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- UPDATE 時若影響餘額的欄位皆未變更（例如僅修改分類或帳戶名稱快照），直接跳過更新
  IF TG_OP = 'UPDATE'
     AND OLD.type IS NOT DISTINCT FROM NEW.type
     AND OLD.amount IS NOT DISTINCT FROM NEW.amount
     AND OLD.to_amount IS NOT DISTINCT FROM NEW.to_amount
     AND OLD.fee IS NOT DISTINCT FROM NEW.fee
     AND OLD.account_id IS NOT DISTINCT FROM NEW.account_id
     AND OLD.to_account_id IS NOT DISTINCT FROM NEW.to_account_id
     AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id THEN
    RETURN NEW;
  END IF;

  -- DELETE 或 UPDATE：先反向撤銷舊交易中仍有帳戶（非 NULL）那一側對餘額的影響（嚴格限定同一 user_id）
  IF TG_OP = 'DELETE' OR TG_OP = 'UPDATE' THEN
    IF OLD.type = 'income' THEN
      IF OLD.account_id IS NOT NULL THEN
        UPDATE public.accounts
        SET balance = COALESCE(balance, 0) - COALESCE(OLD.amount, 0)
        WHERE id = OLD.account_id AND user_id = OLD.user_id;
      END IF;
    ELSIF OLD.type = 'expense' THEN
      IF OLD.account_id IS NOT NULL THEN
        UPDATE public.accounts
        SET balance = COALESCE(balance, 0) + COALESCE(OLD.amount, 0)
        WHERE id = OLD.account_id AND user_id = OLD.user_id;
      END IF;
    ELSIF OLD.type = 'transfer' THEN
      IF OLD.account_id IS NOT NULL THEN
        UPDATE public.accounts
        SET balance = COALESCE(balance, 0) + (COALESCE(OLD.amount, 0) + COALESCE(OLD.fee, 0))
        WHERE id = OLD.account_id AND user_id = OLD.user_id;
      END IF;

      IF OLD.to_account_id IS NOT NULL THEN
        UPDATE public.accounts
        SET balance = COALESCE(balance, 0) - COALESCE(OLD.to_amount, OLD.amount, 0)
        WHERE id = OLD.to_account_id AND user_id = OLD.user_id;
      END IF;
    END IF;
  END IF;

  -- INSERT 或 UPDATE：再套用新交易中仍有帳戶（非 NULL）那一側對餘額的影響（嚴格限定同一 user_id）
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    IF NEW.type = 'income' THEN
      IF NEW.account_id IS NOT NULL THEN
        UPDATE public.accounts
        SET balance = COALESCE(balance, 0) + COALESCE(NEW.amount, 0)
        WHERE id = NEW.account_id AND user_id = NEW.user_id;
      END IF;
    ELSIF NEW.type = 'expense' THEN
      IF NEW.account_id IS NOT NULL THEN
        UPDATE public.accounts
        SET balance = COALESCE(balance, 0) - COALESCE(NEW.amount, 0)
        WHERE id = NEW.account_id AND user_id = NEW.user_id;
      END IF;
    ELSIF NEW.type = 'transfer' THEN
      IF NEW.account_id IS NOT NULL THEN
        UPDATE public.accounts
        SET balance = COALESCE(balance, 0) - (COALESCE(NEW.amount, 0) + COALESCE(NEW.fee, 0))
        WHERE id = NEW.account_id AND user_id = NEW.user_id;
      END IF;

      IF NEW.to_account_id IS NOT NULL THEN
        UPDATE public.accounts
        SET balance = COALESCE(balance, 0) + COALESCE(NEW.to_amount, NEW.amount, 0)
        WHERE id = NEW.to_account_id AND user_id = NEW.user_id;
      END IF;
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_sync_account_balance ON public.transactions;
CREATE TRIGGER trg_transactions_sync_account_balance
  AFTER INSERT OR UPDATE OR DELETE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_account_balance_from_transaction();

-- ============================================================================
-- 8. 刪除帳戶雙模式原子 RPC (SECURITY INVOKER)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.delete_account_with_mode(
  p_account_id UUID,
  p_mode TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_account_name TEXT;
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT name INTO v_account_name
  FROM public.accounts
  WHERE id = p_account_id AND user_id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found or access denied';
  END IF;

  IF p_mode = 'purge' THEN
    DELETE FROM public.transactions
    WHERE user_id = v_uid
      AND (account_id = p_account_id OR to_account_id = p_account_id);

    DELETE FROM public.accounts
    WHERE id = p_account_id AND user_id = v_uid;
  ELSIF p_mode = 'keep' THEN
    UPDATE public.transactions
    SET account_name = v_account_name
    WHERE user_id = v_uid
      AND account_id = p_account_id;

    UPDATE public.transactions
    SET to_account_name = v_account_name
    WHERE user_id = v_uid
      AND to_account_id = p_account_id;

    DELETE FROM public.accounts
    WHERE id = p_account_id AND user_id = v_uid;
  ELSE
    RAISE EXCEPTION 'Invalid delete mode: %', COALESCE(p_mode, 'NULL');
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_account_with_mode(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_account_with_mode(UUID, TEXT) TO authenticated;

-- ============================================================================
-- 9. 當沖成對交易原子 RPC：新增 / 編輯 / 刪除 (SECURITY INVOKER)
--    任一筆股票或連動資金交易失敗時，PostgreSQL 會自動整筆交易回滾
-- ============================================================================
DROP FUNCTION IF EXISTS public.create_day_trade_pair(JSONB, JSONB, JSONB, JSONB);
CREATE OR REPLACE FUNCTION public.create_day_trade_pair(
  p_buy JSONB,
  p_sell JSONB,
  p_net_tx JSONB DEFAULT NULL,
  p_excess_tx JSONB DEFAULT NULL,
  p_excess_leg TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_pair_id UUID;
  v_buy_id UUID;
  v_sell_id UUID;
  v_buy_row public.stocks;
  v_sell_row public.stocks;
  v_net_tx_row public.transactions;
  v_excess_tx_row public.transactions;
  v_net_tx_acc_id UUID;
  v_excess_tx_acc_id UUID;
  v_net_tx_type TEXT;
  v_excess_tx_type TEXT;
  v_excess_target_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_buy IS NULL OR p_sell IS NULL THEN
    RAISE EXCEPTION 'Both buy and sell legs are required';
  END IF;

  v_pair_id := COALESCE(
    NULLIF(p_buy->>'pair_id', '')::uuid,
    NULLIF(p_sell->>'pair_id', '')::uuid,
    gen_random_uuid()
  );
  v_buy_id := COALESCE(NULLIF(p_buy->>'id', '')::uuid, gen_random_uuid());
  v_sell_id := COALESCE(NULLIF(p_sell->>'id', '')::uuid, gen_random_uuid());

  IF v_buy_id = v_sell_id THEN
    RAISE EXCEPTION 'Buy and sell leg IDs must be distinct';
  END IF;

  IF upper(btrim(COALESCE(p_buy->>'symbol', ''))) = '' THEN
    RAISE EXCEPTION 'Symbol is required';
  END IF;

  IF upper(btrim(COALESCE(p_buy->>'symbol', ''))) <> upper(btrim(COALESCE(p_sell->>'symbol', ''))) THEN
    RAISE EXCEPTION 'Day trade legs must share the same symbol';
  END IF;

  IF (p_buy->>'date')::date <> (p_sell->>'date')::date THEN
    RAISE EXCEPTION 'Day trade legs must share the same date';
  END IF;

  IF (p_buy->>'shares')::numeric <= 0 OR (p_sell->>'shares')::numeric <= 0 THEN
    RAISE EXCEPTION 'Shares must be greater than 0';
  END IF;

  INSERT INTO public.stocks (
    id, user_id, symbol, name, side, date, shares, price, fee, tax,
    settle_days, market, currency, fx_rate, trade_time, session, pair_id,
    settle_date_override, settle_date_source, note
  )
  VALUES (
    v_buy_id,
    v_uid,
    upper(btrim(p_buy->>'symbol')),
    COALESCE(NULLIF(btrim(p_buy->>'name'), ''), upper(btrim(p_buy->>'symbol'))),
    'buy',
    (p_buy->>'date')::date,
    (p_buy->>'shares')::numeric,
    (p_buy->>'price')::numeric,
    COALESCE((p_buy->>'fee')::numeric, 0),
    COALESCE((p_buy->>'tax')::numeric, 0),
    CASE WHEN COALESCE((p_buy->>'settle_days')::integer, 2) = 1 THEN 1 ELSE 2 END,
    COALESCE(NULLIF(upper(btrim(p_buy->>'market')), ''), 'TW'),
    COALESCE(NULLIF(upper(btrim(p_buy->>'currency')), ''), 'TWD'),
    COALESCE(NULLIF((p_buy->>'fx_rate')::numeric, 0), 1),
    NULLIF(btrim(COALESCE(p_buy->>'trade_time', '')), '')::time,
    CASE WHEN lower(COALESCE(p_buy->>'session', 'regular')) = 'night' THEN 'night' ELSE 'regular' END,
    v_pair_id,
    NULLIF(btrim(COALESCE(p_buy->>'settle_date_override', '')), '')::date,
    CASE WHEN lower(COALESCE(p_buy->>'settle_date_source', 'auto')) = 'manual' THEN 'manual' ELSE 'auto' END,
    COALESCE(p_buy->>'note', '')
  )
  RETURNING * INTO v_buy_row;

  INSERT INTO public.stocks (
    id, user_id, symbol, name, side, date, shares, price, fee, tax,
    settle_days, market, currency, fx_rate, trade_time, session, pair_id,
    settle_date_override, settle_date_source, note
  )
  VALUES (
    v_sell_id,
    v_uid,
    upper(btrim(p_sell->>'symbol')),
    COALESCE(NULLIF(btrim(p_sell->>'name'), ''), upper(btrim(p_sell->>'symbol'))),
    'sell',
    (p_sell->>'date')::date,
    (p_sell->>'shares')::numeric,
    (p_sell->>'price')::numeric,
    COALESCE((p_sell->>'fee')::numeric, 0),
    COALESCE((p_sell->>'tax')::numeric, 0),
    CASE WHEN COALESCE((p_sell->>'settle_days')::integer, 2) = 1 THEN 1 ELSE 2 END,
    COALESCE(NULLIF(upper(btrim(p_sell->>'market')), ''), 'TW'),
    COALESCE(NULLIF(upper(btrim(p_sell->>'currency')), ''), 'TWD'),
    COALESCE(NULLIF((p_sell->>'fx_rate')::numeric, 0), 1),
    NULLIF(btrim(COALESCE(p_sell->>'trade_time', '')), '')::time,
    CASE WHEN lower(COALESCE(p_sell->>'session', 'regular')) = 'night' THEN 'night' ELSE 'regular' END,
    v_pair_id,
    NULLIF(btrim(COALESCE(p_sell->>'settle_date_override', '')), '')::date,
    CASE WHEN lower(COALESCE(p_sell->>'settle_date_source', 'auto')) = 'manual' THEN 'manual' ELSE 'auto' END,
    COALESCE(p_sell->>'note', '')
  )
  RETURNING * INTO v_sell_row;

  -- 當沖淨損益交易（stock_trade_id 固定指向該組的買進筆）
  IF p_net_tx IS NOT NULL AND jsonb_typeof(p_net_tx) = 'object' THEN
    v_net_tx_acc_id := NULLIF(p_net_tx->>'account_id', '')::uuid;
    IF v_net_tx_acc_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.accounts WHERE id = v_net_tx_acc_id AND user_id = v_uid
    ) THEN
      RAISE EXCEPTION 'Linked day-trade net PnL account not found or access denied';
    END IF;
    v_net_tx_type := lower(COALESCE(p_net_tx->>'type', ''));
    IF v_net_tx_type NOT IN ('income', 'expense') THEN
      RAISE EXCEPTION 'Invalid net PnL transaction type';
    END IF;
    IF (p_net_tx->>'amount')::numeric <= 0 THEN
      RAISE EXCEPTION 'Net PnL transaction amount must be greater than 0';
    END IF;

    INSERT INTO public.transactions (
      id, user_id, type, amount, fee, account_id, account_name,
      stock_trade_id, category, date, note
    )
    VALUES (
      COALESCE(NULLIF(p_net_tx->>'id', '')::uuid, gen_random_uuid()),
      v_uid,
      v_net_tx_type,
      (p_net_tx->>'amount')::numeric,
      0,
      v_net_tx_acc_id,
      NULLIF(p_net_tx->>'account_name', ''),
      v_buy_id,
      '當沖損益',
      (p_net_tx->>'date')::date,
      COALESCE(p_net_tx->>'note', '')
    )
    RETURNING * INTO v_net_tx_row;
  END IF;

  -- 超出當沖配對量的剩餘股數一般買賣交易（選填）
  IF p_excess_tx IS NOT NULL AND jsonb_typeof(p_excess_tx) = 'object' THEN
    v_excess_tx_acc_id := NULLIF(p_excess_tx->>'account_id', '')::uuid;
    IF v_excess_tx_acc_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.accounts WHERE id = v_excess_tx_acc_id AND user_id = v_uid
    ) THEN
      RAISE EXCEPTION 'Linked excess stock trade account not found or access denied';
    END IF;
    v_excess_tx_type := lower(COALESCE(p_excess_tx->>'type', ''));
    IF v_excess_tx_type NOT IN ('income', 'expense') THEN
      RAISE EXCEPTION 'Invalid excess transaction type';
    END IF;
    IF (p_excess_tx->>'amount')::numeric <= 0 THEN
      RAISE EXCEPTION 'Excess transaction amount must be greater than 0';
    END IF;
    v_excess_target_id := CASE WHEN lower(COALESCE(p_excess_leg, 'buy')) = 'sell' THEN v_sell_id ELSE v_buy_id END;

    INSERT INTO public.transactions (
      id, user_id, type, amount, fee, account_id, account_name,
      stock_trade_id, category, date, note
    )
    VALUES (
      COALESCE(NULLIF(p_excess_tx->>'id', '')::uuid, gen_random_uuid()),
      v_uid,
      v_excess_tx_type,
      (p_excess_tx->>'amount')::numeric,
      0,
      v_excess_tx_acc_id,
      NULLIF(p_excess_tx->>'account_name', ''),
      v_excess_target_id,
      COALESCE(NULLIF(p_excess_tx->>'category', ''), '投資交易'),
      (p_excess_tx->>'date')::date,
      COALESCE(p_excess_tx->>'note', '')
    )
    RETURNING * INTO v_excess_tx_row;
  END IF;

  RETURN jsonb_build_object(
    'pair_id', v_pair_id,
    'buy', to_jsonb(v_buy_row),
    'sell', to_jsonb(v_sell_row),
    'net_tx', CASE WHEN v_net_tx_row.id IS NOT NULL THEN to_jsonb(v_net_tx_row) ELSE NULL END,
    'excess_tx', CASE WHEN v_excess_tx_row.id IS NOT NULL THEN to_jsonb(v_excess_tx_row) ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_day_trade_pair(JSONB, JSONB, JSONB, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_day_trade_pair(JSONB, JSONB, JSONB, JSONB, TEXT) TO authenticated;

DROP FUNCTION IF EXISTS public.update_day_trade_pair(UUID, JSONB, JSONB, JSONB, JSONB);
CREATE OR REPLACE FUNCTION public.update_day_trade_pair(
  p_pair_id UUID,
  p_buy JSONB,
  p_sell JSONB,
  p_net_tx JSONB DEFAULT NULL,
  p_excess_tx JSONB DEFAULT NULL,
  p_excess_leg TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_buy_id UUID;
  v_sell_id UUID;
  v_buy_row public.stocks;
  v_sell_row public.stocks;
  v_net_tx_row public.transactions;
  v_excess_tx_row public.transactions;
  v_net_tx_acc_id UUID;
  v_excess_tx_acc_id UUID;
  v_net_tx_type TEXT;
  v_excess_tx_type TEXT;
  v_excess_target_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_pair_id IS NULL THEN
    RAISE EXCEPTION 'pair_id is required';
  END IF;

  SELECT id INTO v_buy_id
  FROM public.stocks
  WHERE user_id = v_uid AND pair_id = p_pair_id AND side = 'buy'
  LIMIT 1;

  SELECT id INTO v_sell_id
  FROM public.stocks
  WHERE user_id = v_uid AND pair_id = p_pair_id AND side = 'sell'
  LIMIT 1;

  IF v_buy_id IS NULL OR v_sell_id IS NULL THEN
    RAISE EXCEPTION 'Day trade pair not found or incomplete';
  END IF;

  IF upper(btrim(COALESCE(p_buy->>'symbol', ''))) = '' THEN
    RAISE EXCEPTION 'Symbol is required';
  END IF;

  IF upper(btrim(COALESCE(p_buy->>'symbol', ''))) <> upper(btrim(COALESCE(p_sell->>'symbol', ''))) THEN
    RAISE EXCEPTION 'Day trade legs must share the same symbol';
  END IF;

  IF (p_buy->>'date')::date <> (p_sell->>'date')::date THEN
    RAISE EXCEPTION 'Day trade legs must share the same date';
  END IF;

  IF (p_buy->>'shares')::numeric <= 0 OR (p_sell->>'shares')::numeric <= 0 THEN
    RAISE EXCEPTION 'Shares must be greater than 0';
  END IF;

  UPDATE public.stocks
  SET
    symbol = upper(btrim(p_buy->>'symbol')),
    name = COALESCE(NULLIF(btrim(p_buy->>'name'), ''), upper(btrim(p_buy->>'symbol'))),
    date = (p_buy->>'date')::date,
    shares = (p_buy->>'shares')::numeric,
    price = (p_buy->>'price')::numeric,
    fee = COALESCE((p_buy->>'fee')::numeric, 0),
    tax = COALESCE((p_buy->>'tax')::numeric, 0),
    settle_days = CASE WHEN COALESCE((p_buy->>'settle_days')::integer, 2) = 1 THEN 1 ELSE 2 END,
    market = COALESCE(NULLIF(upper(btrim(p_buy->>'market')), ''), 'TW'),
    currency = COALESCE(NULLIF(upper(btrim(p_buy->>'currency')), ''), 'TWD'),
    fx_rate = COALESCE(NULLIF((p_buy->>'fx_rate')::numeric, 0), 1),
    trade_time = NULLIF(btrim(COALESCE(p_buy->>'trade_time', '')), '')::time,
    session = CASE WHEN lower(COALESCE(p_buy->>'session', 'regular')) = 'night' THEN 'night' ELSE 'regular' END,
    settle_date_override = NULLIF(btrim(COALESCE(p_buy->>'settle_date_override', '')), '')::date,
    settle_date_source = CASE WHEN lower(COALESCE(p_buy->>'settle_date_source', 'auto')) = 'manual' THEN 'manual' ELSE 'auto' END,
    note = COALESCE(p_buy->>'note', '')
  WHERE id = v_buy_id AND user_id = v_uid
  RETURNING * INTO v_buy_row;

  UPDATE public.stocks
  SET
    symbol = upper(btrim(p_sell->>'symbol')),
    name = COALESCE(NULLIF(btrim(p_sell->>'name'), ''), upper(btrim(p_sell->>'symbol'))),
    date = (p_sell->>'date')::date,
    shares = (p_sell->>'shares')::numeric,
    price = (p_sell->>'price')::numeric,
    fee = COALESCE((p_sell->>'fee')::numeric, 0),
    tax = COALESCE((p_sell->>'tax')::numeric, 0),
    settle_days = CASE WHEN COALESCE((p_sell->>'settle_days')::integer, 2) = 1 THEN 1 ELSE 2 END,
    market = COALESCE(NULLIF(upper(btrim(p_sell->>'market')), ''), 'TW'),
    currency = COALESCE(NULLIF(upper(btrim(p_sell->>'currency')), ''), 'TWD'),
    fx_rate = COALESCE(NULLIF((p_sell->>'fx_rate')::numeric, 0), 1),
    trade_time = NULLIF(btrim(COALESCE(p_sell->>'trade_time', '')), '')::time,
    session = CASE WHEN lower(COALESCE(p_sell->>'session', 'regular')) = 'night' THEN 'night' ELSE 'regular' END,
    settle_date_override = NULLIF(btrim(COALESCE(p_sell->>'settle_date_override', '')), '')::date,
    settle_date_source = CASE WHEN lower(COALESCE(p_sell->>'settle_date_source', 'auto')) = 'manual' THEN 'manual' ELSE 'auto' END,
    note = COALESCE(p_sell->>'note', '')
  WHERE id = v_sell_id AND user_id = v_uid
  RETURNING * INTO v_sell_row;

  -- 先清除該組所有既有連動資金交易（含舊版單邊買/賣或前次淨損益/剩餘交易），避免殘留孤兒紀錄
  DELETE FROM public.transactions
  WHERE user_id = v_uid AND stock_trade_id IN (v_buy_id, v_sell_id);

  IF p_net_tx IS NOT NULL AND jsonb_typeof(p_net_tx) = 'object' THEN
    v_net_tx_acc_id := NULLIF(p_net_tx->>'account_id', '')::uuid;
    IF v_net_tx_acc_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.accounts WHERE id = v_net_tx_acc_id AND user_id = v_uid
    ) THEN
      RAISE EXCEPTION 'Linked day-trade net PnL account not found or access denied';
    END IF;
    v_net_tx_type := lower(COALESCE(p_net_tx->>'type', ''));
    IF v_net_tx_type NOT IN ('income', 'expense') THEN
      RAISE EXCEPTION 'Invalid net PnL transaction type';
    END IF;
    IF (p_net_tx->>'amount')::numeric <= 0 THEN
      RAISE EXCEPTION 'Net PnL transaction amount must be greater than 0';
    END IF;

    INSERT INTO public.transactions (
      id, user_id, type, amount, fee, account_id, account_name,
      stock_trade_id, category, date, note
    )
    VALUES (
      COALESCE(NULLIF(p_net_tx->>'id', '')::uuid, gen_random_uuid()),
      v_uid,
      v_net_tx_type,
      (p_net_tx->>'amount')::numeric,
      0,
      v_net_tx_acc_id,
      NULLIF(p_net_tx->>'account_name', ''),
      v_buy_id,
      '當沖損益',
      (p_net_tx->>'date')::date,
      COALESCE(p_net_tx->>'note', '')
    )
    RETURNING * INTO v_net_tx_row;
  END IF;

  IF p_excess_tx IS NOT NULL AND jsonb_typeof(p_excess_tx) = 'object' THEN
    v_excess_tx_acc_id := NULLIF(p_excess_tx->>'account_id', '')::uuid;
    IF v_excess_tx_acc_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.accounts WHERE id = v_excess_tx_acc_id AND user_id = v_uid
    ) THEN
      RAISE EXCEPTION 'Linked excess stock trade account not found or access denied';
    END IF;
    v_excess_tx_type := lower(COALESCE(p_excess_tx->>'type', ''));
    IF v_excess_tx_type NOT IN ('income', 'expense') THEN
      RAISE EXCEPTION 'Invalid excess transaction type';
    END IF;
    IF (p_excess_tx->>'amount')::numeric <= 0 THEN
      RAISE EXCEPTION 'Excess transaction amount must be greater than 0';
    END IF;
    v_excess_target_id := CASE WHEN lower(COALESCE(p_excess_leg, 'buy')) = 'sell' THEN v_sell_id ELSE v_buy_id END;

    INSERT INTO public.transactions (
      id, user_id, type, amount, fee, account_id, account_name,
      stock_trade_id, category, date, note
    )
    VALUES (
      COALESCE(NULLIF(p_excess_tx->>'id', '')::uuid, gen_random_uuid()),
      v_uid,
      v_excess_tx_type,
      (p_excess_tx->>'amount')::numeric,
      0,
      v_excess_tx_acc_id,
      NULLIF(p_excess_tx->>'account_name', ''),
      v_excess_target_id,
      COALESCE(NULLIF(p_excess_tx->>'category', ''), '投資交易'),
      (p_excess_tx->>'date')::date,
      COALESCE(p_excess_tx->>'note', '')
    )
    RETURNING * INTO v_excess_tx_row;
  END IF;

  RETURN jsonb_build_object(
    'pair_id', p_pair_id,
    'buy', to_jsonb(v_buy_row),
    'sell', to_jsonb(v_sell_row),
    'net_tx', CASE WHEN v_net_tx_row.id IS NOT NULL THEN to_jsonb(v_net_tx_row) ELSE NULL END,
    'excess_tx', CASE WHEN v_excess_tx_row.id IS NOT NULL THEN to_jsonb(v_excess_tx_row) ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_day_trade_pair(UUID, JSONB, JSONB, JSONB, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_day_trade_pair(UUID, JSONB, JSONB, JSONB, JSONB, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_day_trade_pair(
  p_pair_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_trade_ids UUID[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_pair_id IS NULL THEN
    RAISE EXCEPTION 'pair_id is required';
  END IF;

  SELECT array_agg(id) INTO v_trade_ids
  FROM public.stocks
  WHERE user_id = v_uid AND pair_id = p_pair_id;

  IF v_trade_ids IS NULL OR array_length(v_trade_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Day trade pair not found or access denied';
  END IF;

  -- 先刪除連動資金交易，確保 trigger 原子還原帳戶餘額
  DELETE FROM public.transactions
  WHERE user_id = v_uid AND stock_trade_id = ANY(v_trade_ids);

  DELETE FROM public.stocks
  WHERE user_id = v_uid AND pair_id = p_pair_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_day_trade_pair(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_day_trade_pair(UUID) TO authenticated;
