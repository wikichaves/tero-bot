import "server-only";
import { tuyaFetch } from "./client";
import { decodeFault, faultLabels } from "./fault-logs";

type Report = { event_time: number; code: string; value: unknown };
type Page = { logs: Report[]; has_next: boolean; current_row_key?: string };

export async function breakerReports(id: string, start: number, end: number) {
  const rows: Report[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  let complete = false;
  try {
    for (let i = 0; i < 5; i++) {
      const result: Page = await tuyaFetch<Page>("GET", "/v1.0/devices/" + encodeURIComponent(id) + "/logs", {
        query: { type: 7, size: 100, start_time: start, end_time: end, start_row_key: cursor },
      });
      if (!Array.isArray(result.logs)) break;
      for (const row of result.logs) {
        if (!Number.isSafeInteger(row.event_time) || row.event_time < start ||
            row.event_time > end || typeof row.code !== "string" || !("value" in row)) {
          throw new Error("Invalid report");
        }
        rows.push(row);
      }
      if (result.has_next === false) {
        complete = true;
        break;
      }
      cursor = result.current_row_key;
      if (!result.has_next || !cursor || seen.has(cursor)) break;
      seen.add(cursor);
    }
  } catch {
    // Keep earlier pages. Tuya errors can include device IDs, never render them.
    complete = false;
  }
  const bitmap = rows.some(r => r.code === "fault")
    ? await faultLabels(id).catch(() => null) : null;
  return { complete, rows: rows.map(({ event_time, code, value }) => {
    const n = Number(value);
    const labels = code === "fault" && bitmap && /^\d+$/.test(String(value)) && n <= 0xffffffff
      ? decodeFault(n, bitmap).labels : [];
    return { event_time, code, value, labels };
  }) };
}
