import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  AttachmentStaging,
  AttachmentStagingError,
} from "../../src/services/attachmentStaging";
import {
  classifyAttachmentMime,
  tryDecodeUtf8Text,
  validateAttachmentCandidate,
} from "../../shared/attachments";

describe("attachment MIME helpers", () => {
  it("classifies allowed image and text MIME types", () => {
    expect(classifyAttachmentMime("image/png")).toBe("image");
    expect(classifyAttachmentMime("text/plain")).toBe("text");
    expect(classifyAttachmentMime("application/json")).toBe("text");
    expect(classifyAttachmentMime("")).toBe("text");
    expect(classifyAttachmentMime("application/pdf")).toBeUndefined();
  });

  it("rejects oversize candidates", () => {
    const result = validateAttachmentCandidate({
      name: "big.png",
      mime: "image/png",
      size: 6 * 1024 * 1024,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("oversize");
    }
  });

  it("decodes UTF-8 text and rejects binary", () => {
    expect(tryDecodeUtf8Text(Buffer.from("hello"))).toBe("hello");
    expect(tryDecodeUtf8Text(Buffer.from([0, 1, 2]))).toBeUndefined();
  });
});

describe("AttachmentStaging", () => {
  let root: string;
  let staging: AttachmentStaging;

  afterEach(async () => {
    if (staging) {
      await staging.cleanupAll();
    }
    if (root) {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it("writes temps, returns meta, and cleans up", async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "canopy-att-"));
    staging = new AttachmentStaging(root);
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const staged = await staging.materialize("turn-1", [
      {
        id: "a1",
        name: "shot.png",
        mime: "image/png",
        size: png.byteLength,
        base64: png.toString("base64"),
      },
      {
        id: "a2",
        name: "note.txt",
        mime: "text/plain",
        size: Buffer.byteLength("nonce-42"),
        base64: Buffer.from("nonce-42").toString("base64"),
      },
    ]);

    expect(staged).toHaveLength(2);
    expect(staged[0]?.kind).toBe("image");
    expect(staged[0]?.meta.previewDataUrl?.startsWith("data:image/png")).toBe(true);
    expect(staged[1]?.kind).toBe("text");
    expect(staged[1]?.textContent).toBe("nonce-42");
    await expect(fs.access(staged[0]!.absolutePath)).resolves.toBeUndefined();

    await staging.cleanup("turn-1");
    await expect(fs.access(staged[0]!.absolutePath)).rejects.toThrow();
  });

  it("rejects unsupported MIME before writing", async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "canopy-att-"));
    staging = new AttachmentStaging(root);
    await expect(
      staging.materialize("turn-bad", [
        {
          id: "x",
          name: "x.bin",
          mime: "application/octet-stream",
          size: 3,
          base64: Buffer.from("abc").toString("base64"),
        },
      ]),
    ).rejects.toBeInstanceOf(AttachmentStagingError);
  });
});
