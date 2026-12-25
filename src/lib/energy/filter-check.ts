import { archiveQueries } from "./breaker-queries";
import { operation, type DeviceLog } from "./breaker-operations";

export type LogPage = {
  logs: DeviceLog[];
  has_next: boolean;
  next_row_key?: string;
  current_row_key?: string;
};
type Query = {
  type: string;
  codes?: string;
  size: number;
  start_time: number;
  end_time: number;
  start_row_key?: string;
};
export type Verdict =
  "verified" | "different" | "noSaving" | "noData" | "noEvents" | "incomplete";
export type Check = {
  verdict: Verdict;
  fullPages: number;
  filteredPages: number;
  measurements: number;
  operations: number;
};
export type Progress = Record<string, Check & { attempts: number }>;

export function nextCheck(ids: string[], state: Progress) {
  return (
    ids.find((id) => !state[id]) ??
    ids.find(
      (id) =>
        state[id].attempts < 2 &&
        ["noEvents", "incomplete", "noData"].includes(state[id].verdict),
    )
  );
}

export async function compareArchive(
  now: number,
  read: (query: Query) => Promise<LogPage>,
): Promise<Check> {
  const end = Math.floor((now - 900000) / 600000) * 600000;
  const from = end - 1200000;
  async function sample(compact: boolean) {
    const entries: string[] = [];
    let pages = 0,
      measurements = 0,
      operations = 0;
    for (const stream of archiveQueries(compact)) {
      let cursor: string | undefined;
      const seen = new Set<string>();
      do {
        if (++pages > 8) throw Error("page limit");
        const res = await read({
          ...stream,
          size: 100,
          start_time: from,
          end_time: end - 1,
          start_row_key: cursor,
        });
        if (typeof res.has_next !== "boolean")
          throw Error("missing pagination");
        for (const log of res.logs) {
          if (!Number.isSafeInteger(log.event_time))
            throw Error("invalid timestamp");
          if (log.event_time < from || log.event_time >= end) continue;
          if (Number(log.event_id) === 7) {
            if (!log.code || log.value === undefined)
              throw Error("invalid measurement");
            if (compact && !stream.codes?.split(",").includes(log.code))
              throw Error("unexpected code");
            if (["alarm_set_1", "alarm_set_2"].includes(log.code)) continue;
            measurements++;
            entries.push(JSON.stringify([log.event_time, log.code, log.value]));
          } else {
            if (stream.codes) throw Error("unexpected event");
            const op = operation(log);
            if (!op) throw Error("invalid event");
            operations++;
            entries.push(JSON.stringify(op));
          }
        }
        cursor = res.has_next
          ? res.next_row_key || res.current_row_key
          : undefined;
        if (res.has_next && (!cursor || seen.has(cursor)))
          throw Error("incomplete pagination");
        if (cursor) seen.add(cursor);
      } while (cursor);
    }
    return { entries: entries.sort(), pages, measurements, operations };
  }
  const full = await sample(false);
  const compact = await sample(true);
  const matches =
    full.entries.length === compact.entries.length &&
    full.entries.every((v, i) => v === compact.entries[i]);
  const verdict = !matches
    ? "different"
    : !full.measurements
      ? "noData"
      : full.pages <= compact.pages
        ? "noSaving"
        : !full.operations
          ? "noEvents"
          : "verified";
  return {
    verdict,
    fullPages: full.pages,
    filteredPages: compact.pages,
    measurements: full.measurements,
    operations: full.operations,
  };
}
