import { getTranslations } from "next-intl/server";
import { tuyaFetch } from "@/lib/tuya/client";
import { serverNow } from "@/lib/util/server-now";
import {
  type BreakerProperty,
  leakageSummary,
} from "@/lib/energy/breaker-properties";
import { Card, CardContent } from "@/components/ui/card";

const cache = new Map<
  string,
  { until: number; request: Promise<BreakerProperty[]> }
>();
function read(id: string) {
  const now = serverNow();
  const existing = cache.get(id);
  if (existing && existing.until > now) return existing.request;
  const request = tuyaFetch<{ properties: BreakerProperty[] }>(
    "GET",
    "/v2.0/cloud/thing/" + encodeURIComponent(id) + "/shadow/properties",
  )
    .then(({ properties }) =>
      properties
        .filter(
          (p) =>
            Number.isSafeInteger(p.dp_id) &&
            typeof p.code === "string" &&
            typeof p.time === "number",
        )
        .sort((a, b) => a.dp_id - b.dp_id),
    )
    .catch(() => []);
  cache.set(id, { until: now + 60000, request });
  return request;
}

const versions = new Map<string, { until: number; request: Promise<string> }>();
function firmware(id: string) {
  const now = serverNow(),
    old = versions.get(id);
  if (old && old.until > now) return old.request;
  const request = tuyaFetch<{ channel: number; current_version: string }[]>(
    "GET",
    "/v2.0/cloud/thing/" + encodeURIComponent(id) + "/firmware",
  )
    .then((items) =>
      items.map((v) => "#" + v.channel + " · " + v.current_version).join(" / "),
    )
    .catch(() => "");
  versions.set(id, { until: now + 3600000, request });
  return request;
}

export async function Properties({
  id,
  offline,
  time,
}: {
  id: string;
  offline: boolean;
  time: (t: number) => string;
}) {
  const t = await getTranslations("breakerPanel");
  const [properties, version] = await Promise.all([read(id), firmware(id)]);
  const { setting, configAt, ma, measuredAt } = leakageSummary(
    properties,
    serverNow(),
    offline,
  );
  const title = (code: string) =>
    (
      ({
        total_forward_energy: t("consumption"),
        phase_a: t("phase", { phase: "A" }),
        phase_b: t("phase", { phase: "B" }),
        phase_c: t("phase", { phase: "C" }),
        fault: t("fault"),
        switch_prepayment: t("prepay"),
        clear_energy: t("resetEnergy"),
        balance_energy: t("balance"),
        charge_energy: t("charge"),
        leakage_current: t("leakage"),
        switch: t("relay"),
        alarm_set_1: t("settings1"),
        alarm_set_2: t("settings2"),
        breaker_id: t("meterId"),
        leakagecurr_test: t("testLeak"),
      }) as Record<string, string>
    )[code] ?? code;
  return (
    <Card>
      <CardContent className="space-y-3">
        <h3 className="font-semibold">{t("tuyaNow")}</h3>
        <p className="text-sm">
          {t("firmware")} · {version || "—"}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("absent")}{" "}
          {["frequency", "power_factor", "temp_current"]
            .filter((k) => !properties.some((p) => p.code === k))
            .join(", ") || "—"}
        </p>
        {properties.length === 0 ? (
          <p>{t("unavailable")}</p>
        ) : (
          <>
            {configAt !== undefined && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-sm">{t("trip")}</p>
                  <strong className="text-xl">
                    {setting === null
                      ? t("unknown")
                      : setting === "ON"
                        ? "ON · 30 mA"
                        : "OFF"}
                  </strong>
                  <p className="text-xs text-muted-foreground">
                    {time(configAt)}
                  </p>
                </div>
                <div>
                  <p className="text-sm">{t("leakage")}</p>
                  <strong className="text-xl">
                    {ma === null ? t("unknown") : ma + " mA"}
                  </strong>
                  <p className="text-xs text-muted-foreground">
                    {measuredAt ? time(measuredAt) : "—"}
                  </p>
                </div>
              </div>
            )}
            <p className="text-xs text-muted-foreground">{t("readOnly")}</p>
            <details>
              <summary className="cursor-pointer">
                {t("properties", { count: properties.length })}
              </summary>
              {properties.map((p) => (
                <div
                  key={p.dp_id}
                  className="grid gap-1 border-t py-2 text-sm sm:grid-cols-3"
                >
                  <div>
                    {title(p.code)}
                    <div className="break-all text-xs text-muted-foreground">
                      DP {p.dp_id} · {p.code}
                    </div>
                  </div>
                  <code className="break-all">{String(p.value)}</code>
                  <time>{p.time ? time(p.time) : "—"}</time>
                </div>
              ))}
            </details>
          </>
        )}
      </CardContent>
    </Card>
  );
}
