import { currentAttempts, initialAttempt, type ExtToWebviewMessage, type StepSnapshot, type WebviewToExtMessage } from "@shared/protocol";

export type Selection = { node: string; id?: string; run?: string };

export function chooseStep(data: StepSnapshot, pin?: Selection): Selection | undefined {
  const attempts = currentAttempts(data.attempts, data.activeExecutionId);
  if (pin) {
    return { node: pin.node, id: pin.id ?? data.attempts.find(a => a.node_id === pin.node && (pin.run === undefined || (a.execution_id ?? "") === pin.run))?.id };
  }
  const first = initialAttempt(data.topology, attempts);
  return first ? { node: first.node_id, id: first.id } : undefined;
}

export function stepWatch(
  projectHash: string, graphId: string, generation: string,
  send: (msg: WebviewToExtMessage) => void,
  update: (data?: StepSnapshot, error?: string) => void,
  keepPolling: () => boolean = () => false,
) {
  let historyLimit = 100;
  let sequence = 0;
  let timer: ReturnType<typeof setTimeout>;
  let visible = false;
  let busy = false;
  let queued = false;
  let attemptId: string | undefined;

  function refresh() {
    clearTimeout(timer);
    if (!visible) return;
    if (busy) {
      queued = true;
      return;
    }
    busy = true;
    queued = false;
    send({ type: "readSteps", projectHash, graphId, generation, sequence: ++sequence, attemptId, historyLimit });
  }

  return {
    refresh,
    older(loaded: number) {
      historyLimit = Math.max(historyLimit, loaded) + 100;
      refresh();
    },
    select(id?: string) {
      attemptId = id;
      refresh();
    },
    visibility(show: boolean) {
      visible = show;
      clearTimeout(timer);
      busy = false;
      if (show) refresh();
    },
    receive(msg: ExtToWebviewMessage) {
      if (!visible || !busy || msg.type !== "stepSnapshot" || msg.projectHash !== projectHash ||
          msg.graphId !== graphId || msg.generation !== generation || msg.sequence !== sequence) return;
      busy = false;
      if (queued) {
        refresh();
        return;
      }
      update(msg.snapshot, msg.error);
      if (!busy && (msg.snapshot?.live || msg.error || keepPolling())) timer = setTimeout(refresh, 2000);
    },
    close() {
      visible = false;
      clearTimeout(timer);
      send({ type: "closeSteps", generation });
    },
  };
}
