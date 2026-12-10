-- ============================================================================
-- MIGRATION 028: XÓA TẠM THỜI (THÙNG RÁC) & TỰ ĐỘNG XÓA VĨNH VIỄN SAU 30 NGÀY
-- Tuân thủ chuẩn Idempotent (AI_DEBUG.md Case 07)
-- ============================================================================

-- 1. Thêm cột deleted_at cho cơ chế Soft Delete
ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

-- 2. Index tối ưu truy vấn Thùng rác và dọn dẹp các bản ghi quá 30 ngày
CREATE INDEX IF NOT EXISTS idx_tasks_deleted_at
    ON public.tasks (user_id, deleted_at DESC)
    WHERE deleted_at IS NOT NULL;

-- Cập nhật lại index nhắc nhở để bỏ qua các công việc đã nằm trong Thùng rác
DROP INDEX IF EXISTS public.idx_tasks_pending_reminders;
CREATE INDEX IF NOT EXISTS idx_tasks_pending_reminders
    ON public.tasks (user_id, remind_at)
    WHERE status = 'in_progress'
      AND reminder_enabled = true
      AND reminder_sent_at IS NULL
      AND deleted_at IS NULL;

-- 3. Function tự động xóa vĩnh viễn toàn bộ công việc đã ở trong Thùng rác >= 30 ngày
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

-- 4. Tự động lập lịch pg_cron chạy hàng ngày lúc 03:00 UTC để dọn rác quá 30 ngày trên DB
-- (Bọc an toàn để không báo lỗi nếu project chưa bật extension pg_cron)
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
        -- Bỏ qua nhẹ nhàng nếu quyền cron bị hạn chế, app vẫn tự động gọi purge khi tải trang & cron API
        NULL;
END $$;

-- 5. Làm mới schema cache của PostgREST
NOTIFY pgrst, 'reload schema';
