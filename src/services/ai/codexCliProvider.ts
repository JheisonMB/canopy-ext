import type { Logger } from "../../output/logger";
import { buildCliPrompt } from "./promptBuilder";
import { isCommandAvailable, runCli } from "./cliRunner";
import {
  createStreamTextAccumulator,
  extractCodexAgentText,
  parseJsonLine,
} from "./streamParsers";
import { buildCodexMcpConfigArgs } from "./chatToolBridgeMcp";
import type {
  AiCompletionRequest,
  AiCompletionResult,
  AiConfig,
  AiProvider,
  AiProviderCliConfig,
  AiToolBridgeSession,
} from "./types";

export class CodexCliProvider implements AiProvider {
  readonly id = "codex";
  readonly label = "Codex";

  constructor(
    private readonly getConfig: () => AiConfig,
    private readonly logger: Logger,
  ) {}

  private cliConfig(): AiProviderCliConfig {
    return this.getConfig().codex;
  }

  async isAvailable(): Promise<boolean> {
    const { enabled, command } = this.cliConfig();
    if (!enabled || !command) {
      return false;
    }
    return isCommandAvailable(command);
  }

  async complete(request: AiCompletionRequest): Promise<AiCompletionResult> {
    const cfg = this.cliConfig();
    const bridge = request.toolBridge;
    const prompt = buildCliPrompt({
      scope: request.scope,
      messages: request.messages,
      tools: request.tools,
      cwd: request.cwd,
      skillContext: request.skillContext,
      attachmentFiles: request.attachmentFiles,
      toolBridgeEnabled: Boolean(bridge),
    });
    const imagePaths = (request.attachmentFiles ?? [])
      .filter((f) => f.kind === "image")
      .map((f) => f.absolutePath);
    const args = buildCodexArgs(cfg, request.cwd, imagePaths, bridge);
    const accumulator = createStreamTextAccumulator();

    this.logger.debug(
      `Codex CLI: ${cfg.command} ${args.map(shellQuote).join(" ")}` +
        (imagePaths.length ? ` (${imagePaths.length} image(s))` : "") +
        (bridge ? ` (tool bridge turn ${bridge.turnId})` : ""),
    );

    await runCli({
      command: cfg.command,
      args,
      cwd: request.cwd,
      stdin: prompt,
      timeoutMs: request.timeoutMs,
      signal: request.signal,
      onStdoutLine: (line) => {
        const event = parseJsonLine(line);
        if (!event) {
          return;
        }
        const text = extractCodexAgentText(event);
        if (text) {
          // Each completed agent message is authoritative, even if shorter.
          accumulator.setFinal(text, request.onChunk, request.onReplace);
        }
      },
      onStderrLine: (line) => {
        this.logger.debug("Codex CLI stderr", line);
      },
    });

    const content = accumulator.content.trim();
    if (!content) {
      throw new Error("Codex CLI returned empty output");
    }

    return {
      content,
      providerId: this.id,
    };
  }
}

export function buildCodexArgs(
  config: AiProviderCliConfig,
  cwd: string,
  imagePaths: string[] = [],
  toolBridge?: AiToolBridgeSession,
): string[] {
  const args = [
    "exec",
    "--json",
    "-s",
    "workspace-write",
    "--skip-git-repo-check",
    "-C",
    cwd,
  ];

  if (config.model) {
    args.push("-m", config.model);
  }

  for (const imagePath of imagePaths) {
    args.push("-i", imagePath);
  }

  if (toolBridge) {
    args.push(...buildCodexMcpConfigArgs(toolBridge.stdio));
  }

  args.push(...config.extraArgs);
  return args;
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:@=-]+$/.test(value)) {
    return value;
  }
  return JSON.stringify(value);
}
