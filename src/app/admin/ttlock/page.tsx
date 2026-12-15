import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createTTLockReadClient } from "@/lib/ttlock";
import { MODULES } from "@/lib/ttlock/config";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

async function readModules() {
  const api = createTTLockReadClient();
  const { locks } = await api.listAuthorizedLocks();
  return Promise.all(MODULES.map(async ({ lockId }) => {
    const key = locks.find(k => k.lockId === lockId);
    if (!key) return null;
    const [detail, links] = await Promise.all([
      api.lockDetail(lockId).catch(() => null),
      api.gatewaysByLock(lockId).catch(() => null),
    ]);
    return {
      battery: detail?.electricQuantity ?? key.electricQuantity,
      gateways: links?.gateways,
    };
  }));
}

export default async function GatePage() {
  await requireRole(["admin"]);
  const t = await getTranslations("adminPage.cards.ttlock");
  const date = new Intl.DateTimeFormat(await getLocale(), {
    timeZone: "America/Montevideo", dateStyle: "short", timeStyle: "short",
  });
  const results = await readModules().catch(() => null);
  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">{t("title")}</h1>
        <form action="/admin/ttlock" method="get">
          <Button type="submit" variant="outline">{t("refresh")}</Button>
        </form>
      </div>
      <p className="text-sm text-muted-foreground">{t("note")}</p>
      {!results ? <p role="alert">{t("error")}</p> : (
        <div className="grid gap-4 sm:grid-cols-2">
          {results.map((item, i) => (
            <Card key={MODULES[i].lockId}>
              <CardHeader>
                <CardTitle>{t(MODULES[i].name === "Adentro" ? "inside" : "outside")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {!item ? t("missing") : <>
                  <p>{t("battery")} · {typeof item.battery === "number" && item.battery >= 0 && item.battery <= 100 ? item.battery + "%" : "—"}</p>
                  {!item.gateways ? t("unknown") : !item.gateways.length ? t("none") :
                    item.gateways.map(g => (
                      <div key={g.gatewayId}>
                        <p>{t("linked")}</p>
                        <p>{t("signal")} · {typeof g.rssi === "number" ? g.rssi + " dBm" : "—"}</p>
                        {typeof g.rssiUpdateDate === "number" && g.rssiUpdateDate > 0 && g.rssiUpdateDate < 8640000000000000 &&
                          <p className="text-muted-foreground">{t("updated")} · {date.format(g.rssiUpdateDate)}</p>}
                      </div>
                    ))}
                </>}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
