-- ============================================================================
-- MIGRATION 027 (SELF-CONTAINED & IDEMPOTENT):
-- Tạo bảng public.tasks (nếu chưa chạy migration 026) + Bổ sung Hạn hoàn thành
-- (due_at) & Lịch nhắc nhở Email (remind_at, reminder_enabled, reminder_sent_at)
-- Tuân thủ AI_DEBUG.md Case 07 & Case 10: Chạy lại bao nhiêu lần cũng không lỗi.
-- ============================================================================

-- 1. Tạo bảng public.tasks nếu chưa tồn tại
CREATE TABLE IF NOT EXISTS public.tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content_html TEXT NOT NULL DEFAULT '',
    content_text TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
    due_at TIMESTAMPTZ NULL,
    remind_at TIMESTAMPTZ NULL,
    reminder_enabled BOOLEAN NOT NULL DEFAULT false,
    reminder_sent_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Đảm bảo đủ 4 cột hạn hoàn thành & nhắc nhở nếu bảng đã được tạo từ migration 026
ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS remind_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS reminder_enabled BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ NULL;

-- 3. Indexes tối ưu truy vấn tab, hạn hoàn thành & cron quét nhắc nhở
CREATE INDEX IF NOT EXISTS idx_tasks_user_status_created
    ON public.tasks (user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tasks_user_completed_at
    ON public.tasks (user_id, completed_at DESC)
    WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_tasks_pending_reminders
    ON public.tasks (user_id, remind_at)
    WHERE status = 'in_progress' AND reminder_enabled = true AND reminder_sent_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_user_due_at
    ON public.tasks (user_id, due_at ASC NULLS LAST)
    WHERE status = 'in_progress';

-- 4. Trigger tự động cập nhật updated_at
CREATE OR REPLACE FUNCTION public.set_tasks_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tasks_updated_at ON public.tasks;
CREATE TRIGGER trg_tasks_updated_at
    BEFORE UPDATE ON public.tasks
    FOR EACH ROW
    EXECUTE FUNCTION public.set_tasks_updated_at();

-- 5. Row Level Security (RLS) cô lập dữ liệu theo từng user
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own tasks" ON public.tasks;
CREATE POLICY "Users can view their own tasks"
    ON public.tasks FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own tasks" ON public.tasks;
CREATE POLICY "Users can insert their own tasks"
    ON public.tasks FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own tasks" ON public.tasks;
CREATE POLICY "Users can update their own tasks"
    ON public.tasks FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own tasks" ON public.tasks;
CREATE POLICY "Users can delete their own tasks"
    ON public.tasks FOR DELETE
    TO authenticated
    USING (auth.uid() = user_id);

-- 6. Làm mới schema cache của PostgREST
NOTIFY pgrst, 'reload schema';
