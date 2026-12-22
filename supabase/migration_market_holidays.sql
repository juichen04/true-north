-- ============================================================================
-- True North — 休市日曆與股票手動交割日 可重複執行遷移腳本 (Idempotent Migration)
-- 請將整段 SQL 貼入 Supabase Dashboard -> SQL Editor 並點擊 Run 執行
-- 完全保留既有資料，可安全重複執行
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. 建立 market_holidays 資料表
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

-- 補齊欄位（若先前已存在不完整資料表）
ALTER TABLE public.market_holidays ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid();
ALTER TABLE public.market_holidays ADD COLUMN IF NOT EXISTS market TEXT;
ALTER TABLE public.market_holidays ADD COLUMN IF NOT EXISTS holiday_date DATE;
ALTER TABLE public.market_holidays ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.market_holidays ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE public.market_holidays ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.market_holidays'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%market%'
        OR pg_get_constraintdef(oid) ILIKE '%source%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.market_holidays DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  ALTER TABLE public.market_holidays
    ADD CONSTRAINT market_holidays_market_check CHECK (market IN ('TW', 'US', 'JP'));
  ALTER TABLE public.market_holidays
    ADD CONSTRAINT market_holidays_source_check CHECK (source IN ('auto', 'manual'));
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_market_holidays_unique_user_market_date
  ON public.market_holidays (user_id, market, holiday_date);
CREATE INDEX IF NOT EXISTS idx_market_holidays_user_market_date
  ON public.market_holidays (user_id, market, holiday_date);

-- GRANT 權限與 RLS（僅允許本人 select / insert / update / delete）
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.market_holidays TO authenticated;
GRANT ALL ON TABLE public.market_holidays TO service_role;

ALTER TABLE public.market_holidays ENABLE ROW LEVEL SECURITY;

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

-- 2. stocks 新增 settle_date_override 與 settle_date_source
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
    EXECUTE format('ALTER TABLE public.stocks DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  ALTER TABLE public.stocks
    ADD CONSTRAINT stocks_settle_date_source_check CHECK (settle_date_source IN ('auto', 'manual'));
END $$;

-- 3. 更新當沖配對 RPC，支援寫入 settle_date_override 與 settle_date_source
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
  v_pair_id UUID := gen_random_uuid();
  v_buy_id UUID := COALESCE(NULLIF(p_buy->>'id', '')::uuid, gen_random_uuid());
  v_sell_id UUID := COALESCE(NULLIF(p_sell->>'id', '')::uuid, gen_random_uuid());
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
