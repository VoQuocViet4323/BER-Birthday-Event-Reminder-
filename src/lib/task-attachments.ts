/**
 * Tiện ích xử lý, nén ảnh và tải lên Ảnh & Tệp tin đính kèm cho module Công việc (Tasks)
 * - Ảnh: tự động nén giữ nguyên tỷ lệ (tối ưu cho Mobile & PC), tải lên bucket 'task-attachments'
 * - Tệp tài liệu (PDF, Word, Excel, PPT, TXT, ZIP...): tải trực tiếp lên bucket 'task-attachments'
 * - Tự động fallback sang Base64 Data URL an toàn khi chưa cấu hình Storage hoặc chế độ offline
 */

import { TaskAttachment, TaskAttachmentKind } from "../types/tasks";
import { compressDiaryImage, isValidImageFile } from "./image-utils";

export const TASK_ATTACHMENTS_BUCKET = "task-attachments";
export const MAX_TASK_ATTACHMENTS = 10;
export const MAX_TASK_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20MB / tệp
export const MAX_FALLBACK_FILE_BYTES = 1.5 * 1024 * 1024; // 1.5MB cho fallback Base64 khi chưa tạo bucket

const BLOCKED_EXTENSIONS = new Set([
  "exe",
  "bat",
  "cmd",
  "com",
  "msi",
  "scr",
  "vbs",
  "pif",
  "sh",
  "ps1",
  "dll",
]);

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(String(e?.target?.result || reader.result || ""));
    reader.onerror = () => reject(new Error("Không thể đọc dữ liệu tệp từ thiết bị."));
    reader.readAsDataURL(blob);
  });
}

function generateAttachmentId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `att-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Lấy đuôi mở rộng tệp viết hoa (VD: "PDF", "DOCX", "PNG")
 */
export function getAttachmentExtension(fileName: string): string {
  const clean = (fileName || "").trim();
  const dotIdx = clean.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === clean.length - 1) return "FILE";
  const ext = clean.slice(dotIdx + 1).replace(/[^a-zA-Z0-9]/g, "");
  return (ext || "FILE").slice(0, 6).toUpperCase();
}

/**
 * Chặn các tệp thực thi nguy hiểm (.exe, .bat, .sh, .msi...)
 */
export function isBlockedExecutableFile(fileName: string): boolean {
  const ext = getAttachmentExtension(fileName).toLowerCase();
  return BLOCKED_EXTENSIONS.has(ext);
}

/**
 * Phân loại tệp là hình ảnh hay tài liệu/tệp khác
 */
export function detectAttachmentKind(file: { name: string; type?: string }): TaskAttachmentKind {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (/\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(file.name || "")) return "image";
  return "file";
}

/**
 * Định dạng kích thước tệp dễ đọc (B, KB, MB)
 */
export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/**
 * Làm sạch tên tệp để lưu khóa trên Supabase Storage an toàn (không dấu, không ký tự lạ)
 */
export function sanitizeStorageFileName(fileName: string): string {
  const normalized = (fileName || "file")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._-]+/, "");

  return (normalized || "attachment").slice(0, 80);
}

/**
 * Trả về bộ màu nhận diện cho từng nhóm tệp (PDF, Word, Excel, PPT, ZIP, Audio/Video...)
 */
export function getAttachmentBadgeTheme(fileName: string, mimeType?: string): {
  ext: string;
  badgeClass: string;
  label: string;
} {
  const ext = getAttachmentExtension(fileName);
  const lower = ext.toLowerCase();
  const mime = (mimeType || "").toLowerCase();

  if (lower === "pdf" || mime === "application/pdf") {
    return {
      ext: "PDF",
      label: "Tài liệu PDF",
      badgeClass: "bg-rose-500/15 text-rose-500 border-rose-500/30",
    };
  }
  if (["doc", "docx", "rtf", "odt"].includes(lower) || mime.includes("word")) {
    return {
      ext,
      label: "Tài liệu Word",
      badgeClass: "bg-blue-500/15 text-blue-500 border-blue-500/30",
    };
  }
  if (["xls", "xlsx", "csv", "ods"].includes(lower) || mime.includes("sheet") || mime.includes("excel")) {
    return {
      ext,
      label: "Bảng tính Excel",
      badgeClass: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
    };
  }
  if (["ppt", "pptx", "odp"].includes(lower) || mime.includes("presentation")) {
    return {
      ext,
      label: "Trình chiếu",
      badgeClass: "bg-orange-500/15 text-orange-500 border-orange-500/30",
    };
  }
  if (["zip", "rar", "7z", "tar", "gz"].includes(lower) || mime.includes("zip") || mime.includes("compressed")) {
    return {
      ext,
      label: "Tệp nén",
      badgeClass: "bg-amber-500/15 text-amber-500 border-amber-500/30",
    };
  }
  if (mime.startsWith("audio/") || mime.startsWith("video/") || ["mp3", "wav", "m4a", "mp4", "mov", "webm"].includes(lower)) {
    return {
      ext,
      label: "Đa phương tiện",
      badgeClass: "bg-purple-500/15 text-purple-500 border-purple-500/30",
    };
  }
  if (["txt", "md", "json", "xml", "log"].includes(lower) || mime.startsWith("text/")) {
    return {
      ext,
      label: "Văn bản",
      badgeClass: "bg-sky-500/15 text-sky-500 border-sky-500/30",
    };
  }
  return {
    ext,
    label: "Tệp đính kèm",
    badgeClass: "bg-secondary text-muted-foreground border-border/80",
  };
}

/**
 * Chuẩn hóa dữ liệu attachments đọc từ DB JSONB hoặc localStorage
 */
export function normalizeTaskAttachments(raw: unknown): TaskAttachment[] {
  if (!Array.isArray(raw)) return [];
  const result: TaskAttachment[] = [];

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const url = typeof rec.url === "string" ? rec.url.trim() : "";
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    if (!url || !name) continue;

    // Chặn các URL nguy hiểm như javascript:
    const lowerUrl = url.toLowerCase();
    const isSafeUrl =
      lowerUrl.startsWith("https://") ||
      lowerUrl.startsWith("http://") ||
      lowerUrl.startsWith("data:") ||
      lowerUrl.startsWith("/");
    if (!isSafeUrl) continue;

    const type = typeof rec.type === "string" ? rec.type : "application/octet-stream";
    const kind: TaskAttachmentKind =
      rec.kind === "image" || rec.kind === "file"
        ? rec.kind
        : detectAttachmentKind({ name, type });

    result.push({
      id: typeof rec.id === "string" && rec.id ? rec.id : generateAttachmentId(),
      name,
      url,
      type,
      size: typeof rec.size === "number" && Number.isFinite(rec.size) ? Math.max(0, rec.size) : 0,
      kind,
      storage_path: typeof rec.storage_path === "string" ? rec.storage_path : undefined,
      uploaded_at: typeof rec.uploaded_at === "string" ? rec.uploaded_at : undefined,
    });
  }

  return result;
}

/**
 * Tải 1 ảnh hoặc tệp đính kèm lên Supabase Storage (bucket 'task-attachments') với Smart Fallback
 */
export async function uploadTaskAttachmentWithFallback(
  supabase: any,
  userId: string | null,
  file: File
): Promise<TaskAttachment> {
  if (!file || !file.name) {
    throw new Error("Tệp đính kèm không hợp lệ.");
  }

  if (isBlockedExecutableFile(file.name)) {
    throw new Error(`Không hỗ trợ tải lên tệp thực thi (${getAttachmentExtension(file.name)}) vì lý do bảo mật.`);
  }

  if (file.size > MAX_TASK_FILE_SIZE_BYTES) {
    throw new Error(
      `Tệp "${file.name}" vượt quá giới hạn ${formatAttachmentSize(MAX_TASK_FILE_SIZE_BYTES)}.`
    );
  }

  const kind = detectAttachmentKind(file);
  const nowIso = new Date().toISOString();
  const isConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      !process.env.NEXT_PUBLIC_SUPABASE_URL.includes("dummy-project")
  );

  // Nhánh 1: Xử lý HÌNH ẢNH (tự động nén giữ nguyên tỷ lệ -> siêu nhẹ & mượt trên Mobile/PC)
  if (kind === "image" && isValidImageFile(file)) {
    let uploadBlob: Blob = file;
    let outputExt = getAttachmentExtension(file.name).toLowerCase();
    let contentType = file.type || "image/jpeg";
    let preDataUrl = "";

    const isSmallWebFriendly =
      ["image/jpeg", "image/webp", "image/png", "image/gif"].includes(file.type) &&
      file.size > 0 &&
      file.size <= 450 * 1024;

    if (!isSmallWebFriendly) {
      try {
        const compressed = await compressDiaryImage(file, 1440, 0.82, false);
        uploadBlob = compressed.blob;
        outputExt = compressed.ext;
        contentType = compressed.blob.type || `image/${compressed.ext}`;
        preDataUrl = compressed.dataUrl;
      } catch {
        // Nếu trình duyệt không decode được (VD: HEIC hiếm), giữ nguyên file gốc để đẩy lên Storage
      }
    }

    if (isConfigured && supabase?.storage && userId) {
      try {
        const rand = Math.random().toString(36).slice(2, 8);
        const safeBase = sanitizeStorageFileName(file.name.replace(/\.[^/.]+$/, ""));
        const storagePath = `${userId}/img-${Date.now()}-${rand}-${safeBase}.${outputExt || "jpg"}`;

        const uploadRes = (await withTimeout(
          supabase.storage.from(TASK_ATTACHMENTS_BUCKET).upload(storagePath, uploadBlob, {
            cacheControl: "31536000",
            upsert: false,
            contentType,
          }),
          25000,
          "Tải hình ảnh lên quá thời gian chờ."
        )) as { error?: any };

        if (!uploadRes?.error) {
          const { data } = supabase.storage
            .from(TASK_ATTACHMENTS_BUCKET)
            .getPublicUrl(storagePath);
          if (data?.publicUrl) {
            return {
              id: generateAttachmentId(),
              name: file.name,
              url: data.publicUrl,
              type: contentType,
              size: uploadBlob.size || file.size,
              kind: "image",
              storage_path: storagePath,
              uploaded_at: nowIso,
            };
          }
        } else {
          console.warn(
            "Lỗi upload Supabase Storage task-attachments (image), chuyển sang Base64 fallback:",
            uploadRes.error.message || uploadRes.error
          );
        }
      } catch (err: any) {
        console.warn("Ngoại lệ khi upload ảnh công việc, dùng Base64 fallback:", err?.message || err);
      }
    }

    // Fallback an toàn cho ảnh: lưu Data URL đã nén gọn
    const fallbackUrl = preDataUrl || (await blobToDataUrl(uploadBlob));
    return {
      id: generateAttachmentId(),
      name: file.name,
      url: fallbackUrl,
      type: contentType,
      size: uploadBlob.size || file.size,
      kind: "image",
      uploaded_at: nowIso,
    };
  }

  // Nhánh 2: Xử lý TỆP TIN TÀI LIỆU (PDF, Word, Excel, ZIP...)
  const contentType = file.type || "application/octet-stream";

  if (isConfigured && supabase?.storage && userId) {
    try {
      const rand = Math.random().toString(36).slice(2, 8);
      const safeName = sanitizeStorageFileName(file.name);
      const storagePath = `${userId}/file-${Date.now()}-${rand}-${safeName}`;

      const uploadRes = (await withTimeout(
        supabase.storage.from(TASK_ATTACHMENTS_BUCKET).upload(storagePath, file, {
          cacheControl: "31536000",
          upsert: false,
          contentType,
        }),
        30000,
        `Tải tệp "${file.name}" lên quá thời gian chờ.`
      )) as { error?: any };

      if (!uploadRes?.error) {
        const { data } = supabase.storage
          .from(TASK_ATTACHMENTS_BUCKET)
          .getPublicUrl(storagePath);
        if (data?.publicUrl) {
          return {
            id: generateAttachmentId(),
            name: file.name,
            url: data.publicUrl,
            type: contentType,
            size: file.size,
            kind: "file",
            storage_path: storagePath,
            uploaded_at: nowIso,
          };
        }
      } else {
        console.warn(
          "Lỗi upload Supabase Storage task-attachments (file):",
          uploadRes.error.message || uploadRes.error
        );
      }
    } catch (err: any) {
      console.warn("Ngoại lệ khi upload tệp công việc:", err?.message || err);
    }
  }

  // Fallback Base64 cho tệp nhỏ (<= 1.5MB) khi chạy local hoặc chưa chạy SQL tạo bucket
  if (file.size <= MAX_FALLBACK_FILE_BYTES) {
    const dataUrl = await blobToDataUrl(file);
    return {
      id: generateAttachmentId(),
      name: file.name,
      url: dataUrl,
      type: contentType,
      size: file.size,
      kind: "file",
      uploaded_at: nowIso,
    };
  }

  throw new Error(
    `Chưa kết nối được kho lưu trữ Supabase cho tệp lớn "${file.name}". Vui lòng chạy file SQL 20261211_029_task_attachments.sql trên Supabase.`
  );
}

/**
 * Xóa danh sách tệp đính kèm khỏi Supabase Storage khi xóa vĩnh viễn công việc / dọn sạch Thùng rác
 */
export async function deleteTaskAttachmentsFromStorage(
  supabase: any,
  attachments?: TaskAttachment[] | null
): Promise<void> {
  if (!Array.isArray(attachments) || attachments.length === 0 || !supabase?.storage) return;

  const marker = `/storage/v1/object/public/${TASK_ATTACHMENTS_BUCKET}/`;
  const pathSet = new Set<string>();

  for (const att of attachments) {
    if (att.storage_path) {
      pathSet.add(att.storage_path);
      continue;
    }
    if (typeof att.url === "string") {
      const idx = att.url.indexOf(marker);
      if (idx >= 0) {
        const rawPath = att.url.slice(idx + marker.length).split("?")[0].split("#")[0];
        if (rawPath) {
          try {
            pathSet.add(decodeURIComponent(rawPath));
          } catch {
            pathSet.add(rawPath);
          }
        }
      }
    }
  }

  const paths = Array.from(pathSet);
  if (paths.length === 0) return;

  try {
    await withTimeout(
      supabase.storage.from(TASK_ATTACHMENTS_BUCKET).remove(paths),
      15000,
      "Xóa tệp đính kèm trên Storage quá thời gian chờ."
    );
  } catch (err: any) {
    console.warn("Không thể xóa tệp đính kèm trên Storage:", err?.message || err);
  }
}

/**
 * Kích hoạt tải tệp xuống trên trình duyệt (hỗ trợ cả Public URL và Base64 Data URL)
 */
export function triggerAttachmentDownload(attachment: TaskAttachment): void {
  if (typeof document === "undefined" || !attachment?.url) return;

  if (attachment.url.startsWith("data:")) {
    const a = document.createElement("a");
    a.href = attachment.url;
    a.download = attachment.name || "attachment";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }

  // Với URL công khai Supabase Storage -> mở tab mới hoặc tải xuống
  const a = document.createElement("a");
  a.href = attachment.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.download = attachment.name || "attachment";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
