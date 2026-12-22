import { homedir } from "os";
import { join } from "path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  locateCanopyHome,
  resetCanopyHomeCache,
  resolveCanopyHome,
  setCanopyHomeSettingsReader,
} from "../../src/services/canopyHome";

const h = vi.hoisted(() => ({
  settings: { home: "", wslDistro: "" } as Record<string, string>,
  existing: new Set<string>(),
  execFile: vi.fn(),
}));

vi.mock("child_process", () => ({ execFile: h.execFile }));

vi.mock("fs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("fs")>()),
  existsSync: (p: string) => h.existing.has(p),
}));

const WIN_HOME = "C:\\Users\\me";
const WIN_CANOPY = "C:\\Users\\me\\.canopy";
const WSL_CANOPY = "\\\\wsl.localhost\\Ubuntu\\home\\me\\.canopy";
const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");
const originalUserProfile = process.env.USERPROFILE;

function setPlatform(value: NodeJS.Platform) {
  Object.defineProperty(process, "platform", { value });
}

/** Simulates `wsl.exe` answering `wslpath -w` with `output`, or failing when output is undefined. */
function wslAnswers(output: string | undefined) {
  h.execFile.mockImplementation((_file: string, _args: string[], _opts: unknown, cb: (...a: unknown[]) => void) => {
    if (output === undefined) cb(new Error("wsl.exe failed"), "", "");
    else cb(null, output, "");
  });
}

beforeEach(() => {
  h.settings.home = "";
  h.settings.wslDistro = "";
  h.existing.clear();
  h.execFile.mockReset();
  setCanopyHomeSettingsReader(() => ({ home: h.settings.home, wslDistro: h.settings.wslDistro }));
  setPlatform("win32");
  process.env.USERPROFILE = WIN_HOME;
});

afterEach(() => {
  resetCanopyHomeCache();
  if (originalPlatform) Object.defineProperty(process, "platform", originalPlatform);
  if (originalUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = originalUserProfile;
});

it("uses a native canopy.home directory when wslDistro is empty", async () => {
  h.settings.home = "D:\\custom\\.canopy";
  expect(await resolveCanopyHome()).toEqual({ dir: "D:\\custom\\.canopy" });
  expect(h.execFile).not.toHaveBeenCalled();
});

it("treats a wsl.localhost canopy.home path as a WSL install", async () => {
  h.settings.home = "\\\\wsl.localhost\\Ubuntu\\home\\me\\.canopy";
  expect(await resolveCanopyHome()).toEqual({
    dir: "\\\\wsl.localhost\\Ubuntu\\home\\me\\.canopy",
    wsl: { distro: "Ubuntu" },
  });
  expect(h.execFile).not.toHaveBeenCalled();
});

it("treats a wsl$ canopy.home path as a WSL install", async () => {
  h.settings.home = "\\\\wsl$\\Ubuntu-24.04\\home\\me\\.canopy";
  expect(await locateCanopyHome({ home: h.settings.home, wslDistro: "" })).toEqual({
    dir: "\\\\wsl$\\Ubuntu-24.04\\home\\me\\.canopy",
    wsl: { distro: "Ubuntu-24.04" },
  });
});

it("parses mixed-slash WSL UNC canopy.home paths case-insensitively", async () => {
  expect(
    await locateCanopyHome({
      home: "//WSL.LOCALHOST/Ubuntu/home/me/.canopy",
      wslDistro: "",
    }),
  ).toEqual({
    dir: "//WSL.LOCALHOST/Ubuntu/home/me/.canopy",
    wsl: { distro: "Ubuntu" },
  });
});

it("marks a non-UNC canopy.home as WSL when wslDistro is set on Windows", async () => {
  expect(
    await locateCanopyHome({ home: "D:\\custom\\.canopy", wslDistro: "Ubuntu" }),
  ).toEqual({
    dir: "D:\\custom\\.canopy",
    wsl: { distro: "Ubuntu" },
  });
  expect(h.execFile).not.toHaveBeenCalled();
});

it("uses the home directory on non-Windows platforms without probing WSL", async () => {
  setPlatform("linux");
  expect(await locateCanopyHome({ home: "", wslDistro: "" })).toEqual({
    dir: join(homedir(), ".canopy"),
  });
  expect(h.execFile).not.toHaveBeenCalled();
});

it("prefers a native Windows install that has a daemon token", async () => {
  h.existing.add(`${WIN_CANOPY}\\daemon.token`);
  expect(await locateCanopyHome({ home: "", wslDistro: "" })).toEqual({ dir: WIN_CANOPY });
  expect(h.execFile).not.toHaveBeenCalled();
});

it("detects the daemon in the WSL home when Windows has no token", async () => {
  h.existing.add(`${WSL_CANOPY}\\daemon.token`);
  wslAnswers(`${WSL_CANOPY}\n`);
  expect(await locateCanopyHome({ home: "", wslDistro: "" })).toEqual({
    dir: WSL_CANOPY,
    wsl: { distro: undefined },
  });
});

it("passes the configured distribution to wsl.exe without a shell", async () => {
  h.existing.add(`${WSL_CANOPY}\\daemon.token`);
  wslAnswers(`${WSL_CANOPY}\n`);
  const result = await locateCanopyHome({ home: "", wslDistro: "Ubuntu-24.04" });
  expect(result).toEqual({ dir: WSL_CANOPY, wsl: { distro: "Ubuntu-24.04" } });
  expect(h.execFile).toHaveBeenCalledWith(
    "wsl.exe",
    ["-d", "Ubuntu-24.04", "-e", "sh", "-c", 'wslpath -w "$HOME/.canopy"'],
    expect.objectContaining({ timeout: 5000 }),
    expect.any(Function),
  );
});

it("omits -d when no distribution is configured", async () => {
  wslAnswers(undefined);
  await locateCanopyHome({ home: "", wslDistro: "" });
  expect(h.execFile.mock.calls[0][1]).toEqual(["-e", "sh", "-c", 'wslpath -w "$HOME/.canopy"']);
});

it("falls back to the Windows home so the missing-token error still names a path", async () => {
  wslAnswers(undefined);
  expect(await locateCanopyHome({ home: "", wslDistro: "" })).toEqual({ dir: WIN_CANOPY });
});

it("falls back when wsl.exe answers but the token is not there", async () => {
  wslAnswers(`${WSL_CANOPY}\n`);
  expect(await locateCanopyHome({ home: "", wslDistro: "" })).toEqual({ dir: WIN_CANOPY });
});

it("does not cache a no-token Windows fallback, and finds WSL after the daemon starts", async () => {
  wslAnswers(undefined);
  expect(await resolveCanopyHome()).toEqual({ dir: WIN_CANOPY });

  h.existing.add(`${WSL_CANOPY}\\daemon.token`);
  wslAnswers(`${WSL_CANOPY}\n`);
  expect(await resolveCanopyHome()).toEqual({
    dir: WSL_CANOPY,
    wsl: { distro: undefined },
  });
});

it("caches the resolution until resetCanopyHomeCache is called", async () => {
  h.existing.add(`${WIN_CANOPY}\\daemon.token`);
  await resolveCanopyHome();
  await resolveCanopyHome();
  expect(h.execFile).not.toHaveBeenCalled();
  h.settings.home = "E:\\other";
  expect((await resolveCanopyHome()).dir).toBe(WIN_CANOPY);
  resetCanopyHomeCache();
  expect((await resolveCanopyHome()).dir).toBe("E:\\other");
});
