import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatScope } from "@shared/protocol";
import {
  ActionRegistry,
  type ChatTabsPort,
} from "../../src/tools/actionRegistry";
import type { Logger } from "../../src/output/logger";

vi.mock("vscode", () => ({
  window: {
    showOpenDialog: vi.fn(),
  },
  commands: { executeCommand: vi.fn() },
  Uri: { file: (p: string) => ({ fsPath: p }) },
  ConfigurationTarget: { Global: 1, Workspace: 2 },
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: vi.fn(),
      update: vi.fn(),
      inspect: vi.fn(),
    })),
  },
}));

function mockLogger(): Logger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    show: vi.fn(),
    dispose: vi.fn(),
  } as unknown as Logger;
}

function makeRegistry(chatTabs?: Partial<ChatTabsPort>) {
  const registry = new ActionRegistry({
    logger: mockLogger(),
    projects: {
      getProjects: () => [],
      addProject: vi.fn(),
      removeProject: vi.fn(),
    } as never,
    overview: { getOverview: () => undefined } as never,
    revealTreeItem: vi.fn(),
    openWebview: vi.fn(),
    openContextChat: vi.fn(),
    refresh: vi.fn(),
  });
  if (chatTabs) {
    registry.setChatTabs({
      createChat: vi.fn(),
      stopChat: vi.fn(),
      selectChat: vi.fn(),
      listThreads: vi.fn().mockReturnValue([]),
      getActiveChatId: vi.fn().mockReturnValue(""),
      deleteChat: vi.fn(),
      ...chatTabs,
    } as ChatTabsPort);
  }
  return registry;
}

describe("canopy_close_other_chats", () => {
  const invokingScope: ChatScope = {
    kind: "context",
    contextId: "proj",
    label: "Proj",
    chatId: "keep-me",
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("is listed with riskLevel confirm", () => {
    const tool = makeRegistry().getTool("canopy_close_other_chats");
    expect(tool?.riskLevel).toBe("confirm");
    expect(tool?.name).toBe("canopy_close_other_chats");
  });

  it("fails clearly without invokingScope", async () => {
    const closeOtherChats = vi.fn();
    const registry = makeRegistry({ closeOtherChats });
    await expect(
      registry.execute("canopy_close_other_chats", {}),
    ).rejects.toThrow(/invoking chat scope/);
    expect(closeOtherChats).not.toHaveBeenCalled();
  });

  it("fails when chat tabs are not bound", async () => {
    const registry = makeRegistry();
    await expect(
      registry.execute("canopy_close_other_chats", {}, { invokingScope }),
    ).rejects.toThrow(/not bound/);
  });

  it("keeps invoking thread when keepChatId omitted", async () => {
    const closeOtherChats = vi.fn().mockReturnValue({
      keptId: "keep-me",
      closedCount: 2,
      message: 'Closed 2 other chat(s). Kept “Chat 1” (keep-me).',
    });
    const registry = makeRegistry({ closeOtherChats });
    const message = await registry.execute(
      "canopy_close_other_chats",
      {},
      { invokingScope },
    );
    expect(closeOtherChats).toHaveBeenCalledWith(invokingScope, undefined);
    expect(message).toMatch(/Closed 2/);
  });

  it("passes explicit keepChatId", async () => {
    const closeOtherChats = vi.fn().mockReturnValue({
      keptId: "other",
      closedCount: 1,
      message: "Closed 1 other chat(s). Kept “Chat 2” (other).",
    });
    const registry = makeRegistry({ closeOtherChats });
    await registry.execute(
      "canopy_close_other_chats",
      { keepChatId: "other" },
      { invokingScope },
    );
    expect(closeOtherChats).toHaveBeenCalledWith(invokingScope, "other");
  });
});
