import { describe, expect, it } from "vitest";
import { resolveCanopyWorkdir } from "../../src/services/ai/workdir";

describe("resolveCanopyWorkdir", () => {
  const projects = [
    { path: "/tmp/proj-a", workdir_hash: "aaaaaaaa" },
    { path: "/tmp/proj-b", workdir_hash: "bbbbbbbb" },
  ];

  it("uses the scoped Canopy project path", () => {
    expect(
      resolveCanopyWorkdir({
        scope: {
          kind: "context",
          contextId: "aaaaaaaa",
          label: "Project A",
        },
        projects,
        workspaceFolders: ["/tmp/workspace"],
        fallbackCwd: "/tmp",
      }),
    ).toBe("/tmp/proj-a");
  });

  it("matches the editor workspace to a registered Canopy project", () => {
    expect(
      resolveCanopyWorkdir({
        scope: { kind: "general" },
        projects,
        workspaceFolders: ["/tmp/proj-a"],
        fallbackCwd: "/tmp",
      }),
    ).toBe("/tmp/proj-a");
  });

  it("uses the sole Canopy project when the workspace is unrelated", () => {
    expect(
      resolveCanopyWorkdir({
        scope: { kind: "general" },
        projects: [projects[0]],
        workspaceFolders: ["/tmp/workspace"],
        fallbackCwd: "/tmp",
      }),
    ).toBe("/tmp/proj-a");
  });

  it("falls back to the workspace folder when multiple projects exist", () => {
    expect(
      resolveCanopyWorkdir({
        scope: { kind: "general" },
        projects,
        workspaceFolders: ["/tmp/workspace"],
        fallbackCwd: "/tmp",
      }),
    ).toBe("/tmp/workspace");
  });
});
