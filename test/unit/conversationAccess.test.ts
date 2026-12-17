import { describe, expect, it, vi } from "vitest";
import { canUseConversation } from "../../src/services/conversation/access";
import { ConversationService } from "../../src/services/conversation/service";
import type { CanopyClient } from "../../src/services/canopyClient";
import type { ProjectService } from "../../src/services/projectService";

describe("canUseConversation", () => {
  const supported = [undefined, "", "wsl"];
  const unsupported = ["WSL", "ssh-remote", "codespaces", "dev-container", "unknown"];

  it.each(supported)("allows trusted file storage with remote %j", remoteName => {
    expect(canUseConversation({ isTrusted: true, remoteName, storageScheme: "file" })).toBe(true);
  });

  it.each(unsupported)("blocks remote %j even with trusted file storage", remoteName => {
    expect(canUseConversation({ isTrusted: true, remoteName, storageScheme: "file" })).toBe(false);
  });

  it.each([...supported, ...unsupported])("requires trust with remote %j", remoteName => {
    expect(canUseConversation({ isTrusted: false, remoteName, storageScheme: "file" })).toBe(false);
  });

  it.each(supported)("requires file storage with remote %j", remoteName => {
    expect(canUseConversation({ isTrusted: true, remoteName, storageScheme: "vscode-remote" })).toBe(false);
  });
});

it("blocks Conversation reads and polling on SSH", async () => {
  vi.useFakeTimers();
  const trackedProjects = vi.fn(() => []);
  const trusted = vi.fn(() => canUseConversation({
    isTrusted: true, remoteName: "ssh-remote", storageScheme: "file",
  }));
  const service = new ConversationService("unused", {} as CanopyClient,
    { trackedProjects } as unknown as ProjectService, trusted);
  try {
    await expect(service.read({
      project: "project", path: "unused", graph: "graph", name: "Graph",
      row: { id: "attempt", node_id: "node", node_name: "Node", status: "running" },
    })).resolves.toEqual({
      rows: [], first: 0, last: 0, epoch: "", state: "Local trusted workspace required",
    });
    trusted.mockClear();
    await vi.advanceTimersByTimeAsync(3000);
    expect(trusted).toHaveBeenCalled();
    expect(trackedProjects).not.toHaveBeenCalled();
  } finally {
    service.dispose();
    vi.useRealTimers();
  }
});
