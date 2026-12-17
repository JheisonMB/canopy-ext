import * as vscode from "vscode";
import { OUTPUT_CHANNEL_NAME } from "../constants";

export class Logger implements vscode.Disposable {
  private readonly channel: vscode.LogOutputChannel;

  constructor() {
    this.channel = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME, {
      log: true,
    });
  }

  info(message: string, ...args: unknown[]): void {
    this.channel.info(format(message, args));
  }

  warn(message: string, ...args: unknown[]): void {
    this.channel.warn(format(message, args));
  }

  error(message: string, ...args: unknown[]): void {
    this.channel.error(format(message, args));
  }

  debug(message: string, ...args: unknown[]): void {
    this.channel.debug(format(message, args));
  }

  show(preserveFocus = true): void {
    this.channel.show(preserveFocus);
  }

  dispose(): void {
    this.channel.dispose();
  }
}

function format(message: string, args: unknown[]): string {
  if (args.length === 0) {
    return message;
  }
  return `${message} ${args
    .map((a) => (typeof a === "string" ? a : JSON.stringify(a)))
    .join(" ")}`;
}
