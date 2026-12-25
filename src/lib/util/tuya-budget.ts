export function category(path: string, codes?: unknown) {
  if (path.endsWith("/token")) return "auth";
  if (path.endsWith("/logs")) return codes === "fault" ? "faults" : "history";
  if (path.endsWith("/status") || path.endsWith("/properties")) return "status";
  if (path.endsWith("/devices") || path.endsWith("/homes")) return "inventory";
  return "other";
}
export const thresholds = [70, 85, 95];
export function budget(
  rows: {
    requests: number;
    outcome: string;
    category: string;
    first_seen: string;
  }[],
  limit?: string,
) {
  const n = Number(limit);
  const max = Number.isSafeInteger(n) && n > 0 ? n : 26000;
  let used = 0,
    rejected = 0;
  const groups: Record<string, number> = {};
  for (const row of rows) {
    if (row.outcome === "quota") {
      rejected += Number(row.requests);
      continue;
    }
    used += Number(row.requests);
    groups[row.category] = (groups[row.category] ?? 0) + Number(row.requests);
  }
  return {
    used,
    rejected,
    max,
    groups,
    since: rows.map((r) => r.first_seen).sort()[0],
    level: thresholds.filter((t) => used * 100 >= max * t).at(-1),
  };
}
