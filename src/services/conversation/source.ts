import { records } from "./jsonl";
import { createHash } from "node:crypto";
import { readdir, realpath, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { runningStep, pendingStep, type ConversationEvent } from "@shared/protocol";
import type { CanopyNodeRunRecord } from "../canopyClient";
import { redact } from "./sanitize";

export interface Target {
  project: string;
  path: string;
  graph: string;
  name: string;
  spec?: string;
  row: CanopyNodeRunRecord;
  competing?: boolean;
}

export function conflicts(row: CanopyNodeRunRecord, other: CanopyNodeRunRecord) {
  if (row.id === other.id) return false;
  if (row.session_id ? row.session_id !== other.session_id : row.node_name !== other.node_name) return false;
  const start = (r: CanopyNodeRunRecord) => Date.parse(r.started_at ?? "");
  const end = (r: CanopyNodeRunRecord) => r.completed_at ? Date.parse(r.completed_at) : Infinity;
  return !(start(row) > end(other) || start(other) > end(row));
}

export type Capture = { rows: ConversationEvent[]; state: string; identity?: string };
type RecordData = Record<string, unknown>;
function object(value: unknown): RecordData {
  return value && typeof value === "object" ? value as RecordData : {};
}

function content(value: unknown) {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value.map(object).filter(b => ["text", "input_text", "output_text"].includes(String(b.type)))
    .map(b => typeof b.text === "string" ? b.text : "").join("");
}

async function* files(root: string, depth = 0): AsyncGenerator<string> {
  if (depth > 6 || await realpath(root) !== root) return;
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) yield* files(path, depth + 1);
    else if (entry.isFile() && path.endsWith(".jsonl")) yield path;
  }
}

function matchesPrompt(text: string, target: Target) {
  const match = /^# \[GRAPH CONTEXT\]\s*<graph>\s*<name>([^<]+)<\/name>\s*<spec>([^<]+)<\/spec>\s*<node>([^<]+)<\/node>\s*<workdir>([^<]+)<\/workdir>\s*<\/graph>/.exec(text);
  return match && match[1] === target.name && match[2] === target.spec &&
    match[3] === target.row.node_name && match[4] === target.path;
}

// Cursor CLI writes one directory per agent. Its workspace store is keyed by
// md5(canonical cwd). Require the daemon-supplied CLI ID at both locations.
// No SQL access, keys, or blob decoding. Untimed multi-turn files are unsafe.
async function cursorSession(home: string, cwd: string, root: string, path: string, id?: string) {
  if (!id || !/^[a-f0-9-]{36}$/i.test(id) || path !== join(root, id, id + ".jsonl")) return false;
  const workspace = createHash("md5").update(cwd).digest("hex");
  const store = join(home, ".cursor/chats", workspace, id, "store.db");
  try { return await realpath(store) === store && (await stat(store)).isFile(); }
  catch { return false; }
}

export async function resolveSource(target: Target, home = homedir()): Promise<Capture> {
  const { row } = target;
  const platform = row.platform?.trim().toLowerCase().replace(/_/g, "-");
  const cursor = platform === "cursor" || platform === "cursor-agent" || platform === "cursor-cli";
  const live = runningStep(row.status) || pendingStep(row.status);
  const none = (state: string): Capture => ({ rows: [], state });
  if (!platform) return none(live ? "Waiting for CLI metadata" : "CLI metadata unavailable");
  if (!cursor && platform !== "codex" && platform !== "codex-cli") return none("Unsupported CLI");
  const missing = cursor ? (live ? "Waiting for CLI messages · " : "") + "No verified Cursor CLI transcript · chats store unsupported" :
    live ? "Waiting for CLI messages · no verified transcript" : "No verified transcript for this attempt";
  const start = Date.parse(row.started_at ?? "");
  const precision = row.completed_at && /:\d{2}(Z|[+-]\d{2}:?\d{2})$/.test(row.completed_at) ? 999 : 0;
  const end = live ? Date.now() + 1 : Date.parse(row.completed_at ?? "") + precision;
  if (!(end >= start)) return none(missing);
  if (target.competing) return none("Multiple possible transcripts");
  if (!row.session_id && !target.spec) return none(missing);
  const cwd = await realpath(target.path);
  const root = cursor ? join(home, ".cursor/projects", cwd.replace(/^\//, "").replace(/[^\w-]/g, "-"), "agent-transcripts")
    : join(home, ".codex/sessions");
  const matches: Capture[] = [];
  try {
    for await (const path of files(root)) {
      const info = await stat(path);
      if (info.mtimeMs < start - 1000) continue;
      if (cursor && row.session_id && /^[a-f0-9-]{36}$/i.test(row.session_id) &&
          path !== join(root, row.session_id, row.session_id + ".jsonl")) continue;
      if (await realpath(path) !== path) continue;
      const untimed = cursor && await cursorSession(home, cwd, root, path, row.session_id);
      if (untimed && (!(info.birthtimeMs >= start && info.birthtimeMs <= end) || info.mtimeMs > end)) continue;
      let meta: RecordData = untimed ? { source: "cursor-cli", id: row.session_id } : {};
      let segment: Capture | undefined;
      const calls = new Set<string>();
      const streams = { stdout: "", stderr: "" };
      function flush() {
        for (const role of ["stdout", "stderr"] as const) {
          add(role, streams[role]);
          streams[role] = "";
        }
      }
      function add(role: ConversationEvent["role"], value: unknown) {
        if (!segment || typeof value !== "string" || !value) return;
        const text = redact(value);
        segment.rows.push({ seq: segment.rows.length + 1, role,
          text: text.length > 16000 ? text.slice(0, 16000) + " [truncated]" : text });
      }
      for await (const [index, line] of records(path, info, live)) {
        if (!line.trim()) continue;
        let record: RecordData;
        try { record = object(JSON.parse(line)); }
        catch {
          if (segment) segment.state += " · truncated or invalid record";
          break;
        }
        const payload = object(record.payload);
        if (record.type === "session_meta") {
          if (index !== 0) break;
          meta = payload;
          if (!(cursor ? meta.source === "cursor-cli" : ["exec", "cli"].includes(String(meta.source))) ||
              typeof meta.cwd !== "string" || resolve(meta.cwd) !== cwd ||
              (row.session_id && meta.id !== row.session_id && meta.session_id !== row.session_id)) break;
          continue;
        }
        if (!meta.source) break;
        const message = cursor ? object(record.message) : payload;
        if (cursor && record.role === "user" && Array.isArray(message.content) &&
            message.content.length && message.content.every(b => object(b).type === "tool_result")) {
          for (const block of message.content.map(object)) {
            if (typeof block.tool_use_id === "string" && calls.delete(block.tool_use_id)) add("Result", content(block.content));
          }
          continue;
        }
        const role = cursor ? record.role : record.type === "response_item" && payload.type === "message" ? payload.role : undefined;
        const time = untimed ? info.birthtimeMs : Date.parse(String(record.timestamp));
        if (role === "user") {
          flush();
          if (untimed && matches.length) return none("Multiple possible transcripts · reused Cursor session");
          segment = undefined;
          calls.clear();
          const prompt = content(message.content);
          if (/^\s*<(?:environment_context|permissions instructions|user_instructions|turn_aborted)\b/i.test(prompt) ||
              prompt.startsWith("# AGENTS.md instructions")) continue;
          if (prompt.startsWith("# [GRAPH CONTEXT]") && target.spec && !matchesPrompt(prompt, target)) continue;
          if (!prompt || !(time >= start && time <= end) ||
              (!row.session_id && !matchesPrompt(prompt, target))) continue;
          segment = { identity: [info.dev, info.ino, index, meta.id, time].join("/"), rows: [], state: live ? "Live" : "Saved" };
          matches.push(segment);
          if (matches.length > 1) return none("Multiple possible transcripts");
          const objective = /^# \[GRAPH CONTEXT\]/.test(prompt) && /<objective>([^<]+)<\/objective>/.exec(prompt);
          add("Prompt", objective ? objective[1] : prompt);
          continue;
        }
        if (!segment) continue;
        if (record.type === "turn_ended" || (record.type === "event_msg" && ["task_complete","turn_aborted","task_started"].includes(String(payload.type)))) {
          flush();
          if (record.type === "turn_ended" && typeof record.error === "string") add("Error", record.error);
          segment = undefined;
          continue;
        }
        if (!(time >= start && time <= end)) continue;
        if (role === "assistant") add("Assistant", content(message.content));
        if (record.type === "response_item" && typeof payload.call_id === "string") {
          if (["function_call","custom_tool_call"].includes(String(payload.type))) {
            calls.add(payload.call_id);
            add("Tool", payload.name);
          } else if (["function_call_output","custom_tool_call_output"].includes(String(payload.type)) && calls.delete(payload.call_id)) {
            add("Result", content(payload.output));
          }
        }
        if (record.type === "event_msg") {
          if (payload.type === "error") add("Error", payload.message);
          if (payload.type === "progress") add("Progress", payload.message);
          if ((payload.type === "stdout" || payload.type === "stderr") && typeof payload.text === "string") {
            const stream = payload.type;
            const parts = (streams[stream] + payload.text).split("\n");
            streams[stream] = parts.pop()!;
            if (streams[stream].length > 65536) {
              segment.state += " · stream truncated";
              break;
            }
            for (const part of parts) add(stream, part);
          }
        }
        if (cursor && role === "assistant" && Array.isArray(message.content)) {
          for (const block of message.content.map(object)) {
            if (block.type === "tool_use") {
              if (typeof block.id === "string") calls.add(block.id);
              add("Tool", block.name);
            }
            if (block.type === "tool_result") add("Result", content(block.content));
          }
        }
      }
      if (!live) flush();
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return none(missing);
    throw error;
  }
  return matches[0] ?? none(missing);
}
