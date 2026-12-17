/** Attachment limits and validation shared by host and webview. Zero runtime deps. */

export const ATTACHMENT_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_MAX_TEXT_BYTES = 1 * 1024 * 1024;
export const ATTACHMENT_MAX_COUNT = 5;
export const ATTACHMENT_MAX_TOTAL_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_PREVIEW_MAX_BYTES = 48 * 1024;

export const ALLOWED_IMAGE_MIMES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIMES)[number];

export type AttachmentKind = "image" | "text";

export function normalizeMime(mime: string | undefined | null): string {
  return (mime ?? "").split(";")[0]!.trim().toLowerCase();
}

export function isAllowedImageMime(mime: string): mime is AllowedImageMime {
  return (ALLOWED_IMAGE_MIMES as readonly string[]).includes(normalizeMime(mime));
}

/** text/*, application/json, application/xml, or empty MIME (UTF-8 checked later). */
export function isAllowedTextMime(mime: string): boolean {
  const normalized = normalizeMime(mime);
  if (!normalized) {
    return true;
  }
  if (normalized.startsWith("text/")) {
    return true;
  }
  return normalized === "application/json" || normalized === "application/xml";
}

export function classifyAttachmentMime(
  mime: string,
): AttachmentKind | undefined {
  const normalized = normalizeMime(mime);
  if (isAllowedImageMime(normalized)) {
    return "image";
  }
  if (isAllowedTextMime(normalized)) {
    return "text";
  }
  return undefined;
}

export function extensionForMime(mime: string): string {
  switch (normalizeMime(mime)) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
    case "application/json":
      return "json";
    case "application/xml":
      return "xml";
    case "text/html":
      return "html";
    case "text/css":
      return "css";
    case "text/javascript":
    case "application/javascript":
      return "js";
    case "text/markdown":
      return "md";
    case "text/csv":
      return "csv";
    default:
      return "txt";
  }
}

export function syntheticImageName(mime: string, index = 1): string {
  return `screenshot-${index}.${extensionForMime(mime)}`;
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export function maxBytesForKind(kind: AttachmentKind): number {
  return kind === "image" ? ATTACHMENT_MAX_IMAGE_BYTES : ATTACHMENT_MAX_TEXT_BYTES;
}

export type AttachmentValidationError =
  | { code: "unsupported"; name: string; mime: string }
  | { code: "oversize"; name: string; size: number; limit: number }
  | { code: "count"; max: number }
  | { code: "total"; max: number };

export function describeAttachmentError(error: AttachmentValidationError): string {
  switch (error.code) {
    case "unsupported":
      return `${error.name}: type ${error.mime || "(unknown)"} is not supported.`;
    case "oversize":
      return `${error.name} is too large (${formatAttachmentSize(error.size)}; limit ${formatAttachmentSize(error.limit)}).`;
    case "count":
      return `Too many attachments (max ${error.max}).`;
    case "total":
      return `Attachments exceed ${formatAttachmentSize(error.max)} total.`;
  }
}

export function validateAttachmentCandidate(input: {
  name: string;
  mime: string;
  size: number;
}):
  | { ok: true; kind: AttachmentKind; mime: string }
  | { ok: false; error: AttachmentValidationError } {
  const mime = normalizeMime(input.mime);
  const kind = classifyAttachmentMime(mime);
  if (!kind) {
    return {
      ok: false,
      error: { code: "unsupported", name: input.name, mime: mime || input.mime },
    };
  }
  const limit = maxBytesForKind(kind);
  if (input.size > limit) {
    return {
      ok: false,
      error: { code: "oversize", name: input.name, size: input.size, limit },
    };
  }
  return { ok: true, kind, mime: mime || (kind === "image" ? "image/png" : "text/plain") };
}

export function validateAttachmentBatch(input: {
  existingCount: number;
  existingTotalBytes: number;
  candidates: Array<{ name: string; mime: string; size: number }>;
}): {
  accepted: Array<{ name: string; mime: string; size: number; kind: AttachmentKind }>;
  rejected: AttachmentValidationError[];
} {
  const accepted: Array<{
    name: string;
    mime: string;
    size: number;
    kind: AttachmentKind;
  }> = [];
  const rejected: AttachmentValidationError[] = [];
  let count = input.existingCount;
  let total = input.existingTotalBytes;

  for (const candidate of input.candidates) {
    if (count + 1 > ATTACHMENT_MAX_COUNT) {
      rejected.push({ code: "count", max: ATTACHMENT_MAX_COUNT });
      break;
    }
    if (total + candidate.size > ATTACHMENT_MAX_TOTAL_BYTES) {
      rejected.push({ code: "total", max: ATTACHMENT_MAX_TOTAL_BYTES });
      continue;
    }
    const result = validateAttachmentCandidate(candidate);
    if (!result.ok) {
      rejected.push(result.error);
      continue;
    }
    accepted.push({
      name: candidate.name,
      mime: result.mime,
      size: candidate.size,
      kind: result.kind,
    });
    count += 1;
    total += candidate.size;
  }

  return { accepted, rejected };
}

/** Decode base64 to UTF-8 text; reject binary / invalid UTF-8. */
export function tryDecodeUtf8Text(bytes: Uint8Array): string | undefined {
  if (bytes.length === 0) {
    return "";
  }
  // Reject obvious NUL-heavy binary.
  let nul = 0;
  const sample = Math.min(bytes.length, 4096);
  for (let i = 0; i < sample; i += 1) {
    if (bytes[i] === 0) {
      nul += 1;
    }
  }
  if (nul > 0) {
    return undefined;
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text;
  } catch {
    return undefined;
  }
}
