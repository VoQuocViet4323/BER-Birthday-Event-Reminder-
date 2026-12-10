-- ============================================================================
-- MIGRATION 026: MODULE QUẢN LÝ CÔNG VIỆC (TASKS) CÓ RICH TEXT & THỜI GIAN HOÀN THÀNH
-- Tuân thủ chuẩn Idempotent (AI_DEBUG.md Case 07):
-- - CREATE TABLE IF NOT EXISTS
-- - DROP POLICY IF EXISTS trước CREATE POLICY
-- - DROP TRIGGER IF EXISTS trước CREATE TRIGGER
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content_html TEXT NOT NULL DEFAULT '',
    content_text TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes tối ưu truy vấn theo user, trạng thái tab và mốc thời gian
CREATE INDEX IF NOT EXISTS idx_tasks_user_status_created
    ON public.tasks (user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tasks_user_completed_at
    ON public.tasks (user_id, completed_at DESC)
    WHERE status = 'completed';

-- Trigger tự động cập nhật updated_at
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

-- Bật Row Level Security (RLS) cô lập tuyệt đối theo từng tài khoản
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

-- Làm mới schema cache của PostgREST
NOTIFY pgrst, 'reload schema';
