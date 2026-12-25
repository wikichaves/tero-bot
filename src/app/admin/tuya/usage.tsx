import { getTranslations } from "next-intl/server";
import { monthlyUsage } from "@/lib/util/tuya-meter";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
export async function Usage() {
  const t = await getTranslations("adminTuyaPage.meter");
  const u = await monthlyUsage().catch(() => null);
  if (!u) return <p>{t("unavailable")}</p>;
  const percent = Math.floor((u.used * 100) / u.max);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {t("title")} · {u.month.slice(0, 7)} UTC
        </CardTitle>
        <CardDescription>{t("note")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <strong>{t("summary", { used: u.used, max: u.max, percent })}</strong>
        <progress
          aria-label={t("title")}
          className="block w-full accent-primary"
          max={u.max}
          value={Math.min(u.used, u.max)}
        />
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {(
            [
              "history",
              "faults",
              "inventory",
              "status",
              "auth",
              "other",
            ] as const
          ).map((k) => (
            <span key={k}>
              {t(k)} · {u.groups[k] ?? 0}
            </span>
          ))}
        </div>
        <p className="text-muted-foreground">
          {t("excluded", { n: u.rejected })}{" "}
          {u.since &&
            t("since", {
              date: new Date(u.since)
                .toISOString()
                .slice(0, 16)
                .replace("T", " "),
            })}
        </p>
      </CardContent>
    </Card>
  );
}
