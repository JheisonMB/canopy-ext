import * as vscode from "vscode";
import {
  isWebviewToExtMessage,
  type ExtToWebviewMessage,
  type WebviewToExtMessage,
} from "@shared/protocol";

export type MessageHandler = (message: WebviewToExtMessage) => void | Promise<void>;

export class WebviewMessenger implements vscode.Disposable {
  private readonly disposable: vscode.Disposable;

  constructor(
    private readonly webview: vscode.Webview,
    handler: MessageHandler,
  ) {
    this.disposable = webview.onDidReceiveMessage(async (raw: unknown) => {
      if (!isWebviewToExtMessage(raw)) {
        return;
      }
      await handler(raw);
    });
  }

  post(message: ExtToWebviewMessage): void {
    void this.webview.postMessage(message);
  }

  dispose(): void {
    this.disposable.dispose();
  }
}
