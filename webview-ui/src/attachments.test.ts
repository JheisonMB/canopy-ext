import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  canSubmitComposer,
  emptyComposerDraft,
  inspectPasteClipboard,
  parseUriList,
  removeDraftAttachment,
  resetDraftIds,
  stageFilesOntoDraft,
} from "./attachments";

describe("webview attachment helpers", () => {
  beforeEach(() => {
    resetDraftIds();
    vi.stubGlobal(
      "URL",
      class {
        static createObjectURL() {
          return "blob:mock";
        }
        static revokeObjectURL() {
          // no-op
        }
      },
    );
  });

  it("leaves plain text paste alone", () => {
    const clipboard = {
      files: { length: 0 },
      items: [],
      getData: (type: string) => (type === "text/plain" ? "/tmp/path.txt" : ""),
    } as unknown as DataTransfer;
    expect(inspectPasteClipboard(clipboard).mode).toBe("text");
  });

  it("prefers Files from the clipboard", () => {
    const file = new File([new Uint8Array([1, 2, 3])], "a.txt", {
      type: "text/plain",
    });
    const clipboard = {
      files: { length: 1, 0: file, [Symbol.iterator]: function* () { yield file; } },
      items: [],
      getData: () => "",
    } as unknown as DataTransfer;
    // Array.from on FileList-like
    Object.defineProperty(clipboard, "files", {
      value: {
        length: 1,
        0: file,
        item: () => file,
        *[Symbol.iterator]() {
          yield file;
        },
      },
    });
    expect(inspectPasteClipboard(clipboard).mode).toBe("files");
  });

  it("detects image clipboard items", () => {
    const file = new File([new Uint8Array([1])], "image.png", {
      type: "image/png",
    });
    const clipboard = {
      files: { length: 0 },
      items: [
        {
          kind: "file",
          type: "image/png",
          getAsFile: () => file,
        },
      ],
      getData: () => "",
    } as unknown as DataTransfer;
    expect(inspectPasteClipboard(clipboard).mode).toBe("images");
  });

  it("parses file uri-list entries", () => {
    expect(parseUriList("file:///tmp/a.txt\n#comment\nfile:///tmp/b.txt")).toEqual([
      "file:///tmp/a.txt",
      "file:///tmp/b.txt",
    ]);
    const clipboard = {
      files: { length: 0 },
      items: [],
      getData: (type: string) =>
        type === "text/uri-list" ? "file:///tmp/a.txt" : "/tmp/a.txt",
    } as unknown as DataTransfer;
    expect(inspectPasteClipboard(clipboard).mode).toBe("uri-list");
  });

  it("stages valid files and rejects unsupported ones without silent drop", async () => {
    const good = new File([Buffer.from("hello")], "ok.txt", {
      type: "text/plain",
    });
    const bad = new File([Buffer.from("PDF")], "x.pdf", {
      type: "application/pdf",
    });
    const result = await stageFilesOntoDraft(emptyComposerDraft(), [good, bad]);
    expect(result.added).toBe(1);
    expect(result.draft.attachments).toHaveLength(1);
    expect(result.errors.some((e) => e.includes("application/pdf"))).toBe(true);
  });

  it("removes one staged attachment without touching text", async () => {
    const a = new File([Buffer.from("a")], "a.txt", { type: "text/plain" });
    const b = new File([Buffer.from("b")], "b.txt", { type: "text/plain" });
    const staged = await stageFilesOntoDraft(
      { text: "keep me", attachments: [] },
      [a, b],
    );
    expect(staged.draft.attachments).toHaveLength(2);
    const removed = removeDraftAttachment(
      staged.draft,
      staged.draft.attachments[0]!.id,
    );
    expect(removed.text).toBe("keep me");
    expect(removed.attachments).toHaveLength(1);
    expect(removed.attachments[0]?.name).toBe("b.txt");
  });

  it("allows attachments-only submit", () => {
    expect(canSubmitComposer({ text: "", attachments: [] })).toBe(false);
    expect(
      canSubmitComposer({
        text: "",
        attachments: [
          {
            id: "1",
            name: "a.txt",
            mime: "text/plain",
            size: 1,
            kind: "text",
            blob: new Blob(["x"]),
          },
        ],
      }),
    ).toBe(true);
    expect(canSubmitComposer({ text: "hi", attachments: [] })).toBe(true);
  });
});
