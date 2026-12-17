import * as vscode from "vscode";
import { SETTINGS } from "../constants";

const KNOWN_KEYS = new Set<string>(Object.values(SETTINGS));

export type SettingsTarget = "global" | "workspace";

export interface SettingEntry {
  key: string;
  value: unknown;
  defaultValue: unknown;
  type?: string | string[];
  description?: string;
  enum?: unknown[];
}

export function listCanopySettings(): SettingEntry[] {
  const config = vscode.workspace.getConfiguration();
  const inspected = vscode.workspace.getConfiguration("canopy");
  const props = readContributedProperties();
  const keys = new Set<string>([...KNOWN_KEYS, ...Object.keys(props)]);

  return [...keys]
    .sort((a, b) => a.localeCompare(b))
    .map((key) => {
      const meta = props[key] ?? {};
      const relative = key.startsWith("canopy.") ? key.slice("canopy.".length) : key;
      const detail = inspected.inspect(relative);
      return {
        key,
        value: config.get(key),
        defaultValue: detail?.defaultValue ?? meta.default,
        type: meta.type,
        description: meta.description ?? meta.markdownDescription,
        enum: meta.enum,
      };
    });
}

export function getCanopySetting(key: string): SettingEntry {
  const normalized = normalizeKey(key);
  assertCanopyKey(normalized);
  const entry = listCanopySettings().find((item) => item.key === normalized);
  if (!entry) {
    throw new Error(`Unknown Canopy setting: ${normalized}`);
  }
  return entry;
}

export async function setCanopySetting(
  key: string,
  value: unknown,
  target: SettingsTarget = "global",
): Promise<SettingEntry> {
  const normalized = normalizeKey(key);
  assertCanopyKey(normalized);
  const relative = normalized.slice("canopy.".length);
  const config = vscode.workspace.getConfiguration("canopy");
  const meta = readContributedProperties()[normalized];
  const coerced = coerceSettingValue(value, meta);

  await config.update(
    relative,
    coerced,
    target === "workspace"
      ? vscode.ConfigurationTarget.Workspace
      : vscode.ConfigurationTarget.Global,
  );

  return getCanopySetting(normalized);
}

export function formatSettingsSnapshot(entries: SettingEntry[] = listCanopySettings()): string {
  const lines = ["Canopy extension settings:"];
  for (const entry of entries) {
    const desc = entry.description ? ` — ${entry.description}` : "";
    lines.push(
      `- ${entry.key} = ${JSON.stringify(entry.value)}${desc}`,
    );
  }
  return lines.join("\n");
}

function normalizeKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) {
    throw new Error("Setting key is required");
  }
  return trimmed.startsWith("canopy.") ? trimmed : `canopy.${trimmed}`;
}

function assertCanopyKey(key: string): void {
  if (!key.startsWith("canopy.")) {
    throw new Error(`Refusing non-Canopy setting: ${key}`);
  }
  const known = KNOWN_KEYS.has(key) || key in readContributedProperties();
  if (!known) {
    throw new Error(
      `Unknown Canopy setting: ${key}. Use canopy_list_settings to see allowed keys.`,
    );
  }
}

function coerceSettingValue(
  value: unknown,
  meta: ContributionProperty | undefined,
): unknown {
  if (value === null) {
    return undefined;
  }
  if (!meta?.type) {
    return value;
  }
  const types = Array.isArray(meta.type) ? meta.type : [meta.type];
  if (types.includes("boolean")) {
    if (typeof value === "boolean") {
      return value;
    }
    if (value === "true" || value === "false") {
      return value === "true";
    }
  }
  if (types.includes("number") && typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (!Number.isNaN(n)) {
      return n;
    }
  }
  if (types.includes("array") && typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return value.split(",").map((part) => part.trim()).filter(Boolean);
    }
  }
  if (meta.enum && !meta.enum.includes(value)) {
    throw new Error(
      `Invalid value ${JSON.stringify(value)}. Allowed: ${meta.enum
        .map((v) => JSON.stringify(v))
        .join(", ")}`,
    );
  }
  return value;
}

interface ContributionProperty {
  type?: string | string[];
  default?: unknown;
  description?: string;
  markdownDescription?: string;
  enum?: unknown[];
}

function readContributedProperties(): Record<string, ContributionProperty> {
  const ext = vscode.extensions.getExtension("lobo1111.canopy-ext");
  const props = ext?.packageJSON?.contributes?.configuration?.properties;
  if (!props || typeof props !== "object") {
    return {};
  }
  return props as Record<string, ContributionProperty>;
}
