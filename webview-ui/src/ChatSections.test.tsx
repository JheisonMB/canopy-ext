import { afterEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "./App";
import { ChatView } from "./components/ChatView";

afterEach(() => vi.unstubAllGlobals());

it("shows only open-project guidance before Project Chat binds", () => {
  vi.stubGlobal("document", { getElementById: () => ({ dataset: { view: "chat", scope: "" } }) });
  const html = renderToStaticMarkup(<App />);
  expect(html).toContain('role="status"');
  expect(html).toContain("Open a Canopy project to use Project Chat.");
  expect(html).not.toMatch(/Restoring|button|textarea|tablist/);
});

it("labels the project tablist and offers one New chat button without a picker", () => {
  const html = renderToStaticMarkup(
    <ChatView scope={{ kind: "context", contextId: "a", label: "Alpha" }} messages={[]} />,
  );
  expect(html).toContain('aria-label="Project · Alpha chats"');
  expect(html.match(/aria-label="New chat"/g)).toHaveLength(1);
  expect(html).not.toMatch(/aria-haspopup|role="menu"/);
});
