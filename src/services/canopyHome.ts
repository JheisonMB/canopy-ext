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

/**
 * Distro name from a WSL UNC path (`\\wsl.localhost\<distro>\...` or
 * `\\wsl$\<distro>\...`). Host match is case-insensitive; slashes may mix.
 */
export function parseWslUncDistro(homePath: string): string | undefined {
  const normalized = homePath.replace(/\//g, "\\");
  const match = /^\\\\wsl(?:\.localhost|\$)\\([^\\]+)/i.exec(normalized);
  const distro = match?.[1]?.trim();
  return distro || undefined;
}

function looksLikeWslUnc(homePath: string): boolean {
  const normalized = homePath.replace(/\//g, "\\");
  return /^\\\\wsl(?:\.localhost|\$)(?:\\|$)/i.test(normalized);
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

/** Convert a Windows or WSL UNC path to the Linux path inside the distro. */
export function windowsPathToWsl(windowsPath: string, distro?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "wsl.exe",
      wslArgs(distro, ["wslpath", "-u", windowsPath]),
      { timeout: WSL_TIMEOUT_MS, windowsHide: true },
      (error, stdout) => {
        const converted = stdout?.trim();
        if (error || !converted) {
          reject(error ?? new Error(`Could not convert ${windowsPath} with wslpath`));
          return;
        }
        resolve(converted);
      },
    );
  });
}

function windowsCanopyDir(): string {
  return path.win32.join(process.env.USERPROFILE || homedir(), ".canopy");
}

function homeFromOverride(settings: CanopyHomeSettings): CanopyHome {
  const dir = settings.home;
  if (process.platform !== "win32") return { dir };

  const uncDistro = parseWslUncDistro(dir);
  if (uncDistro) return { dir, wsl: { distro: uncDistro } };

  const distro = settings.wslDistro || undefined;
  if (looksLikeWslUnc(dir) && distro) return { dir, wsl: { distro } };
  if (distro) return { dir, wsl: { distro } };
  return { dir };
}

/** Uncached resolution. Exported so tests can inject settings. */
export async function locateCanopyHome(settings: CanopyHomeSettings): Promise<CanopyHome> {
  if (settings.home) return homeFromOverride(settings);
  if (process.platform !== "win32") return { dir: path.join(homedir(), ".canopy") };

  const windowsDir = windowsCanopyDir();
  if (existsSync(path.win32.join(windowsDir, "daemon.token"))) return { dir: windowsDir };

  const distro = settings.wslDistro || undefined;
  const wslDir = await wslCanopyDir(distro);
  if (wslDir && existsSync(path.win32.join(wslDir, "daemon.token"))) {
    return { dir: wslDir, wsl: { distro } };
  }
  return { dir: windowsDir };
}

/**
 * Cache a usable token, an explicit `canopy.home`, or a non-Windows home.
 * A win32 fallback because neither token existed must not be cached, so the
 * next Projects refresh can probe WSL again after the daemon starts.
 */
export function shouldCacheCanopyHome(home: CanopyHome, settings: CanopyHomeSettings): boolean {
  if (settings.home || process.platform !== "win32") return true;
  if (home.wsl) return true;
  return existsSync(path.win32.join(windowsCanopyDir(), "daemon.token"));
}

let cached: Promise<CanopyHome> | undefined;

export function resolveCanopyHome(): Promise<CanopyHome> {
  if (cached) return cached;
  const settings = readSettings();
  const pending = locateCanopyHome(settings).then(
    (home) => {
      if (!shouldCacheCanopyHome(home, settings) && cached === pending) {
        cached = undefined;
      }
      return home;
    },
    (err: unknown) => {
      if (cached === pending) cached = undefined;
      throw err;
    },
  );
  cached = pending;
  return pending;
}

export function resetCanopyHomeCache(): void {
  cached = undefined;
}
