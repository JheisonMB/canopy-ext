import { expect, it, vi } from "vitest";
import type * as vscode from "vscode";
import { contributes } from "../../package.json";
import { COMMANDS, VIEWS, VIEW_CONTAINERS } from "../../src/constants";
import { openProjectChat, registerCommands, type CommandDeps } from "../../src/commands/registerCommands";
import { ActionRegistry, type ActionRegistryDeps } from "../../src/tools/actionRegistry";
import { ChatWebviewViewProvider } from "../../src/views/webview/chatWebviewViewProvider";
import type { ChatService } from "../../src/services/chatService";

const { handlers, focus, info } = vi.hoisted(() => ({
  handlers: new Map<string, (arg?: unknown) => Promise<void>>(),
  focus: vi.fn(),
  info: vi.fn(),
}));

vi.mock("vscode", () => ({
  commands: {
    registerCommand: (id: string, handler: (arg?: unknown) => Promise<void>) => handlers.set(id, handler),
    executeCommand: (id: string) => handlers.has(id) ? handlers.get(id)!() : focus(id),
  },
  window: { showInformationMessage: info },
  ConfigurationTarget: { Global: 1, Workspace: 2 },
}));

it("places Projects, Project Chat and General Chat in the Canopy Activity Bar only", () => {
  expect(VIEW_CONTAINERS.activityBar).toBe("canopy");
  expect(contributes.viewsContainers.activitybar).toContainEqual(expect.objectContaining({ id: "canopy" }));
  expect(contributes.viewsContainers).not.toHaveProperty("panel");
  expect(contributes.views).not.toHaveProperty("canopy-panel");
  expect([VIEWS.explorer, VIEWS.contextChat, VIEWS.generalChat]).toEqual([
    "canopy.explorer", "canopy.contextChat", "canopy.generalChat",
  ]);
  expect(contributes.views.canopy).toEqual([
    { id: VIEWS.explorer, name: "Projects" },
    { id: VIEWS.contextChat, name: "Project Chat", type: "webview" },
    { id: VIEWS.generalChat, name: "General Chat", type: "webview" },
  ]);
});

function setup() {
  vi.clearAllMocks();
  const ensureScope = vi.fn(scope => ({ ...scope, chatId: "active" }));
  const contextChat = new ChatWebviewViewProvider(
    {} as vscode.Uri, VIEWS.contextChat, { ensureScope } as unknown as ChatService,
    {} as CommandDeps["logger"], undefined,
  );
  const panelManager = {
    getActiveProject: vi.fn((): { hash: string; name: string } | undefined => ({ hash: "a", name: "A" })),
  };
  const projects = { getProject: vi.fn(), getItems: () => [{ id: "a", label: "A" }] };
  registerCommands({ panelManager, contextChat, projects } as unknown as CommandDeps);
  const registry = new ActionRegistry({
    logger: { info: vi.fn(), error: vi.fn() },
    projects,
    openContextChat: (id: string) => openProjectChat(panelManager, contextChat, id),
  } as unknown as ActionRegistryDeps);
  return { ensureScope, panelManager, registry };
}

it.each(["command", "MCP"])("%s ensures the active project before focusing only canopy.contextChat", async source => {
  const { registry, ensureScope } = setup();
  if (source === "command") await handlers.get(COMMANDS.openContextChat)!();
  else await registry.execute("canopy_open_context_chat", { itemId: "a" });
  expect(ensureScope).toHaveBeenCalledWith({ kind: "context", contextId: "a", label: "A" });
  expect(focus.mock.calls).toEqual([["canopy.contextChat.focus"]]);
  expect(ensureScope.mock.invocationCallOrder[0]).toBeLessThan(focus.mock.invocationCallOrder[0]);
});

it("focuses General Chat alone through MCP and the registered command", async () => {
  const { registry, ensureScope } = setup();
  await registry.execute("canopy_focus_general_chat", {});
  expect(focus.mock.calls).toEqual([["canopy.generalChat.focus"]]);
  expect(ensureScope).not.toHaveBeenCalled();
});

it("rejects inactive projects and guides users without an open project", async () => {
  const { registry, panelManager, ensureScope } = setup();
  await expect(registry.execute("canopy_open_context_chat", { itemId: "b" })).rejects.toThrow(/Open/);
  panelManager.getActiveProject.mockReturnValue(undefined);
  await handlers.get(COMMANDS.openContextChat)!();
  expect(info).toHaveBeenCalledWith(expect.stringMatching(/Open.*project/));
  expect(ensureScope).not.toHaveBeenCalled();
  expect(focus).not.toHaveBeenCalled();
});

it("opens items in Project Chat and restores context on explicit open", async () => {
  const { ensureScope } = setup();
  await handlers.get(COMMANDS.openItemChat)!({ project: { workdir_hash: "a" } });
  expect(ensureScope).toHaveBeenCalledWith({ kind: "item", itemId: "a", label: "A" });
  await handlers.get(COMMANDS.openContextChat)!();
  expect(ensureScope).toHaveBeenLastCalledWith({ kind: "context", contextId: "a", label: "A" });
  expect(focus.mock.calls).toEqual([["canopy.contextChat.focus"], ["canopy.contextChat.focus"]]);
});
