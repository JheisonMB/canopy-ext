import { runCli } from "./cliRunner";
import type { AiModelOption, AiProviderChoice } from "@shared/protocol";
import type { AiConfig } from "./types";

const CODEX_FALLBACK_MODELS: AiModelOption[] = [
  { id: "", label: "Default" },
  { id: "gpt-5.1-codex", label: "GPT-5.1 Codex" },
  { id: "gpt-5.1", label: "GPT-5.1" },
  { id: "o3", label: "o3" },
  { id: "o4-mini", label: "o4-mini" },
  { id: "gpt-4.1", label: "GPT-4.1" },
];

export async function listModelsForProvider(
  provider: Exclude<AiProviderChoice, "auto">,
  config: AiConfig,
  cwd: string,
): Promise<AiModelOption[]> {
  if (provider === "cursor") {
    return listCursorModels(config.cursor.command, cwd);
  }
  return listCodexModels();
}

async function listCursorModels(
  command: string,
  cwd: string,
): Promise<AiModelOption[]> {
  try {
    const result = await runCli({
      command,
      args: ["models"],
      cwd,
      timeoutMs: 20_000,
    });
    const models = parseCursorModels(result.stdout || result.stderr);
    if (models.length === 0) {
      return [{ id: "", label: "Default" }, { id: "auto", label: "Auto" }];
    }
    if (!models.some((m) => m.id === "")) {
      models.unshift({ id: "", label: "Default" });
    }
    return models;
  } catch {
    return [{ id: "", label: "Default" }, { id: "auto", label: "Auto" }];
  }
}

async function listCodexModels(): Promise<AiModelOption[]> {
  // Codex CLI has no stable non-interactive model listing yet.
  return CODEX_FALLBACK_MODELS.map((m) => ({ ...m }));
}

export function parseCursorModels(output: string): AiModelOption[] {
  const models: AiModelOption[] = [];
  const seen = new Set<string>();
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.toLowerCase().startsWith("available models")) {
      continue;
    }
    const match = /^(\S+)\s+-\s+(.+)$/.exec(line);
    if (!match) {
      continue;
    }
    const id = match[1].trim();
    const label = match[2].trim();
    if (!id || seen.has(id)) {
      continue;
    }
    seen.add(id);
    models.push({ id, label });
  }
  return models;
}

export function selectedModelForConfig(config: AiConfig): string {
  if (config.provider === "codex") {
    return config.codex.model;
  }
  if (config.provider === "cursor") {
    return config.cursor.model;
  }
  // auto: prefer first enabled provider's model
  for (const id of config.fallbackOrder) {
    if (id === "cursor" && config.cursor.enabled) {
      return config.cursor.model;
    }
    if (id === "codex" && config.codex.enabled) {
      return config.codex.model;
    }
  }
  return config.cursor.model || config.codex.model;
}
