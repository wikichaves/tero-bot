import { getLocale, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createTTLockReadClient } from "@/lib/ttlock";
import { MODULES } from "@/lib/ttlock/config";
import { gateCodes, summary } from "@/lib/ttlock/codes";
import { createAdminClient } from "@/lib/supabase/admin";
import { Access } from "./access";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

async function readModules() {
  const api = createTTLockReadClient();
  const { locks } = await api.listAuthorizedLocks();
  return Promise.all(
    MODULES.map(async ({ lockId }) => {
      const key = locks.find((k) => k.lockId === lockId);
      if (!key) return null;
      const [detail, links] = await Promise.all([
        api.lockDetail(lockId).catch(() => null),
        api.gatewaysByLock(lockId).catch(() => null),
      ]);
      return {
        codes: await gateCodes(lockId)
          .list()
          .then((rows) => rows.map(summary))
          .catch(() => null),
        readAt: Date.now(),
        battery: detail?.electricQuantity ?? key.electricQuantity,
        gateways: links?.gateways,
      };
    }),
  );
}

export default async function GatePage({
  searchParams,
}: {
  searchParams: Promise<{ profile?: string }>;
}) {
  await requireRole(["admin"]);
  const t = await getTranslations("adminPage.cards.ttlock");
  const date = new Intl.DateTimeFormat(await getLocale(), {
    timeZone: "America/Montevideo",
    dateStyle: "short",
    timeStyle: "short",
  });
  const db = createAdminClient();
  const [results, people, links, params] = await Promise.all([
    readModules().catch(() => null),
    db.from("profiles").select("id,full_name,email,whatsapp").order("full_name"),
    db.from("gate_links").select("lock_id,code_id,profile_id"),
    searchParams,
  ]);

  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">{t("title")}</h1>
        <form action="/admin/ttlock" method="get">
          <Button type="submit" variant="outline">
            {t("refresh")}
          </Button>
        </form>
      </div>
      <p className="text-sm text-muted-foreground">{t("note")}</p>
      {!results ? (
        <p role="alert">{t("error")}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {results.map((item, i) => (
            <Card key={MODULES[i].lockId}>
              <CardHeader>
                <CardTitle>
                  {t(MODULES[i].name === "Adentro" ? "inside" : "outside")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {!item ? (
                  t("missing")
                ) : (
                  <>
                    <p>
                      {t("battery")} ·{" "}
                      {typeof item.battery === "number" &&
                      item.battery >= 0 &&
                      item.battery <= 100
                        ? item.battery + "%"
                        : "—"}
                    </p>
                    {!item.gateways
                      ? t("unknown")
                      : !item.gateways.length
                        ? t("none")
                        : item.gateways.map((g) => (
                            <div key={g.gatewayId}>
                              <p>{t("linked")}</p>
                              <p>
                                {t("signal")} ·{" "}
                                {typeof g.rssi === "number"
                                  ? g.rssi + " dBm"
                                  : "—"}
                              </p>
                              {typeof g.rssiUpdateDate === "number" &&
                                g.rssiUpdateDate > 0 &&
                                g.rssiUpdateDate < 8640000000000000 && (
                                  <p className="text-muted-foreground">
                                    {t("updated")} ·{" "}
                                    {date.format(g.rssiUpdateDate)}
                                  </p>
                                )}
                            </div>
                          ))}
                  </>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {results && people.data && links.data ? (
        <Access
          people={people.data.map((p) => ({
            id: p.id,
            name: p.full_name || p.email,
            phone: p.whatsapp,
          }))}
          initial={params.profile}
          groups={MODULES.map(({ name, lockId }, i) => ({
            side: name,
            rows:
              results[i]?.codes?.map((c) => ({
                code: c.keyboardPwdId,
                name: c.keyboardPwdName || "—",
                readable: c.readable,
                profile: links.data.find(
                  (l) => l.lock_id === lockId && l.code_id === c.keyboardPwdId,
                )?.profile_id,
                period:
                  c.keyboardPwdType === 2
                    ? t("permanent")
                    : c.startDate &&
                        c.endDate &&
                        c.endDate < 8640000000000000 &&
                        c.startDate > 0
                      ? date.format(c.startDate) +
                        " – " +
                        date.format(c.endDate)
                      : "—",
                status:
                  c.status != null && c.status !== 1
                    ? "unverified"
                    : c.keyboardPwdType === 2
                      ? "active"
                      : c.keyboardPwdType !== 3 || !c.endDate || !c.startDate
                        ? "unverified"
                        : c.endDate <= results[i]!.readAt
                          ? "expired"
                          : c.startDate > results[i]!.readAt
                            ? "scheduled"
                            : "active",
              })) ?? null,
          }))}
        />
      ) : results ? (
        <p>{t("db")}</p>
      ) : null}
    </div>
  );
}
