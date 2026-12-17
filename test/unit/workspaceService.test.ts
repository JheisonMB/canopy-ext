import { describe, expect, it } from "vitest";
import { WorkspaceService } from "../../src/services/workspaceService";

describe("WorkspaceService", () => {
  it("still seeds demo items for legacy consumers", () => {
    const service = new WorkspaceService();
    expect(service.getItem("agent-1")?.label).toBe("Planner");
  });
});
