import { describe, expect, it, vi } from "vitest";
import { buildCursorArgs, CursorCliProvider } from "../../src/services/ai/cursorCliProvider";
import { buildCodexArgs, CodexCliProvider } from "../../src/services/ai/codexCliProvider";
import {
  createStreamTextAccumulator,
  extractCodexAgentText,
  extractCursorAssistantText,
  parseJsonLine,
} from "../../src/services/ai/streamParsers";
import { parseCursorModels } from "../../src/services/ai/modelCatalog";

describe("CLI argument builders", () => {
  it("builds Cursor CLI args for full-agent streaming", () => {
    const args = buildCursorArgs(
      {
        enabled: true,
        command: "agent",
        model: "gpt-5",
        extraArgs: ["--approve-mcps"],
      },
      "/tmp/ws",
      "hello world",
    );

    expect(args).toEqual([
      "-p",
      "--output-format",
      "stream-json",
      "--stream-partial-output",
      "--trust",
      "--force",
      "--workspace",
      "/tmp/ws",
      "--model",
      "gpt-5",
      "--approve-mcps",
      "hello world",
    ]);
  });

  it("builds Codex CLI args for workspace-write exec", () => {
    const args = buildCodexArgs(
      {
        enabled: true,
        command: "codex",
        model: "o3",
        extraArgs: ["--ephemeral"],
      },
      "/tmp/ws",
    );

    expect(args).toEqual([
      "exec",
      "--json",
      "-s",
      "workspace-write",
      "--skip-git-repo-check",
      "-C",
      "/tmp/ws",
      "-m",
      "o3",
      "--ephemeral",
    ]);
  });

  it("includes repeated -i paths for Codex images", () => {
    const args = buildCodexArgs(
      {
        enabled: true,
        command: "codex",
        model: "",
        extraArgs: [],
      },
      "/tmp/ws",
      ["/tmp/a.png", "/tmp/b.jpg"],
    );
    expect(args).toContain("-i");
    expect(args).toEqual(
      expect.arrayContaining(["-i", "/tmp/a.png", "-i", "/tmp/b.jpg"]),
    );
  });
});

describe("stream parsers", () => {
  it("parses Cursor assistant and result events", () => {
    const assistant = parseJsonLine(
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "hello" }],
        },
      }),
    );
    expect(extractCursorAssistantText(assistant)).toBe("hello");

    const result = parseJsonLine(
      JSON.stringify({
        type: "result",
        subtype: "success",
        result: "hello",
        is_error: false,
      }),
    );
    expect(extractCursorAssistantText(result)).toBe("hello");
  });

  it("parses Codex agent_message events", () => {
    const event = parseJsonLine(
      JSON.stringify({
        type: "item.completed",
        item: {
          id: "item_2",
          type: "agent_message",
          text: "hello",
          phase: "final_answer",
        },
      }),
    );
    expect(extractCodexAgentText(event)).toBe("hello");
  });

  it("emits only new deltas for cumulative text", () => {
    const chunks: string[] = [];
    const onChunk = (chunk: string) => chunks.push(chunk);
    const acc = createStreamTextAccumulator();

    acc.emit("Hel", onChunk);
    acc.emit("Hello", onChunk);
    acc.emit("Hello!", onChunk);

    expect(chunks).toEqual(["Hel", "lo", "!"]);
    expect(acc.content).toBe("Hello!");
  });

  it("replaces rewritten snapshots once and resumes suffixes", () => {
    const acc = createStreamTextAccumulator();
    const changes: string[] = [];
    for (const text of ["A", "B", "B", "C", "C", "Cat", "Ca", ""]) {
      acc.emit(text, chunk => changes.push("+" + chunk), value => changes.push("=" + value));
    }
    expect(changes).toEqual(["+A", "=B", "=C", "+at"]);
    expect(acc.content).toBe("Cat");
  });

  it("ignores invalid JSON lines", () => {
    expect(parseJsonLine("not-json")).toBeUndefined();
    expect(parseJsonLine("{broken")).toBeUndefined();
  });
});

describe("stream timeout messaging", () => {
  it("keeps CliRunnerError distinguishable via message", async () => {
    const { CliRunnerError } = await import("../../src/services/ai/cliRunner");
    const err = new CliRunnerError("Command timed out after 1000ms: agent", {
      timedOut: true,
    });
    expect(err.message).toContain("timed out");
    expect(err.result?.timedOut).toBe(true);
  });
});

describe("parseCursorModels", () => {
  it("parses agent models output", () => {
    const models = parseCursorModels(
      ["Available models", "auto - Auto (current, default)", "gpt-5.2 - GPT-5.2"].join(
        "\n",
      ),
    );
    expect(models).toEqual([
      { id: "auto", label: "Auto (current, default)" },
      { id: "gpt-5.2", label: "GPT-5.2" },
    ]);
  });
});

describe("CLI progress JSONL", () => {
  async function replay(Provider: typeof CursorCliProvider | typeof CodexCliProvider, events: unknown[]) {
    const cli = { enabled: true, command: "test", model: "", extraArgs: [] };
    const provider = new Provider(() => ({
      enabled: true, provider: "cursor", autoFallback: false, fallbackOrder: [],
      timeoutMs: 1000, cursor: cli, codex: cli,
    }), { debug: vi.fn() } as unknown as ConstructorParameters<typeof CursorCliProvider>[1]);
    const runner = await import("../../src/services/ai/cliRunner");
    const spy = vi.spyOn(runner, "runCli").mockImplementationOnce(async ({ onStdoutLine }) => {
      for (const event of events) onStdoutLine?.(JSON.stringify(event));
      return { stdout: "", stderr: "", exitCode: 0, signal: null, timedOut: false };
    });
    const changes: string[] = [];
    try {
      const result = await provider.complete({
        messages: [], scope: { kind: "general" }, tools: [], cwd: "/tmp", timeoutMs: 1000,
        onChunk: text => changes.push("+" + text),
        onReplace: text => changes.push("=" + text),
      });
      return { changes, content: result.content, toolCalls: result.toolCalls };
    } finally {
      spy.mockRestore();
    }
  }

  it("streams Cursor parts once across full echoes and model calls", async () => {
    const part = (text: string) => ({
      type: "assistant", session_id: "s", timestamp_ms: 123,
      message: { role: "assistant", content: [{ type: "text", text }] },
    });
    expect(await replay(CursorCliProvider, [
      part("ha"), part("ha"), { ...part("haha"), model_call_id: "1" },
      { type: "tool_call", subtype: "started" },
      part("ha"), { ...part("ignored"), subtype: "delta", text: "!" },
      { ...part("ha!"), timestamp_ms: undefined },
      { type: "result", result: "Done" },
    ])).toEqual({ changes: ["+ha", "+ha", "=ha", "+!"], content: "Done" });
  });

  it("accepts shorter completed Codex answers after commentary", async () => {
    const events = ["Looking", "Found it", "Found"].map((text, id) => ({
      type: "item.completed", item: { type: "agent_message", id: String(id), text },
    }));
    expect(await replay(CodexCliProvider, events)).toEqual({
      changes: ["+Looking", "=Found it", "=Found"], content: "Found",
    });
  });

  it("does not surface transcript <<<TOOL>>> blocks as executable toolCalls", async () => {
    const request = 'Checking <<<TOOL {"name":"canopy_refresh"} TOOL>>>';
    const events = [request, request, "Done"].map(text => ({
      type: "item.completed", item: { type: "agent_message", text },
    }));
    expect(await replay(CodexCliProvider, events)).toEqual({
      changes: ["+" + request, "=Done"],
      content: "Done",
      toolCalls: undefined,
    });
  });

  it("passes CURSOR_CONFIG_DIR and --approve-mcps when toolBridge is live", async () => {
    const cli = { enabled: true, command: "test", model: "", extraArgs: [] };
    const provider = new CursorCliProvider(
      () => ({
        enabled: true,
        provider: "cursor",
        autoFallback: false,
        fallbackOrder: [],
        timeoutMs: 1000,
        cursor: cli,
        codex: cli,
      }),
      { debug: vi.fn() } as unknown as ConstructorParameters<typeof CursorCliProvider>[1],
    );
    const runner = await import("../../src/services/ai/cliRunner");
    const spy = vi.spyOn(runner, "runCli").mockImplementationOnce(async (opts) => {
      expect(opts.env?.CURSOR_CONFIG_DIR).toBe("/tmp/turn-home");
      expect(opts.args).toContain("--approve-mcps");
      opts.onStdoutLine?.(
        JSON.stringify({ type: "result", result: "ok", is_error: false }),
      );
      return { stdout: "", stderr: "", exitCode: 0, signal: null, timedOut: false };
    });
    try {
      await provider.complete({
        messages: [],
        scope: { kind: "general" },
        tools: [],
        cwd: "/tmp",
        timeoutMs: 1000,
        toolBridge: {
          turnId: "t1",
          serverName: "canopy_ext_chat",
          cursorConfigDir: "/tmp/turn-home",
          stdio: {
            command: "node",
            args: ["/tmp/bridge.mjs"],
            env: { CANOPY_CHAT_BRIDGE_URL: "http://127.0.0.1:1", CANOPY_CHAT_BRIDGE_TOKEN: "x" },
          },
          live: true,
        },
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("passes Codex -c mcp_servers.canopy_ext_chat when toolBridge is live", async () => {
    const cli = { enabled: true, command: "test", model: "", extraArgs: [] };
    const provider = new CodexCliProvider(
      () => ({
        enabled: true,
        provider: "codex",
        autoFallback: false,
        fallbackOrder: [],
        timeoutMs: 1000,
        cursor: cli,
        codex: cli,
      }),
      { debug: vi.fn() } as unknown as ConstructorParameters<typeof CodexCliProvider>[1],
    );
    const runner = await import("../../src/services/ai/cliRunner");
    const spy = vi.spyOn(runner, "runCli").mockImplementationOnce(async (opts) => {
      expect(opts.args.join(" ")).toContain("mcp_servers.canopy_ext_chat");
      opts.onStdoutLine?.(
        JSON.stringify({
          type: "item.completed",
          item: { type: "agent_message", text: "ok" },
        }),
      );
      return { stdout: "", stderr: "", exitCode: 0, signal: null, timedOut: false };
    });
    try {
      await provider.complete({
        messages: [],
        scope: { kind: "general" },
        tools: [],
        cwd: "/tmp",
        timeoutMs: 1000,
        toolBridge: {
          turnId: "t1",
          serverName: "canopy_ext_chat",
          cursorConfigDir: "/tmp/turn-home",
          stdio: {
            command: "node",
            args: ["/tmp/bridge.mjs"],
            env: { CANOPY_CHAT_BRIDGE_URL: "http://127.0.0.1:1", CANOPY_CHAT_BRIDGE_TOKEN: "x" },
          },
          live: true,
        },
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("propagates Cursor error results after a rewrite", async () => {
    await expect(replay(CursorCliProvider, [
      { type: "assistant", text: "A" }, { type: "assistant", text: "B" },
      { type: "result", is_error: true, result: "unavailable" },
    ])).rejects.toThrow("unavailable");
  });
});
