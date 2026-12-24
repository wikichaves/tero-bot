import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import { getActiveCountry, getCountryPropertyIds } from "@/lib/country";
import { createAdminClient } from "@/lib/supabase/admin";
import { serverNow } from "@/lib/util/server-now";
import { breakerReports } from "@/lib/tuya/breaker-reports";

export const dynamic = "force-dynamic";

function local(ms: number) {
  return new Date(ms - 3 * 3600000).toISOString().slice(0, 23);
}

export default async function Reports({searchParams}: {
  searchParams: Promise<{ at?: string | string[] }>
}) {
  const profile = await requireRole(["admin", "gestor"]);
  const t = await getTranslations("energyPage.raw");
  const {at} = await searchParams;
  const now = serverNow();
  const valid = typeof at === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(at);
  const center = valid ? Date.parse(at + ":00-03:00") : NaN;
  const ok = valid && Number.isFinite(center) && center <= now && local(center).slice(0,16) === at;
  const start = center - 10 * 60000;
  const end = Math.min(center + 10 * 60000, now);
  const results = [];
  if (ok) {
    const allowed = await getAllowedPropertyIds(profile);
    const ids = await getCountryPropertyIds(await getActiveCountry(allowed), allowed);
    if (ids.length) {
      const {data, error} = await createAdminClient().from("property_devices")
        .select("tuya_device_id,tuya_device_name,property:properties!inner(name)")
        .eq("device_kind", "breaker").in("property_id", ids)
        .in("property.name", ["Casa Bosque 1","Casa Bosque 2","Casa Bosque 3","Casa Bosque 4"])
        .order("tuya_device_name");
      if (error) return <p>{t("error")}</p>;
      for (const device of data ?? []) {
        const property = Array.isArray(device.property) ? device.property[0] : device.property;
        const name = property.name + " / " + device.tuya_device_name;
        results.push({name, ...await breakerReports(device.tuya_device_id, start, end)});
      }
    }
  }
  const events = results.flatMap(r => r.rows.map(row => ({...row, name:r.name})))
    .sort((a,b) => a.event_time - b.event_time);
  return <section className="space-y-4">
    <h1 className="text-2xl">{t("title")}</h1>
    <form className="flex flex-wrap items-center gap-3" method="get">
      <label>{t("time")} <input className="rounded border p-2" type="datetime-local" name="at"
        required max={local(now).slice(0,16)} defaultValue={ok ? at : local(now).slice(0,16)} /></label>
      <button className="rounded bg-primary px-4 py-2 text-primary-foreground">{t("submit")}</button>
    </form>
    <p>{t("hint")}</p>
    {at !== undefined && !ok && <p>{t("invalid")}</p>}
    {ok && <>
      <p>{local(start).replace("T"," ")} – {local(end).replace("T"," ")} UTC−03</p>
      {!results.length && <p>{t("empty")}</p>}
      {results.map(r => <p key={r.name}>{r.name} · {r.rows.length} {t("rows")}
        {!r.complete && <strong className="text-destructive"> · {t("partial")}</strong>}</p>)}
      <div className="overflow-auto max-h-[65vh]"><table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-background"><tr>
          {(["hour","device","code","value","labels"] as const).map(k => <th key={k}>{t(k)}</th>)}
        </tr></thead>
        <tbody>{events.map((r,i) => <tr key={i} className={/fault|switch|alarm|trip/i.test(r.code) ? "bg-muted font-semibold" : "border-b"}>
          <td className="pr-3 font-mono">{local(r.event_time).slice(11)}</td><td>{r.name}</td>
          <td>{r.code}</td><td className="max-w-sm break-all font-mono">{JSON.stringify(r.value)}</td>
          <td>{r.labels.join(", ")}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}
