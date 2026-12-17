import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync("webview-ui/src/styles/vscode.css", "utf8");

it("stacks Queue over independently scrolling Backlog at every width", () => {
  expect(css).toMatch(/\.workspace-body\.ops-body\s*\{[^}]*overflow: hidden/);
  expect(css).toMatch(/\.ops-board\s*\{[^}]*height: 100%;[^}]*grid-template-columns: minmax\(0, 1fr\);[^}]*grid-template-rows: auto minmax\(0, 1fr\);/);
  expect(css).not.toContain(".ops-body .graph-tab");
  expect(css).not.toContain(".ops-board .run-progress");
  expect(css).toMatch(/\.ops-target \.section-head\s*\{[^}]*flex: none; flex-wrap: wrap/);
  expect(css).toMatch(/\.ops-board > \.backlog-tab\s*\{[^}]*min-width: 0;\s*min-height: 0;\s*overflow-y: auto/);
  expect(css).toMatch(/\.table-wrap\s*\{[^}]*overflow: auto/);
  expect(css).not.toMatch(/\.ops-board select\s*\{[^}]*max-width: 36%/);
  expect(css).toMatch(/\.queue-notices\s*\{[^}]*max-height:[^}]*overflow-y: auto/);
});

it("scrolls linked cards horizontally with vertical drop markers", () => {
  expect(css).toMatch(/\.queue-strip\s*\{[^}]*overflow-x: auto/);
  expect(css).toMatch(/\.queue-strip ol\s*\{[^}]*display: flex;[^}]*flex-wrap: nowrap/);
  expect(css).toMatch(/\.queue-strip li\s*\{[^}]*flex: 0 0 \d+px/);
  expect(css).toMatch(/\.queue-link\s*\{[^}]*border-top: 1px solid var\(--canopy-border\)/);
  expect(css).toContain("inset 2px 0 var(--vscode-focusBorder)");
  expect(css).toContain("inset -2px 0 var(--vscode-focusBorder)");
  expect(css).toMatch(/forced-colors: active[^@]*border-left: 2px solid Highlight[^@]*border-right: 2px solid Highlight/);
});

it("themes the board and keeps icon targets at least 24px", () => {
  expect(css).toMatch(/\.ops-board \.ops-icon\s*\{[^}]*min-width: 24px;[^}]*min-height: 24px;[^}]*background: transparent/);
  expect(css).toMatch(/\.ops-board select, \.ops-board option\s*\{[^}]*--vscode-dropdown-background[^}]*--vscode-dropdown-foreground[^}]*--vscode-dropdown-border/);
});
