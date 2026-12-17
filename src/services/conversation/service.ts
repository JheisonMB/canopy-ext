import { join } from "node:path";
import { runningStep, type ConversationPage } from "@shared/protocol";
import type { CanopyClient } from "../canopyClient";
import type { ProjectService } from "../projectService";
import { Journal } from "./journal";
import { conflicts, type Target } from "./source";

export class ConversationService {
  private journal: Journal;
  private timer?: ReturnType<typeof setTimeout>;
  private disposed = false;
  private active = new Set<string>();

  constructor(root: string, private client: CanopyClient, private projects: ProjectService,
    private trusted: () => boolean) {
    this.journal = new Journal(join(root, "conversations"));
    this.timer = setTimeout(() => void this.poll(), 3000);
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
  }

  async read(target: Target, before?: number, after?: number, remove = false): Promise<ConversationPage> {
    if (!this.trusted()) return { rows: [], first: 0, last: 0, epoch: "", state: "Local trusted workspace required" };
    if (!remove && !target.row.session_id && target.row.spec_id) {
      const spec = await this.client.getSpec(target.row.spec_id).catch(() => undefined);
      if (spec?.id === target.row.spec_id && (!spec.graph_id || spec.graph_id === target.graph)) target.spec = spec.name;
    }
    return this.journal.read(target, before, after, remove);
  }

  private async poll() {
    try {
      if (!this.trusted()) return;
      for (const project of this.projects.trackedProjects()) {
        if (this.disposed) return;
        const graphs = await this.client.listGraphs(project.path).catch(() => []);
        for (const graph of graphs) {
          if (graph.workdir && graph.workdir !== project.path) continue;
          const key = JSON.stringify([project.workdir_hash, graph.id]);
          if (!this.active.has(key) && !/running|active|blocked/i.test(graph.status)) continue;
          const page = await this.client.listGraphNodeRuns(graph.id, { limit: 50 }).catch(() => undefined);
          if (!page || page.graph_id !== graph.id) continue;
          const draining = this.active.has(key);
          this.active.delete(key);
          for (const row of page.runs) {
            if (this.disposed || !this.trusted()) return;
            if (!row.id || !row.node_id || (row.graph_id && row.graph_id !== graph.id)) continue;
            if (runningStep(row.status)) this.active.add(key);
            else if (!draining || !(Date.parse(row.completed_at ?? "") > Date.now() - 60000)) continue;
            else if (Date.parse(row.completed_at ?? "") > Date.now() - 10000) this.active.add(key);
            if (!row.platform) {
              const detail = await this.client.getNodeRun(row.id).catch(() => undefined);
              if (!detail || detail.id !== row.id ||
                  (detail.graph_id != null && detail.graph_id !== graph.id) ||
                  (detail.node_id != null && detail.node_id !== row.node_id) ||
                  (detail.execution_id != null && row.execution_id && detail.execution_id !== row.execution_id) ||
                  (detail.session_id && row.session_id && detail.session_id !== row.session_id)) continue;
              row.platform = detail.platform;
            }
            await this.read({ project: project.workdir_hash, path: project.path, graph: graph.id,
              name: graph.name, row, competing: page.runs.some(other => conflicts(row, other)) }).catch(() => undefined);
          }
        }
      }
    } catch { /* Capture is independent of graph execution. */ }
    finally { if (!this.disposed) this.timer = setTimeout(() => void this.poll(), 4000); }
  }
}
