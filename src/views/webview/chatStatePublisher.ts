import type { ChatScope } from "@shared/protocol";
import type { ChatService } from "../../services/chatService";
import type { ProviderRouter } from "../../services/ai";
import type { WebviewMessenger } from "./webviewMessenger";

export function publishChatState(
  messenger: WebviewMessenger | undefined,
  chatService: ChatService,
  scope: ChatScope,
  providerRouter?: ProviderRouter,
): ChatScope {
  if (!messenger) {
    return chatService.ensureScope(scope);
  }

  const activeScope = chatService.ensureScope(scope);
  messenger.post({
    type: "chatList",
    scope: activeScope,
    threads: chatService.listThreads(activeScope),
    activeChatId: chatService.getActiveChatId(activeScope),
  });
  messenger.post({
    type: "chatHistory",
    scope: activeScope,
    messages: chatService.getHistory(activeScope),
  });
  messenger.post({
    type: "chatBusy",
    scope: activeScope,
    chatId: chatService.getActiveChatId(activeScope),
    busy: chatService.isBusy(activeScope),
  });
  if (providerRouter) {
    messenger.post({
      type: "aiStatus",
      status: providerRouter.getStatus(),
    });
  }
  return activeScope;
}
