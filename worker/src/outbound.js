// Staff-to-customer attachments: chunked Durable Object storage, public HTTPS URLs for LINE.

export const CHUNK_BYTES = 1_000_000;
export const IMAGE_MAX_BYTES = 10_000_000;
export const PREVIEW_MAX_BYTES = 1_000_000;
export const VIDEO_MAX_BYTES = 50_000_000;
export const FILE_MAX_BYTES = 20_000_000;
export const PUBLIC_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

export const OUTBOUND_LIMITS = {
  image: IMAGE_MAX_BYTES,
  preview: PREVIEW_MAX_BYTES,
  video: VIDEO_MAX_BYTES,
  file: FILE_MAX_BYTES
};

const IMAGE_TYPES = new Set(["image/jpeg", "image/png"]);
const VIDEO_TYPES = new Set(["video/mp4"]);

export function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function cleanOutboundFilename(value) {
  const raw = String(value || "").replace(/[\u0000\r\n\\/]/g, "").trim();
  const base = raw.split(/[/\\]/).pop() || "";
  const cleaned = base.replace(/[<>:"|?*]/g, "").slice(0, 120);
  return cleaned || "file";
}

export function outboundKind(contentType, filename = "") {
  const type = String(contentType || "").split(";")[0].trim().toLowerCase();
  const name = String(filename || "").toLowerCase();
  if (IMAGE_TYPES.has(type) || /\.(jpe?g|png)$/.test(name)) return "image";
  if (VIDEO_TYPES.has(type) || name.endsWith(".mp4")) return "video";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  return "file";
}

export function normalizeOutboundType(kind, contentType, bytes) {
  const type = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (kind === "image" || kind === "preview") {
    if (IMAGE_TYPES.has(type)) return type;
    const sniffed = sniffJpegOrPng(bytes);
    return sniffed || "";
  }
  if (kind === "video") {
    if (VIDEO_TYPES.has(type) || looksLikeMp4(bytes)) return "video/mp4";
    return "";
  }
  return type || "application/octet-stream";
}

export function sizeLimitMessage(kind) {
  if (kind === "image") return "圖片超過 10 MB，請改傳較小的 JPEG 或 PNG。";
  if (kind === "preview") return "預覽圖超過 1 MB，請再試一次。";
  if (kind === "video") return "影片超過 50 MB，請改傳較短或較小的 MP4。";
  return "檔案超過 20 MB，請改傳較小的檔案。";
}

export function publicMediaPath(token, filename) {
  return `/public/media/${encodeURIComponent(token)}/${encodeURIComponent(cleanOutboundFilename(filename))}`;
}

export function publicMediaUrl(origin, token, filename) {
  return `${String(origin || "").replace(/\/$/, "")}${publicMediaPath(token, filename)}`;
}

export function fileDownloadText(filename, url) {
  return `檔案：${cleanOutboundFilename(filename)}\n下載：${url}`;
}

export function lastTextForAttachment(kind, filename, caption) {
  const note = String(caption || "").trim();
  if (note) return note;
  if (kind === "image") return "[圖片]";
  if (kind === "video") return "[影片]";
  return `[檔案] ${cleanOutboundFilename(filename)}`;
}

export function parseByteRange(header, size) {
  const total = Number(size) || 0;
  if (!header) return { start: 0, end: Math.max(total - 1, 0), partial: false };
  const match = String(header).trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!match || total <= 0) return { unsatisfiable: true };
  let start;
  let end;
  if (match[1] === "" && match[2] === "") return { unsatisfiable: true };
  if (match[1] === "") {
    const suffix = Number(match[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return { unsatisfiable: true };
    start = Math.max(total - suffix, 0);
    end = total - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? total - 1 : Number(match[2]);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= total) {
    return { unsatisfiable: true };
  }
  return { start, end: Math.min(end, total - 1), partial: true };
}

export function sniffJpegOrPng(bytes) {
  if (!bytes || bytes.length < 3) return "";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  return "";
}

export function looksLikeMp4(bytes) {
  if (!bytes || bytes.length < 12) return false;
  return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
}

export function buildLineMessages({ text, attachment, origin }) {
  const messages = [];
  const caption = String(text || "").trim();
  if (caption) messages.push({ type: "text", text: caption.slice(0, 4900) });
  if (!attachment) return messages;
  const originalUrl = publicMediaUrl(origin, attachment.token, attachment.filename);
  if (attachment.kind === "image") {
    const previewUrl = attachment.previewToken
      ? publicMediaUrl(origin, attachment.previewToken, attachment.previewFilename || "preview.jpg")
      : originalUrl;
    messages.push({ type: "image", originalContentUrl: originalUrl, previewImageUrl: previewUrl });
    return messages;
  }
  if (attachment.kind === "video") {
    const previewUrl = publicMediaUrl(origin, attachment.previewToken, attachment.previewFilename || "preview.jpg");
    messages.push({ type: "video", originalContentUrl: originalUrl, previewImageUrl: previewUrl });
    return messages;
  }
  messages.push({ type: "text", text: fileDownloadText(attachment.filename, originalUrl).slice(0, 4900) });
  return messages;
}
