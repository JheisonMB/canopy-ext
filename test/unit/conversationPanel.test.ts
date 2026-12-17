import { expect, it, vi } from "vitest";
import { WebviewPanelManager } from "../../src/views/webview/webviewPanelManager";

const { confirm, notify } = vi.hoisted(() => ({ confirm: vi.fn(), notify: vi.fn() }));
vi.mock("vscode", () => ({ EventEmitter: class {}, window: { showWarningMessage: confirm, showErrorMessage: notify } }));

function setup() {
  const post = vi.fn();
  const read = vi.fn().mockResolvedValue({ state: "Saved", rows: [] });
  const reader = { target: (id: string) => {
    if (id !== "a") throw new Error("foreign");
    return { path: "/p", row: { node_id: "n", execution_id: "run" } };
  } };
  const host = new WebviewPanelManager({} as never, { getProject: () => ({ path: "/p" }) } as never,
    {} as never, {} as never, {} as never, { read } as never);
  const scope = { projectHash: "p", graphId: "g", generation: "w", sequence: 1,
    nodeId: "n", executionId: "run", attemptId: "a" };
  host["panels"].set("p", { panel: { visible: true }, messenger: { post },
    steps: { generation: "w", graphId: "g", reader } } as never);
  const send = (change: Partial<typeof scope>) =>
    host["handleMessage"]("p", { type: "readConversation", ...scope, ...change });
  return { send, post, read, host, remove: () => host["handleMessage"]("p", { type: "deleteConversation", ...scope }) };
}

it("only notifies for a failed deletion and keeps cancellation read failures retryable as reads", async () => {
  const { read, post, remove, send } = setup();
  read.mockRejectedValue(new Error("private path"));
  await send({});
  await remove();
  expect(post).toHaveBeenLastCalledWith(expect.objectContaining({ retryDelete: false, error: "Reconnecting · recording unavailable" }));
  expect(notify).not.toHaveBeenCalled();
  confirm.mockResolvedValueOnce("Delete");
  await remove();
  expect(read.mock.calls.map(args => args[3])).toEqual([false, false, true]);
  expect(post).toHaveBeenLastCalledWith(expect.objectContaining({ retryDelete: true, error: undefined }));
  expect(notify.mock.calls).toEqual([["Deletion failed · retry"]]);
});

it("rejects foreign scopes and discards a pending page when its watch closes", async () => {
  const { send, post, read, host } = setup();
  for (const change of [{projectHash:"q"}, {graphId:"other"}, {nodeId:"other"}, {generation:"stale"},
    {executionId:"foreign"}, {attemptId:"unknown"}, {sequence:-1}]) await send(change);
  expect(read).not.toHaveBeenCalled();
  post.mockClear();
  await send({});
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type:"conversationPage", page:{state:"Saved",rows:[]} }));
  post.mockClear();
  const pending = send({sequence:2});
  await host["handleMessage"]("p", { type:"closeSteps", generation:"w" });
  await pending;
  expect(post).not.toHaveBeenCalled();
});
