import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { escapeHtml } from "@/lib/telegram";
import type { Locale } from "@/i18n/locales";
import { rollingConsumption } from "./rolling-consumption";

/** Uses one main breaker per house; summing branch meters would double-count. */
export async function buildElectricityReport(query: string, locale: Locale): Promise<string> {
  const en = locale === "en";
  const db = createAdminClient();
  const now = Date.now();
  const {data: properties, error: propertyError} = await db.from("properties").select("id,name").order("name");
  if (propertyError) throw propertyError;
  const selected = (properties ?? []).filter(p => p.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  if (!selected.length) return en ? "No matching houses." : "No encontré casas con ese nombre.";
  if (selected.length > 12) return en ? "Use /electricidad <house> to narrow the report." : "Usá /electricidad <casa> para acotar el reporte.";
  const lines: string[] = [];
  for (const p of selected) {
    const {data: breakers, error} = await db.from("property_devices")
      .select("id,is_primary,calibration_factor").eq("property_id",p.id).eq("device_kind","breaker");
    if (error) throw error;
    const primary = (breakers ?? []).filter(b => b.is_primary);
    const meter = primary.length === 1 ? primary[0] : primary.length === 0 && breakers?.length === 1 ? breakers[0] : null;
    const title = `<b>${escapeHtml(p.name)}</b>`;
    if (!meter) {
      lines.push(`${title}: ${!breakers?.length ? en ? "no breaker assigned" : "sin breaker asignado" : en ? "select a primary breaker" : "elegí un breaker principal (no sumo medidores)"}`);
      continue;
    }
    const {data: samples, error: sampleError} = await db.from("energy_snapshots")
      .select("taken_at,total_energy_kwh").eq("property_device_id",meter.id)
      .gte("taken_at",new Date(now-86400000).toISOString()).lte("taken_at",new Date(now).toISOString())
      .order("taken_at").limit(1000);
    if (sampleError) throw sampleError;
    // Never silently calculate from a truncated response.
    if (samples?.length === 1000) throw new Error("Snapshot window exceeds report limit");
    const result = rollingConsumption(samples ?? [], now, Number(meter.calibration_factor ?? 1));
    if (!result) { lines.push(`${title}: ${en ? "insufficient readings" : "sin lecturas suficientes"}`); continue; }
    const warnings = [result.stale ? en ? "stale readings" : "lecturas atrasadas" : "", result.gap ? en ? "gaps in readings" : "huecos en las lecturas" : ""].filter(Boolean);
    lines.push(`${title}: ${result.kwh === null ? en ? "counter reset; consumption unknown" : "contador reiniciado; consumo desconocido" : `${result.kwh.toFixed(2)} kWh · ${result.hours.toFixed(1)} h ${en ? "measured" : "medidas"}`}${warnings.length ? ` ⚠️ ${warnings.join(", ")}` : ""}`);
  }
  return `${en ? "<b>Electricity · last 24 hours</b>" : "<b>Electricidad · últimas 24 horas</b>"}\n\n${lines.join("\n\n")}\n\n${en ? "Hourly snapshots: measured coverage only, no estimates. This report does not verify breaker trip status." : "Snapshots horarios: cobertura medida, sin estimar horas faltantes. Este reporte no verifica si saltó una térmica."}`;
}
