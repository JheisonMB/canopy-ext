export interface ProjectSpecCounts {
  active: number;
  queued: number;
  done: number;
  failed: number;
  skipped: number;
  total: number;
}

export function emptyCounts(): ProjectSpecCounts {
  return { active: 0, queued: 0, done: 0, failed: 0, skipped: 0, total: 0 };
}

export function accumulateSpecCounts(
  counts: ProjectSpecCounts,
  status: string,
): void {
  switch (status) {
    case "running":
      counts.active += 1;
      break;
    case "pending":
      counts.queued += 1;
      break;
    case "completed":
      counts.done += 1;
      break;
    case "failed":
      counts.failed += 1;
      break;
    case "skipped":
      counts.skipped += 1;
      counts.done += 1;
      break;
    default:
      break;
  }
  counts.total += 1;
}
