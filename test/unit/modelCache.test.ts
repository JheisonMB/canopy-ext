import { describe, expect, it } from "vitest";
import {
  getFreshCacheEntry,
  MODEL_CACHE_TTL_MS,
  upsertCacheEntry,
  type ModelCacheState,
} from "../../src/services/ai/modelCache";

describe("modelCache", () => {
  it("returns a fresh cache entry", () => {
    const now = 1_000_000;
    const cache = upsertCacheEntry(
      {},
      "cursor",
      "agent",
      [{ id: "auto", label: "Auto" }],
      now,
    );
    expect(getFreshCacheEntry(cache, "cursor", "agent", now + 1_000)).toEqual(
      cache.cursor,
    );
  });

  it("expires after TTL", () => {
    const now = 1_000_000;
    const cache: ModelCacheState = upsertCacheEntry(
      {},
      "cursor",
      "agent",
      [{ id: "auto", label: "Auto" }],
      now,
    );
    expect(
      getFreshCacheEntry(
        cache,
        "cursor",
        "agent",
        now + MODEL_CACHE_TTL_MS + 1,
      ),
    ).toBeUndefined();
  });

  it("invalidates when command changes", () => {
    const cache = upsertCacheEntry(
      {},
      "cursor",
      "agent",
      [{ id: "auto", label: "Auto" }],
      Date.now(),
    );
    expect(getFreshCacheEntry(cache, "cursor", "cursor-agent")).toBeUndefined();
  });
});
