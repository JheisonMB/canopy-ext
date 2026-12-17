import { useEffect, useMemo, useReducer } from "react";
import {
  buildSpecActionRequest, isBusyGraphStatus, queueProcessor,
  type ExtToWebviewMessage, type ProjectOverviewSnapshot, type QueueUpdate, type SpecRunGraphOption,
} from "@shared/protocol";
import { postMessage } from "../../vscodeApi";

type Result = Extract<ExtToWebviewMessage, { type: "specActionResult" }>;
type Entry = {
  action: Result["action"];
  graphId: string;
  queueId: string;
  reader?: (result: Result) => void;
  fromReader: boolean;
  result?: Result;
  members?: ProjectOverviewSnapshot["members"];
};

// The host serializes actions per spec and doesn't reply to duplicate submissions.
export class SpecActions {
  private entries = new Map<string, Entry>();
  constructor(private projectHash: string, private changed: () => void) {}

  get(id: string) { return this.entries.get(id); }

  // Once membership refreshes, the snapshot owns the queued state again.
  refresh(members: ProjectOverviewSnapshot["members"]) {
    for (const [id, entry] of this.entries) {
      if (entry.result?.ok && entry.members !== members) this.entries.delete(id);
    }
  }

  submit(id: string, action: Result["action"], graph?: SpecRunGraphOption, reader?: Entry["reader"]) {
    const current = this.get(id);
    if (current && !current.result) return;
    const request = buildSpecActionRequest(action, this.projectHash, id, graph);
    if (!request) return;
    this.entries.set(id, { action, graphId: request.graphId, queueId: request.queueId, reader, fromReader: !!reader });
    this.changed();
    postMessage(request);
  }

  receive(message: ExtToWebviewMessage, members?: ProjectOverviewSnapshot["members"]) {
    if (message?.type !== "specActionResult" || message.projectHash !== this.projectHash) return;
    const entry = this.get(message.specId);
    if (!entry || entry.result || entry.action !== message.action ||
        (message.graphId && entry.graphId !== message.graphId) ||
        (message.queueId && entry.queueId !== message.queueId)) return;
    entry.reader?.(message);
    this.entries.set(message.specId, { ...entry, reader: undefined, result: message, members: message.ok ? members : undefined });
    this.changed();
  }
}

export function useSpecActions(
  projectHash: string, members?: ProjectOverviewSnapshot["members"], shared?: SpecActions,
) {
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const actions = useMemo(() => shared ?? new SpecActions(projectHash, changed), [shared, projectHash]);
  useEffect(() => {
    if (shared) return;
    actions.refresh(members);
    const receive = (event: MessageEvent<ExtToWebviewMessage>) => actions.receive(event.data, members);
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [actions, members, shared]);
  return actions;
}

export function dashboardQueue(overview: ProjectOverviewSnapshot, update?: QueueUpdate) {
  const queue = overview.queues[0];
  const processor = queueProcessor(overview);
  const graph = processor && { ...processor, busy: isBusyGraphStatus(processor.status, processor.blocked) };
  const pending = update?.pending && update.projectHash === overview.projectHash && update.queueId === queue?.id;
  const ids = new Set(overview.members?.map(member => member.id));
  const reason = overview.status === "offline" ? "Canopy daemon unreachable. Use Refresh to retry."
    : !queue ? "No queue available."
    : !graph ? "No graph bound to the queue. Refresh to retry."
    : !overview.members || overview.queueError ? "Queue membership unavailable. Refresh to retry."
    : pending || overview.clearingId ? "Updating queue…" : undefined;

  return (id: string, actions: SpecActions) => {
    const entry = actions.get(id);
    const waiting = entry && !entry.result;
    const confirmed = entry?.result?.ok && entry.action === "queue" && entry.queueId === queue?.id
      && entry.members === overview.members;
    const queued = ids.has(id) || confirmed;
    const disabled = reason ?? (waiting ? "Spec action in progress." : queued ? "Already queued." : undefined);
    return {
      label: waiting && entry.action === "queue" ? "Queueing…" : queued ? "Queued" : "Add",
      hint: disabled ?? `Add using ${graph?.name}`,
      disabled: !!disabled,
      result: entry?.fromReader || (entry?.result?.ok && !confirmed) ? undefined : entry?.result,
      add() {
        if (!disabled) actions.submit(id, "queue", graph);
      },
    };
  };
}
