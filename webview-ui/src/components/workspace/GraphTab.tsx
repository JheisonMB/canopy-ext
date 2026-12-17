import { useEffect, useRef } from "react";
import { orderedGraphs, queueProcessor, type ProjectOverviewSnapshot } from "@shared/protocol";
import { RunProgress, type RunFocus } from "./RunProgress";

interface Props {
  overview: ProjectOverviewSnapshot;
  preferredId?: string;
  graphId?: string;
  focus?: RunFocus;
  epoch?: number;
  refresh?: number;
  onSelect?: (id?: string) => void;
  onOpenSpec?: (id: string) => void;
}

export function GraphTab({ overview, preferredId, graphId, focus, epoch, refresh, onSelect, onOpenSpec }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (!returning.current) return;
    returning.current = false;
    container.current?.querySelector<HTMLElement>("#run-title")?.focus();
  }, [epoch]);
  const graphs = orderedGraphs(overview.graphs);
  const pin = focus?.projectHash === overview.projectHash ? focus : undefined;
  const target = pin?.graphId ?? graphId;
  const graph = target ? graphs.find(g => g.id === target) : queueProcessor(overview, preferredId) ?? graphs[0];
  const unavailable = overview.status === "offline" ? "Offline" : overview.graphsUnavailable ? "Graphs unavailable"
    : target && !graph ? "Graph unavailable · " + target : undefined;

  return <div className="graph-tab" ref={container}>
    <label>Graph{" "}
      <select aria-label="Project graph" value={graph?.id ?? ""} disabled={!graphs.length}
        onChange={event => onSelect?.(event.target.value)}>
        {!graph && <option value="" disabled>{target ? "Graph unavailable" : "No graphs"}</option>}
        {graphs.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select>
    </label>
    <RunProgress key={JSON.stringify([overview.projectHash, graph?.id, epoch])}
      projectHash={overview.projectHash} graph={graph} focus={pin} unavailable={unavailable}
      refresh={refresh} specs={overview.specs} onOpenSpec={onOpenSpec}
      onReturn={() => { returning.current = true; onSelect?.(); }} />
  </div>;
}
