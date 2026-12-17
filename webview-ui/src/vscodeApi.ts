import type { WebviewToExtMessage } from "@shared/protocol";

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState<T>(): T | undefined;
  setState<T>(state: T): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

class BrowserStubApi implements VsCodeApi {
  private state: unknown;

  postMessage(message: unknown): void {
    console.debug("[canopy stub] postMessage", message);
  }

  getState<T>(): T | undefined {
    return this.state as T | undefined;
  }

  setState<T>(state: T): void {
    this.state = state;
  }
}

let api: VsCodeApi | undefined;

export function getVsCodeApi(): VsCodeApi {
  if (!api) {
    try {
      api = acquireVsCodeApi();
    } catch {
      api = new BrowserStubApi();
    }
  }
  return api;
}

export function postMessage(message: WebviewToExtMessage): void {
  getVsCodeApi().postMessage(message);
}
