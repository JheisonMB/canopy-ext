import * as vscode from "vscode";
import type { ChatScope } from "@shared/protocol";
import { SETTINGS } from "../constants";
import type { ProjectService } from "../services/projectService";
import type { ProjectOverviewService } from "../services/projectOverviewService";
import { formatSettingsSnapshot } from "../services/extensionSettings";
import {
  resolveGeneralSkillPrompt,
  type GeneralSkillConfig,
} from "./generalProjectsSkill";
import {
  resolveProjectSkillPrompt,
  type ProjectSkillConfig,
} from "./projectSkill";
import { buildProjectSnapshotText } from "./projectSnapshot";

export function readGeneralSkillConfig(
  config: vscode.WorkspaceConfiguration = vscode.workspace.getConfiguration(),
): GeneralSkillConfig {
  return {
    enabled: config.get<boolean>(SETTINGS.chatGeneralSkillEnabled, true),
    prompt: config.get<string>(SETTINGS.chatGeneralSkillPrompt, "") ?? "",
    includeProjectSnapshot: config.get<boolean>(
      SETTINGS.chatGeneralSkillIncludeSnapshot,
      true,
    ),
    includeSettingsSnapshot: config.get<boolean>(
      SETTINGS.chatGeneralSkillIncludeSettingsSnapshot,
      true,
    ),
  };
}

export function readProjectSkillConfig(
  config: vscode.WorkspaceConfiguration = vscode.workspace.getConfiguration(),
): ProjectSkillConfig {
  return {
    enabled: config.get<boolean>(SETTINGS.chatProjectSkillEnabled, true),
    prompt: config.get<string>(SETTINGS.chatProjectSkillPrompt, "") ?? "",
  };
}

export async function buildSkillContext(input: {
  scope: ChatScope;
  projects: ProjectService;
  overview: ProjectOverviewService;
}): Promise<string | undefined> {
  if (input.scope.kind === "general") {
    const skillConfig = readGeneralSkillConfig();
    const skill = resolveGeneralSkillPrompt(skillConfig);
    if (!skill) {
      return undefined;
    }

    const parts = [skill];
    if (skillConfig.includeProjectSnapshot) {
      parts.push(
        await buildProjectSnapshotText(input.projects, input.overview, {
          detailed: true,
        }),
      );
    }
    if (skillConfig.includeSettingsSnapshot) {
      parts.push(formatSettingsSnapshot());
    }
    return parts.join("\n\n");
  }

  if (input.scope.kind === "context") {
    const cfg = readProjectSkillConfig();
    return resolveProjectSkillPrompt(cfg);
  }

  return undefined;
}
