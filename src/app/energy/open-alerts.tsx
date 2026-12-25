import { cache } from "react";
import { cookies } from "next/headers";
import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import { getActiveCountry, getCountryPropertyIds } from "@/lib/country";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";

const cookieKey = (id: string) => "tero-seen-" + id;

export const openAlerts = cache(async () => {
  const profile = await requireRole(["admin", "gestor"]);
  const scope = await getAllowedPropertyIds(profile);
  const ids = await getCountryPropertyIds(await getActiveCountry(scope), scope);
  const db = await createClient();
  const seen = ((await cookies()).get(cookieKey(profile.id))?.value ?? "")
    .split(",")
    .filter(Boolean);
  const { data, error } = await db
    .from("alarm_events")
    .select(
      "id,fired_at,device:property_devices!inner(property_id,device_kind,tuya_device_name,property:properties(name))",
    )
    .in("device.property_id", ids)
    .is("resolved_at", null)
    .order("fired_at", { ascending: false })
    .returns<
      {
        id: string;
        fired_at: string;
        device: {
          device_kind: string;
          tuya_device_name: string | null;
          property: { name: string } | null;
        };
      }[]
    >();
  const power = (data ?? []).filter((e) => e.device.device_kind === "breaker");
  return {
    power,
    seen,
    failed: !!error,
    userId: profile.id,
    sensors: (data ?? []).filter((e) => e.device.device_kind === "sensor")
      .length,
    unread: power.filter((e) => !seen.includes(e.id)).length,
  };
});

async function toggleSeen(id: string) {
  "use server";
  const { power, seen, userId } = await openAlerts();
  if (!power.some((event) => event.id === id)) return;
  const next = seen.includes(id) ? seen.filter((x) => x !== id) : [...seen, id];
  (await cookies()).set(cookieKey(userId), next.slice(-64).join(","), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 90,
    secure: process.env.NODE_ENV === "production",
  });
}

export async function PowerAlerts() {
  const [{ power, seen, failed }, t, locale] = await Promise.all([
    openAlerts(),
    getTranslations("powerAlerts"),
    getLocale(),
  ]);
  if (failed) return <p role="alert">{t("failed")}</p>;
  if (!power.length) return null;
  const date = new Intl.DateTimeFormat(locale, {
    timeZone: "America/Montevideo",
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <section className="mb-5 space-y-3 rounded-xl border bg-card p-4">
      <h2 className="text-xl">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{t("help")}</p>
      {power.map((e) => (
        <form
          key={e.id}
          action={toggleSeen.bind(null, e.id)}
          className="flex flex-wrap items-center justify-between gap-3 border-t pt-3"
        >
          <div>
            <p className="font-medium">
              {e.device.property?.name} · {e.device.tuya_device_name}
            </p>
            <p className="text-sm text-muted-foreground">
              {date.format(new Date(e.fired_at))} ·{" "}
              {t(seen.includes(e.id) ? "seen" : "pending")}
            </p>
          </div>
          <Button type="submit" variant="outline">
            {t(seen.includes(e.id) ? "undo" : "ack")}
          </Button>
        </form>
      ))}
    </section>
  );
}
