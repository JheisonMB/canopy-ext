import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { GraphTopology } from "@shared/protocol";
import { DagCanvas } from "./DagCanvas";

const topology: GraphTopology = {
  graphId: "g",
  projectHash: "p",
  name: "Build",
  status: "running",
  nodeCount: 2,
  edgeCount: 0,
  runCount: 1,
  updatedAt: 1,
  nodes: [
    { id: "a", label: "Start", kind: "agent", lastStatus: "failed" },
    { id: "b", label: "Package", kind: "agent" },
  ],
  edges: [],
};

it("uses pending not unknown when a run-scoped statuses Map is supplied", () => {
  const statuses = new Map([["a", "running"]]);
  const html = renderToStaticMarkup(
    <DagCanvas topology={topology} statuses={statuses} currentNodeId="a" select={() => {}} />,
  );
  expect(html).toContain("running");
  expect(html).toContain("pending");
  expect(html).not.toContain("unknown");
  expect(html).toMatch(/aria-label="Start · running/);
  expect(html).toMatch(/aria-label="Package · pending/);
});

it("falls back to lastStatus when no statuses Map is supplied", () => {
  const html = renderToStaticMarkup(
    <DagCanvas topology={topology} select={() => {}} />,
  );
  expect(html).toContain("failed");
  expect(html).toContain("unknown");
});
