import { APP_URL } from "@/lib/brand";
import {
  faultLabels,
  decodeFault,
  getDeviceFaultLogs,
} from "@/lib/tuya/fault-logs";
import { monitorBreakers } from "@/lib/energy/breaker-monitor";
import { parseEnergyReading, type TuyaStatusItem } from "@/lib/tuya/energy";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkBudget } from "./budget";
import { after, NextResponse } from "next/server";
import { evaluatePowerOutages } from "@/lib/sensors/power-outage";
import { withCronAlerts } from "@/lib/util/cron-alert";
import { requireCronSecret } from "@/lib/util/cron-auth";

export const maxDuration = 60;

/**
 * WIK-280 — cron de detección de corte de luz. Cada ~10 min revisa el estado
 * de los logs de falla de cada propiedad con una regla `power_outage`
 * habilitada y observa desconexión/relé/fallas sin inferir su causa. Configurado en
 * `vercel.json`. Vercel manda el `CRON_SECRET` como Bearer token.
 *
 * Emite un structured log filtrable por `event=cron.power_outage`
 * (logCronSnapshot no aplica — su shape es por-device para snapshots T/H).
 */
export const GET = withCronAlerts("power-outage", async (request: Request) => {
  const unauthorized = requireCronSecret(request);
  if (unauthorized) return unauthorized;
  after(checkBudget);

  const start = Date.now();
  const readings = new Map<string, TuyaStatusItem[]>();
  // Reuse only complete, fresh readings. The hourly job fills any gaps.
  if (new Date(start).getUTCMinutes() < 3)
    after(async () => {
      const db = createAdminClient();
      for (const [id, status] of readings) {
        const reading = parseEnergyReading(status);
        if (
          !Object.values(reading).every(
            (v) => typeof v === "number" && Number.isFinite(v),
          )
        )
          continue;
        const { error } = await db
          .from("energy_snapshots")
          .insert({
            property_device_id: id,
            taken_at: new Date(start).toISOString(),
            ...reading,
          });
        if (error && error.code !== "23505")
          console.warn("[power-outage] snapshot deferred to hourly job");
      }
    });
  try {
    const specs = new Map<string, Promise<string[]>>();
    function labels(id: string) {
      if (!specs.has(id)) specs.set(id, faultLabels(id));
      return specs.get(id)!;
    }
    const windows = new Map<
      string,
      { from: number; rows: Awaited<ReturnType<typeof getDeviceFaultLogs>> }
    >();
    async function history(id: string, from: number, end: number) {
      const cached = windows.get(id);
      if (cached && cached.from <= from)
        return cached.rows.filter((r) => r.event_time >= from);
      const since = Math.min(from, start - 1800000);
      const rows = await getDeviceFaultLogs(id, since, end);
      windows.set(id, { from: since, rows });
      return rows.filter((r) => r.event_time >= from);
    }
    const result = await evaluatePowerOutages(labels, history, start);
    const breakers = await monitorBreakers(
      history,
      async (id, code, en) => {
        const names = decodeFault(code, await labels(id)).labels;
        const terms: Record<string, string> = en
          ? {
              leakagecurr_alarm: "Leakage current",
              short_circuit_alarm: "Short circuit",
              overload_alarm: "Overload",
              outage_alarm: "Outage",
              surge_alarm: "Surge",
              ov_vol: "Overvoltage",
              undervoltage_alarm: "Undervoltage",
              temp_dif_fault: "Temperature fault",
              high_power_alarm: "High power",
              ov_cr: "Overcurrent",
            }
          : {
              leakagecurr_alarm: "Fuga de corriente",
              short_circuit_alarm: "Cortocircuito",
              overload_alarm: "Sobrecarga",
              outage_alarm: "Corte",
              surge_alarm: "Pico de tensión",
              ov_vol: "Sobretensión",
              undervoltage_alarm: "Baja tensión",
              temp_dif_fault: "Falla de temperatura",
              high_power_alarm: "Potencia alta",
              ov_cr: "Sobrecorriente",
            };
        return (
          (en ? "Alarm · " : "Alarma · ") +
          names.map((x) => terms[x] ?? x).join(", ") +
          " (" +
          code +
          ")"
        );
      },
      start,
      APP_URL + "/energy/breakers",
      (id, status) => readings.set(id, status),
    );
    console.log(
      JSON.stringify({
        event: "cron.power_outage",
        ranAt: new Date().toISOString(),
        totalMs: Date.now() - start,
        ...result,
        breakers,
      }),
    );
    return NextResponse.json({ ...result, breakers });
  } catch (e) {
    const msg = (e as Error).message;
    console.log(
      JSON.stringify({
        event: "cron.power_outage.failed",
        ranAt: new Date().toISOString(),
        totalMs: Date.now() - start,
        error: msg.slice(0, 500),
      }),
    );
    return NextResponse.json({ error: msg }, { status: 500 });
  }
});
