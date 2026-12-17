import { promises as fs } from "node:fs";
import { join } from "node:path";

export const CANOPY_CHAT_MCP_SERVER = "canopy_ext_chat" as const;

export const BRIDGE_URL_ENV = "CANOPY_CHAT_BRIDGE_URL";
export const BRIDGE_TOKEN_ENV = "CANOPY_CHAT_BRIDGE_TOKEN";

export interface ChatToolBridgeStdioLaunch {
  command: string;
  args: string[];
  env: Record<string, string>;
}

/**
 * Write a turn-private Cursor mcp.json + stdio proxy script.
 * Does not touch the project's .cursor/mcp.json.
 */
export async function writeTurnMcpHome(input: {
  turnHome: string;
  bridgeUrl: string;
  token: string;
}): Promise<ChatToolBridgeStdioLaunch> {
  await fs.mkdir(input.turnHome, { recursive: true });
  const scriptPath = join(input.turnHome, "stdio-bridge.mjs");
  await fs.writeFile(scriptPath, STDIO_BRIDGE_SOURCE, "utf8");

  const env = {
    [BRIDGE_URL_ENV]: input.bridgeUrl,
    [BRIDGE_TOKEN_ENV]: input.token,
  };
  const launch: ChatToolBridgeStdioLaunch = {
    command: process.execPath,
    args: [scriptPath],
    env,
  };

  const mcpJson = {
    mcpServers: {
      [CANOPY_CHAT_MCP_SERVER]: {
        command: launch.command,
        args: launch.args,
        env: launch.env,
      },
    },
  };
  await fs.writeFile(
    join(input.turnHome, "mcp.json"),
    `${JSON.stringify(mcpJson, null, 2)}\n`,
    "utf8",
  );

  return launch;
}

/** Codex per-run `-c` overrides for mcp_servers.canopy_ext_chat (no global mcp add). */
export function buildCodexMcpConfigArgs(
  stdio: ChatToolBridgeStdioLaunch,
): string[] {
  const prefix = `mcp_servers.${CANOPY_CHAT_MCP_SERVER}`;
  return [
    "-c",
    `${prefix}.command=${tomlString(stdio.command)}`,
    "-c",
    `${prefix}.args=${tomlStringArray(stdio.args)}`,
    "-c",
    `${prefix}.env=${tomlInlineTable(stdio.env)}`,
  ];
}

/** Ensure Cursor argv includes --approve-mcps when a bridge session is live. */
export function ensureApproveMcps(args: string[]): string[] {
  if (args.includes("--approve-mcps")) {
    return args;
  }
  const prompt = args[args.length - 1];
  const head = args.slice(0, -1);
  return [...head, "--approve-mcps", prompt];
}

function tomlString(value: string): string {
  return JSON.stringify(value);
}

function tomlStringArray(values: string[]): string {
  return `[${values.map((v) => JSON.stringify(v)).join(", ")}]`;
}

function tomlInlineTable(env: Record<string, string>): string {
  const parts = Object.entries(env).map(
    ([key, value]) => `${key}=${JSON.stringify(value)}`,
  );
  return `{${parts.join(", ")}}`;
}

/**
 * Minimal MCP stdio server (JSON-RPC + Content-Length) that proxies
 * tools/list and tools/call to the extension loopback HTTP bridge.
 */
const STDIO_BRIDGE_SOURCE = `#!/usr/bin/env node
import { createInterface } from "node:readline";

const url = process.env.CANOPY_CHAT_BRIDGE_URL;
const token = process.env.CANOPY_CHAT_BRIDGE_TOKEN;
if (!url || !token) {
  console.error("CANOPY_CHAT_BRIDGE_URL and CANOPY_CHAT_BRIDGE_TOKEN are required");
  process.exit(1);
}

const PROTOCOL_VERSION = "2024-11-05";
let buffer = Buffer.alloc(0);

process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (true) {
    const headerEnd = buffer.indexOf("\\r\\n\\r\\n");
    if (headerEnd < 0) break;
    const header = buffer.slice(0, headerEnd).toString("utf8");
    const match = /Content-Length:\\s*(\\d+)/i.exec(header);
    if (!match) {
      buffer = buffer.slice(headerEnd + 4);
      continue;
    }
    const length = Number(match[1]);
    const bodyStart = headerEnd + 4;
    if (buffer.length < bodyStart + length) break;
    const body = buffer.slice(bodyStart, bodyStart + length).toString("utf8");
    buffer = buffer.slice(bodyStart + length);
    void handleMessage(body);
  }
});

async function handleMessage(raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }
  if (!msg || typeof msg !== "object" || msg.id === undefined) {
    return;
  }
  try {
    if (msg.method === "initialize") {
      writeResult(msg.id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: "canopy_ext_chat", version: "0.1.0" },
      });
      return;
    }
    if (msg.method === "tools/list") {
      const data = await post("/tools/list", {});
      const tools = (data.tools || []).map((t) => ({
        name: t.name,
        description: t.description || "",
        inputSchema: t.inputSchema || { type: "object", properties: {} },
      }));
      writeResult(msg.id, { tools });
      return;
    }
    if (msg.method === "tools/call") {
      const name = msg.params?.name;
      const args = msg.params?.arguments || {};
      const data = await post("/tools/call", { name, arguments: args });
      writeResult(msg.id, data);
      return;
    }
    if (msg.method === "ping") {
      writeResult(msg.id, {});
      return;
    }
    writeError(msg.id, -32601, \`Method not found: \${msg.method}\`);
  } catch (err) {
    writeError(msg.id, -32000, err instanceof Error ? err.message : String(err));
  }
}

async function post(path, body) {
  const res = await fetch(url + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(text || \`HTTP \${res.status}\`);
  }
  if (!res.ok) {
    throw new Error(data.error || \`HTTP \${res.status}\`);
  }
  return data;
}

function writeResult(id, result) {
  write({ jsonrpc: "2.0", id, result });
}

function writeError(id, code, message) {
  write({ jsonrpc: "2.0", id, error: { code, message } });
}

function write(payload) {
  const json = JSON.stringify(payload);
  const frame = \`Content-Length: \${Buffer.byteLength(json, "utf8")}\\r\\n\\r\\n\${json}\`;
  process.stdout.write(frame);
}

// Keep process alive for stdin.
createInterface({ input: process.stdin, crlfDelay: Infinity });
`;
