import type { AiProviderChoice } from "@shared/protocol";
import type { ProviderRouter } from "../../services/ai";
import {
  writeAiModelSetting,
  writeAiProviderSetting,
} from "../../services/ai/settingsWriter";

export async function applyAiProvider(
  router: ProviderRouter | undefined,
  provider: AiProviderChoice,
): Promise<void> {
  await writeAiProviderSetting(provider);
  await router?.setProvider(provider);
}

export async function applyAiModel(
  router: ProviderRouter | undefined,
  model: string,
): Promise<void> {
  if (!router) {
    return;
  }
  const status = router.getStatus();
  const target =
    status.configuredProvider === "codex"
      ? "codex"
      : status.configuredProvider === "cursor"
        ? "cursor"
        : status.providers.find((p) => p.id === "cursor" && p.available)
          ? "cursor"
          : "codex";
  await writeAiModelSetting(target, model);
  await router.setModel(model);
}
