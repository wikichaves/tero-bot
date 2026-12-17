import { AlertTriangle, ChevronRight, Zap, ZapOff } from "lucide-react";
import { getTranslations } from "next-intl/server";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { APP_TIMEZONE } from "@/lib/brand";
import type { PropertyOutageSummary } from "@/lib/energy/power-outage-history";

export async function PowerOutageCard({ rows, locale }: {
  rows: { id: string; name: string; summary: PropertyOutageSummary }[];
  locale: string;
}) {
  const t = await getTranslations("powerOutageCard");
  return (
    <Card className="gap-2 py-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Zap className="size-4 text-status-warning" />
          {t("heading")}
        </CardTitle>
      </CardHeader>
      <CardContent className="divide-y tabular-nums">
        {rows.map(row => <OutageRow key={row.id} propertyName={row.name} summary={row.summary} locale={locale} t={t} />)}
      </CardContent>
    </Card>
  );
}

function OutageRow({propertyName, summary, locale, t}: {
  propertyName: string;
  summary: PropertyOutageSummary;
  locale: string;
  t: Awaited<ReturnType<typeof getTranslations<"powerOutageCard">>>;
}) {
  const { outages, totalOutages, microOutages, realOutages, voltage } = summary;

  // Estado de tensión: sana / baja / sin datos. Umbrales pensados para redes
  // 230V (UY/AR): <205 empieza a ser bajo, <195 preocupante.
  const v = voltage.median;
  const voltageTone =
    v == null ? "muted" : v < 195 ? "danger" : v < 205 ? "warning" : "ok";

  function fmtDuration(min: number | null): string {
    if (min == null) return t("ongoing");
    if (min < 1) return t("seconds");
    if (min < 60) return t("minutes", { n: Math.round(min) });
    const h = min / 60;
    if (h < 24) return t("hours", { n: Math.round(h * 10) / 10 });
    return t("days", { n: Math.round((h / 24) * 10) / 10 });
  }

  const outageTime = new Intl.DateTimeFormat(locale === "es" ? "es-UY" : "en-US", {
    timeZone: APP_TIMEZONE, day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const latest = outages.find(o => o.durationMin == null) ?? outages[0];
  return (
    <details className="group">
      <summary className="grid cursor-pointer list-none grid-cols-[1rem_1fr_auto] items-center gap-x-2 gap-y-0.5 py-2.5 text-sm sm:grid-cols-[1rem_1fr_7rem_10rem_5rem] [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 text-muted-foreground group-open:rotate-90" />
        <span className="font-medium">{propertyName}</span>
        <span className="text-xs text-muted-foreground">{t("count", {total: totalOutages})}</span>
        {latest && <>
          <span className="col-start-2 text-xs text-muted-foreground sm:col-start-auto">
            {outageTime.format(new Date(latest.firedAt))}
          </span>
          <span className={latest.durationMin == null ? "text-right text-xs font-semibold text-destructive" : "text-right text-xs"}>
            {fmtDuration(latest.durationMin)}
          </span>
        </>}
      </summary>
      <div className="grid gap-2 pb-3 pl-6">
        <span className="text-xs text-muted-foreground">
          {totalOutages ? t("summary", {total: totalOutages, micro: microOutages, real: realOutages}) : t("noneInWindow")}
        </span>
        {/* Estado de tensión */}
        {(voltage.current != null || voltage.median != null) && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="text-muted-foreground">{t("voltageLabel")}</span>
          {voltage.current != null ? (
            <span className="font-mono tabular-nums">
              {voltage.current.toFixed(0)} V{" "}
              <span className="text-xs text-muted-foreground">
                {t("nowSuffix")}
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
          {voltage.median != null && (
            <span className="text-xs text-muted-foreground">
              {t("voltageRange", {
                min: Math.round(voltage.min ?? 0),
                median: Math.round(voltage.median),
              })}
            </span>
          )}
          {voltageTone !== "muted" && (
            <Badge
              variant={
                voltageTone === "danger"
                  ? "destructive"
                  : voltageTone === "warning"
                    ? "secondary"
                    : "default"
              }
              className="gap-1"
            >
              {voltageTone === "ok" ? (
                <Zap className="h-3 w-3" />
              ) : (
                <ZapOff className="h-3 w-3" />
              )}
              {t(`voltageState.${voltageTone}` as const)}
            </Badge>
          )}
        </div>}

        {/* Timeline de cortes */}
        {outages.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {outages.map((o, i) => (
              <li
                key={`${o.firedAt}-${i}`}
                className="flex items-center justify-between gap-3 py-1 text-sm"
              >
                <span className="flex items-center gap-2">
                  {o.micro ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-status-warning" />
                  ) : (
                    <ZapOff className="h-3.5 w-3.5 shrink-0 text-destructive" />
                  )}
                  <span className="tabular-nums">
                    {outageTime.format(new Date(o.firedAt))}
                  </span>
                </span>
                <span
                  className={
                    o.micro
                      ? "text-xs text-muted-foreground"
                      : "text-xs font-medium text-destructive"
                  }
                >
                  {o.micro ? t("microTag") : fmtDuration(o.durationMin)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
