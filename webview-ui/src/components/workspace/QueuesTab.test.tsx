import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { QueuesData } from "@shared/protocol";
import { QueuesTab, QueuesView } from "./QueuesTab";

const data: QueuesData = {
  queues: [{ id: "q", name: "First" }, { id: "r", name: "Second" }],
  selected: "q",
  members: [{ id: "a", name: "Alpha", status: "running" }, { id: "b", name: "Beta", status: "pending" }],
  candidates: [{ id: "c", name: "Charlie" }],
};

function view(snapshot = data, busy = false, error = "") {
  return renderToStaticMarkup(<QueuesView data={snapshot} busy={busy} error={error}
    message="" choice="" setChoice={vi.fn()} request={vi.fn()} change={vi.fn()} />);
}

it("shows daemon order, text status, candidates and move boundaries", () => {
  const html = view();
  expect(html).toMatch(/First.*Second.*Charlie.*<ol>.*Alpha.*running.*Beta.*pending/);
  expect(html).toMatch(/aria-label="Up Alpha" disabled/);
  expect(html).toMatch(/aria-label="Down Beta" disabled/);
  expect(html).not.toMatch(/aria-label="Up Beta" disabled/);
  expect(html).not.toMatch(/disabled="">Add/);
});

it("blocks all seven actions and the picker during requests and after errors", () => {
  for (const html of [view(data, true), view(data, false, "refused")]) {
    expect(html.match(/<button [^>]* disabled=""/g)).toHaveLength(7);
    expect(html).toContain("<select disabled");
    expect(html).toMatch(/Alpha.*Beta/);
  }
  expect(view(data, false, "refused")).toMatch(/refused.*last known order/);
});

it("distinguishes loading, empty lists and unavailable candidates", () => {
  expect(renderToStaticMarkup(<QueuesTab projectHash="p" />)).toContain("Loading queues");
  expect(view({ ...data, queues: [] })).toContain("No queues available");
  const empty = view({ ...data, members: [], candidates: [] });
  expect(empty).toContain("This queue is empty");
  expect(empty).toContain("No eligible pending specs");
  expect(empty).toContain('disabled="">Add');
  expect(view({ ...data, candidates: [], candidateError: "offline" })).toMatch(/Retry.*offline.*Alpha/);
});
