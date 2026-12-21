import { execFile } from "child_process";
import { existsSync } from "fs";
import { homedir } from "os";
import * as path from "path";

/** Resolved location of Canopy's data directory (the `.canopy` folder itself). */
export interface CanopyHome {
  dir: string;
  /** Set when the daemon lives in WSL: files must be read through `wsl.exe`. */
  wsl?: { distro?: string };
}

export interface CanopyHomeSettings {
  home: string;
  wslDistro: string;
}

export const CANOPY_HOME_HINT =
  "If Canopy runs in WSL, check the canopy.home and canopy.wslDistro settings.";

const WSL_TIMEOUT_MS = 5000;

const NO_SETTINGS: CanopyHomeSettings = { home: "", wslDistro: "" };
let readSettings: () => CanopyHomeSettings = () => NO_SETTINGS;

/**
 * The extension injects the reader of `canopy.home` / `canopy.wslDistro` at
 * activation, so this module stays free of `vscode` and loads in unit tests.
 */
export function setCanopyHomeSettingsReader(reader: () => CanopyHomeSettings): void {
  readSettings = reader;
  cached = undefined;
}

/** Argument list for `wsl.exe`, optionally targeting a named distribution. */
export function wslArgs(distro: string | undefined, command: string[]): string[] {
  return [...(distro ? ["-d", distro] : []), "-e", ...command];
}

function wslCanopyDir(distro: string | undefined): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      "wsl.exe",
      wslArgs(distro, ["sh", "-c", "wslpath -w \"$HOME/.canopy\""]),
      { timeout: WSL_TIMEOUT_MS, windowsHide: true },
      (error, stdout) => {
        resolve(error ? undefined : stdout.trim() || undefined);
      },
    );
  });
}

/** Uncached resolution. Exported so tests can inject settings. */
export async function locateCanopyHome(settings: CanopyHomeSettings): Promise<CanopyHome> {
  if (settings.home) return { dir: settings.home };
  if (process.platform !== "win32") return { dir: path.join(homedir(), ".canopy") };

  const windowsDir = path.win32.join(process.env.USERPROFILE || homedir(), ".canopy");
  if (existsSync(path.win32.join(windowsDir, "daemon.token"))) return { dir: windowsDir };

  const distro = settings.wslDistro || undefined;
  const wslDir = await wslCanopyDir(distro);
  if (wslDir && existsSync(path.win32.join(wslDir, "daemon.token"))) {
    return { dir: wslDir, wsl: { distro } };
  }
  return { dir: windowsDir };
}

let cached: Promise<CanopyHome> | undefined;

export function resolveCanopyHome(): Promise<CanopyHome> {
  cached ??= locateCanopyHome(readSettings());
  return cached;
}

export function resetCanopyHomeCache(): void {
  cached = undefined;
}
