import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { listDevicesGroupedByHome } from "@/lib/tuya/devices";
import { getDeviceStatus } from "@/lib/tuya/energy";
import {
  escapeHtml,
  getAdminChatId,
  getOpsBotToken,
  sendTelegramMessage,
} from "@/lib/telegram";
import { planEvents, type Journal } from "./breaker-events";
import { breakerState } from "./breaker-state";

/** At-least-once delivery; checkpoints after send may duplicate on a process crash. */
export async function monitorBreakers(
  readHistory: (
    id: string,
    start: number,
    end: number,
  ) => Promise<{ event_time: number; value: string }[]>,
  describe: (id: string, code: number, en: boolean) => Promise<string>,
  now: number,
) {
  const db = createAdminClient(),
    token = getOpsBotToken();
  if (!token) throw new Error("Ops Telegram token missing");
  const [{ data: devices, error }, { data: profiles, error: profileError }] =
    await Promise.all([
      db
        .from("property_devices")
        .select("id,tuya_device_id,tuya_device_name,property:properties(name)")
        .eq("device_kind", "breaker"),
      db
        .from("profiles")
        .select("telegram_chat_id,language")
        .in("role", ["admin", "gestor"])
        .not("telegram_chat_id", "is", null),
    ]);
  if (error) throw error;
  if (profileError) throw profileError;
  const recipients = new Map<string, string>(
    (profiles ?? []).map((p) => [
      String(p.telegram_chat_id),
      p.language ?? "es",
    ]),
  );
  const adminChat = getAdminChatId();
  if (adminChat && !recipients.has(String(adminChat)))
    recipients.set(String(adminChat), "es");
  if (!recipients.size)
    throw new Error("No Telegram recipients for breaker monitoring");
  const inventory = await listDevicesGroupedByHome();
  const byId = new Map(
    inventory.homes.flatMap((h) => h.devices.map((d) => [d.id, d] as const)),
  );
  let checked = 0,
    sent = 0;
  const failures: string[] = [];
  for (const device of devices ?? []) {
    const live = byId.get(device.tuya_device_id);
    if (!live || typeof live.online !== "boolean") {
      failures.push(device.id);
      continue;
    }
    const lease = randomUUID();
    const { error: insertError } = await db
      .from("breaker_observations")
      .upsert(
        { property_device_id: device.id },
        { onConflict: "property_device_id", ignoreDuplicates: true },
      );
    if (insertError) throw insertError;
    const { data: claimed, error: claimError } = await db
      .from("breaker_observations")
      .update({
        lease_token: lease,
        lease_until: new Date(Date.now() + 120000).toISOString(),
      })
      .eq("property_device_id", device.id)
      .lt("lease_until", new Date().toISOString())
      .select("delivered")
      .maybeSingle();
    if (claimError) throw claimError;
    if (!claimed) continue;
    try {
      const status = live.online ? await getDeviceStatus(live.id) : [];
      const state = breakerState(live.online, status);
      const code = Number(status.find((s) => s.code === "fault")?.value);
      const current =
        state === "fault" && Number.isSafeInteger(code) && code > 0
          ? "fault:" + code
          : state;
      if (!state) failures.push(device.id);
      checked++;

      const delivered = { ...(claimed.delivered as Record<string, string>) };
      const history = JSON.parse(delivered._history ?? "[]") as object[];
      const journals = JSON.parse(delivered._journals ?? "{}") as Record<
        string,
        Journal
      >;
      const start = Math.min(
        ...Array.from(
          recipients.keys(),
          (key) => journals[key]?.cursor ?? now - 1800000,
        ),
      );
      const logs = await readHistory(live.id, start + 1, now).catch(() => {
        failures.push(device.id);
        return null;
      });
      async function save() {
        delivered._journals = JSON.stringify(journals);
        delivered._history = JSON.stringify(history.slice(-250));
        const { error } = await db
          .from("breaker_observations")
          .update({
            delivered,
            ...(state
              ? { state, observed_at: new Date(now).toISOString() }
              : {}),
          })
          .eq("property_device_id", device.id)
          .eq("lease_token", lease)
          .select("property_device_id")
          .single();
        if (error) throw error;
      }
      for (const chat of recipients.keys()) {
        journals[chat] = planEvents(
          journals[chat] ?? {
            current: delivered[chat],
            cursor: now - 1800000,
            pending: [],
          },
          logs,
          current,
          now,
        );
      }
      await save();
      for (const [chatId, language] of recipients) {
        const journal = journals[chatId];
        const en = language === "en";
        const prop = Array.isArray(device.property)
          ? device.property[0]
          : device.property;
        const title =
          escapeHtml(prop?.name ?? "—") +
          " · " +
          escapeHtml(device.tuya_device_name ?? live.name);
        const messages: Record<string, string> = en
          ? {
              test: "TEST · Breaker notifications. No actual fault.",
              closed: "Relay closed. Supply voltage unconfirmed.",
              open: "Relay open. Cause unknown.",
              offline: "Device offline. Outage unconfirmed.",
              clear: "Fault signal cleared.",
              fault: "Unclassified fault.",
            }
          : {
              test: "PRUEBA · Avisos de breakers. Este mensaje no indica una falla real.",
              closed: "Relé cerrado. Tensión sin confirmar.",
              open: "Relé abierto. Causa sin confirmar.",
              offline: "Sin conexión. Corte sin confirmar.",
              clear: "La señal de falla volvió a cero.",
              fault: "Falla sin clasificar.",
            };
        const batch = journal.pending.slice(0, 8);
        if (!batch.length) continue;
        const lines = await Promise.all(
          batch.map(async (n) => {
            const time = new Date(n.at).toLocaleString(en ? "en-GB" : "es-UY", {
              timeZone: "America/Montevideo",
            });
            const detail =
              messages[n.state] ??
              (await describe(live.id, Number(n.state.split(":")[1]), en).catch(
                () => messages.fault + " " + n.state,
              ));
            return (
              time +
              " · " +
              (n.reminder ? (en ? "Reminder · " : "Recordatorio · ") : "") +
              escapeHtml(detail)
            );
          }),
        );
        const response = await sendTelegramMessage({
          token,
          chatId,
          text: "<b>" + title + "</b>\n" + lines.join("\n"),
          parseMode: "HTML",
        }).catch(() => null);
        history.push({
          chatId,
          attemptedAt: new Date().toISOString(),
          messageId: response?.messageId ?? null,
          events: batch,
        });
        if (response?.messageId) {
          journal.pending.splice(0, batch.length);
          const lastState = batch.findLast((event) => event.state !== "test");
          if (lastState) delivered[chatId] = lastState.state.split(":")[0];
          sent++;
        } else failures.push(device.id);
        await save();
      }
    } catch {
      failures.push(device.id);
    } finally {
      const { error: releaseError } = await db
        .from("breaker_observations")
        .update({ lease_until: new Date(0).toISOString(), lease_token: null })
        .eq("property_device_id", device.id)
        .eq("lease_token", lease);
      if (releaseError) throw releaseError;
    }
  }
  if (failures.length)
    throw new Error(
      `Breaker monitoring incomplete: ${new Set(failures).size} devices; ${sent} notifications sent`,
    );
  return { checked, sent };
}
