import { describe, expect, it, vi, beforeEach } from "vitest";
import { ProjectService, countsForProject } from "../../src/services/projectService";
import type { Logger } from "../../src/output/logger";
import type { CanopyClient } from "../../src/services/canopyClient";

function mockLogger(): Logger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    show: vi.fn(),
    dispose: vi.fn(),
  } as unknown as Logger;
}

describe("ProjectService", () => {
  let client: CanopyClient;
  let service: ProjectService;

  beforeEach(async () => {
    client = {
      status: vi.fn(async () => ({
        connected: true,
        raw: "ok",
        version: "3.2.3",
        port: 7755,
      })),
      searchProjects: vi.fn(async () => [
        {
          name: "alpha",
          path: "/tmp/alpha",
          workdir_hash: "aaa",
          description: null,
          tags: null,
        },
        {
          name: "bravo-csc",
          path: "/tmp/bravo",
          workdir_hash: "bbb",
          description: null,
          tags: null,
        },
      ]),
      listAllSpecs: vi.fn(async () => [
        { id: "1", name: "a", status: "running", workdir: "/tmp/alpha" },
        { id: "2", name: "b", status: "pending", workdir: "/tmp/alpha" },
        { id: "3", name: "c", status: "completed", workdir: "/tmp/alpha" },
        {
          id: "4",
          name: "d",
          status: "completed",
          workdir: null,
          graph_id: "g-alpha",
        },
        { id: "5", name: "e", status: "completed", workdir: "/tmp/bravo" },
      ]),
      listGraphs: vi.fn(async () => [
        {
          id: "g-alpha",
          name: "alpha-graph",
          status: "completed",
          workdir: "/tmp/alpha",
        },
      ]),
      registerProject: vi.fn(),
      unregisterProject: vi.fn(),
      resetSession: vi.fn(),
    } as unknown as CanopyClient;

    service = new ProjectService(mockLogger(), client, 60_000);
    await service.refresh();
  });

  it("aggregates direct and graph-linked specs per project", () => {
    const alpha = service.getProject("aaa");
    expect(alpha?.counts).toEqual({
      active: 1,
      queued: 1,
      done: 2,
      failed: 0,
      skipped: 0,
      total: 4,
    });
    expect(service.getItem("aaa")?.description).toBe("1 / 1 / 2");
  });

  it("filters by name", () => {
    service.setFilter("csc");
    expect(service.getProjects().map((p) => p.name)).toEqual(["bravo-csc"]);
  });
});

describe("countsForProject", () => {
  it("includes specs linked only by graph id", () => {
    const counts = countsForProject(
      {
        name: "alpha",
        path: "/tmp/alpha",
        workdir_hash: "aaa",
      },
      [
        {
          id: "1",
          name: "linked",
          status: "running",
          workdir: null,
          graph_id: "g1",
        },
      ],
      [
        {
          id: "g1",
          name: "graph",
          status: "running",
          workdir: "/tmp/alpha",
        },
      ],
    );
    expect(counts.active).toBe(1);
    expect(counts.total).toBe(1);
  });
});
