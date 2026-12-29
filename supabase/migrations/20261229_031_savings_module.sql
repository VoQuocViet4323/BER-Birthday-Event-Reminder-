-- ============================================================================
-- MIGRATION 031: MODULE TIỀN TIẾT KIỆM (SAVINGS) & BẢO MẬT MẬT KHẨU RIÊNG
-- Tuân thủ chuẩn Idempotent (AI_DEBUG.md Case 07)
-- ============================================================================

-- 1. Bảng lưu từng khoản tiền tiết kiệm theo tháng / năm
CREATE TABLE IF NOT EXISTS public.savings_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    year INTEGER NOT NULL CHECK (year >= 2000 AND year <= 2100),
    month INTEGER NOT NULL CHECK (month >= 1 AND month <= 12),
    amount BIGINT NOT NULL CHECK (amount >= 0),
    note TEXT NOT NULL DEFAULT '',
    saved_date DATE NOT NULL DEFAULT CURRENT_DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_savings_entries_user_year_month
    ON public.savings_entries (user_id, year DESC, month DESC, saved_date DESC);

ALTER TABLE public.savings_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own savings entries" ON public.savings_entries;
CREATE POLICY "Users can view their own savings entries"
    ON public.savings_entries FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own savings entries" ON public.savings_entries;
CREATE POLICY "Users can insert their own savings entries"
    ON public.savings_entries FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own savings entries" ON public.savings_entries;
CREATE POLICY "Users can update their own savings entries"
    ON public.savings_entries FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own savings entries" ON public.savings_entries;
CREATE POLICY "Users can delete their own savings entries"
    ON public.savings_entries FOR DELETE
    TO authenticated
    USING (auth.uid() = user_id);

-- 2. Bảng cấu hình bảo mật mật khẩu riêng & mục tiêu năm cho module Tiền tiết kiệm
CREATE TABLE IF NOT EXISTS public.savings_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    lock_enabled BOOLEAN NOT NULL DEFAULT false,
    password_hash TEXT NULL,
    password_salt TEXT NULL,
    yearly_goal BIGINT NOT NULL DEFAULT 0 CHECK (yearly_goal >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.savings_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own savings settings" ON public.savings_settings;
CREATE POLICY "Users can view their own savings settings"
    ON public.savings_settings FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own savings settings" ON public.savings_settings;
CREATE POLICY "Users can insert their own savings settings"
    ON public.savings_settings FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own savings settings" ON public.savings_settings;
CREATE POLICY "Users can update their own savings settings"
    ON public.savings_settings FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 3. Làm mới schema cache của PostgREST
NOTIFY pgrst, 'reload schema';
