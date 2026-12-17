import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import type { ChatScope, WebviewKind } from "@shared/protocol";

export interface WebviewHtmlOptions {
  extensionUri: vscode.Uri;
  webview: vscode.Webview;
  view: WebviewKind;
  scope?: ChatScope;
  title?: string;
}

export function buildWebviewHtml(options: WebviewHtmlOptions): string {
  const { extensionUri, webview, view, scope, title = "Canopy" } = options;
  const nonce = getNonce();
  const distUri = vscode.Uri.joinPath(extensionUri, "dist", "webview");
  const { scriptUri, styleUri } = resolveAssets(webview, distUri);

  const csp = [
    "default-src 'none'",
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}'`,
    `img-src ${webview.cspSource} data:`,
    `font-src ${webview.cspSource}`,
  ].join("; ");

  const scopeAttr = scope ? encodeURIComponent(JSON.stringify(scope)) : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  ${styleUri ? `<link rel="stylesheet" href="${styleUri}" />` : ""}
</head>
<body>
  <div id="root" data-view="${view}" data-scope="${scopeAttr}"></div>
  <script type="module" nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

function resolveAssets(
  webview: vscode.Webview,
  distUri: vscode.Uri,
): { scriptUri: string; styleUri: string | undefined } {
  const distPath = distUri.fsPath;
  const assetsDir = path.join(distPath, "assets");

  if (fs.existsSync(assetsDir)) {
    const files = fs.readdirSync(assetsDir);
    const js = files.find((f) => f.endsWith(".js"));
    const css = files.find((f) => f.endsWith(".css"));
    if (js) {
      return {
        scriptUri: webview
          .asWebviewUri(vscode.Uri.joinPath(distUri, "assets", js))
          .toString(),
        styleUri: css
          ? webview
              .asWebviewUri(vscode.Uri.joinPath(distUri, "assets", css))
              .toString()
          : undefined,
      };
    }
  }

  // Fallback for predictable Vite lib/build filenames
  const scriptUri = webview
    .asWebviewUri(vscode.Uri.joinPath(distUri, "assets", "index.js"))
    .toString();
  const styleUri = webview
    .asWebviewUri(vscode.Uri.joinPath(distUri, "assets", "index.css"))
    .toString();
  return { scriptUri, styleUri };
}

function getNonce(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let nonce = "";
  for (let i = 0; i < 32; i++) {
    nonce += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return nonce;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
