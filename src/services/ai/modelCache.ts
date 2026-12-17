import type * as vscode from "vscode";
import type { AiModelOption } from "@shared/protocol";
import type { AiProviderId } from "./types";

export const MODEL_CACHE_TTL_MS = 3 * 60 * 60 * 1000; // 3 hours
export const MODEL_CACHE_STATE_KEY = "canopy.ai.modelCache.v1";

export interface ProviderModelCacheEntry {
  command: string;
  fetchedAt: number;
  models: AiModelOption[];
}

export type ModelCacheState = Partial<Record<AiProviderId, ProviderModelCacheEntry>>;

export function readModelCache(
  state: vscode.Memento,
): ModelCacheState {
  const raw = state.get<ModelCacheState>(MODEL_CACHE_STATE_KEY);
  if (!raw || typeof raw !== "object") {
    return {};
  }
  return raw;
}

export async function writeModelCache(
  state: vscode.Memento,
  cache: ModelCacheState,
): Promise<void> {
  await state.update(MODEL_CACHE_STATE_KEY, cache);
}

export function getFreshCacheEntry(
  cache: ModelCacheState,
  provider: AiProviderId,
  command: string,
  now = Date.now(),
): ProviderModelCacheEntry | undefined {
  const entry = cache[provider];
  if (!entry) {
    return undefined;
  }
  if (entry.command !== command) {
    return undefined;
  }
  if (!Array.isArray(entry.models) || entry.models.length === 0) {
    return undefined;
  }
  if (now - entry.fetchedAt > MODEL_CACHE_TTL_MS) {
    return undefined;
  }
  return entry;
}

export function upsertCacheEntry(
  cache: ModelCacheState,
  provider: AiProviderId,
  command: string,
  models: AiModelOption[],
  now = Date.now(),
): ModelCacheState {
  return {
    ...cache,
    [provider]: {
      command,
      fetchedAt: now,
      models,
    },
  };
}
