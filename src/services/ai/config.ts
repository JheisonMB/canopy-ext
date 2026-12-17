import * as vscode from "vscode";
import type {
  AiConfig,
  AiProviderChoice,
  AiProviderCliConfig,
  AiProviderId,
} from "./types";

const DEFAULT_FALLBACK_ORDER: AiProviderId[] = ["cursor", "codex"];

export function readAiConfig(
  config: vscode.WorkspaceConfiguration = vscode.workspace.getConfiguration("canopy"),
): AiConfig {
  return {
    enabled: config.get<boolean>("ai.enabled", true),
    provider: normalizeProviderChoice(config.get<string>("ai.provider", "auto")),
    autoFallback: config.get<boolean>("ai.autoFallback", true),
    fallbackOrder: normalizeFallbackOrder(
      config.get<string[]>("ai.fallbackOrder", DEFAULT_FALLBACK_ORDER),
    ),
    timeoutMs: Math.max(1000, config.get<number>("ai.timeoutMs", 120_000)),
    cursor: readCliConfig(config, "cursor", "agent"),
    codex: readCliConfig(config, "codex", "codex"),
  };
}

export function onAiConfigChange(
  listener: (config: AiConfig) => void,
): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration((event) => {
    if (!event.affectsConfiguration("canopy.ai")) {
      return;
    }
    listener(readAiConfig());
  });
}

function readCliConfig(
  config: vscode.WorkspaceConfiguration,
  id: AiProviderId,
  defaultCommand: string,
): AiProviderCliConfig {
  return {
    enabled: config.get<boolean>(`ai.${id}.enabled`, true),
    command: (config.get<string>(`ai.${id}.command`, defaultCommand) || defaultCommand).trim(),
    model: (config.get<string>(`ai.${id}.model`, "") ?? "").trim(),
    extraArgs: normalizeStringArray(config.get<string[]>(`ai.${id}.extraArgs`, [])),
  };
}

function normalizeProviderChoice(value: string): AiProviderChoice {
  if (value === "cursor" || value === "codex" || value === "auto") {
    return value;
  }
  return "auto";
}

function normalizeFallbackOrder(values: string[]): AiProviderId[] {
  const seen = new Set<AiProviderId>();
  const order: AiProviderId[] = [];
  for (const value of values) {
    if ((value === "cursor" || value === "codex") && !seen.has(value)) {
      seen.add(value);
      order.push(value);
    }
  }
  for (const fallback of DEFAULT_FALLBACK_ORDER) {
    if (!seen.has(fallback)) {
      order.push(fallback);
    }
  }
  return order;
}

function normalizeStringArray(values: string[] | undefined): string[] {
  if (!Array.isArray(values)) {
    return [];
  }
  return values.map((v) => String(v)).filter((v) => v.length > 0);
}
