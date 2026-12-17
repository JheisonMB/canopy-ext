import { useEffect } from "react";
import {
  isExtToWebviewMessage,
  type ExtToWebviewMessage,
} from "@shared/protocol";

export function useExtensionMessage(
  handler: (message: ExtToWebviewMessage) => void,
): void {
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!isExtToWebviewMessage(data)) {
        return;
      }
      handler(data);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [handler]);
}
