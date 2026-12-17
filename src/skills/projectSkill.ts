/** Resolve custom instructions for project context chat (no built-in default). */

export interface ProjectSkillConfig {
  enabled: boolean;
  /** Empty / whitespace-only means no skill context. */
  prompt: string;
}

export function resolveProjectSkillPrompt(
  config: ProjectSkillConfig,
): string | undefined {
  if (!config.enabled) {
    return undefined;
  }
  const text = (config.prompt ?? "").trim();
  return text.length > 0 ? text : undefined;
}
