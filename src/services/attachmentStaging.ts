import { promises as fs } from "node:fs";
import * as path from "node:path";
import {
  ATTACHMENT_PREVIEW_MAX_BYTES,
  classifyAttachmentMime,
  extensionForMime,
  normalizeMime,
  tryDecodeUtf8Text,
  validateAttachmentCandidate,
  type AttachmentKind,
} from "../../shared/attachments";
import type { ChatAttachmentMeta, ChatAttachmentPayload } from "../../shared/protocol";

export interface StagedAttachmentFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: AttachmentKind;
  absolutePath: string;
  /** UTF-8 text for text attachments (already validated). */
  textContent?: string;
  meta: ChatAttachmentMeta;
}

export class AttachmentStagingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AttachmentStagingError";
  }
}

/**
 * Materializes chat attachment payloads under globalStorageUri/chat-attachments/<turnId>/
 * and cleans them up after the turn.
 */
export class AttachmentStaging {
  private readonly root: string;
  private readonly activeTurns = new Set<string>();

  constructor(globalStorageFsPath: string) {
    this.root = path.join(globalStorageFsPath, "chat-attachments");
  }

  get rootDir(): string {
    return this.root;
  }

  async materialize(
    turnId: string,
    payloads: ChatAttachmentPayload[],
  ): Promise<StagedAttachmentFile[]> {
    if (payloads.length === 0) {
      return [];
    }

    const turnDir = path.join(this.root, sanitizeSegment(turnId));
    await fs.mkdir(turnDir, { recursive: true });
    this.activeTurns.add(turnId);

    const staged: StagedAttachmentFile[] = [];
    try {
      for (const payload of payloads) {
        staged.push(await this.writeOne(turnDir, payload));
      }
      return staged;
    } catch (err) {
      await this.cleanup(turnId);
      throw err;
    }
  }

  async cleanup(turnId: string): Promise<void> {
    this.activeTurns.delete(turnId);
    const turnDir = path.join(this.root, sanitizeSegment(turnId));
    await rmQuiet(turnDir);
  }

  async cleanupAll(): Promise<void> {
    const ids = [...this.activeTurns];
    this.activeTurns.clear();
    for (const id of ids) {
      await rmQuiet(path.join(this.root, sanitizeSegment(id)));
    }
    await rmQuiet(this.root);
  }

  private async writeOne(
    turnDir: string,
    payload: ChatAttachmentPayload,
  ): Promise<StagedAttachmentFile> {
    const name = payload.name?.trim() || "attachment";
    const mime = normalizeMime(payload.mime);
    const buffer = decodeBase64(payload.base64);
    const size = buffer.byteLength;

    if (typeof payload.size === "number" && payload.size !== size) {
      // Prefer actual decoded size; reject if claimed size was used to bypass caps.
      // Still validate against decoded size below.
    }

    const validated = validateAttachmentCandidate({ name, mime, size });
    if (!validated.ok) {
      throw new AttachmentStagingError(describeLocal(validated.error, name, mime, size));
    }

    let textContent: string | undefined;
    if (validated.kind === "text") {
      textContent = tryDecodeUtf8Text(buffer);
      if (textContent === undefined) {
        throw new AttachmentStagingError(
          `${name}: file is not valid UTF-8 text.`,
        );
      }
    }

    const safeName = uniqueFileName(turnDir, name, validated.mime);
    const absolutePath = path.join(turnDir, safeName);
    await fs.writeFile(absolutePath, buffer);

    const meta: ChatAttachmentMeta = {
      id: payload.id,
      name,
      mime: validated.mime,
      size,
      kind: validated.kind,
      previewDataUrl:
        validated.kind === "image" && size <= ATTACHMENT_PREVIEW_MAX_BYTES
          ? `data:${validated.mime};base64,${payload.base64}`
          : undefined,
    };

    return {
      id: payload.id,
      name,
      mime: validated.mime,
      size,
      kind: validated.kind,
      absolutePath,
      textContent,
      meta,
    };
  }
}

export function classifyMimeOrThrow(mime: string, name: string): AttachmentKind {
  const kind = classifyAttachmentMime(mime);
  if (!kind) {
    throw new AttachmentStagingError(
      `${name}: type ${normalizeMime(mime) || "(unknown)"} is not supported.`,
    );
  }
  return kind;
}

function describeLocal(
  error: { code: string; name?: string; mime?: string; size?: number; limit?: number; max?: number },
  name: string,
  mime: string,
  size: number,
): string {
  if (error.code === "unsupported") {
    return `${name}: type ${mime || "(unknown)"} is not supported.`;
  }
  if (error.code === "oversize" && error.limit) {
    return `${name} is too large (${size} bytes; limit ${error.limit}).`;
  }
  return `${name}: invalid attachment.`;
}

function decodeBase64(base64: string): Buffer {
  if (!base64 || typeof base64 !== "string") {
    throw new AttachmentStagingError("Attachment payload is missing data.");
  }
  try {
    return Buffer.from(base64, "base64");
  } catch {
    throw new AttachmentStagingError("Attachment payload is not valid base64.");
  }
}

function sanitizeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120) || "turn";
}

function uniqueFileName(turnDir: string, name: string, mime: string): string {
  const base = path.basename(name).replace(/[^\w.\- ()[\]]+/g, "_") || "attachment";
  const hasExt = path.extname(base).length > 0;
  const withExt = hasExt ? base : `${base}.${extensionForMime(mime)}`;
  // Collision avoidance is best-effort; turn dirs are unique per send.
  void turnDir;
  return withExt.slice(0, 180);
}

async function rmQuiet(target: string): Promise<void> {
  try {
    await fs.rm(target, { recursive: true, force: true });
  } catch {
    // ignore
  }
}
