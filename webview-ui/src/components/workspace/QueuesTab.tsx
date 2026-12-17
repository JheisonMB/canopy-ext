import { type RefObject, useEffect, useRef, useState } from "react";
import type { MembershipChange, QueuesData, QueuesRequest, QueuesResult } from "@shared/protocol";
import { postMessage } from "../../vscodeApi";

type Action = MembershipChange["action"];
const progress = { add: "Adding spec…", up: "Moving up…", down: "Moving down…", remove: "Confirming removal and updating queue…" };

export function QueuesTab({ projectHash, result }: { projectHash: string; result?: QueuesResult }) {
  const pending = useRef<QueuesRequest>();
  const root = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<QueuesData>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("Loading queues…");
  const [busy, setBusy] = useState(true);
  const [choice, setChoice] = useState("");
  const selected = data?.selected;
  const members = data?.members ?? [];


  function request(queueId?: string, change?: MembershipChange) {
    if (pending.current || (change && error)) return;
    const request = { projectHash, requestId: crypto.randomUUID(), queueId, change };
    pending.current = request;
    setBusy(true);
    setError("");
    setMessage(change ? progress[change.action] : queueId ? "Loading members…" : "Loading queues…");
    if (data && selected !== queueId) {
      setData({ queues: data.queues, selected: queueId, members: [], candidates: [] });
      setChoice("");
    }
    postMessage({ type: "manageQueues", request });
  }

  useEffect(() => { request(); }, [projectHash]);

  useEffect(() => {
    const sent = pending.current;
    if (!result || !sent || result.projectHash !== projectHash ||
        result.requestId !== sent.requestId || result.queueId !== sent.queueId) return;
    pending.current = undefined;
    setBusy(false);
    const change = sent.change;
    setMessage(result.cancelled ? "Removal cancelled." : result.error ? "" : change ? "Queue updated." : "");
    setError(result.error ?? "");
    if (result.data) {
      const next = result.data;
      setData(old => result.error && old && old.selected === next.selected
        ? { ...old, queues: next.queues } : next);
    }
    if (!change) return;
    const panel = root.current;
    const index = change.expected.indexOf(change.specId);
    const removed = change.action === "remove" && !result.cancelled;
    const target = removed ? change.expected[index + 1] ?? change.expected[index - 1] : change.specId;
    const frame = requestAnimationFrame(() => {
      if (!panel?.isConnected || document.activeElement !== document.body) return;
      const row = Array.from(panel.querySelectorAll("li")).find(li => li.dataset.id === target);
      const control = result.error ? panel.querySelector("button")
        : change.action === "add" ? panel.querySelector("select:enabled")
        : removed ? row?.querySelector("strong")
        : row?.querySelector(`button[data-action="${change.action}"]:enabled`) ?? row?.querySelector("button:enabled");
      ((control as HTMLElement | null) ?? panel.querySelector("h3"))?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [result, projectHash]);

  function change(action: Action, specId: string) {
    request(selected, { action, specId, expected: members.map(m => m.id) });
  }

  return <QueuesView {...{ root, data, message, error, busy, choice, setChoice, change, request }} />;
}

interface QueuesViewProps {
  root?: RefObject<HTMLDivElement>;
  data?: QueuesData;
  message: string;
  error: string;
  busy: boolean;
  choice: string;
  setChoice: (id: string) => void;
  change: (action: Action, id: string) => void;
  request: (id?: string) => void;
}

export function QueuesView({
  root, data, message, error, busy, choice, setChoice, change, request,
}: QueuesViewProps) {
  const selected = data?.selected;
  const members = data?.members ?? [];
  const candidates = data?.candidates ?? [];
  const pick = candidates.find(c => c.id === choice) ?? candidates[0];
  const blocked = busy || !!error;
  return <div ref={root} className="queues-tab">
    <div className="queue-line">
      <h2>Queues</h2>
      <button className="btn secondary" aria-disabled={busy} onClick={() => request(selected)}>
        {error || data?.candidateError ? "Retry" : "Refresh"}
      </button>
      <span role="status">{message}</span>
    </div>
    {error && <p role="alert">{error} {members.length > 0 && "Showing last known order."} Refresh before editing.</p>}
    {!blocked && !data?.queues.length && <p>No queues available.</p>}
    {!!data?.queues.length && <div className="specs-tab">
      <div className="specs-list">
        {data.queues.map(q => <button key={q.id} className="queue-option" aria-pressed={selected === q.id}
          aria-disabled={busy} onClick={() => request(q.id)}>{q.name}</button>)}
      </div>
      <section className="specs-detail" aria-busy={busy}>
        <h3 tabIndex={-1}>{data.queues.find(q => q.id === selected)?.name}</h3>
        <div className="queue-line">
          <label>Pending spec <select value={pick?.id ?? ""} disabled={blocked || !pick}
            onChange={event => setChoice(event.target.value)}>
            {candidates.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          <button className="btn" disabled={blocked || !pick} onClick={() => pick && change("add", pick.id)}>Add</button>
        </div>
        {!blocked && (data.candidateError ? <p role="alert">Could not load pending specs. {data.candidateError}</p>
          : !pick && <p>No eligible pending specs in this project.</p>)}
        {!blocked && !members.length && <p>This queue is empty.</p>}
        <ol>{members.map((m, i) => <li key={m.id} data-id={m.id}>
          <div className="queue-line">
            <strong tabIndex={-1}>{m.name}</strong>
            <span className="pill">{m.status}</span>
            {(["up", "down", "remove"] as const).map(action => {
              const label = action[0].toUpperCase() + action.slice(1);
              return <button key={action} className="btn secondary" data-action={action}
                aria-label={`${label} ${m.name}`} onClick={() => change(action, m.id)}
                disabled={blocked || (action === "up" && !i) || (action === "down" && i === members.length - 1)}>
                {label}
              </button>;
            })}
          </div>
        </li>)}</ol>
      </section>
    </div>}
  </div>;
}
