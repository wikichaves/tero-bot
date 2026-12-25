import { CommandSearch } from "@/components/command-search";
import { getLocale, getTranslations } from "next-intl/server";
import { signOut } from "@/app/login/actions";
import { Button } from "@/components/ui/button";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import { getPowerOutageSummaries } from "@/lib/energy/power-outage-history";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";
import { DeviceEnergyChart } from "./device-energy-chart";
import { PowerOutageCard } from "./power-outage-card";

export async function SupplierEnergy({ profile, start, end, children }: {
  profile: Profile;
  start: number;
  end: number;
  children: React.ReactNode;
}) {
  if (profile.role !== "proveedor") throw new Error("Forbidden");
  const ids = await getAllowedPropertyIds(profile);
  const t = await getTranslations();
  const logout = <form action={signOut}>
    <Button type="submit" variant="outline">{t("noAccess.signOut")}</Button>
  </form>;
  if (!ids?.length) return <>{children}<p>{t("energyPage.noAssigned")}</p>{logout}</>;

  // Never load the admin dashboard payload (bills, rates, Tuya inventory).
  const db = createAdminClient();
  const { data: homes, error } = await db.from("properties")
    .select("id,name,property_devices(id,device_kind,is_primary)")
    .in("id", ids).order("sort_order");
  if (error) throw error;
  const meters = new Map<string, string>();
  for (const home of homes ?? []) {
    const breakers = home.property_devices.filter(d => d.device_kind === "breaker");
    const meter = breakers.find(d => d.is_primary) ?? breakers[0] ??
      home.property_devices.find(d => d.is_primary);
    if (meter) meters.set(home.id, meter.id);
  }
  const summaries = await getPowerOutageSummaries(db, ids, meters,
    new Date(end - 60 * 86400000).toISOString());
  const rows = (homes ?? []).flatMap(({ id, name }) => {
    const summary = summaries.get(id);
    return summary ? [{ id, name, summary }] : [];
  });
  const cards = await Promise.all((homes ?? []).map(async home => {
    const meter = meters.get(home.id);
    const result = meter ? await db.from("energy_snapshots")
      .select("taken_at,power_w,current_a,voltage_v,total_energy_kwh")
      .eq("property_device_id", meter)
      .gte("taken_at", new Date(start - 3600000).toISOString())
      .lte("taken_at", new Date(end).toISOString()).order("taken_at") : null;
    if (result?.error) throw result.error;
    const points = (result?.data ?? []).map(({taken_at, ...values}) =>
      ({...values, ts: Date.parse(taken_at)}));
    const outages = summaries.get(home.id)?.outages.map(e =>
      ({ts: Date.parse(e.firedAt), micro: e.micro})).filter(e => e.ts >= start && e.ts <= end);
    return <section id={"meter-" + home.id} key={home.id} className="rounded-xl border p-4">
      <h2 className="mb-3 text-xl">{home.name}</h2>
      {points.length ? <DeviceEnergyChart data={points} windowStartMs={start} windowEndMs={end} outages={outages} /> : <p>{t("energyPage.noMeterReadings")}</p>}
    </section>;
  }));
  return <div className="flex flex-col gap-6">
    <div><CommandSearch localOnly pages={(homes ?? []).map(home => ({
      title: home.name, group: t("nav.energy"), href: "#meter-" + home.id,
    }))} /></div>
    {children}
    {rows.length > 0 && <PowerOutageCard rows={rows} locale={await getLocale()} />}
    {cards}
    {logout}
  </div>;
}
