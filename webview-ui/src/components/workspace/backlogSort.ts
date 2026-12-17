import type { ProjectOverviewSpec } from "@shared/protocol";

export const columns = [
  ["code", "Code"],
  ["name", "Name"],
  ["scope", "Scope"],
  ["graphName", "Graph"],
  ["status", "Status"],
] as const;

export interface BacklogSort {
  column: typeof columns[number][0];
  direction: "ascending" | "descending";
}

export function nextSort(current: BacklogSort | null, column: BacklogSort["column"]): BacklogSort {
  return {
    column,
    direction: current?.column === column && current.direction === "ascending"
      ? "descending" : "ascending",
  };
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function sortValue(spec: ProjectOverviewSpec, column: BacklogSort["column"]) {
  const value = spec[column]?.trim();
  if (value === "—" || (column === "scope" && value === "unscoped")) return "";
  return value ?? "";
}

export function backlogRows(
  specs: readonly ProjectOverviewSpec[],
  { query, statusFilter, scopeFilter }: { query: string; statusFilter: string; scopeFilter: string },
  sort: BacklogSort | null,
) {
  const q = query.trim().toLowerCase();
  const filtered = specs.filter((spec) => {
    const scope = spec.scope?.trim() || "unscoped";
    if (scopeFilter !== "all" && scope !== scopeFilter) {
      return false;
    }
    if (statusFilter !== "all" && spec.status !== statusFilter) {
      return false;
    }
    if (!q) {
      return true;
    }
    return (
      (spec.code ?? "").toLowerCase().includes(q) ||
      spec.name.toLowerCase().includes(q) ||
      scope.toLowerCase().includes(q)
    );
  });
  if (!sort) return filtered;

  const direction = sort.direction === "ascending" ? 1 : -1;
  return filtered.sort((a, b) => {
    const left = sortValue(a, sort.column);
    const right = sortValue(b, sort.column);
    if (!left && right) return 1;
    if (left && !right) return -1;
    return direction * collator.compare(left, right) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
}
