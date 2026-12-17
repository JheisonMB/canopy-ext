import { atBottom, reconcilePage } from "./conversationWatch";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ConversationEvent, ConversationScope, ExtToWebviewMessage } from "@shared/protocol";
import { postMessage } from "../../vscodeApi";
import { Markdown } from "../Markdown";

let request = 0;
type Scope = Omit<ConversationScope, "sequence">;

export function ConversationPane({ scope, visible = true, onLiveChange }: {
  scope: Scope;
  visible?: boolean;
  onLiveChange?: (live: boolean) => void;
}) {
  const [rows, setRows] = useState<ConversationEvent[]>([]);
  const [status, setStatus] = useState("Loading");
  const [retryDelete, setRetryDelete] = useState(false);
  const [earlier, setEarlier] = useState(false);
  const [paused, pause] = useState(false);
  const [unread, setUnread] = useState(0);
  const pane = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const anchor = useRef<number>();
  const action = useRef<(mode: string) => void>();
  const { projectHash, graphId, generation, nodeId, executionId, attemptId } = scope;

  useLayoutEffect(() => {
    if (!visible) return;
    const el = pane.current!;
    if (anchor.current !== undefined) el.scrollTop += el.scrollHeight - anchor.current;
    else if (follow.current) el.scrollTop = el.scrollHeight;
    anchor.current = undefined;
  }, [rows, visible]);

  useEffect(() => {
    onLiveChange?.(false);
    let list: ConversationEvent[] = [];
    let epoch = "";
    let sequence = 0;
    let mode = "";
    let timer: ReturnType<typeof setTimeout>;
    function read(next = "poll") {
      if (document.hidden || mode === "delete") return;
      clearTimeout(timer);
      mode = next;
      sequence = ++request;
      postMessage({ type: next === "delete" ? "deleteConversation" : "readConversation",
        projectHash, graphId, generation, nodeId, executionId, attemptId, sequence,
        beforeSeq: next === "older" ? list[0]?.seq : undefined,
        afterSeq: next !== "older" ? list.at(-1)?.seq : undefined });
      if (next !== "delete") timer = setTimeout(() => { setStatus("Reconnecting"); read(); }, 10000);
    }
    function receive({ data }: MessageEvent<ExtToWebviewMessage>) {
      if (data?.type !== "conversationPage" || data.sequence !== sequence || data.generation !== generation ||
          data.graphId !== graphId || data.projectHash !== projectHash || data.nodeId !== nodeId ||
          data.attemptId !== attemptId || data.executionId !== executionId) return;
      clearTimeout(timer);
      const older = mode === "older";
      mode = "";
      sequence = 0;
      setRetryDelete(Boolean(data.retryDelete));
      if (data.retryDelete) return;
      const page = data.page;
      if (!page) {
        setStatus(data.error ?? "Reconnecting");
        timer = setTimeout(read, 3000);
        return;
      }
      onLiveChange?.(/^Live\b/.test(page.state));
      const incoming = reconcilePage(list, epoch, page, older);
      if (incoming === "reset") {
        tracking(true);
        list = [];
        setRows([]);
        setEarlier(false);
        setUnread(0);
        epoch = "";
        setStatus("History changed · reloading");
        read();
        return;
      }
      epoch = page.epoch;
      if (incoming === "gap") {
        setStatus("History gap · reconnecting");
        timer = setTimeout(read, 2000);
        return;
      }
      if (incoming.length) {
        if (older) {
          tracking(false);
          anchor.current = pane.current?.scrollHeight;
          if (incoming[0].seq === page.first) pane.current?.focus();
        } else if (!follow.current) setUnread(n => n + incoming.length);
        list = older ? [...incoming, ...list] : [...list, ...incoming];
        if (!older && follow.current && list.length > 500) list = list.slice(-500);
        setRows(list);
      }
      setEarlier(!!list.length && list[0].seq > page.first);
      setStatus(page.state);
      if (!page.state.startsWith("Deleted") && page.state !== "Expired")
        timer = setTimeout(read, (list.at(-1)?.seq ?? 0) < page.last ? 0 : /Live|Waiting/.test(page.state) ? 500 : 3000);
    }
    function visibility() {
      clearTimeout(timer);
      mode = "";
      sequence = 0;
      if (!document.hidden) read();
    }
    action.current = read;
    window.addEventListener("message", receive);
    document.addEventListener("visibilitychange", visibility);
    read();
    return () => {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [projectHash, graphId, generation, nodeId, executionId, attemptId, onLiveChange]);

  function tracking(value: boolean) {
    follow.current = value;
    pause(!value);
    if (value) setUnread(0);
  }
  return <>
    <p role="status">{status}</p>
    <div className="conversation-actions">
      <button className="btn secondary" onClick={() => action.current?.(retryDelete ? "delete" : "poll")}>{retryDelete ? "Retry deletion" : "Retry conversation"}</button>
      <button className="btn secondary" onClick={() => action.current?.("delete")}>Delete saved conversation</button>
      {earlier && <button className="btn secondary" onClick={() => action.current?.("older")}>Load earlier</button>}
    </div>
    <div className="step-output" role="region" aria-label="CLI conversation" tabIndex={0} ref={pane}
      onScroll={e => {
        const el = e.currentTarget;
        if (visible) tracking(atBottom(el));
      }}>
      <ol className="conversation-list" start={rows[0]?.seq}>
        {rows.map(row => <li key={row.seq}><strong>{row.role}</strong>
          {row.role === "Assistant" ? <Markdown inert content={row.text} /> : <pre>{row.text}</pre>}
        </li>)}
      </ol>
    </div>
    {paused && <button className="btn secondary" onClick={() => {
      pane.current!.focus();
      pane.current!.scrollTop = pane.current!.scrollHeight;
      tracking(true);
    }}>Jump to latest ({unread})</button>}
  </>;
}
