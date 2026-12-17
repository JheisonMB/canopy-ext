import {
  ATTACHMENT_MAX_COUNT,
  ATTACHMENT_MAX_TOTAL_BYTES,
  describeAttachmentError,
  formatAttachmentSize,
  syntheticImageName,
  validateAttachmentBatch,
  type AttachmentKind,
  type AttachmentValidationError,
} from "@shared/attachments";
import type { ChatAttachmentPayload } from "@shared/protocol";

export interface DraftAttachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: AttachmentKind;
  blob: Blob;
  objectUrl?: string;
}

export interface ComposerDraft {
  text: string;
  attachments: DraftAttachment[];
  error?: string;
}

export function emptyComposerDraft(): ComposerDraft {
  return { text: "", attachments: [] };
}

export function revokeDraftAttachments(attachments: DraftAttachment[]): void {
  for (const attachment of attachments) {
    if (attachment.objectUrl) {
      URL.revokeObjectURL(attachment.objectUrl);
    }
  }
}

export function formatBytes(size: number): string {
  return formatAttachmentSize(size);
}

let draftId = 0;
export function nextDraftId(prefix = "att"): string {
  draftId += 1;
  return `${prefix}-${Date.now()}-${draftId}`;
}

/** Reset id counter (tests only). */
export function resetDraftIds(): void {
  draftId = 0;
}

export async function fileToDraftAttachment(
  file: File,
  opts?: { syntheticName?: string },
): Promise<
  | { ok: true; attachment: DraftAttachment }
  | { ok: false; error: AttachmentValidationError }
> {
  const name = opts?.syntheticName || file.name || syntheticImageName(file.type || "image/png");
  const mime = file.type || "";
  const size = file.size;
  const batch = validateAttachmentBatch({
    existingCount: 0,
    existingTotalBytes: 0,
    candidates: [{ name, mime, size }],
  });
  if (batch.rejected[0]) {
    return { ok: false, error: batch.rejected[0]! };
  }
  const accepted = batch.accepted[0]!;
  const objectUrl =
    accepted.kind === "image" ? URL.createObjectURL(file) : undefined;
  return {
    ok: true,
    attachment: {
      id: nextDraftId(),
      name: accepted.name,
      mime: accepted.mime,
      size: accepted.size,
      kind: accepted.kind,
      blob: file,
      objectUrl,
    },
  };
}

export async function stageFilesOntoDraft(
  draft: ComposerDraft,
  files: File[],
  opts?: { syntheticImageNames?: boolean },
): Promise<{ draft: ComposerDraft; added: number; errors: string[] }> {
  const errors: string[] = [];
  const nextAttachments = [...draft.attachments];
  let existingTotal = nextAttachments.reduce((sum, a) => sum + a.size, 0);
  let imageIndex = nextAttachments.filter((a) => a.kind === "image").length;
  let added = 0;

  for (const file of files) {
    if (nextAttachments.length >= ATTACHMENT_MAX_COUNT) {
      errors.push(
        describeAttachmentError({ code: "count", max: ATTACHMENT_MAX_COUNT }),
      );
      break;
    }
    if (existingTotal + file.size > ATTACHMENT_MAX_TOTAL_BYTES) {
      errors.push(
        describeAttachmentError({
          code: "total",
          max: ATTACHMENT_MAX_TOTAL_BYTES,
        }),
      );
      continue;
    }

    const isUntitledImage =
      opts?.syntheticImageNames !== false &&
      (!file.name || file.name === "image.png" || file.name === "image.jpg") &&
      file.type.startsWith("image/");
    if (isUntitledImage) {
      imageIndex += 1;
    }

    const result = await fileToDraftAttachment(file, {
      syntheticName: isUntitledImage
        ? syntheticImageName(file.type, imageIndex)
        : undefined,
    });
    if (!result.ok) {
      errors.push(describeAttachmentError(result.error));
      continue;
    }

    // Re-check count/total against accumulating draft (fileToDraft only checks one).
    const recheck = validateAttachmentBatch({
      existingCount: nextAttachments.length,
      existingTotalBytes: existingTotal,
      candidates: [
        {
          name: result.attachment.name,
          mime: result.attachment.mime,
          size: result.attachment.size,
        },
      ],
    });
    if (recheck.rejected[0]) {
      if (result.attachment.objectUrl) {
        URL.revokeObjectURL(result.attachment.objectUrl);
      }
      errors.push(describeAttachmentError(recheck.rejected[0]!));
      if (recheck.rejected[0]!.code === "count") {
        break;
      }
      continue;
    }

    nextAttachments.push(result.attachment);
    existingTotal += result.attachment.size;
    added += 1;
  }

  return {
    draft: {
      ...draft,
      attachments: nextAttachments,
      error: errors.length > 0 ? errors.join(" ") : draft.error,
    },
    added,
    errors,
  };
}

export function removeDraftAttachment(
  draft: ComposerDraft,
  id: string,
): ComposerDraft {
  const target = draft.attachments.find((a) => a.id === id);
  if (target?.objectUrl) {
    URL.revokeObjectURL(target.objectUrl);
  }
  return {
    ...draft,
    attachments: draft.attachments.filter((a) => a.id !== id),
  };
}

export async function draftsToPayloads(
  attachments: DraftAttachment[],
): Promise<ChatAttachmentPayload[]> {
  const payloads: ChatAttachmentPayload[] = [];
  for (const attachment of attachments) {
    const base64 = await blobToBase64(attachment.blob);
    payloads.push({
      id: attachment.id,
      name: attachment.name,
      mime: attachment.mime,
      size: attachment.size,
      base64,
    });
  }
  return payloads;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("Failed to read attachment"));
        return;
      }
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read attachment"));
    reader.readAsDataURL(blob);
  });
}

export function parseUriList(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

/**
 * Decide whether paste should be intercepted for attachments.
 * Order: Files → image clipboard items → uri-list. Plain text/path stays default.
 */
export function inspectPasteClipboard(clipboard: DataTransfer | null): {
  mode: "files" | "images" | "uri-list" | "text";
  files: File[];
  uris: string[];
} {
  if (!clipboard) {
    return { mode: "text", files: [], uris: [] };
  }

  if (clipboard.files && clipboard.files.length > 0) {
    return {
      mode: "files",
      files: Array.from(clipboard.files),
      uris: [],
    };
  }

  const imageFiles: File[] = [];
  for (const item of Array.from(clipboard.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) {
        imageFiles.push(file);
      }
    }
  }
  if (imageFiles.length > 0) {
    return { mode: "images", files: imageFiles, uris: [] };
  }

  const uriList = clipboard.getData("text/uri-list");
  const uris = parseUriList(uriList);
  if (uris.length > 0) {
    // Prefer uri-list only when it looks like file URIs (not ordinary path text alone).
    const hasFileUri = uris.some(
      (u) => /^file:/i.test(u) || /^vscode-remote:/i.test(u),
    );
    if (hasFileUri) {
      return { mode: "uri-list", files: [], uris };
    }
  }

  return { mode: "text", files: [], uris: [] };
}

export function canSubmitComposer(draft: ComposerDraft): boolean {
  return draft.text.trim().length > 0 || draft.attachments.length > 0;
}

export function base64ToBlob(base64: string, mime: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime || "application/octet-stream" });
}
