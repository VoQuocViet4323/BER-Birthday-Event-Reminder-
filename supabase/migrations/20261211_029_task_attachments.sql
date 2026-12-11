-- ============================================================================
-- MIGRATION 029: ĐÍNH KÈM ẢNH & TỆP TIN CHO MODULE CÔNG VIỆC (TASKS)
-- Tuân thủ chuẩn Idempotent (AI_DEBUG.md Case 07)
-- ============================================================================

-- 1. Thêm cột attachments (JSONB mảng metadata ảnh & file đính kèm) vào bảng public.tasks
ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 2. Tạo Storage bucket 'task-attachments' (tối ưu gói Free: giới hạn 15MB/tệp, hỗ trợ ảnh & tài liệu)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'task-attachments',
    'task-attachments',
    true,
    15728640, -- 15MB (client chặn 10MB + tự động nén ảnh/Gzip để tiết kiệm dung lượng Free 1GB)
    NULL      -- Hỗ trợ ảnh + tài liệu văn phòng (PDF, Word, Excel, PPT, TXT, CSV, ZIP...)
)
ON CONFLICT (id) DO UPDATE SET
    public = true,
    file_size_limit = 15728640,
    allowed_mime_types = NULL;

-- 3. RLS Policies cho bucket 'task-attachments'
-- Xem / tải tệp đính kèm theo URL
DROP POLICY IF EXISTS "Public can view task attachments" ON storage.objects;
CREATE POLICY "Public can view task attachments"
    ON storage.objects FOR SELECT
    USING (bucket_id = 'task-attachments');

-- Người dùng chỉ được tải tệp vào thư mục mang user_id của chính mình
DROP POLICY IF EXISTS "Users can upload their own task attachments" ON storage.objects;
CREATE POLICY "Users can upload their own task attachments"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'task-attachments' AND
        (auth.uid())::text = (storage.foldername(name))[1]
    );

-- Người dùng chỉ được cập nhật tệp trong thư mục của chính mình
DROP POLICY IF EXISTS "Users can update their own task attachments" ON storage.objects;
CREATE POLICY "Users can update their own task attachments"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'task-attachments' AND
        (auth.uid())::text = (storage.foldername(name))[1]
    );

-- Người dùng chỉ được xóa tệp trong thư mục của chính mình
DROP POLICY IF EXISTS "Users can delete their own task attachments" ON storage.objects;
CREATE POLICY "Users can delete their own task attachments"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'task-attachments' AND
        (auth.uid())::text = (storage.foldername(name))[1]
    );

-- 4. Làm mới schema cache của PostgREST
NOTIFY pgrst, 'reload schema';
