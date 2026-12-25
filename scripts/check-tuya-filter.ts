// Read-only comparison on one closed 20 minute window. Never print raw device data.
import { setTimeout as wait } from "node:timers/promises";
import { createAdminClient } from "../src/lib/supabase/admin";
import { tuyaFetch } from "../src/lib/tuya/client";
import { archiveQueries } from "../src/lib/energy/breaker-queries";
import {
  operation,
  type DeviceLog,
} from "../src/lib/energy/breaker-operations";

type Result = {
  logs: DeviceLog[];
  has_next: boolean;
  next_row_key?: string;
  current_row_key?: string;
};
async function main() {
  const id = process.env.CHECK_BREAKER_ID;
  if (!id) throw Error();
  const { data, error } = await createAdminClient()
    .from("property_devices")
    .select("tuya_device_id")
    .eq("id", id)
    .eq("device_kind", "breaker")
    .single();
  if (error || !data) throw Error();
  const end = Math.floor((Date.now() - 900000) / 600000) * 600000;
  const from = end - 1200000;
  async function sample(compact: boolean) {
    const entries = new Set<string>();
    let pages = 0,
      measurements = 0,
      operations = 0;
    for (const stream of archiveQueries(compact)) {
      let cursor: string | undefined;
      const seen = new Set<string>();
      do {
        if (++pages > 8) throw Error();
        await wait(1600);
        const res: Result = await tuyaFetch<Result>(
          "GET",
          "/v1.0/devices/" + encodeURIComponent(data!.tuya_device_id) + "/logs",
          {
            query: {
              ...stream,
              size: 100,
              start_time: from,
              end_time: end - 1,
              start_row_key: cursor,
            },
          },
        );
        if (typeof res.has_next !== "boolean") throw Error();
        for (const log of res.logs) {
          if (log.event_time < from || log.event_time >= end) continue;
          if (Number(log.event_id) === 7) {
            if (!log.code) throw Error();
            if (["alarm_set_1", "alarm_set_2"].includes(log.code)) {
              if (compact) throw Error();
              continue;
            }
            measurements++;
            entries.add(JSON.stringify([log.event_time, log.code, log.value]));
          } else {
            const op = operation(log);
            if (!op) throw Error();
            operations++;
            entries.add(JSON.stringify(op));
          }
        }
        cursor = res.has_next
          ? res.next_row_key || res.current_row_key
          : undefined;
        if (res.has_next && (!cursor || seen.has(cursor))) throw Error();
        if (cursor) seen.add(cursor);
      } while (cursor);
    }
    return { entries, pages, measurements, operations };
  }
  const full = await sample(false);
  const compact = await sample(true);
  const matches =
    full.entries.size === compact.entries.size &&
    [...full.entries].every((key) => compact.entries.has(key));
  const useful = matches && full.measurements > 0 && full.pages > compact.pages;
  console.log({
    fullPages: full.pages,
    filteredPages: compact.pages,
    measurements: full.measurements,
    operations: full.operations,
    matches,
    useful,
  });
  if (!useful) process.exitCode = 1;
}
main().catch(() => {
  console.error("Comparison incomplete. Keep full archive.");
  process.exitCode = 1;
});
