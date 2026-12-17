import { expect, it, vi } from "vitest";
import { WebviewPanelManager } from "../../src/views/webview/webviewPanelManager";

vi.mock("vscode", () => ({ EventEmitter: class {} }));

it("ignores foreign projects and delayed spec details after another disclosure opens", async () => {
  const post = vi.fn();
  let resolve!: (value: { id: string }) => void;
  const delayed = new Promise(done => { resolve = done; });
  const getSpecDetail = vi.fn().mockReturnValueOnce(delayed).mockResolvedValueOnce({ id: "new" });
  const host = new WebviewPanelManager({} as never, {} as never, {} as never,
    { getSpecDetail } as never, {} as never);
  host["panels"].set("p", { itemId: "p", messenger: { post } } as never);
  const open = (specId: string, projectHash = "p") =>
    host["handleMessage"]("p", { type: "requestSpecDetail", projectHash, specId });
  await open("foreign", "other");
  expect(getSpecDetail).not.toHaveBeenCalled();
  const first = open("old");
  await open("new");
  resolve({ id: "old" });
  await first;
  expect(post.mock.calls.map(([m]) => m)).toEqual([
    { type: "workspaceLoading", tab: "specDetail", projectHash: "p", loading: true },
    { type: "workspaceLoading", tab: "specDetail", projectHash: "p", loading: true },
    { type: "specDetail", projectHash: "p", spec: { id: "new" } },
    { type: "workspaceLoading", tab: "specDetail", projectHash: "p", loading: false },
  ]);
});

it("settles missing and rejected reads and allows retry for the same spec", async () => {
  const post = vi.fn();
  const getSpecDetail = vi.fn().mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ id: "b" });
  const host = new WebviewPanelManager({} as never, {} as never, {} as never,
    { getSpecDetail } as never, { warn: vi.fn() } as never);
  host["panels"].set("p", { itemId: "p", messenger: { post } } as never);
  for (const result of ["error", "error", "specDetail"]) {
    post.mockClear();
    await host["handleMessage"]("p", { type: "requestSpecDetail", projectHash: "p", specId: "b" });
    expect(post.mock.calls.map(([m]) => m.loading ?? m.type)).toEqual([true, result, false]);
  }
  expect(getSpecDetail.mock.calls).toEqual(Array(3).fill(["p", "b"]));
});

it("suppresses late errors and loading completion from a superseded request", async () => {
  let reject!: (error: Error) => void;
  const post = vi.fn();
  const getSpecDetail = vi.fn().mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }))
    .mockResolvedValueOnce({ id: "b" });
  const host = new WebviewPanelManager({} as never, {} as never, {} as never,
    { getSpecDetail } as never, { warn: vi.fn() } as never);
  host["panels"].set("p", { itemId: "p", messenger: { post } } as never);
  const open = (specId: string) => host["handleMessage"]("p", { type: "requestSpecDetail", projectHash: "p", specId });
  const old = open("a");
  await open("b");
  post.mockClear();
  reject(new Error("late"));
  await old;
  expect(post).not.toHaveBeenCalled();
});
