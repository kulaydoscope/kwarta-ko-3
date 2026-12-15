-- ==============================================================================
-- KwartaKo: Supabase PostgreSQL Database Schema & Security Definition
-- Phase 1: Pure Static SQL (Optimized for Supabase SQL Editor Linter)
-- ==============================================================================

-- 1. Financial Accounts
CREATE TABLE IF NOT EXISTS public.financial_accounts (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cash', 'bank', 'ewallet', 'custom')),
  institution_key TEXT NOT NULL DEFAULT 'custom',
  balance_centavos BIGINT NOT NULL DEFAULT 0,
  icon_key TEXT,
  color TEXT,
  custom_image_data_url TEXT,
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, id)
);
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_fa_user_sort ON public.financial_accounts(user_id, sort_order, name);
CREATE INDEX IF NOT EXISTS idx_fa_user_updated ON public.financial_accounts(user_id, updated_at DESC);

-- 2. Liability Accounts
CREATE TABLE IF NOT EXISTS public.liability_accounts (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('paylater', 'loan')),
  institution_key TEXT NOT NULL DEFAULT 'custom',
  credit_limit_centavos BIGINT,
  original_principal_centavos BIGINT NOT NULL DEFAULT 0,
  outstanding_centavos BIGINT NOT NULL DEFAULT 0,
  repaid_centavos BIGINT NOT NULL DEFAULT 0,
  due_date TEXT,
  installment_summary TEXT,
  deposit_account_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, id)
);
ALTER TABLE public.liability_accounts ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_la_user_kind ON public.liability_accounts(user_id, kind);
CREATE INDEX IF NOT EXISTS idx_la_user_updated ON public.liability_accounts(user_id, updated_at DESC);

-- 3. Internal Fund Transfers
CREATE TABLE IF NOT EXISTS public.fund_transfers (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  from_account_id TEXT NOT NULL,
  to_account_id TEXT NOT NULL,
  amount_centavos BIGINT NOT NULL CHECK (amount_centavos > 0),
  date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, id)
);
ALTER TABLE public.fund_transfers ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_ft_user_date ON public.fund_transfers(user_id, date DESC);

-- 4. Balance Adjustments
CREATE TABLE IF NOT EXISTS public.balance_adjustments (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  previous_balance_centavos BIGINT NOT NULL,
  new_balance_centavos BIGINT NOT NULL,
  delta_centavos BIGINT NOT NULL,
  date TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, id)
);
ALTER TABLE public.balance_adjustments ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_ba_user_date ON public.balance_adjustments(user_id, date DESC);

-- 5. Loan & PayLater Repayments
CREATE TABLE IF NOT EXISTS public.repayments (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  liability_id TEXT NOT NULL,
  source_account_id TEXT NOT NULL,
  principal_centavos BIGINT NOT NULL CHECK (principal_centavos >= 0),
  interest_fee_centavos BIGINT NOT NULL DEFAULT 0 CHECK (interest_fee_centavos >= 0),
  total_centavos BIGINT NOT NULL CHECK (total_centavos > 0),
  date TEXT NOT NULL,
  reference_number TEXT,
  notes TEXT NOT NULL DEFAULT '',
  linked_interest_tx_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, id)
);
ALTER TABLE public.repayments ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_rp_user_date ON public.repayments(user_id, date DESC);

-- 6. Shopping Platforms
CREATE TABLE IF NOT EXISTS public.shopping_platforms (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  institution_key TEXT DEFAULT 'custom',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, id)
);
ALTER TABLE public.shopping_platforms ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_sp_user ON public.shopping_platforms(user_id, name);

-- 7. Financial Transactions
CREATE TABLE IF NOT EXISTS public.financial_transactions (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  tx_subtype TEXT NOT NULL DEFAULT 'standard' CHECK (tx_subtype IN ('standard', 'loan_proceeds', 'repayment_interest')),
  description TEXT NOT NULL,
  amount_centavos BIGINT NOT NULL CHECK (amount_centavos > 0),
  date TEXT NOT NULL,
  category TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  payment_method TEXT,
  account_id TEXT,
  liability_id TEXT,
  linked_delivery_id TEXT,
  linked_future_expense_id TEXT,
  linked_repayment_id TEXT,
  migration_batch_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, id)
);
ALTER TABLE public.financial_transactions ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_tx_user_date ON public.financial_transactions(user_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_tx_user_type ON public.financial_transactions(user_id, type);
CREATE INDEX IF NOT EXISTS idx_tx_user_account ON public.financial_transactions(user_id, account_id);

-- 8. Future Expenses
CREATE TABLE IF NOT EXISTS public.future_expenses (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  expected_amount_centavos BIGINT NOT NULL CHECK (expected_amount_centavos > 0),
  expected_payment_date TEXT NOT NULL,
  category TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  payment_method TEXT,
  account_id TEXT,
  liability_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('Pending', 'Paid', 'Cancelled')),
  actual_amount_centavos BIGINT,
  actual_payment_date TEXT,
  linked_expense_id TEXT,
  linked_delivery_id TEXT,
  migration_batch_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, id)
);
ALTER TABLE public.future_expenses ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_fe_user_date ON public.future_expenses(user_id, expected_payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_fe_user_status ON public.future_expenses(user_id, status);

-- 9. Deliveries
CREATE TABLE IF NOT EXISTS public.deliveries (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL,
  amount_centavos BIGINT NOT NULL CHECK (amount_centavos > 0),
  order_date TEXT NOT NULL,
  expected_delivery_date TEXT NOT NULL,
  actual_delivery_date TEXT,
  status TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'Shopee',
  category TEXT NOT NULL DEFAULT 'Shopping',
  payment_method TEXT,
  account_id TEXT,
  liability_id TEXT,
  order_payment_status TEXT NOT NULL DEFAULT 'Unpaid' CHECK (order_payment_status IN ('Paid', 'Unpaid')),
  tracking_number TEXT,
  notes TEXT NOT NULL DEFAULT '',
  link_to_expense BOOLEAN NOT NULL DEFAULT FALSE,
  expense_link_mode TEXT NOT NULL DEFAULT 'none' CHECK (expense_link_mode IN ('none', 'auto_on_deliver', 'manual_linked')),
  linked_expense_id TEXT,
  linked_future_expense_id TEXT,
  provider TEXT NOT NULL DEFAULT 'manual',
  migration_batch_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, id)
);
ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_dl_user_date ON public.deliveries(user_id, expected_delivery_date DESC);
CREATE INDEX IF NOT EXISTS idx_dl_user_status ON public.deliveries(user_id, status);

-- 10. Categories
CREATE TABLE IF NOT EXISTS public.categories (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  icon TEXT,
  color TEXT,
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  migration_batch_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, id)
);
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_cat_user ON public.categories(user_id, type, name);

-- 11. Tracker Preferences
CREATE TABLE IF NOT EXISTS public.tracker_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark', 'black')),
  monthly_budget_centavos BIGINT,
  defaults_seeded BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
ALTER TABLE public.tracker_preferences ENABLE ROW LEVEL SECURITY;

-- 12. Idempotency Keys
CREATE TABLE IF NOT EXISTS public.idempotency_keys (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  op_id TEXT NOT NULL,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  PRIMARY KEY (user_id, op_id)
);
ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;

-- 13. Migration Batches
CREATE TABLE IF NOT EXISTS public.migration_batches (
  batch_id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_label TEXT NOT NULL,
  total_items INTEGER NOT NULL,
  imported_items INTEGER NOT NULL DEFAULT 0,
  skipped_by_id INTEGER NOT NULL DEFAULT 0,
  ambiguous_skipped INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'failed')),
  source_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  completed_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, batch_id)
);
ALTER TABLE public.migration_batches ENABLE ROW LEVEL SECURITY;

-- 14. User Profiles (Full Name & Account Metadata)
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

-- ==============================================================================
-- Row Level Security (RLS) Explicit Policies (Static SQL)
-- ==============================================================================

-- 1. financial_accounts
DROP POLICY IF EXISTS "fa_policy" ON public.financial_accounts;
CREATE POLICY "fa_policy" ON public.financial_accounts FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 2. liability_accounts
DROP POLICY IF EXISTS "la_policy" ON public.liability_accounts;
CREATE POLICY "la_policy" ON public.liability_accounts FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 3. fund_transfers
DROP POLICY IF EXISTS "ft_policy" ON public.fund_transfers;
CREATE POLICY "ft_policy" ON public.fund_transfers FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4. balance_adjustments
DROP POLICY IF EXISTS "ba_policy" ON public.balance_adjustments;
CREATE POLICY "ba_policy" ON public.balance_adjustments FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 5. repayments
DROP POLICY IF EXISTS "rp_policy" ON public.repayments;
CREATE POLICY "rp_policy" ON public.repayments FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 6. shopping_platforms
DROP POLICY IF EXISTS "sp_policy" ON public.shopping_platforms;
CREATE POLICY "sp_policy" ON public.shopping_platforms FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 7. financial_transactions
DROP POLICY IF EXISTS "tx_policy" ON public.financial_transactions;
CREATE POLICY "tx_policy" ON public.financial_transactions FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 8. future_expenses
DROP POLICY IF EXISTS "fe_policy" ON public.future_expenses;
CREATE POLICY "fe_policy" ON public.future_expenses FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 9. deliveries
DROP POLICY IF EXISTS "dl_policy" ON public.deliveries;
CREATE POLICY "dl_policy" ON public.deliveries FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 10. categories
DROP POLICY IF EXISTS "cat_policy" ON public.categories;
CREATE POLICY "cat_policy" ON public.categories FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 11. tracker_preferences
DROP POLICY IF EXISTS "pref_policy" ON public.tracker_preferences;
CREATE POLICY "pref_policy" ON public.tracker_preferences FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 12. idempotency_keys
DROP POLICY IF EXISTS "idem_policy" ON public.idempotency_keys;
CREATE POLICY "idem_policy" ON public.idempotency_keys FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 13. migration_batches
DROP POLICY IF EXISTS "mig_policy" ON public.migration_batches;
CREATE POLICY "mig_policy" ON public.migration_batches FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 14. user_profiles
DROP POLICY IF EXISTS "profile_policy" ON public.user_profiles;
CREATE POLICY "profile_policy" ON public.user_profiles FOR ALL
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- ==============================================================================
-- Realtime Synchronization Publication Configuration
-- ==============================================================================
DO $$
DECLARE
  target_table text;
  pub_tables text[] := ARRAY[
    'financial_accounts',
    'liability_accounts',
    'fund_transfers',
    'balance_adjustments',
    'repayments',
    'shopping_platforms',
    'financial_transactions',
    'future_expenses',
    'deliveries',
    'categories',
    'tracker_preferences',
    'user_profiles'
  ];
BEGIN
  FOREACH target_table IN ARRAY pub_tables LOOP
    EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL;', target_table);
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', target_table);
    EXCEPTION
      WHEN duplicate_object THEN
        NULL;
    END;
  END LOOP;
END $$;

-- ==============================================================================
-- Synchronization Recovery Function
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_records_updated_since(p_since TIMESTAMPTZ)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  result JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('error', 'UNAUTHENTICATED');
  END IF;

  SELECT jsonb_build_object(
    'accounts', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM financial_accounts t WHERE user_id = v_uid AND updated_at > p_since), '[]'::jsonb),
    'liabilities', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM liability_accounts t WHERE user_id = v_uid AND updated_at > p_since), '[]'::jsonb),
    'transfers', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM fund_transfers t WHERE user_id = v_uid AND updated_at > p_since), '[]'::jsonb),
    'adjustments', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM balance_adjustments t WHERE user_id = v_uid AND updated_at > p_since), '[]'::jsonb),
    'repayments', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM repayments t WHERE user_id = v_uid AND updated_at > p_since), '[]'::jsonb),
    'platforms', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM shopping_platforms t WHERE user_id = v_uid AND updated_at > p_since), '[]'::jsonb),
    'transactions', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM financial_transactions t WHERE user_id = v_uid AND updated_at > p_since), '[]'::jsonb),
    'futureExpenses', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM future_expenses t WHERE user_id = v_uid AND updated_at > p_since), '[]'::jsonb),
    'deliveries', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM deliveries t WHERE user_id = v_uid AND updated_at > p_since), '[]'::jsonb),
    'categories', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM categories t WHERE user_id = v_uid AND updated_at > p_since), '[]'::jsonb),
    'preferences', (SELECT to_jsonb(t) FROM tracker_preferences t WHERE user_id = v_uid),
    'syncedAt', to_jsonb(timezone('utc'::text, now()))
  ) INTO result;

  RETURN result;
END;
$$;

-- ==============================================================================
-- Schema & Table Permissions for PostgREST
-- (Allows PostgREST to route requests while RLS strictly enforces user isolation)
-- ==============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO anon, authenticated;

