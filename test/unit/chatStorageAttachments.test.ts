import { describe, expect, it, vi } from "vitest";
import { ChatStorage } from "../../src/services/chatStorage";

describe("ChatStorage attachment validation", () => {
  it("loads messages with attachment metadata", () => {
    const storage = new ChatStorage(
      {
        get: () => ({
          version: 1,
          activeChatId: "c1",
          threads: [
            {
              id: "c1",
              title: "Chat 1",
              createdAt: 1,
              updatedAt: 2,
              messages: [
                {
                  id: "m1",
                  role: "user",
                  content: "",
                  timestamp: 1,
                  attachments: [
                    {
                      id: "a1",
                      name: "shot.png",
                      mime: "image/png",
                      size: 12,
                      kind: "image",
                      previewDataUrl: "data:image/png;base64,abc",
                    },
                  ],
                },
              ],
            },
          ],
        }),
        update: vi.fn(),
      },
      vi.fn(),
    );

    const loaded = storage.load("general");
    expect(loaded?.threads[0]?.messages[0]?.attachments?.[0]?.name).toBe(
      "shot.png",
    );
  });

  it("rejects stored attachment base64 blobs", () => {
    const report = vi.fn();
    const storage = new ChatStorage(
      {
        get: () => ({
          version: 1,
          activeChatId: "c1",
          threads: [
            {
              id: "c1",
              title: "Chat 1",
              createdAt: 1,
              updatedAt: 2,
              messages: [
                {
                  id: "m1",
                  role: "user",
                  content: "x",
                  timestamp: 1,
                  attachments: [
                    {
                      id: "a1",
                      name: "shot.png",
                      mime: "image/png",
                      size: 12,
                      kind: "image",
                      base64: "AAAA",
                    },
                  ],
                },
              ],
            },
          ],
        }),
        update: vi.fn(),
      },
      report,
    );

    expect(() => storage.load("general")).toThrow(/could not be opened/i);
    expect(report).toHaveBeenCalled();
  });
});
