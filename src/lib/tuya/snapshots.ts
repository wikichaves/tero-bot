import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  isTransientError,
  mapWithConcurrency,
  withRetry,
} from "@/lib/util/concurrent";
import { getDeviceStatus, parseEnergyReading } from "./energy";

/**
 * WIK-161 v2: cap de concurrencia para llamadas Tuya. Antes hacíamos
 * `Promise.all` sobre todos los devices → Tuya tiraba 429s en ráfaga
 * cuando el account tenía ~10+ devices y los snapshots quedaban
 * silenciosamente con gaps. 3 paralelos es conservador para no
 * golpear Tuya rate limit (10 req/s en plan free).
 */
const TUYA_CONCURRENCY = 3;

export type SnapshotResult = {
  property_device_id: string;
  tuya_device_id: string;
  /** Human-readable name from `property_devices.tuya_device_name`.
   *  Populated so the UI toast can show which device failed without the
   *  admin having to cross-reference cryptic Tuya IDs. */
  device_name?: string | null;
  ok: boolean;
  inserted?: boolean;
  reason?: string;
};

/**
 * Snapshot every property_device's current reading into energy_snapshots.
 * Idempotent per hour via the unique index on (property_device_id, hour).
 *
 * Skips devices that don't return any energy data (e.g. switches without
 * power monitoring) to avoid filling the table with empty rows.
 */
export async function snapshotAllDevices(): Promise<{
  ranAt: string;
  results: SnapshotResult[];
}> {
  const admin = createAdminClient();
  const devices = await withRetry(
    async () => {
      const { data, error } = await admin
        .from("property_devices")
        .select("id, tuya_device_id, tuya_device_name, device_kind")
        .abortSignal(AbortSignal.timeout(8000));
      if (error) throw new Error(error.message);
      return data;
    },
    { shouldRetry: (retryError) => isTransientError(retryError) },
  ).catch((cause: unknown) => {
    const message = String((cause as Error)?.message ?? cause);
    const readError = new Error(`property_devices read failed: ${message}`);
    if (isTransientError(cause)) {
      Object.assign(readError, {
        dependency: "supabase.property_devices",
        transient: true,
      });
    }
    throw readError;
  });

  const hour = new Date();
  hour.setUTCMinutes(0, 0, 0);
  const { data: existing } = await admin
    .from("energy_snapshots")
    .select("property_device_id")
    .gte("taken_at", hour.toISOString())
    .lt("taken_at", new Date(hour.getTime() + 3600000).toISOString());
  const done = new Set(existing?.map((r) => r.property_device_id));
  const results: SnapshotResult[] = await mapWithConcurrency(
    devices ?? [],
    async (d): Promise<SnapshotResult> => {
      if (done.has(d.id))
        return {
          property_device_id: d.id,
          tuya_device_id: d.tuya_device_id,
          device_name: d.tuya_device_name,
          ok: true,
          inserted: false,
          reason: "already snapshotted this hour",
        };
      try {
        // WIK-161 v2: retry con backoff ante 429 / timeouts. El
        // `shouldRetry` default solo reintenta esos casos —
        // "function not supported" se propaga inmediato.
        const status = await withRetry(() => getDeviceStatus(d.tuya_device_id));
        const reading = parseEnergyReading(status);
        // Skip if nothing useful — most devices won't be energy meters.
        if (
          reading.power_w == null &&
          reading.total_energy_kwh == null &&
          reading.voltage_v == null &&
          reading.current_a == null
        ) {
          return {
            property_device_id: d.id,
            tuya_device_id: d.tuya_device_id,
            device_name: d.tuya_device_name,
            ok: true,
            inserted: false,
            reason: "no energy data",
          };
        }
        const { error: insertError } = await admin
          .from("energy_snapshots")
          .insert({
            property_device_id: d.id,
            power_w: reading.power_w,
            total_energy_kwh: reading.total_energy_kwh,
            voltage_v: reading.voltage_v,
            current_a: reading.current_a,
          });
        // Duplicate-key on the unique hourly index → already snapshotted; OK.
        if (insertError && /duplicate key|unique/i.test(insertError.message)) {
          return {
            property_device_id: d.id,
            tuya_device_id: d.tuya_device_id,
            device_name: d.tuya_device_name,
            ok: true,
            inserted: false,
            reason: "already snapshotted this hour",
          };
        }
        if (insertError) {
          return {
            property_device_id: d.id,
            tuya_device_id: d.tuya_device_id,
            device_name: d.tuya_device_name,
            ok: false,
            reason: insertError.message,
          };
        }
        return {
          property_device_id: d.id,
          tuya_device_id: d.tuya_device_id,
          device_name: d.tuya_device_name,
          ok: true,
          inserted: true,
        };
      } catch (e) {
        const msg = (e as Error).message;
        const lower = msg.toLowerCase();
        // Devices that aren't power-monitoring outlets/meters return
        // "function not supported" from Tuya — typically T/H sensors,
        // locks, lights that ended up in property_devices alongside
        // actual energy meters. "permission denied" / "no permission"
        // usually means the device is in a different Tuya home outside
        // this cloud project's scope (e.g. Oficina Agus devices owned
        // by another account). Neither is an actionable error from the
        // snapshot run's perspective — degrade to "skipped" so the
        // toast count stays meaningful (truly broken devices vs.
        // non-applicable). Match is lenient because Tuya's `msg` field
        // varies between "function not supported", "function not support"
        // (no -ed), "no permission", "permission denied" etc.
        const isNotEnergyMeter =
          lower.includes("function not support") ||
          lower.includes("not supported"); // covers other "X not supported" variants
        const isOtherTuyaHome =
          lower.includes("permission den") || lower.includes("no permission");
        if (isNotEnergyMeter || isOtherTuyaHome) {
          return {
            property_device_id: d.id,
            tuya_device_id: d.tuya_device_id,
            device_name: d.tuya_device_name,
            ok: true,
            inserted: false,
            reason: isOtherTuyaHome
              ? "sin permisos Tuya (otro home)"
              : "no es energy meter",
          };
        }
        return {
          property_device_id: d.id,
          tuya_device_id: d.tuya_device_id,
          device_name: d.tuya_device_name,
          ok: false,
          reason: msg,
        };
      }
    },
    TUYA_CONCURRENCY,
  );

  return { ranAt: new Date().toISOString(), results };
}

/**
 * Compute consumption (kWh delta) and time-window snapshots for a single
 * device. `since` is an ISO timestamp (UTC).
 */
export async function getConsumptionSince(
  propertyDeviceId: string,
  sinceIso: string,
): Promise<{
  first: { taken_at: string; total_energy_kwh: number | null } | null;
  last: { taken_at: string; total_energy_kwh: number | null } | null;
  delta_kwh: number | null;
}> {
  const admin = createAdminClient();
  const [firstRes, lastRes] = await Promise.all([
    admin
      .from("energy_snapshots")
      .select("taken_at, total_energy_kwh")
      .eq("property_device_id", propertyDeviceId)
      .gte("taken_at", sinceIso)
      .not("total_energy_kwh", "is", null)
      .order("taken_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
    admin
      .from("energy_snapshots")
      .select("taken_at, total_energy_kwh")
      .eq("property_device_id", propertyDeviceId)
      .not("total_energy_kwh", "is", null)
      .order("taken_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const first = firstRes.data
    ? {
        taken_at: firstRes.data.taken_at as string,
        total_energy_kwh: firstRes.data.total_energy_kwh as number | null,
      }
    : null;
  const last = lastRes.data
    ? {
        taken_at: lastRes.data.taken_at as string,
        total_energy_kwh: lastRes.data.total_energy_kwh as number | null,
      }
    : null;
  let delta: number | null = null;
  if (
    first &&
    last &&
    first.total_energy_kwh != null &&
    last.total_energy_kwh != null &&
    last.total_energy_kwh >= first.total_energy_kwh
  ) {
    delta = last.total_energy_kwh - first.total_energy_kwh;
  }
  return { first, last, delta_kwh: delta };
}

export function startOfTodayIso(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

export function startOfDaysAgoIso(daysAgo: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString();
}

/**
 * If the most recent snapshot is older than `maxAgeMinutes` (or there are
 * none), take a fresh one. Used as a fallback when the cron frequency is
 * limited (Vercel Hobby allows only daily crons).
 *
 * Best-effort: errors are swallowed so a flaky Tuya call doesn't break
 * page rendering.
 */
export async function maybeSnapshotIfStale(
  maxAgeMinutes = 60,
): Promise<{ snapshotted: boolean; reason?: string }> {
  const admin = createAdminClient();
  const cutoff = new Date(Date.now() - maxAgeMinutes * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("energy_snapshots")
    .select("taken_at")
    .gte("taken_at", cutoff)
    .order("taken_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    return { snapshotted: false, reason: error.message };
  }
  if (data?.taken_at) {
    return { snapshotted: false, reason: "fresh enough" };
  }
  try {
    await snapshotAllDevices();
    return { snapshotted: true };
  } catch (e) {
    return { snapshotted: false, reason: (e as Error).message };
  }
}
