import type { Logger } from "../../output/logger";
import { buildCliPrompt } from "./promptBuilder";
import { isCommandAvailable, runCli } from "./cliRunner";
import {
  createStreamTextAccumulator,
  extractCursorAssistantText,
  isCursorResultEvent,
  isCursorMessageBoundary,
  isCursorTextDelta,
  parseJsonLine,
} from "./streamParsers";
import { ensureApproveMcps } from "./chatToolBridgeMcp";
import type {
  AiCompletionRequest,
  AiCompletionResult,
  AiConfig,
  AiProvider,
  AiProviderCliConfig,
  AiToolBridgeSession,
} from "./types";

export class CursorCliProvider implements AiProvider {
  readonly id = "cursor";
  readonly label = "Cursor";

  constructor(
    private readonly getConfig: () => AiConfig,
    private readonly logger: Logger,
  ) {}

  private cliConfig(): AiProviderCliConfig {
    return this.getConfig().cursor;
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
    const args = buildCursorArgs(cfg, request.cwd, prompt, bridge);
    const accumulator = createStreamTextAccumulator();
    let newMessage = false;
    let sawErrorResult = false;
    let resultError = "";

    this.logger.debug(
      `Cursor CLI: ${cfg.command} ${args.map(shellQuote).join(" ")}` +
        (bridge ? ` (tool bridge turn ${bridge.turnId})` : ""),
    );

    await runCli({
      command: cfg.command,
      args,
      cwd: request.cwd,
      timeoutMs: request.timeoutMs,
      signal: request.signal,
      env: bridge
        ? { CURSOR_CONFIG_DIR: bridge.cursorConfigDir }
        : undefined,
      onStdoutLine: (line) => {
        const event = parseJsonLine(line);
        if (!event) {
          return;
        }

        if (isCursorResultEvent(event)) {
          if (event.is_error) {
            sawErrorResult = true;
            resultError =
              typeof event.result === "string" && event.result
                ? event.result
                : "Cursor CLI reported an error result";
          } else if (typeof event.result === "string") {
            accumulator.setFinal(event.result, request.onChunk);
          }
          return;
        }

        if (isCursorMessageBoundary(event)) {
          newMessage = true;
          return;
        }
        const text = extractCursorAssistantText(event);
        if (!text) return;
        if (newMessage) {
          accumulator.setFinal(text, request.onChunk, request.onReplace);
        } else if (isCursorTextDelta(event)) {
          accumulator.append(text, request.onChunk);
        } else {
          accumulator.emit(text, request.onChunk, request.onReplace);
        }
        newMessage = false;
      },
      onStderrLine: (line) => {
        this.logger.debug("Cursor CLI stderr", line);
      },
    });

    if (sawErrorResult) {
      throw new Error(resultError || "Cursor CLI failed");
    }

    const content = accumulator.content.trim();
    if (!content) {
      throw new Error("Cursor CLI returned empty output");
    }

    return {
      content,
      providerId: this.id,
    };
  }
}

export function buildCursorArgs(
  config: AiProviderCliConfig,
  cwd: string,
  prompt: string,
  toolBridge?: AiToolBridgeSession,
): string[] {
  const args = [
    "-p",
    "--output-format",
    "stream-json",
    "--stream-partial-output",
    "--trust",
    "--force",
    "--workspace",
    cwd,
  ];

  if (config.model) {
    args.push("--model", config.model);
  }

  args.push(...config.extraArgs, prompt);
  return toolBridge ? ensureApproveMcps(args) : args;
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:@=-]+$/.test(value)) {
    return value;
  }
  return JSON.stringify(value);
}
