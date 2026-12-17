import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { join } from "node:path";
import type { ConversationPage } from "@shared/protocol";
import { resolveSource, type Target } from "./source";

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
interface Saved extends ConversationPage { source?: string; suppressed?: boolean }
const month = 30 * 86400000;

async function commit(file: string, value: Saved) {
  const temp = file + ".tmp";
  try {
    await writeFile(temp, JSON.stringify(value), { mode: 0o600, flush: true });
    await rename(temp, file);
  } finally { await rm(temp, { force: true }); }
}

function empty(state: string, suppressed = false): Saved {
  return { epoch: randomUUID(), rows: [], first: 0, last: 0, state, suppressed };
}

async function prune(dir: string) {
  const names = await readdir(dir);
  // Only a writer holding the project lock can create a temporary batch.
  // Never publish one left by a crashed process.
  for (const name of names) {
    if (/^[a-f0-9]{64}\.json\.tmp$/.test(name)) await rm(join(dir, name), { force: true });
  }
  const entries = await Promise.all(names.filter(n => n.endsWith(".json")).map(async name => {
    const file = join(dir, name);
    return { file, ...await stat(file) };
  }));
  let bytes = 0;
  for (const entry of entries.sort((a,b) => b.mtimeMs - a.mtimeMs)) {
    if (Date.now() - entry.mtimeMs < month && bytes + entry.size < 100 * 1024 * 1024) {
      bytes += entry.size;
      continue;
    }
    const saved: Saved = JSON.parse(await readFile(entry.file, "utf8"));
    if (!saved.suppressed) await commit(entry.file, empty("Expired", true));
  }
}

async function acquire(lock: string) {
  for (let tries = 0; ; tries++) {
    try { await mkdir(lock); return; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || tries >= 20) throw error;
      const info = await stat(lock).catch(() => undefined);
      if (info && Date.now() - info.mtimeMs > 120000) {
        const abandoned = lock + randomUUID();
        try { await rename(lock, abandoned); await rm(abandoned, { recursive: true }); }
        catch { /* Another window recovered it. */ }
      }
      await delay(50);
    }
  }
}

export class Journal {
  constructor(private root: string, private source = resolveSource) {}

  async read(target: Target, before?: number, after?: number, remove = false): Promise<ConversationPage> {
    const { row } = target;
    const dir = join(this.root, hash(target.project));
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, hash([target.graph, row.execution_id, row.node_id, row.id]) + ".json");
    const lock = join(dir, ".lock");
    // Resolve before acquiring the project lock. Never let a stale poll overwrite a longer prefix.
    const prior = remove ? undefined : await stat(file).catch(() => undefined);
    const suppressed = prior && prior.size < 512 && JSON.parse(await readFile(file, "utf8")).suppressed;
    const capture = remove || suppressed ? undefined : await this.source(target).catch(() => undefined);
    await acquire(lock);
    try {
      if (remove) {
        const deleted = empty("Deleted · capture stopped", true);
        await commit(file, deleted);
        return deleted;
      }
      await prune(dir);
      let saved = { ...empty("Capture unavailable"), epoch: hash(file) };
      try { saved = JSON.parse(await readFile(file, "utf8")); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      if (!saved.suppressed) {
        if (!capture?.identity) {
          saved.state = capture?.state ?? "Reconnecting · source unavailable";
          if (saved.last) saved.state += " · showing saved history";
        } else if (saved.source && (saved.source !== hash(capture.identity) ||
            saved.rows.some(event => JSON.stringify(event) !== JSON.stringify(capture.rows[event.seq - 1])))) {
          saved.state = "History changed or truncated · showing saved history";
        } else {
          const rows = capture.rows;
          let bytes = 0;
          let first = rows.length;
          while (first && (bytes += Buffer.byteLength(JSON.stringify(rows[first-1])) + 1) < 10 * 1024 * 1024) first--;
          const state = capture.state + (first ? " · earlier messages truncated" : "");
          if (saved.last !== rows.length || saved.state !== state) {
            saved = { epoch: saved.epoch, rows: rows.slice(first), first: first + 1, last: rows.length, state, source: hash(capture.identity) };
            await commit(file, saved);
            await prune(dir);
          }
        }
      }
      const { first, last, state, epoch } = saved;
      const rows = after !== undefined ? saved.rows.filter(r => r.seq > after).slice(0, 50)
        : saved.rows.filter(r => before === undefined || r.seq < before).slice(-50);
      return { rows, first, last, state, epoch };
    } finally { await rm(lock, { recursive: true }); }
  }
}
