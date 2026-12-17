import { EventEmitter } from "events";
import type { CanopyItem } from "@shared/protocol";

export type WorkspaceEvents = {
  changed: [items: CanopyItem[]];
};

export class WorkspaceService {
  private readonly emitter = new EventEmitter();
  private items: CanopyItem[] = [];

  constructor() {
    this.items = defaultItems();
  }

  getItems(): CanopyItem[] {
    return this.items;
  }

  getItem(id: string): CanopyItem | undefined {
    return findItem(this.items, id);
  }

  refresh(): CanopyItem[] {
    this.items = defaultItems();
    this.emitter.emit("changed", this.items);
    return this.items;
  }

  onChanged(listener: (items: CanopyItem[]) => void): () => void {
    this.emitter.on("changed", listener);
    return () => this.emitter.off("changed", listener);
  }
}

function findItem(items: CanopyItem[], id: string): CanopyItem | undefined {
  for (const item of items) {
    if (item.id === id) {
      return item;
    }
    if (item.children) {
      const found = findItem(item.children, id);
      if (found) {
        return found;
      }
    }
  }
  return undefined;
}

function defaultItems(): CanopyItem[] {
  return [
    {
      id: "workspace",
      label: "Workspace",
      description: "Root",
      children: [
        {
          id: "agents",
          label: "Agents",
          description: "Registered agents",
          children: [
            { id: "agent-1", label: "Planner", description: "Plans work" },
            { id: "agent-2", label: "Builder", description: "Implements changes" },
          ],
        },
        {
          id: "graphs",
          label: "Graphs",
          description: "Reusable workflows",
          children: [
            { id: "graph-1", label: "Onboarding", description: "New user flow" },
            { id: "graph-2", label: "Review", description: "Code review loop" },
          ],
        },
      ],
    },
  ];
}
