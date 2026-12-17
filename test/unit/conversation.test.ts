import { afterEach, describe, expect, it } from "vitest";
import { appendFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveSource, type Target } from "../../src/services/conversation/source";
import { Journal } from "../../src/services/conversation/journal";

const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });

async function fixture(cursor = false) {
  const home = await mkdtemp(join(tmpdir(), "conversation-"));
  dirs.push(home);
  const target: Target = { project: "project", path: home, graph: "graph", name: "Graph", spec: "Feature",
    row: { id: "attempt", node_id: "n", node_name: "Node", platform: cursor ? "cursor" : "codex",
      session_id: "session", status: "running", started_at: new Date(Date.now()-1000).toISOString() } };
  const dir = cursor ? join(home, ".cursor/projects", home.slice(1).replace(/\//g, "-"), "agent-transcripts")
    : join(home, ".codex/sessions");
  await mkdir(dir, { recursive: true });
  const file = join(dir, "source.jsonl");
  const timestamp = new Date().toISOString();
  const meta = JSON.stringify({ type: "session_meta", payload: { cwd: home, id: "session", source: cursor ? "cursor-cli" : "exec" } });
  const line = (role: string, text: string) => JSON.stringify(cursor ?
    { timestamp, role, message: { content: [{ type: "text", text }] } } :
    { timestamp, type: "response_item", payload: { type: "message", role, content: [{ type: "input_text", text }] } });
  const root = join(home, "journal");
  const open = () => new Journal(root, t => resolveSource(t, home));
  await writeFile(file, [meta, line("user", "question"), line("developer", "PRIVATE"), ""].join("\n"));
  return { target, dir, file, home, meta, line, open, root, timestamp };
}

describe.each([false,true])("structured CLI replay (Cursor=%s)", cursor => {
  it("shows complete messages while running, handles split UTF8 and flushes once after failure", async () => {
    const { target, file, line, open, root } = await fixture(cursor);
    const bytes = Buffer.from(line("assistant", "🌿 password=PRIVATE") + "\r\n");
    const split = bytes.indexOf("🌿") + 2;
    await appendFile(file, bytes.subarray(0, split));
    const journal = open();
    expect((await journal.read(target)).last).toBe(1);
    await appendFile(file, bytes.subarray(split));
    const live = await journal.read(target, undefined, 1);
    expect(live.state).toBe("Live");
    expect(live.rows).toEqual([{ seq: 2, role: "Assistant", text: "🌿 [redacted]" }]);
    await appendFile(file, line("assistant", "final"));
    target.row.status = "failed";
    target.row.completed_at = new Date().toISOString();
    const restarted = await open().read(target);
    expect(restarted.rows.map(r => r.seq)).toEqual([1,2,3]);
    expect(restarted.epoch).toBe(live.epoch);
    expect((await open().read(target, undefined, 3)).rows).toEqual([]);
    const project = join(root, (await readdir(root))[0]);
    expect(await readFile(join(project, (await readdir(project))[0]), "utf8")).not.toContain("PRIVATE");
    await journal.read(target, undefined, undefined, true);
    expect((await open().read(target)).rows).toEqual([]);
    expect((await open().read({ ...target, project: "second" })).last).toBe(3);
  });

  it("pages repeated events, detects rotation and preserves saved history", async () => {
    const { file, target, line, open } = await fixture(cursor);
    await appendFile(file, (line("assistant", "same") + "\n").repeat(600));
    const journal = open();
    expect((await journal.read(target)).rows[0].seq).toBe(552);
    expect((await journal.read(target, 552)).rows.at(-1)?.seq).toBe(551);
    expect((await journal.read(target, undefined, 400)).rows[0].seq).toBe(401);
    await writeFile(file, (await readFile(file, "utf8")).split("\n").slice(0,2).join("\n")+"\n");
    expect((await journal.read(target)).state).toContain("truncated");
  });

  it("rejects editor, wrong workspace, ambiguous and reused sessions", async () => {
    const { file, dir, target, meta, home, line } = await fixture(cursor);
    const source = await readFile(file,"utf8");
    const resolve = () => resolveSource(target, home);
    await writeFile(file, source.replace(meta, meta.replace(cursor ? "cursor-cli" : "exec", "editor")));
    expect((await resolve()).rows).toEqual([]);
    await writeFile(file, source.replace(home,"/other"));
    expect((await resolve()).rows).toEqual([]);
    await writeFile(file, source + line("user", "other") + "\n");
    expect((await resolve()).state).toContain("Multiple");
    await writeFile(file, source);
    await symlink(file, join(dir, "link.jsonl"));
    expect((await resolve()).rows).toHaveLength(1);
    await writeFile(join(dir, "other.jsonl"), source);
    expect((await resolve()).rows).toEqual([]);
  });
});

it("requires matching graph context and rejects concurrent candidates without session IDs", async () => {
  const { target, home, file, meta, line } = await fixture();
  target.row.session_id = undefined;
  expect((await resolveSource(target, home)).rows).toEqual([]);
  const prompt = "# [GRAPH CONTEXT]\n<graph><name>Graph</name><spec>Feature</spec><node>Node</node><workdir>" + home + "</workdir></graph>";
  await writeFile(file, [meta,line("user",prompt),""].join("\n"));
  expect((await resolveSource(target, home)).rows[0].text).toBe("[content withheld]");
  target.competing = true;
  expect((await resolveSource(target, home)).rows).toEqual([]);
});

it("separates labelled streams, drops reasoning and marks malformed tails on cancellation", async () => {
  const { target, timestamp, file, home } = await fixture();
  const events = ["stdout","stderr","reasoning","agent_message"].map(type =>
    JSON.stringify({ timestamp, type:"event_msg", payload: { type, text:"plain" } }));
  await appendFile(file, events.join("\n") + "\n{");
  target.row.status = "cancelled";
  target.row.completed_at = timestamp;
  const capture = await resolveSource(target, home);
  expect(capture.rows.map(r => r.role)).toEqual(["Prompt","stdout","stderr"]);
  expect(capture.state).toContain("truncated");
});

it("links a single untimed Cursor CLI turn only with both workspace store and explicit session", async () => {
  const { dir, target, home } = await fixture(true);
  const { createHash, randomUUID } = await import("node:crypto");
  const session = randomUUID();
  target.row.session_id = session;
  const folder = join(dir, session);
  await mkdir(folder);
  const file = join(folder, session + ".jsonl");
  const line = (role: string, text: string) => JSON.stringify({ role, message: { content: [{ type: "text", text }] } }) + "\n";
  await writeFile(file, line("user","task") + line("assistant","visible"));
  expect((await resolveSource(target, home)).rows).toEqual([]);
  const store = join(home, ".cursor/chats", createHash("md5").update(home).digest("hex"), session);
  await mkdir(store, { recursive: true });
  await writeFile(join(store, "store.db"), "unreadable");
  expect((await resolveSource(target, home)).rows.map(r => r.text)).toEqual(["task","visible"]);
  await appendFile(file, line("user","unrelated"));
  expect((await resolveSource(target, home)).rows).toEqual([]);
});

it("retains a saved prefix on source failure and serializes concurrent windows", async () => {
  const { open, root, target } = await fixture();
  const [a,b] = await Promise.all([open().read(target), open().read(target)]);
  expect(a).toEqual(b);
  const broken = new Journal(root, async () => { throw new Error("PRIVATE"); });
  const result = await broken.read(target);
  expect(result.rows).toEqual(a.rows);
  expect(result.state).toContain("Reconnecting");
  expect(JSON.stringify(result)).not.toContain("PRIVATE");
  const badPath = join(root, "bad");
  await writeFile(badPath, "file");
  await expect(new Journal(badPath).read(target)).rejects.toThrow();
});

it("withholds partial stream credentials and suppresses reimport after expiry", async () => {
  const { timestamp, file, target, root, open } = await fixture();
  const chunk = (text: string) => JSON.stringify({ timestamp, type:"event_msg", payload:{type:"stdout", text} })+"\n";
  await appendFile(file,chunk("api_ke"));
  expect((await open().read(target)).last).toBe(1);
  await appendFile(file,chunk("y=PRIVATE\n"));
  expect((await open().read(target)).rows.at(-1)?.text).toBe("[redacted]");
  const dir = join(root, (await readdir(root))[0]);
  const { utimes } = await import("node:fs/promises");
  await utimes(join(dir,(await readdir(dir))[0]),1,1);
  expect((await open().read(target)).state).toBe("Expired");
  expect((await open().read(target)).rows).toEqual([]);
});

it("ignores an interrupted write and refuses a different retry or another node's session", async () => {
  const { target, open, root } = await fixture();
  const saved = await open().read(target);
  const dir = join(root, (await readdir(root))[0]);
  const temp = join(dir, (await readdir(dir))[0] + ".tmp");
  await writeFile(temp, '{"rows":[');
  expect(await open().read(target)).toEqual(saved);
  expect(await readdir(dir)).toHaveLength(1);
  const retry = { ...target.row, id:"retry", session_id:"other" };
  expect((await open().read({ ...target, row: retry })).rows).toEqual([]);
  const { conflicts } = await import("../../src/services/conversation/source");
  expect(conflicts(target.row, { ...target.row, id:"another", node_id:"another" })).toBe(true);
  expect(conflicts(target.row, retry)).toBe(false);
});

it.each(["cursor-cli", "cursor_cli", "codex-cli", "codex_cli"])("reads %s only through its verified provider", async platform => {
  const { target, home } = await fixture(platform.startsWith("cursor"));
  target.row.platform = platform;
  expect((await resolveSource(target, home)).rows[0]?.text).toBe("question");
  target.row.platform = "other";
  expect((await resolveSource(target, home)).state).toBe("Unsupported CLI");
  target.row.platform = undefined;
  expect((await resolveSource(target, home)).state).toBe("Waiting for CLI metadata");
});
