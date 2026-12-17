import { useMemo, useState } from "react";
import type {
  ProjectEventsSnapshot,
  ProjectOverviewSnapshot,
} from "@shared/protocol";
import {
  EmptyState,
  FilterChips,
  SearchInput,
  SectionCard,
} from "./primitives";

interface EventsTabProps {
  overview: ProjectOverviewSnapshot;
  events?: ProjectEventsSnapshot;
  loading?: boolean;
  onSelectGraph: (graphId: string) => void;
}

export function EventsTab({
  overview,
  events,
  loading,
  onSelectGraph,
}: EventsTabProps) {
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("all");
  const [kind, setKind] = useState("all");
  const [expanded, setExpanded] = useState<string | undefined>();

  const kinds = useMemo(() => {
    const values = new Set((events?.events ?? []).map((e) => e.kind));
    return ["all", ...[...values].sort()];
  }, [events?.events]);

  const filtered = (events?.events ?? []).filter((event) => {
    if (level !== "all" && event.level !== level) {
      return false;
    }
    if (kind !== "all" && event.kind !== kind) {
      return false;
    }
    const q = query.trim().toLowerCase();
    if (!q) {
      return true;
    }
    return (
      event.summary.toLowerCase().includes(q) ||
      event.kind.toLowerCase().includes(q) ||
      (event.nodeName ?? "").toLowerCase().includes(q) ||
      (event.specCode ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="ws-tab events-tab">
      <p className="muted events-scope-banner" role="status">
        Events are graph-scoped; execution filter unavailable
      </p>
      <div className="toolbar-row">
        <label className="select-label">
          Graph
          <select
            value={events?.graphId ?? overview.graphs[0]?.id ?? ""}
            onChange={(e) => onSelectGraph(e.target.value)}
          >
            {overview.graphs.map((graph) => (
              <option key={graph.id} value={graph.id}>
                {graph.name}
              </option>
            ))}
          </select>
        </label>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search events…"
        />
        <span className="muted">{filtered.length} events</span>
      </div>

      <div className="toolbar-row wrap">
        <FilterChips
          value={level}
          onChange={setLevel}
          options={[
            { id: "all", label: "All levels" },
            { id: "info", label: "info" },
            { id: "success", label: "success" },
            { id: "warning", label: "warning" },
            { id: "error", label: "error" },
          ]}
        />
        <FilterChips
          value={kind}
          onChange={setKind}
          options={kinds.slice(0, 10).map((k) => ({
            id: k,
            label: k === "all" ? "All kinds" : k,
          }))}
        />
      </div>

      <SectionCard title="Event stream">
        {loading && !events ? <EmptyState>Loading events…</EmptyState> : null}
        {!loading && filtered.length === 0 ? (
          <EmptyState>No events match the current filters.</EmptyState>
        ) : null}
        <div className="event-stream">
          {filtered.map((event) => {
            const open = expanded === event.id;
            return (
              <article
                key={event.id}
                className={`event-row tone-${event.level}`}
              >
                <div className="event-main">
                  <div className="event-meta">
                    <span className="muted">{event.when}</span>
                    <span className={`pill status-${event.level}`}>
                      {event.level}
                    </span>
                    <span className="pill muted">{event.kind}</span>
                    {event.nodeName ? (
                      <span className="pill muted">{event.nodeName}</span>
                    ) : null}
                    {event.specCode ? (
                      <span className="pill muted">{event.specCode}</span>
                    ) : null}
                  </div>
                  <div>{event.summary}</div>
                </div>
                {event.payloadJson ? (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() =>
                      setExpanded((current) =>
                        current === event.id ? undefined : event.id,
                      )
                    }
                  >
                    {open ? "Hide payload" : "Payload"}
                  </button>
                ) : null}
                {open && event.payloadJson ? (
                  <pre className="payload-preview">{event.payloadJson}</pre>
                ) : null}
              </article>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
}
