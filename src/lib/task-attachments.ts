/**
 * Tiện ích xử lý, nén siêu nhẹ và tải lên Ảnh & Tệp tin đính kèm cho module Công việc (Tasks)
 * Tối ưu chuyên sâu cho gói Supabase Free (1 GB Storage / 500 MB DB / 5 GB Egress):
 * - Ảnh: tự động nén WebP/JPEG 2 tầng (1200px q=0.72 -> 1024px q=0.62 nếu còn >220KB), giảm 75-95% dung lượng
 * - Tệp tài liệu văn bản/PDF/Office cũ: tự động nén Gzip (CompressionStream) nếu giảm >= 25%,
 *   và tự động giải nén trong suốt về đúng tệp gốc khi người dùng bấm tải xuống
 * - Cache-Control 1 năm để tiết kiệm tối đa Egress khi xem lại
 * - Tự động dọn tệp mồ côi trên Storage khi gỡ tệp, hủy modal hoặc hết hạn Thùng rác 30 ngày
 */

import * as tus from "tus-js-client";
import { TaskAttachment, TaskAttachmentKind } from "../types/tasks";
import { compressDiaryImage, isValidImageFile } from "./image-utils";

export const TASK_ATTACHMENTS_BUCKET = "task-attachments";
export const MAX_TASK_ATTACHMENTS = 10;
export const MAX_TASK_FILE_SIZE_BYTES = 50 * 1024 * 1024; // Giới hạn < 50MB / tệp (trần tối đa Supabase Free)
export const MAX_FALLBACK_FILE_BYTES = 800 * 1024; // 800KB cho fallback Base64 (giữ DB Free 500MB siêu gọn)
export const TUS_CHUNK_SIZE_BYTES = 6 * 1024 * 1024; // Chuẩn bắt buộc 6MB của Supabase TUS Storage
export const TUS_THRESHOLD_BYTES = 4 * 1024 * 1024; // Tệp > 4MB tự động dùng TUS Resumable Upload chia mảnh 6MB

export interface AttachmentUploadProgress {
  uploadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface UploadTaskAttachmentOptions {
  onProgress?: (progress: AttachmentUploadProgress) => void;
}

const IMAGE_FAST_PATH_MAX_BYTES = 150 * 1024; // Giữ nguyên gốc nếu ảnh đã nhẹ <= 150KB (0 mất chất lượng)
const IMAGE_SECOND_PASS_THRESHOLD_BYTES = 650 * 1024; // Chỉ nén thêm tầng 2 khi ảnh sau nén vẫn > 650KB (giữ độ nét cao)
const SMALL_PNG_PRESERVE_BYTES = 300 * 1024; // Bảo toàn PNG chữ sắc nét <= 300KB nếu trình duyệt không hỗ trợ WebP
const GZIP_MIN_RAW_BYTES = 16 * 1024; // Chỉ thử nén Gzip với tệp >= 16KB
const GZIP_MAX_RAW_BYTES = 15 * 1024 * 1024; // Không nén Gzip trên RAM trình duyệt với tệp > 15MB
const GZIP_MIN_SAVED_BYTES = 8 * 1024; // Chỉ giữ bản Gzip nếu tiết kiệm >= 8KB
const GZIP_MIN_SAVED_RATIO = 0.25; // ...và giảm ít nhất 25% dung lượng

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

/** Các định dạng đã được nén sẵn bên trong -> bỏ qua Gzip để tránh tốn CPU vô ích */
const ALREADY_COMPRESSED_EXTENSIONS = new Set([
  "zip",
  "rar",
  "7z",
  "gz",
  "bz2",
  "xz",
  "docx",
  "xlsx",
  "pptx",
  "odt",
  "ods",
  "odp",
  "mp3",
  "m4a",
  "aac",
  "ogg",
  "mp4",
  "mov",
  "webm",
  "mkv",
  "avi",
  "jpg",
  "jpeg",
  "webp",
  "png",
  "gif",
  "avif",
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
 * Kiểm tra định dạng tệp có nên thử nén Gzip không (loại bỏ các định dạng đã nén sẵn)
 */
export function isGzipCandidateFile(fileName: string, sizeBytes: number): boolean {
  if (sizeBytes < GZIP_MIN_RAW_BYTES || sizeBytes > GZIP_MAX_RAW_BYTES) return false;
  const ext = getAttachmentExtension(fileName).toLowerCase();
  return !ALREADY_COMPRESSED_EXTENSIONS.has(ext);
}

/**
 * Nén tệp tài liệu bằng Web Streams API CompressionStream('gzip') (100% không mất dữ liệu - lossless).
 * Có bước kiểm chứng giải nén ngược (round-trip) đảm bảo kích thước khôi phục khớp tuyệt đối 100% bản gốc
 * trước khi chấp nhận bản nén; chỉ dùng khi giảm >= 25% và tiết kiệm >= 8KB.
 */
export async function compressFileWithGzipIfBeneficial(
  file: Blob,
  fileName: string
): Promise<{ blob: Blob; compressed: boolean }> {
  if (
    !isGzipCandidateFile(fileName, file.size) ||
    typeof CompressionStream === "undefined" ||
    typeof DecompressionStream === "undefined" ||
    typeof file.stream !== "function"
  ) {
    return { blob: file, compressed: false };
  }

  try {
    const runGzip = async (): Promise<{ blob: Blob; compressed: boolean }> => {
      const compressedStream = file.stream().pipeThrough(new CompressionStream("gzip"));
      const gzBlob = await new Response(compressedStream, {
        headers: { "Content-Type": "application/gzip" },
      }).blob();

      const savedBytes = file.size - gzBlob.size;
      const savedRatio = file.size > 0 ? savedBytes / file.size : 0;

      if (savedBytes >= GZIP_MIN_SAVED_BYTES && savedRatio >= GZIP_MIN_SAVED_RATIO) {
        // Kiểm chứng toàn vẹn dữ liệu (round-trip): giải nén thử phải khớp tuyệt đối 100% số byte gốc
        const verifyStream = gzBlob.stream().pipeThrough(new DecompressionStream("gzip"));
        const verifiedBlob = await new Response(verifyStream).blob();
        if (verifiedBlob.size === file.size) {
          return { blob: gzBlob, compressed: true };
        }
      }
      return { blob: file, compressed: false };
    };

    return await withTimeout(runGzip(), 8000, "Gzip timeout");
  } catch {
    // Trình duyệt không hỗ trợ, chậm hoặc kiểm chứng không đạt -> giữ nguyên tệp gốc 100% an toàn
  }

  return { blob: file, compressed: false };
}

/**
 * Tính % dung lượng đã tiết kiệm được sau khi nén (trả về 0 nếu giảm < 5%)
 */
export function getCompressionSavingsPercent(
  attachment: Pick<TaskAttachment, "size" | "original_size">
): number {
  const original = attachment.original_size || 0;
  const stored = attachment.size || 0;
  if (original <= 0 || stored <= 0 || stored >= original) return 0;
  const pct = Math.round(((original - stored) / original) * 100);
  return pct >= 5 ? pct : 0;
}

/**
 * Tìm danh sách tệp bị gỡ bỏ khi so sánh danh sách đính kèm cũ và mới (để tự dọn Storage)
 */
export function findRemovedAttachments(
  previous?: TaskAttachment[] | null,
  next?: TaskAttachment[] | null
): TaskAttachment[] {
  if (!Array.isArray(previous) || previous.length === 0) return [];
  const nextIds = new Set((next || []).map((item) => item.id));
  const nextUrls = new Set((next || []).map((item) => item.url));
  return previous.filter((item) => !nextIds.has(item.id) && !nextUrls.has(item.url));
}

function formatClipboardImageName(mimeType: string, index: number, now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const lower = (mimeType || "").toLowerCase();
  const ext = lower.includes("jpeg") || lower.includes("jpg")
    ? "jpg"
    : lower.includes("webp")
      ? "webp"
      : lower.includes("gif")
        ? "gif"
        : "png";
  const suffix = index > 0 ? `-${index + 1}` : "";
  return `anh-dan-${stamp}${suffix}.${ext}`;
}

/**
 * Trích xuất danh sách ảnh/tệp từ Clipboard khi người dùng bấm Ctrl+V (chụp màn hình Win+Shift+S,
 * Copy Image từ trình duyệt/Zalo/Word, hoặc copy file ảnh từ Explorer/Finder).
 * - Tự động loại bỏ trùng lặp giữa `clipboardData.items` và `clipboardData.files`
 * - Đặt tên tiếng Việt có mốc thời gian cho ảnh chụp màn hình chưa có tên rõ ràng
 */
export function extractClipboardMediaFiles(
  clipboardData: DataTransfer | null | undefined,
  now: Date = new Date()
): File[] {
  if (!clipboardData) return [];

  const collected: File[] = [];
  const seenKeys = new Set<string>();

  const pushUniqueFile = (rawFile: File | null | undefined) => {
    if (!rawFile || rawFile.size === 0) return;
    const isImage =
      (rawFile.type || "").toLowerCase().startsWith("image/") ||
      detectAttachmentKind(rawFile) === "image";
    if (!isImage) return;

    const dedupeKey = `${rawFile.type}:${rawFile.size}:${rawFile.lastModified || 0}:${rawFile.name || ""}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    const rawName = (rawFile.name || "").trim();
    const isGenericScreenshotName =
      !rawName ||
      /^image\.(png|jpe?g|webp|gif|bmp)$/i.test(rawName) ||
      /^blob$/i.test(rawName);

    if (isGenericScreenshotName && typeof File !== "undefined") {
      try {
        const renamed = new File(
          [rawFile],
          formatClipboardImageName(rawFile.type || "image/png", collected.length, now),
          {
            type: rawFile.type || "image/png",
            lastModified: rawFile.lastModified || now.getTime(),
          }
        );
        collected.push(renamed);
        return;
      } catch {
        // Fallback giữ nguyên rawFile nếu môi trường không hỗ trợ constructor File
      }
    }

    collected.push(rawFile);
  };

  if (clipboardData.items && clipboardData.items.length > 0) {
    for (let i = 0; i < clipboardData.items.length; i += 1) {
      const item = clipboardData.items[i];
      if (item && item.kind === "file") {
        pushUniqueFile(item.getAsFile());
      }
    }
  }

  if (collected.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
    for (let i = 0; i < clipboardData.files.length; i += 1) {
      pushUniqueFile(clipboardData.files[i]);
    }
  }

  return collected;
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
  if (
    ["xls", "xlsx", "csv", "ods"].includes(lower) ||
    mime.includes("sheet") ||
    mime.includes("excel")
  ) {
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
  if (
    ["zip", "rar", "7z", "tar", "gz"].includes(lower) ||
    mime.includes("zip") ||
    mime.includes("compressed")
  ) {
    return {
      ext,
      label: "Tệp nén",
      badgeClass: "bg-amber-500/15 text-amber-500 border-amber-500/30",
    };
  }
  if (
    mime.startsWith("audio/") ||
    mime.startsWith("video/") ||
    ["mp3", "wav", "m4a", "mp4", "mov", "webm"].includes(lower)
  ) {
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
      original_size:
        typeof rec.original_size === "number" && Number.isFinite(rec.original_size)
          ? Math.max(0, rec.original_size)
          : undefined,
      compressed: rec.compressed === true ? true : undefined,
      kind,
      storage_path: typeof rec.storage_path === "string" ? rec.storage_path : undefined,
      uploaded_at: typeof rec.uploaded_at === "string" ? rec.uploaded_at : undefined,
    });
  }

  return result;
}

/**
 * Tạo URL endpoint TUS Resumable Upload trực tiếp của Supabase Storage:
 * Chuyển https://<ref>.supabase.co -> https://<ref>.storage.supabase.co/storage/v1/upload/resumable
 * để bỏ qua API gateway, tránh nghẽn proxy & timeout khi tải tệp lớn (> 6MB).
 */
export function buildSupabaseResumableEndpoints(supabaseUrl?: string | null): string[] {
  if (!supabaseUrl) return [];
  try {
    const parsed = new URL(supabaseUrl);
    const origin = parsed.origin.replace(/\/+$/, "");
    const gatewayEndpoint = `${origin}/storage/v1/upload/resumable`;

    if (
      parsed.hostname.endsWith(".supabase.co") &&
      !parsed.hostname.endsWith(".storage.supabase.co")
    ) {
      const ref = parsed.hostname.slice(0, -".supabase.co".length);
      if (ref) {
        const directStorageEndpoint = `${parsed.protocol}//${ref}.storage.supabase.co/storage/v1/upload/resumable`;
        return [directStorageEndpoint, gatewayEndpoint];
      }
    }
    return [gatewayEndpoint];
  } catch {
    return [];
  }
}

/**
 * Tải tệp lên Supabase Storage theo chuẩn TUS Resumable Upload (chia mảnh 6MB, tự động nối tiếp khi mạng yếu,
 * báo tiến độ % theo thời gian thực và chỉ timeout nếu đứng im hoàn toàn > 60 giây).
 */
async function uploadViaTusResumable(params: {
  endpoint: string;
  accessToken: string;
  anonKey: string;
  bucketName: string;
  objectName: string;
  blob: Blob;
  contentType: string;
  onProgress?: (progress: AttachmentUploadProgress) => void;
}): Promise<void> {
  const {
    endpoint,
    accessToken,
    anonKey,
    bucketName,
    objectName,
    blob,
    contentType,
    onProgress,
  } = params;

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let inactivityTimer: ReturnType<typeof setTimeout> | null = null;
    let uploadInstance: tus.Upload | null = null;

    const clearWatchdog = () => {
      if (inactivityTimer) {
        clearTimeout(inactivityTimer);
        inactivityTimer = null;
      }
    };

    const resetWatchdog = () => {
      clearWatchdog();
      // Chỉ báo lỗi nếu mạng đứng im 0 byte trong suốt 60 giây (KHÔNG cắt ngang khi đang tải đều)
      inactivityTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          uploadInstance?.abort();
        } catch {}
        reject(new Error("Kết nối tải tệp bị gián đoạn quá 60 giây không có dữ liệu truyền."));
      }, 60_000);
    };

    uploadInstance = new tus.Upload(blob, {
      endpoint,
      retryDelays: [0, 2000, 5000, 10000],
      headers: {
        authorization: `Bearer ${accessToken}`,
        apikey: anonKey,
        "x-upsert": "false",
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: TUS_CHUNK_SIZE_BYTES,
      metadata: {
        bucketName,
        objectName,
        contentType,
        cacheControl: "31536000",
      },
      onError: (error) => {
        if (settled) return;
        settled = true;
        clearWatchdog();
        reject(error);
      },
      onProgress: (bytesUploaded, bytesTotal) => {
        resetWatchdog();
        const total = bytesTotal || blob.size || 1;
        const percent = Math.min(99, Math.max(1, Math.round((bytesUploaded / total) * 100)));
        onProgress?.({
          uploadedBytes: bytesUploaded,
          totalBytes: total,
          percent,
        });
      },
      onSuccess: () => {
        if (settled) return;
        settled = true;
        clearWatchdog();
        onProgress?.({
          uploadedBytes: blob.size,
          totalBytes: blob.size,
          percent: 100,
        });
        resolve();
      },
    });

    resetWatchdog();
    uploadInstance.start();
  });
}

/**
 * Tải 1 ảnh hoặc tệp đính kèm lên Supabase Storage (bucket 'task-attachments')
 * - Ảnh: nén sắc nét (1600px, q=0.84)
 * - Tệp > 4MB (tới < 50MB): dùng TUS Resumable Upload chia mảnh 6MB qua *.storage.supabase.co
 * - Có báo tiến độ % thời gian thực và Smart Fallback an toàn
 */
export async function uploadTaskAttachmentWithFallback(
  supabase: any,
  userId: string | null,
  file: File,
  options?: UploadTaskAttachmentOptions
): Promise<TaskAttachment> {
  if (!file || !file.name) {
    throw new Error("Tệp đính kèm không hợp lệ.");
  }

  if (isBlockedExecutableFile(file.name)) {
    throw new Error(
      `Không hỗ trợ tải lên tệp thực thi (${getAttachmentExtension(file.name)}) vì lý do bảo mật.`
    );
  }

  if (file.size >= MAX_TASK_FILE_SIZE_BYTES) {
    throw new Error(
      `Tệp "${file.name}" (${formatAttachmentSize(file.size)}) phải nhỏ hơn 50 MB (giới hạn tối đa gói Supabase Free).`
    );
  }

  const kind = detectAttachmentKind(file);
  const nowIso = new Date().toISOString();
  const isConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      !process.env.NEXT_PUBLIC_SUPABASE_URL.includes("dummy-project")
  );

  // Nhánh 1: Xử lý HÌNH ẢNH (Nén chất lượng cao sắc nét: không vỡ ảnh, rõ chữ tài liệu/ảnh chụp màn hình)
  if (kind === "image" && isValidImageFile(file)) {
    let uploadBlob: Blob = file;
    let outputExt = getAttachmentExtension(file.name).toLowerCase();
    let contentType = file.type || "image/jpeg";
    let preDataUrl = "";

    const isGif = file.type === "image/gif" || /\.gif$/i.test(file.name);
    const isPng = file.type === "image/png" || /\.png$/i.test(file.name);
    const isAlreadyTiny =
      ["image/webp", "image/jpeg", "image/png", "image/gif"].includes(file.type) &&
      file.size > 0 &&
      file.size <= IMAGE_FAST_PATH_MAX_BYTES;

    // Không vẽ lại GIF (giữ ảnh động) và giữ nguyên gốc nếu ảnh đã nhẹ <= 150KB
    if (!isGif && !isAlreadyTiny) {
      try {
        // Tầng 1: 1600px, quality 0.84 -> sắc nét như ảnh gốc (đọc rõ chữ nhỏ), vẫn giảm 65-90% dung lượng
        let best = await compressDiaryImage(file, 1600, 0.84, false);

        // Nếu là ảnh PNG chụp màn hình nhỏ (<= 300KB) mà trình duyệt fallback sang JPEG (không có WebP),
        // giữ nguyên PNG gốc để tránh hiện tượng nhòe viền chữ
        const preserveSharpPng = isPng && file.size <= SMALL_PNG_PRESERVE_BYTES && best.ext !== "webp";

        if (!preserveSharpPng) {
          // Tầng 2 nhẹ nhàng: chỉ chạy khi ảnh sau nén vẫn > 650KB, giữ tối thiểu 1440px & q=0.78 (không vỡ hình)
          if (best.blob.size > IMAGE_SECOND_PASS_THRESHOLD_BYTES) {
            try {
              const tighter = await compressDiaryImage(file, 1440, 0.78, false);
              if (tighter.blob.size > 0 && tighter.blob.size < best.blob.size) {
                best = tighter;
              }
            } catch {
              // Giữ bản nén tầng 1
            }
          }

          // Chỉ dùng bản nén nếu thực sự nhỏ hơn tệp gốc (không bao giờ làm phình dung lượng)
          if (best.blob.size > 0 && best.blob.size < file.size) {
            uploadBlob = best.blob;
            outputExt = best.ext;
            contentType = best.blob.type || `image/${best.ext}`;
            preDataUrl = best.dataUrl;
          }
        }
      } catch {
        // Giữ nguyên tệp gốc 100% nếu trình duyệt không giải mã được Canvas
      }
    }

    const storedSize = uploadBlob.size || file.size;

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
              size: storedSize,
              original_size: file.size,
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

    // Fallback an toàn cho ảnh: lưu Data URL đã nén siêu nhẹ (tối ưu DB Free 500MB)
    const fallbackUrl = preDataUrl || (await blobToDataUrl(uploadBlob));
    return {
      id: generateAttachmentId(),
      name: file.name,
      url: fallbackUrl,
      type: contentType,
      size: storedSize,
      original_size: file.size,
      kind: "image",
      uploaded_at: nowIso,
    };
  }

  // Nhánh 2: Xử lý TỆP TIN TÀI LIỆU
  // - Tệp <= 4MB: tự động nén Gzip nếu giảm >= 25% + upload nhanh
  // - Tệp > 4MB (tới < 50MB): dùng TUS Resumable Upload chia mảnh 6MB qua direct storage host (*.storage.supabase.co)
  const originalMime = file.type || "application/octet-stream";
  let lastStorageError = "";

  if (isConfigured && supabase?.storage && userId) {
    try {
      const { blob: payloadBlob, compressed } = await compressFileWithGzipIfBeneficial(
        file,
        file.name
      );
      const rand = Math.random().toString(36).slice(2, 8);
      const safeName = sanitizeStorageFileName(file.name);
      const finalBlob = payloadBlob;
      const finalMime = compressed ? "application/gzip" : originalMime;
      const finalSize = finalBlob.size || file.size;
      const useTus = finalSize > TUS_THRESHOLD_BYTES;

      // Nhánh 2A: TUS Resumable Upload 6MB chunks cho tệp lớn (> 4MB -> < 50MB)
      if (useTus) {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
        const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
        const endpoints = buildSupabaseResumableEndpoints(supabaseUrl);
        let accessToken = "";
        try {
          const sessionRes = await supabase.auth.getSession();
          accessToken = sessionRes?.data?.session?.access_token || "";
        } catch {
          accessToken = "";
        }

        if (endpoints.length > 0 && accessToken && anonKey) {
          const storagePath = `${userId}/file-${Date.now()}-${rand}-${safeName}${compressed ? ".gz" : ""}`;
          let tusSuccess = false;

          for (const endpoint of endpoints) {
            try {
              options?.onProgress?.({
                uploadedBytes: 0,
                totalBytes: finalSize,
                percent: 1,
              });
              await uploadViaTusResumable({
                endpoint,
                accessToken,
                anonKey,
                bucketName: TASK_ATTACHMENTS_BUCKET,
                objectName: storagePath,
                blob: finalBlob,
                contentType: finalMime,
                onProgress: options?.onProgress,
              });
              tusSuccess = true;
              break;
            } catch (tusErr: any) {
              lastStorageError = String(tusErr?.message || tusErr || "");
              const lowerTus = lastStorageError.toLowerCase();
              // Nếu lỗi quyền / dung lượng / bucket không tồn tại -> dừng luôn không cần đổi host
              if (
                lowerTus.includes("413") ||
                lowerTus.includes("maximum allowed size") ||
                lowerTus.includes("bucket") ||
                lowerTus.includes("row-level security") ||
                lowerTus.includes("unauthorized") ||
                lowerTus.includes("403")
              ) {
                break;
              }
              console.warn(
                `TUS endpoint ${endpoint} gặp lỗi, thử endpoint dự phòng nếu có:`,
                lastStorageError
              );
            }
          }

          if (tusSuccess) {
            const { data } = supabase.storage
              .from(TASK_ATTACHMENTS_BUCKET)
              .getPublicUrl(storagePath);
            if (data?.publicUrl) {
              return {
                id: generateAttachmentId(),
                name: file.name,
                url: data.publicUrl,
                type: originalMime,
                size: finalSize,
                original_size: file.size,
                compressed: compressed ? true : undefined,
                kind: "file",
                storage_path: storagePath,
                uploaded_at: nowIso,
              };
            }
          }
        }
      }

      // Nhánh 2B: Upload chuẩn cho tệp <= 4MB (hoặc fallback khi không lấy được TUS token)
      if (!useTus || !lastStorageError) {
        const tryUpload = async (blobToSend: Blob, isGz: boolean) => {
          const storagePath = `${userId}/file-${Date.now()}-${rand}-${safeName}${isGz ? ".gz" : ""}`;
          const uploadTimeoutMs = Math.max(
            60_000,
            Math.min(240_000, Math.ceil((blobToSend.size || file.size) / (150 * 1024)) * 1000)
          );
          const uploadRes = (await withTimeout(
            supabase.storage.from(TASK_ATTACHMENTS_BUCKET).upload(storagePath, blobToSend, {
              cacheControl: "31536000",
              upsert: false,
              contentType: isGz ? "application/gzip" : originalMime,
            }),
            uploadTimeoutMs,
            `Tải tệp "${file.name}" lên quá thời gian chờ.`
          )) as { error?: any };
          return { storagePath, error: uploadRes?.error };
        };

        let attempt = await tryUpload(finalBlob, compressed);
        let usedCompressed = compressed;
        let usedSize = finalSize;

        // Nếu bản Gzip bị Storage từ chối (VD: bucket hạn chế MIME application/gzip), tự động thử đẩy tệp gốc
        if (attempt.error && compressed) {
          attempt = await tryUpload(file, false);
          usedCompressed = false;
          usedSize = file.size;
        }

        if (!attempt.error) {
          options?.onProgress?.({
            uploadedBytes: usedSize,
            totalBytes: usedSize,
            percent: 100,
          });
          const { data } = supabase.storage
            .from(TASK_ATTACHMENTS_BUCKET)
            .getPublicUrl(attempt.storagePath);
          if (data?.publicUrl) {
            return {
              id: generateAttachmentId(),
              name: file.name,
              url: data.publicUrl,
              type: originalMime,
              size: usedSize,
              original_size: file.size,
              compressed: usedCompressed ? true : undefined,
              kind: "file",
              storage_path: attempt.storagePath,
              uploaded_at: nowIso,
            };
          }
        } else {
          lastStorageError = String(attempt.error?.message || attempt.error || "");
          console.warn(
            "Lỗi upload Supabase Storage task-attachments (file):",
            lastStorageError
          );
        }
      }
    } catch (err: any) {
      lastStorageError = String(err?.message || err || "");
      console.warn("Ngoại lệ khi upload tệp công việc:", lastStorageError);
    }
  }

  // Fallback Base64 cho tệp nhỏ (<= 800KB) khi chạy local hoặc chưa chạy SQL tạo bucket
  if (file.size <= MAX_FALLBACK_FILE_BYTES) {
    const dataUrl = await blobToDataUrl(file);
    return {
      id: generateAttachmentId(),
      name: file.name,
      url: dataUrl,
      type: originalMime,
      size: file.size,
      original_size: file.size,
      kind: "file",
      uploaded_at: nowIso,
    };
  }

  const lowerErr = lastStorageError.toLowerCase();
  if (lowerErr.includes("bucket") || lowerErr.includes("not found")) {
    throw new Error(
      `Bucket "${TASK_ATTACHMENTS_BUCKET}" chưa được tạo trên Supabase. Hãy chạy file SQL 20261221_030_task_attachments_50mb_and_db_auto_cleanup.sql trong Supabase SQL Editor.`
    );
  }
  if (lowerErr.includes("maximum allowed size") || lowerErr.includes("payload too large") || lowerErr.includes("413")) {
    throw new Error(
      `Bucket Supabase đang giới hạn dung lượng nhỏ hơn tệp "${file.name}". Hãy chạy file SQL 20261221_030_task_attachments_50mb_and_db_auto_cleanup.sql để mở rộng bucket lên 50 MB.`
    );
  }
  if (lowerErr.includes("row-level security") || lowerErr.includes("policy") || lowerErr.includes("unauthorized")) {
    throw new Error(
      `Không có quyền tải tệp lên Supabase Storage (${lastStorageError}). Hãy chạy lại SQL 20261221_030_task_attachments_50mb_and_db_auto_cleanup.sql và đăng nhập lại.`
    );
  }
  if (!userId && isConfigured) {
    throw new Error(
      `Phiên đăng nhập chưa sẵn sàng để tải tệp lớn "${file.name}". Vui lòng tải lại trang hoặc đăng nhập lại.`
    );
  }

  throw new Error(
    lastStorageError
      ? `Không thể tải tệp "${file.name}": ${lastStorageError}`
      : `Chưa kết nối được kho lưu trữ Supabase cho tệp lớn "${file.name}". Vui lòng chạy file SQL 20261221_030_task_attachments_50mb_and_db_auto_cleanup.sql trên Supabase.`
  );
}

/**
 * Trích xuất danh sách object path trong bucket 'task-attachments' từ mảng TaskAttachment
 */
export function extractTaskAttachmentStoragePaths(
  attachments?: TaskAttachment[] | null
): string[] {
  if (!Array.isArray(attachments) || attachments.length === 0) return [];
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

  return Array.from(pathSet);
}

/**
 * Xóa danh sách tệp đính kèm khỏi Supabase Storage (chia lô 50 tệp để thu hồi dung lượng ngay lập tức)
 * đồng thời dọn khớp trong bảng hàng đợi storage_cleanup_queue nếu đã tạo
 */
export async function deleteTaskAttachmentsFromStorage(
  supabase: any,
  attachments?: TaskAttachment[] | null
): Promise<string[]> {
  const paths = extractTaskAttachmentStoragePaths(attachments);
  if (paths.length === 0 || !supabase?.storage) return [];

  const removedPaths: string[] = [];
  const chunkSize = 50;

  for (let i = 0; i < paths.length; i += chunkSize) {
    const batch = paths.slice(i, i + chunkSize);
    try {
      const { error } = (await withTimeout(
        supabase.storage.from(TASK_ATTACHMENTS_BUCKET).remove(batch),
        20000,
        "Xóa tệp đính kèm trên Storage quá thời gian chờ."
      )) as { error?: any };
      if (!error) {
        removedPaths.push(...batch);
      } else {
        console.warn("Lỗi xóa tệp đính kèm trên Storage:", error?.message || error);
      }
    } catch (err: any) {
      console.warn("Không thể xóa tệp đính kèm trên Storage:", err?.message || err);
    }
  }

  // Dọn các dòng tương ứng trong storage_cleanup_queue (nếu trigger DB vừa ghi)
  if (removedPaths.length > 0 && typeof supabase?.from === "function") {
    try {
      await (supabase as any)
        .from("storage_cleanup_queue")
        .delete()
        .eq("bucket_id", TASK_ATTACHMENTS_BUCKET)
        .in("object_path", removedPaths);
    } catch {
      // Bỏ qua an toàn nếu chưa chạy migration 030
    }
  }

  return removedPaths;
}

/**
 * Xả hàng đợi storage_cleanup_queue (do trigger PostgreSQL ghi khi pg_cron hoặc xóa thủ công xóa dòng tasks)
 * để thu hồi 100% dung lượng ảnh/tệp/folder trên Supabase Storage qua Storage API chuẩn
 */
export async function drainStorageCleanupQueue(
  supabase: any,
  userId?: string | null
): Promise<number> {
  if (!supabase?.storage || typeof supabase?.from !== "function") return 0;

  try {
    let query = (supabase as any)
      .from("storage_cleanup_queue")
      .select("id, bucket_id, object_path")
      .order("created_at", { ascending: true })
      .limit(100);

    if (userId) {
      query = query.eq("user_id", userId);
    }

    const { data: rows, error } = await query;
    if (error || !Array.isArray(rows) || rows.length === 0) return 0;

    // Nhóm theo bucket_id để gọi .remove() theo lô
    const byBucket = new Map<string, { ids: string[]; paths: string[] }>();
    for (const row of rows) {
      const bucket = String(row.bucket_id || TASK_ATTACHMENTS_BUCKET);
      const path = String(row.object_path || "").trim();
      if (!path) continue;
      const entry = byBucket.get(bucket) || { ids: [], paths: [] };
      entry.ids.push(row.id);
      entry.paths.push(path);
      byBucket.set(bucket, entry);
    }

    let totalRemoved = 0;
    for (const [bucket, entry] of Array.from(byBucket.entries())) {
      try {
        const { error: removeErr } = (await withTimeout(
          supabase.storage.from(bucket).remove(entry.paths),
          25000,
          "Dọn hàng đợi Storage quá thời gian chờ."
        )) as { error?: any };

        if (!removeErr) {
          totalRemoved += entry.paths.length;
          await (supabase as any)
            .from("storage_cleanup_queue")
            .delete()
            .in("id", entry.ids);
        }
      } catch {
        // Giữ lại trong hàng đợi để lần cron/mở app kế tiếp dọn tiếp
      }
    }

    return totalRemoved;
  } catch {
    // Bỏ qua an toàn nếu bảng storage_cleanup_queue chưa được migrate
    return 0;
  }
}

/**
 * Kích hoạt tải tệp xuống trên trình duyệt:
 * - Tự động giải nén Gzip trong suốt về đúng tệp gốc nếu attachment.compressed === true
 * - Hỗ trợ cả Public URL và Base64 Data URL
 */
export async function triggerAttachmentDownload(attachment: TaskAttachment): Promise<void> {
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

  // Nếu tệp được nén Gzip trên Storage -> tải về và giải nén tự động ra đúng định dạng gốc
  if (attachment.compressed && typeof DecompressionStream !== "undefined") {
    try {
      const response = await fetch(attachment.url);
      if (response.ok && response.body) {
        const decompressedStream = response.body.pipeThrough(new DecompressionStream("gzip"));
        const rawBlob = await new Response(decompressedStream).blob();
        const typedBlob = new Blob([rawBlob], {
          type: attachment.type || "application/octet-stream",
        });
        const objectUrl = URL.createObjectURL(typedBlob);
        const a = document.createElement("a");
        a.href = objectUrl;
        a.download = attachment.name || "attachment";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
        return;
      }
    } catch (err) {
      console.warn("Không thể giải nén Gzip phía trình duyệt, fallback tải trực tiếp:", err);
    }
  }

  const a = document.createElement("a");
  a.href = attachment.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.download = attachment.name || "attachment";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
