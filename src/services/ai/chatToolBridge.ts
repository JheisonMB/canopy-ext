import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatScope } from "@shared/protocol";
import type { Logger } from "../../output/logger";
import type { AiToolDefinition } from "./types";
import {
  CANOPY_CHAT_MCP_SERVER,
  writeTurnMcpHome,
  type ChatToolBridgeStdioLaunch,
} from "./chatToolBridgeMcp";

export type ChatToolBridgeInvoke = (
  toolName: string,
  args: Record<string, unknown>,
) => Promise<string>;

export interface ChatToolBridgeBeginOptions {
  invokingScope: ChatScope;
  abortSignal: AbortSignal;
  tools: AiToolDefinition[];
  invoke: ChatToolBridgeInvoke;
}

/** Per-turn handle passed to CLI providers (no secrets in logs). */
export interface ChatToolBridgeSession {
  turnId: string;
  serverName: typeof CANOPY_CHAT_MCP_SERVER;
  cursorConfigDir: string;
  stdio: ChatToolBridgeStdioLaunch;
  /** True when the loopback MCP façade is listening. */
  live: true;
}

interface TurnRecord {
  turnId: string;
  token: string;
  invokingScope: ChatScope;
  tools: AiToolDefinition[];
  invoke: ChatToolBridgeInvoke;
  abortSignal: AbortSignal;
  createdAt: number;
  cursorConfigDir: string;
  stdio: ChatToolBridgeStdioLaunch;
  port: number;
  onAbort: () => void;
}

/**
 * Extension-owned per-turn bridge so CLI agents can call ActionRegistry tools
 * mid-turn via a private MCP server (never via transcript <<<TOOL>>> text).
 */
export class ChatToolBridge {
  private readonly turns = new Map<string, TurnRecord>();
  private readonly tokens = new Map<string, string>();
  private server: Server | undefined;
  private port: number | undefined;
  private starting: Promise<number> | undefined;
  private disposed = false;

  constructor(private readonly logger: Logger) {}

  async beginTurn(
    options: ChatToolBridgeBeginOptions,
  ): Promise<ChatToolBridgeSession | undefined> {
    if (this.disposed) {
      return undefined;
    }
    if (options.abortSignal.aborted) {
      return undefined;
    }

    let port: number;
    try {
      port = await this.ensureServer();
    } catch (err) {
      this.logger.warn(
        "Chat tool bridge could not start; CLI turn will use describe-only tools",
        err instanceof Error ? err.message : String(err),
      );
      return undefined;
    }

    const turnId = `turn-${Date.now()}-${randomBytes(6).toString("hex")}`;
    const token = randomBytes(24).toString("hex");
    const cursorConfigDir = join(tmpdir(), `canopy-ext-chat-mcp-${turnId}`);

    let stdio: ChatToolBridgeStdioLaunch;
    try {
      stdio = await writeTurnMcpHome({
        turnHome: cursorConfigDir,
        bridgeUrl: `http://127.0.0.1:${port}`,
        token,
      });
    } catch (err) {
      this.logger.warn(
        "Chat tool bridge could not write turn MCP home",
        err instanceof Error ? err.message : String(err),
      );
      return undefined;
    }

    const onAbort = () => {
      this.endTurn(turnId);
    };
    options.abortSignal.addEventListener("abort", onAbort, { once: true });

    const record: TurnRecord = {
      turnId,
      token,
      invokingScope: options.invokingScope,
      tools: options.tools,
      invoke: options.invoke,
      abortSignal: options.abortSignal,
      createdAt: Date.now(),
      cursorConfigDir,
      stdio,
      port,
      onAbort,
    };
    this.turns.set(turnId, record);
    this.tokens.set(token, turnId);

    this.logger.debug(
      `Chat tool bridge turn ${turnId} listening on 127.0.0.1:${port} (token redacted)`,
    );

    return {
      turnId,
      serverName: CANOPY_CHAT_MCP_SERVER,
      cursorConfigDir,
      stdio,
      live: true,
    };
  }

  endTurn(turnId: string): void {
    const record = this.turns.get(turnId);
    if (!record) {
      return;
    }
    record.abortSignal.removeEventListener("abort", record.onAbort);
    this.turns.delete(turnId);
    this.tokens.delete(record.token);
    void rmTurnHome(record.cursorConfigDir);
    this.logger.debug(`Chat tool bridge turn ${turnId} revoked`);
  }

  dispose(): void {
    this.disposed = true;
    for (const turnId of [...this.turns.keys()]) {
      this.endTurn(turnId);
    }
    if (this.server) {
      this.server.close();
      this.server = undefined;
      this.port = undefined;
    }
  }

  /** Test / direct invoke path (same auth as HTTP). */
  async invokeWithToken(
    token: string,
    toolName: string,
    args: Record<string, unknown> = {},
  ): Promise<string> {
    const turn = this.requireTurn(token);
    if (turn.abortSignal.aborted) {
      throw new Error("Chat tool bridge turn was cancelled");
    }
    return turn.invoke(toolName, args);
  }

  listToolsWithToken(token: string): AiToolDefinition[] {
    return this.requireTurn(token).tools;
  }

  /** Exposed for tests. */
  getTurnTokenForTests(turnId: string): string | undefined {
    return this.turns.get(turnId)?.token;
  }

  private requireTurn(token: string): TurnRecord {
    if (!token) {
      throw new Error("Missing chat tool bridge token");
    }
    const turnId = this.tokens.get(token);
    if (!turnId) {
      throw new Error("Unknown or revoked chat tool bridge token");
    }
    const turn = this.turns.get(turnId);
    if (!turn) {
      throw new Error("Unknown or revoked chat tool bridge token");
    }
    return turn;
  }

  private ensureServer(): Promise<number> {
    if (this.port != null) {
      return Promise.resolve(this.port);
    }
    if (this.starting) {
      return this.starting;
    }
    this.starting = new Promise<number>((resolve, reject) => {
      const server = createServer((req, res) => {
        void this.handleHttp(req, res);
      });
      server.once("error", (err) => {
        this.starting = undefined;
        reject(err);
      });
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        if (!address || typeof address === "string") {
          this.starting = undefined;
          reject(new Error("Chat tool bridge failed to bind loopback port"));
          return;
        }
        this.server = server;
        this.port = address.port;
        this.starting = undefined;
        resolve(address.port);
      });
    });
    return this.starting;
  }

  private async handleHttp(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    res.setHeader("Content-Type", "application/json; charset=utf-8");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method !== "POST") {
      res.writeHead(405);
      res.end(JSON.stringify({ error: "Method not allowed" }));
      return;
    }

    const url = req.url ?? "/";
    let body: unknown;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      res.writeHead(400);
      res.end(JSON.stringify({ error: "Invalid JSON body" }));
      return;
    }

    const token = extractToken(req, body);
    try {
      if (url === "/tools/list" || url.startsWith("/tools/list?")) {
        const tools = this.listToolsWithToken(token);
        res.writeHead(200);
        res.end(JSON.stringify({ tools }));
        return;
      }
      if (url === "/tools/call" || url.startsWith("/tools/call?")) {
        const payload = body as { name?: unknown; arguments?: unknown; args?: unknown };
        const name = typeof payload.name === "string" ? payload.name : "";
        if (!name) {
          res.writeHead(400);
          res.end(JSON.stringify({ error: "Missing tool name" }));
          return;
        }
        const args =
          payload.arguments && typeof payload.arguments === "object"
            ? (payload.arguments as Record<string, unknown>)
            : payload.args && typeof payload.args === "object"
              ? (payload.args as Record<string, unknown>)
              : {};
        const result = await this.invokeWithToken(token, name, args);
        res.writeHead(200);
        res.end(JSON.stringify({ content: [{ type: "text", text: result }] }));
        return;
      }
      res.writeHead(404);
      res.end(JSON.stringify({ error: "Not found" }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const status = /token|revoked|cancelled|Missing/i.test(message) ? 401 : 400;
      res.writeHead(status);
      res.end(JSON.stringify({ error: message }));
    }
  }
}

function extractToken(req: IncomingMessage, body: unknown): string {
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  if (body && typeof body === "object" && "token" in body) {
    const token = (body as { token?: unknown }).token;
    if (typeof token === "string") {
      return token;
    }
  }
  return "";
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    req.on("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

async function rmTurnHome(dir: string): Promise<void> {
  try {
    await fs.rm(dir, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
}
