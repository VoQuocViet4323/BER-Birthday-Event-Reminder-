-- ============================================================================
-- MIGRATION 030: MỞ RỘNG TỆP ĐÍNH KÈM < 50MB & CƠ CHẾ TỰ ĐỘNG THU HỒI STORAGE
-- Khi xóa vĩnh viễn thủ công hoặc tự động quá 30 ngày -> ghi hàng đợi dọn file
-- an toàn qua Storage API (tuân thủ Supabase protect_delete + Idempotent Case 07)
-- ============================================================================

-- 1. Mở rộng giới hạn bucket 'task-attachments' lên 50MB (52,428,800 bytes - trần tối đa Supabase Free)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'task-attachments',
    'task-attachments',
    true,
    52428800, -- 50MB
    NULL
)
ON CONFLICT (id) DO UPDATE SET
    public = true,
    file_size_limit = 52428800,
    allowed_mime_types = NULL;

-- Đảm bảo cột attachments & deleted_at tồn tại trên public.tasks
ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

-- 2. Bảng hàng đợi thu hồi tệp trên Storage (đảm bảo KHÔNG BAO GIỜ sót file mồ côi kể cả khi pg_cron tự xóa sau 30 ngày)
CREATE TABLE IF NOT EXISTS public.storage_cleanup_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    bucket_id TEXT NOT NULL DEFAULT 'task-attachments',
    object_path TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_storage_cleanup_queue_user
    ON public.storage_cleanup_queue (user_id, created_at ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_storage_cleanup_queue_unique_path
    ON public.storage_cleanup_queue (bucket_id, object_path);

ALTER TABLE public.storage_cleanup_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own storage cleanup queue" ON public.storage_cleanup_queue;
CREATE POLICY "Users can view their own storage cleanup queue"
    ON public.storage_cleanup_queue FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own storage cleanup queue" ON public.storage_cleanup_queue;
CREATE POLICY "Users can delete their own storage cleanup queue"
    ON public.storage_cleanup_queue FOR DELETE
    TO authenticated
    USING (auth.uid() = user_id);

-- 3. Trigger AFTER DELETE trên public.tasks:
-- Bất kỳ khi nào một công việc bị xóa vĩnh viễn (xóa thủ công, dọn Thùng rác hay pg_cron quá 30 ngày),
-- tự động gom toàn bộ storage_path từ OLD.attachments đưa vào storage_cleanup_queue để Storage API xóa sạch!
CREATE OR REPLACE FUNCTION public.enqueue_deleted_task_attachments()
RETURNS TRIGGER AS $$
DECLARE
    att JSONB;
    raw_path TEXT;
    raw_url TEXT;
    marker TEXT := '/storage/v1/object/public/task-attachments/';
    marker_pos INTEGER;
BEGIN
    IF OLD.attachments IS NOT NULL AND jsonb_typeof(OLD.attachments) = 'array' THEN
        FOR att IN SELECT jsonb_array_elements(OLD.attachments)
        LOOP
            raw_path := NULLIF(TRIM(COALESCE(att->>'storage_path', '')), '');
            IF raw_path IS NULL THEN
                raw_url := COALESCE(att->>'url', '');
                marker_pos := strpos(raw_url, marker);
                IF marker_pos > 0 THEN
                    raw_path := split_part(
                        split_part(substring(raw_url FROM marker_pos + length(marker)), '?', 1),
                        '#',
                        1
                    );
                END IF;
            END IF;

            IF raw_path IS NOT NULL AND raw_path <> '' THEN
                INSERT INTO public.storage_cleanup_queue (user_id, bucket_id, object_path)
                VALUES (OLD.user_id, 'task-attachments', raw_path)
                ON CONFLICT (bucket_id, object_path) DO NOTHING;
            END IF;
        END LOOP;
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_enqueue_deleted_task_attachments ON public.tasks;
CREATE TRIGGER trg_enqueue_deleted_task_attachments
    AFTER DELETE ON public.tasks
    FOR EACH ROW
    EXECUTE FUNCTION public.enqueue_deleted_task_attachments();

-- 4. Đảm bảo function & pg_cron tự động xóa vĩnh viễn công việc trong Thùng rác quá 30 ngày
CREATE OR REPLACE FUNCTION public.purge_expired_deleted_tasks()
RETURNS INTEGER AS $$
DECLARE
    v_deleted_count INTEGER := 0;
BEGIN
    DELETE FROM public.tasks
    WHERE deleted_at IS NOT NULL
      AND deleted_at <= (now() - INTERVAL '30 days');

    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
    RETURN v_deleted_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.purge_expired_deleted_tasks() TO authenticated, service_role;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'purge-expired-deleted-tasks') THEN
            PERFORM cron.unschedule('purge-expired-deleted-tasks');
        END IF;

        PERFORM cron.schedule(
            'purge-expired-deleted-tasks',
            '0 3 * * *',
            'SELECT public.purge_expired_deleted_tasks();'
        );
    END IF;
EXCEPTION
    WHEN OTHERS THEN
        NULL;
END $$;

-- 5. Làm mới schema cache PostgREST
NOTIFY pgrst, 'reload schema';
