import { setTimeout as wait } from "node:timers/promises";
import { requireCronSecret } from "@/lib/util/cron-auth";
import { withCronAlerts } from "@/lib/util/cron-alert";
import { logCronSnapshot } from "@/lib/util/cron-log";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getAdminChatId,
  getOpsBotToken,
  sendTelegramMessage,
} from "@/lib/telegram";
import { tuyaFetch } from "@/lib/tuya/client";
import { isTuyaQuota } from "@/lib/util/tuya-quota";
import {
  compareArchive,
  nextCheck,
  type Progress,
  type Verdict,
  type LogPage,
} from "@/lib/energy/filter-check";

export const maxDuration = 60;
const labels: Record<Verdict, string> = {
  verified: "coincide y ahorra consultas",
  different: "hay diferencias",
  noSaving: "sin ahorro",
  noData: "sin mediciones",
  noEvents: "faltan eventos para confirmar",
  incomplete: "prueba incompleta",
};
async function notify(text: string) {
  const chatId = getAdminChatId();
  if (!chatId) return null;
  return sendTelegramMessage({ chatId, token: getOpsBotToken(), text });
}

async function run(now: number) {
  const db = createAdminClient();
  const { data: incident, error } = await db
    .from("cron_alert_cooldowns")
    .select("claimed_at")
    .eq("incident", "tuya-iot-core-quota")
    .maybeSingle();
  if (error) throw error;
  if (!incident) return "idle";
  const key = incident.claimed_at;
  const table = () => db.from("tuya_filter_checks");
  const { data: previous, error: lookup } = await table()
    .select("summary_message")
    .eq("incident_at", key)
    .maybeSingle();
  if (lookup) throw lookup;
  if (previous?.summary_message) return "done";
  // An accepted history request is enough even when old blocks are still catching up.
  const { data: recent, error: read } = await db
    .from("tuya_api_meter")
    .select("outcome,last_seen")
    .in("category", ["history", "faults"])
    .in("outcome", ["ok", "quota"])
    .gt("last_seen", key)
    .gte("last_seen", new Date(now - 900000).toISOString())
    .order("last_seen", { ascending: false })
    .limit(1);
  if (read) throw read;
  if (recent[0]?.outcome !== "ok") return "waiting";
  if (!previous) {
    const { error } = await table().upsert(
      { incident_at: key },
      { onConflict: "incident_at", ignoreDuplicates: true },
    );
    if (error) throw error;
  }
  const lease = new Date(now + 120000).toISOString();
  const { data: job, error: lock } = await table()
    .update({ lease_until: lease })
    .eq("incident_at", key)
    .is("summary_message", null)
    .lt("lease_until", new Date(now).toISOString())
    .select("results,started_message")
    .maybeSingle();
  if (lock) throw lock;
  if (!job) return "busy";
  async function save(patch: Record<string, unknown>) {
    const { error } = await table()
      .update(patch)
      .eq("incident_at", key)
      .eq("lease_until", lease)
      .select("incident_at")
      .single();
    if (error) throw error;
  }
  const { data, error: inventory } = await db
    .from("property_devices")
    .select("id,tuya_device_id,tuya_device_name")
    .eq("device_kind", "breaker")
    .order("id");
  if (inventory) throw inventory;
  const allowed = process.env.BREAKER_ARCHIVE_IDS?.split(",").map((s) =>
    s.trim(),
  );
  const devices = data.filter((d) => !allowed || allowed.includes(d.id));
  if (!devices.length) return "empty";
  if (!job.started_message) {
    const sent = await notify(
      "Tuya volvió a entregar historial de breakers. Empieza la comparación del archivo reducido. Puede haber datos pendientes de recuperar.",
    );
    if (!sent) return "retry-notice";
    await save({ started_message: sent.messageId });
  }
  const state: Progress = job.results;
  const ids = devices.map((d) => d.id);
  const id = nextCheck(ids, state);
  if (id) {
    const target = devices.find((d) => d.id === id)!;
    const attempts = (state[id]?.attempts ?? 0) + 1;
    // Reserve before reading, so a timeout cannot cause unlimited calls.
    state[id] = {
      attempts,
      verdict: "incomplete",
      fullPages: 0,
      filteredPages: 0,
      measurements: 0,
      operations: 0,
    };
    await save({ results: state });
    try {
      const check = await compareArchive(now, async (query) => {
        if (Date.now() - now > 43000) throw Error("time limit");
        await wait(1600);
        return tuyaFetch<LogPage>(
          "GET",
          "/v1.0/devices/" +
            encodeURIComponent(target.tuya_device_id) +
            "/logs",
          { query },
        );
      });
      state[id] = { ...check, attempts };
      await save({ results: state });
    } catch (err) {
      if (isTuyaQuota(err)) return "quota";
      return "retry-check";
    }
  }
  if (nextCheck(ids, state)) return "checking";
  const lines = devices.map((d, i) => {
    const r = state[d.id];
    return (
      (d.tuya_device_name || "Equipo " + (i + 1)) +
      " · " +
      labels[r.verdict] +
      (r.fullPages ? " (" + r.fullPages + " → " + r.filteredPages + ")" : "")
    );
  });
  const sent = await notify(
    [
      "Tuya · Validación del archivo reducido",
      "Consultas por ventana de 20 min, completo → reducido",
      ...lines,
      "Se excluyeron reportes de ajustes alarm_set_1 y alarm_set_2. No se cambió el modo de archivo.",
    ].join("\n"),
  );
  if (!sent) return "retry-summary";
  await save({ summary_message: sent.messageId });
  return "reported";
}
export const GET = withCronAlerts(
  "tuya-filter-check",
  async (request: Request) => {
    const denied = requireCronSecret(request);
    if (denied) return denied;
    const now = Date.now();
    let status = "error";
    try {
      status = await run(now);
      return Response.json({ status });
    } finally {
      logCronSnapshot(
        "cron.tuya_filter_check",
        new Date(now).toISOString(),
        [
          {
            ok: status !== "error" && !status.startsWith("retry"),
            reason: status,
          },
        ],
        Date.now() - now,
        { status },
      );
    }
  },
);
