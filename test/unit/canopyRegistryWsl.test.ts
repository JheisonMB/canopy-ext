import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readProjectRegistry } from "../../src/services/canopyClient";

const h = vi.hoisted(() => ({
  execFile: vi.fn(),
  spawn: vi.fn(),
}));

vi.mock("child_process", () => ({
  execFile: h.execFile,
  spawn: h.spawn,
}));

const UNC_DB = "\\\\wsl.localhost\\Ubuntu\\home\\custom\\.canopy\\background_agents.db";
const LINUX_DB = "/home/custom/.canopy/background_agents.db";

function fakeChild(stdout: string) {
  const child = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
  };
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  queueMicrotask(() => {
    child.stdout.emit("data", Buffer.from(stdout));
    child.emit("close", 0);
  });
  return child;
}

beforeEach(() => {
  h.execFile.mockReset();
  h.spawn.mockReset();
  h.execFile.mockImplementation(
    (_file: string, args: string[], _opts: unknown, cb: (...a: unknown[]) => void) => {
      if (args.includes("wslpath") && args.includes("-u")) {
        cb(null, `${LINUX_DB}\n`, "");
        return;
      }
      cb(new Error(`unexpected execFile ${args.join(" ")}`), "", "");
    },
  );
  h.spawn.mockImplementation(() => fakeChild("[]"));
});

afterEach(() => {
  vi.clearAllMocks();
});

it("opens a WSL canopy.home override inside the distro, not via --wsl-home", async () => {
  await expect(
    readProjectRegistry(UNC_DB, { distro: "Ubuntu" }),
  ).resolves.toEqual([]);

  expect(h.execFile).toHaveBeenCalledWith(
    "wsl.exe",
    ["-d", "Ubuntu", "-e", "wslpath", "-u", UNC_DB],
    expect.objectContaining({ timeout: 5000 }),
    expect.any(Function),
  );
  expect(h.spawn).toHaveBeenCalledWith(
    "wsl.exe",
    ["-d", "Ubuntu", "-e", "python3", "-c", expect.any(String), LINUX_DB],
    expect.objectContaining({ windowsHide: true }),
  );
  const pythonArgs = h.spawn.mock.calls[0][1] as string[];
  expect(pythonArgs).not.toContain("--wsl-home");
});

it("passes an already-Linux WSL registry path through without wslpath", async () => {
  await expect(
    readProjectRegistry(LINUX_DB, { distro: "Ubuntu" }),
  ).resolves.toEqual([]);

  expect(h.execFile).not.toHaveBeenCalled();
  expect(h.spawn.mock.calls[0][1]).toEqual([
    "-d",
    "Ubuntu",
    "-e",
    "python3",
    "-c",
    expect.any(String),
    LINUX_DB,
  ]);
});
