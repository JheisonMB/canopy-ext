import type { AiToolCall } from "../services/ai/types";

const TOOL_BLOCK_RE =
  /<<<TOOL\s*([\s\S]*?)\s*TOOL>>>/g;

let toolIdCounter = 0;

export function extractToolCallsFromText(content: string): {
  content: string;
  toolCalls: AiToolCall[];
} {
  const toolCalls: AiToolCall[] = [];
  const cleaned = content.replace(TOOL_BLOCK_RE, (_full, body: string) => {
    const parsed = parseToolPayload(body.trim());
    if (parsed) {
      toolIdCounter += 1;
      toolCalls.push({
        id: `skill-tc-${Date.now()}-${toolIdCounter}`,
        name: parsed.name,
        args: parsed.args,
      });
    }
    return "";
  });

  return {
    content: cleaned.replace(/\n{3,}/g, "\n\n").trim(),
    toolCalls,
  };
}

function parseToolPayload(
  body: string,
): { name: string; args: Record<string, unknown> } | undefined {
  try {
    const json = JSON.parse(body) as {
      name?: unknown;
      args?: unknown;
      arguments?: unknown;
    };
    if (typeof json.name !== "string" || !json.name.trim()) {
      return undefined;
    }
    const rawArgs = json.args ?? json.arguments ?? {};
    const args =
      rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)
        ? (rawArgs as Record<string, unknown>)
        : {};
    return { name: json.name.trim(), args };
  } catch {
    return undefined;
  }
}
