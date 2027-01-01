import { setTimeout as wait } from "node:timers/promises";
import { isTuyaQuota, quotaMessage } from "@/lib/util/tuya-quota";
import { tuyaFetch } from "@/lib/tuya/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { withCronAlerts } from "@/lib/util/cron-alert";
import { requireCronSecret } from "@/lib/util/cron-auth";
import { logCronSnapshot, type CronSnapshotResult } from "@/lib/util/cron-log";
import {
  operation,
  uniqueEvents,
  type DeviceLog,
} from "@/lib/energy/breaker-operations";
import {
  type Transition,
  pack,
  unpack,
  windowFor,
} from "@/lib/energy/breaker-block";
import { archiveQueries } from "@/lib/energy/breaker-queries";
import { profileFor, type Page } from "@/lib/energy/breaker-report";

export const maxDuration = 60;
type Result = {
  logs: DeviceLog[];
  has_next: boolean;
  current_row_key?: string;
  next_row_key?: string;
};
export const GET = withCronAlerts("breaker-archive", async (req: Request) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;
  let deferred = 0;
  const budget = new Error("Archive run budget");
  let quota = false;
  const now = Date.now(),
    results: CronSnapshotResult[] = [];
  let calls = 0,
    rows = 0,
    lag = 0;
  try {
    const db = createAdminClient();
    const { data, error } = await db
      .from("property_devices")
      .select("id,tuya_device_id")
      .eq("device_kind", "breaker")
      .order("id");
    if (error || !data?.length) throw Error();
    const allowed = process.env.BREAKER_ARCHIVE_IDS?.split(",").map((x) =>
      x.trim(),
    );
    const devices = data.filter((d) => !allowed || allowed.includes(d.id));
    if (!devices.length) throw Error();
    const shift = Math.floor(now / 600000) % devices.length;
    // Oldest window first; rotation breaks ties.
    const queue = await Promise.all(
      [...devices.slice(shift), ...devices.slice(0, shift)].map(async (device) => {
        const { data: last, error } = await db
          .from("breaker_blocks")
          .select("end_ms,payload,received_at")
          .eq("device_id", device.id)
          .order("start_ms", { ascending: false })
          .limit(1)
          .maybeSingle();
        return { device, last, error };
      }),
    );
    queue.sort((a, b) => (a.last?.end_ms ?? 0) - (b.last?.end_ms ?? 0));
    for (const { device, last, error } of queue) {
      try {
        if (error) throw error;
        const { from, to } = windowFor(now, last?.end_ms);
        const compact =
          process.env.TUYA_COMPACT_ARCHIVE_IDS?.split(",").some(
            (id) => id.trim() === device.id,
          ) ?? false;
        if (from >= to || (compact && last && to - from < 1200000)) {
          results.push({ ok: true });
          continue;
        }
        const base =
          "/v1.0/devices/" + encodeURIComponent(device.tuya_device_id);
        const pages: Page[] = [];
        const ops: Transition[] = [];
        // One full window each hour retains a baseline of alarm settings.
        for (const stream of archiveQueries(
          compact && new Date(from).getUTCMinutes() >= 20,
        )) {
          const seen = new Set<string>();
          let cursor: string | undefined;
          do {
            if (pages.length >= 8) throw Error();
            if (calls >= 22 || Date.now() - now > 49000) throw budget;
            if (calls) await wait(1500);
            calls++;
            const res: Result = await tuyaFetch<Result>("GET", base + "/logs", {
              query: {
                ...stream,
                start_time: from,
                end_time: to - 1,
                size: 100,
                ...(cursor ? { start_row_key: cursor } : {}),
              },
            });
            const next: string | null = res.has_next
              ? res.next_row_key || res.current_row_key || null
              : null;
            if (
              typeof res.has_next !== "boolean" ||
              (res.has_next && (!next || seen.has(next)))
            )
              throw Error();
            if (
              stream.codes &&
              res.logs.some(
                (l) =>
                  Number(l.event_id) !== 7 ||
                  !l.code ||
                  !stream.codes!.split(",").includes(l.code),
              )
            )
              throw Error("Unsupported Tuya data filter");
            if (next) seen.add(next);
            const rows: Page["rows"] = [];
            for (const log of res.logs) {
              if (Number(log.event_id) === 7 && log.code) {
                rows.push([log.event_time, log.code, String(log.value)]);
                continue;
              }
              const event = operation(log);
              if (event && event[0] >= from && event[0] < to) ops.push(event);
            }
            pages.push({
              next,
              received: Date.now(),
              rows,
            });
            cursor = next ?? undefined;
          } while (cursor);
        }
        const cached = last?.payload ? unpack(last.payload).profile : null;
        const verified =
          process.env.BREAKER_PHASE_IDS?.split(",").includes(device.id) ??
          false;
        const profile =
          cached && now - cached.at < 86400000
            ? { ...cached, phaseVerified: verified }
            : profileFor(
                "breaker",
                verified,
                { model: "", product_name: "dlq", online: null, at: now },
                (
                  await tuyaFetch<{ status: Parameters<typeof profileFor>[3] }>(
                    "GET",
                    base + "/specifications",
                  )
                ).status,
              );
        const block = pack(profile, pages, from, to);
        block.transitions = uniqueEvents([...block.transitions, ...ops]);
        const saved = await db
          .from("breaker_blocks")
          .upsert(
            { ...block, device_id: device.id },
            { onConflict: "device_id,start_ms", ignoreDuplicates: true },
          );
        if (saved.error) throw saved.error;
        rows += block.sample_count;
        lag = Math.max(lag, now - to);
        results.push({ ok: true, inserted: true });
      } catch (error) {
        // Never advance partial blocks. Keep alerting on stalled devices.
        if (
          error === budget &&
          last &&
          now - Date.parse(last.received_at) < 30 * 60_000 &&
          results.some((r) => r.inserted)
        ) {
          deferred++;
          lag = Math.max(lag, now - last.end_ms);
          results.push({ ok: true, reason: "Deferred to next run" });
          continue;
        }
        if (isTuyaQuota(error)) {
          quota = true;
          while (results.length < devices.length)
            results.push({ ok: false, reason: quotaMessage });
          break;
        }
        results.push({
          ok: false,
          reason: "Block pending retry",
          device_name: device.id,
        });
      }
    }
    const expired = await db
      .from("breaker_blocks")
      .update({ payload: null })
      .lt("end_ms", now - 7 * 86400000)
      .not("payload", "is", null);
    if (expired.error) throw expired.error;
  } catch {
    results.push({ ok: false, reason: "Archive unavailable" });
  }
  const quotaOnly =
    quota && results.every((r) => r.ok || r.reason === quotaMessage);
  const failed = results.filter((r) => !r.ok).length;
  logCronSnapshot(
    "cron.breaker_archive",
    new Date(now).toISOString(),
    results,
    Date.now() - now,
    { calls, rows, deferred, lag },
  );
  const pending = results.filter((r) => !r.ok && r.device_name).map((r) => r.device_name);
  return Response.json(
    { calls, rows, deferred, lag, failed, pending, ...(quotaOnly ? { error: quotaMessage } : {}) },
    { status: failed ? 503 : 200 },
  );
});
