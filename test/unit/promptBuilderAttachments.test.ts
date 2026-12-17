import { describe, expect, it } from "vitest";
import {
  buildCliPrompt,
  formatAttachmentSection,
} from "../../src/services/ai/promptBuilder";

describe("promptBuilder attachments", () => {
  it("lists absolute image paths and inlines text files", () => {
    const section = formatAttachmentSection([
      {
        id: "1",
        name: "shot.png",
        mime: "image/png",
        absolutePath: "/tmp/shot.png",
        kind: "image",
      },
      {
        id: "2",
        name: "note.txt",
        mime: "text/plain",
        absolutePath: "/tmp/note.txt",
        kind: "text",
        textContent: "nonce-99",
      },
    ]);
    expect(section).toContain("Attached images (read these files):");
    expect(section).toContain("/tmp/shot.png");
    expect(section).toContain("### file: note.txt");
    expect(section).toContain("nonce-99");
  });

  it("includes attachment section in the CLI prompt", () => {
    const prompt = buildCliPrompt({
      scope: { kind: "general" },
      messages: [
        {
          id: "u1",
          role: "user",
          content: "what is in the image?",
          timestamp: 1,
        },
      ],
      tools: [],
      attachmentFiles: [
        {
          id: "1",
          name: "shot.png",
          mime: "image/png",
          absolutePath: "/abs/shot.png",
          kind: "image",
        },
      ],
    });
    expect(prompt).toContain("what is in the image?");
    expect(prompt).toContain("/abs/shot.png");
  });
});
