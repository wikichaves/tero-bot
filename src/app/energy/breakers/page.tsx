import { getActiveCountry, getCountryPropertyIds } from "@/lib/country";
import { Comparison } from "./comparison";
import { tripChanges } from "@/lib/energy/breaker-properties";
import { Properties } from "./properties";
import { Suspense } from "react";
import type { Recovery } from "@/lib/energy/breaker-validation";
import { serverNow } from "@/lib/util/server-now";
import { getTranslations, getLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { unpack, type Transition } from "@/lib/energy/breaker-block";
import { report } from "@/lib/energy/breaker-report";
import { Card, CardContent } from "@/components/ui/card";
export const dynamic = "force-dynamic";
const minutes = [15, 60, 360, 1440] as const;
export default async function Breakers({
  searchParams,
}: {
  searchParams: Promise<{ device?: string; at?: string; minutes?: string }>;
}) {
  const user = await requireRole(["admin"]);
  const db = createAdminClient(),
    t = await getTranslations("breakerPanel"),
    locale = await getLocale();
  const q = await searchParams;
  const now = serverNow(),
    span = minutes.find((m) => m === Number(q.minutes)) ?? 60;
  const at = Number(q.at);
  const end =
    Number.isSafeInteger(at) && at > 0 ? Math.min(now, at + span * 30000) : now;
  const start = end - span * 60000;
  const time = (v: number) =>
    new Date(v).toLocaleString(locale === "es" ? "es-UY" : "en-GB", {
      timeZone: "America/Montevideo",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
  const { data, error } = await db
    .from("property_devices")
    .select("id,tuya_device_id,property:properties(name)")
    .in("property_id", await getCountryPropertyIds(await getActiveCountry(), null))
    .eq("device_kind", "breaker");
  if (error) throw error;
  const devices = data
    .map((d) => ({
      id: String(d.id),
      tuyaId: d.tuya_device_id,
      name:
        (Array.isArray(d.property) ? d.property[0] : d.property)?.name ?? "—",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const selected = devices.find((d) => d.id === q.device) ?? devices[0];
  if (!selected) return <p>{t("empty")}</p>;
  console.info(
    JSON.stringify({
      event: "breaker.panel",
      actor: user.id,
      device: selected.id,
      start,
      end,
    }),
  );
  const summaries = await Promise.all(
    devices.map(async (d) => {
      const [last, observed] = await Promise.all([
        db
          .from("breaker_blocks")
          .select("sample_ms")
          .eq("device_id", d.id)
          .not("sample_ms", "is", null)
          .order("start_ms", { ascending: false })
          .limit(1)
          .maybeSingle(),
        db
          .from("breaker_observations")
          .select("state,observed_at,phase:delivered->>_phase")
          .eq("property_device_id", d.id)
          .maybeSingle(),
      ]);
      if (last.error || observed.error) throw Error("Status unavailable");
      const phase: Recovery | undefined = observed.data?.phase
        ? JSON.parse(observed.data.phase)
        : undefined;
      return {
        ...d,
        last: last.data?.sample_ms,
        state: observed.data?.state,
        phase,
      };
    }),
  );
  const blocks = await db
    .from("breaker_blocks")
    .select("payload,transitions,start_ms,end_ms")
    .eq("device_id", selected.id)
    .gt("end_ms", start)
    .lte("start_ms", end)
    .order("start_ms");
  if (blocks.error) throw blocks.error;
  const parts = blocks.data.flatMap((b) =>
    b.payload ? [unpack(b.payload)] : [],
  );
  // Use the current equipment configuration even for previously archived raw samples.
  const recovery = summaries.find((d) => d.id === selected.id)?.phase;
  const phaseVerified =
    process.env.BREAKER_PHASE_IDS?.split(",").includes(selected.id) ?? false;
  const phaseProvisional =
    !phaseVerified &&
    (process.env.BREAKER_PROVISIONAL_IDS?.split(",").includes(selected.id) ??
      false);
  const r = parts.length
    ? report(
        { ...parts.at(-1)!.profile, phaseVerified, phaseProvisional },
        parts.flatMap((p) => p.pages),
        Math.max(start, blocks.data.find((b) => b.payload)!.start_ms),
        Math.min(end, blocks.data.at(-1)!.end_ms - 1),
      )
    : null;
  const events: Transition[] = blocks.data
    .flatMap((b) => b.transitions as Transition[])
    .filter(
      ([at, code]) =>
        (code === "switch" || code === "fault") && at >= start && at <= end,
    );
  const url = (device: string, m: number) =>
    "?device=" + device + "&minutes=" + m + (end < now ? "&at=" + at : "");
  return (
    <div className="space-y-6">
      <a className="text-sm underline" href="/energy">
        ← {t("back")}
      </a>
      <header>
        <h1 className="text-3xl">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("scope")}</p>
      </header>
      <nav className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {summaries.map((d) => (
          <a
            key={d.id}
            href={url(d.id, span)}
            aria-current={d.id === selected.id ? "page" : undefined}
            className="rounded-xl border bg-card p-3 aria-[current=page]:border-foreground"
          >
            <strong>{d.name}</strong>
            <p className="text-xs text-muted-foreground">{t("last")}</p>
            <div
              className={
                !d.last || now - d.last > 1200000
                  ? "text-status-warning text-sm"
                  : "text-sm"
              }
            >
              {d.last ? time(d.last) : t("empty")}
            </div>
            {d.state === "offline" && <small>{t("offline")}</small>}
          </a>
        ))}
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl">{selected.name}</h2>
        <div className="flex gap-1">
          {minutes.map((m) => (
            <a
              className="rounded-md border px-3 py-2 text-sm aria-[current=true]:bg-primary aria-[current=true]:text-primary-foreground"
              aria-current={m === span}
              href={url(selected.id, m)}
              key={m}
            >
              {m === 15 ? "15 min" : m / 60 + " h"}
            </a>
          ))}
        </div>
      </div>
      <Suspense key={selected.id} fallback={<p>{t("tuyaNow")}…</p>}>
        <Properties
          id={selected.tuyaId}
          offline={
            summaries.find((d) => d.id === selected.id)?.state === "offline"
          }
          time={time}
        />
      </Suspense>
      <p className="text-sm tabular-nums">
        {time(start)} – {time(end)} · {t("received")}{" "}
        {blocks.data.length ? time(blocks.data.at(-1)!.end_ms) : "—"}
      </p>
      <Suspense fallback={<p>{t("compare")}…</p>}>
        <Comparison devices={devices} start={start} end={end} time={time} />
      </Suspense>
      <Card>
        <CardContent className="space-y-3">
          <h3 className="font-semibold">{t("history")}</h3>
          {tripChanges(r?.events ?? []).map((change) => (
            <div
              key={change.t}
              className="flex flex-wrap justify-between gap-2 border-t pt-2 text-sm"
            >
              <time>{time(change.t)}</time>
              <span>
                {t("trip")} · {change.setting}
              </span>
            </div>
          ))}
          {!events.length && !tripChanges(r?.events ?? []).length && (
            <p className="text-muted-foreground">
              {r?.events.length ? t("none") : t("empty")}
            </p>
          )}
          {events
            .slice()
            .reverse()
            .map(([ts, code, val, labels], i) => {
              const isFault = code === "fault",
                active = isFault ? val !== "0" : val === "false";
              const next = events
                .slice(events.length - i)
                .find((e) => e[1] === code && e[2] !== val);
              return (
                <div
                  key={i}
                  className="flex flex-wrap justify-between gap-2 border-t pt-2 text-sm"
                >
                  <time className="tabular-nums">{time(ts)}</time>
                  <span
                    className={
                      active ? "font-semibold text-status-critical" : ""
                    }
                  >
                    {t(
                      isFault
                        ? active
                          ? "fault"
                          : "clear"
                        : active
                          ? "open"
                          : "closed",
                    )}{" "}
                    {isFault && active && [val, ...(labels ?? [])].join(" · ")}
                  </span>
                  {active && next && (
                    <span>
                      {t("duration")} {(next[0] - ts) / 1000} s
                    </span>
                  )}
                </div>
              );
            })}
        </CardContent>
      </Card>
      {r?.events.length ? (
        <>
          {phaseProvisional && recovery?.comparison?.passed ? (
            <p className="rounded-lg border p-3 text-sm">
              {t("checked", { error: recovery.comparison.errorPct.toFixed(2) })}
            </p>
          ) : (
            phaseProvisional && (
              <p className="rounded-lg border p-3 text-sm">
                {t("provisional")}
              </p>
            )
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              "V",
              "A",
              "W",
              "B.V",
              "B.A",
              "B.W",
              "C.V",
              "C.A",
              "C.W",
              "leakage_current",
              "total_forward_energy",
              "temp_current",
              "frequency",
              "power_factor",
            ].map((k) => {
              const stats = r.stats[k];
              if (!stats) return null;
              const points = r.events.flatMap((e) => {
                const d = e.decoded;
                const v =
                  typeof d === "number" && e.code === k
                    ? d
                    : d && typeof d === "object" && !Array.isArray(d)
                      ? (d as Record<string, unknown>)[k]
                      : null;
                return typeof v === "number" ? [{ v, at: e.t }] : [];
              });
              const metric = k.split(".").at(-1)!;
              const unit = r.device.units[k] || metric;
              const label =
                metric === "V"
                  ? t("voltage")
                  : metric === "A"
                    ? t("current")
                    : metric === "W"
                      ? t("power")
                      : k;
              const phase = k.includes(".") ? k[0] : "A";
              const heading = ["V", "A", "W"].includes(metric)
                ? label + " · " + t("phase", { phase })
                : label;
              return (
                <Card key={k}>
                  <CardContent>
                    <p className="text-sm text-muted-foreground">
                      {heading} · {stats.count} {t("sample")}
                    </p>
                    <strong className="text-2xl">
                      {points.at(-1)?.v} {unit}
                    </strong>
                    <svg
                      className="my-3 w-full text-foreground"
                      viewBox="0 0 500 90"
                      role="img"
                      aria-label={heading}
                    >
                      {points.map(({ at, v }, i) => (
                        <circle
                          key={i}
                          cx={3 + (494 * (at - start)) / (end - start)}
                          cy={
                            85 -
                            (80 * (v - stats.min)) /
                              (stats.max - stats.min || 1)
                          }
                          r="1.8"
                          fill="currentColor"
                        >
                          <title>
                            {time(at)} · {v} {unit}
                          </title>
                        </circle>
                      ))}
                    </svg>
                    <p className="text-xs tabular-nums">
                      ↓ {stats.min} · Ø {stats.mean.toFixed(2)} · ↑ {stats.max}{" "}
                      {unit}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
          <details>
            <summary>
              {t("missing")} ({r.phaseAGapsOver20s.length})
            </summary>
            <div className="max-h-60 overflow-auto">
              {r.phaseAGapsOver20s.map((g) => (
                <p key={g.from}>
                  {g.from} – {g.to}
                </p>
              ))}
            </div>
          </details>
          <details>
            <summary>
              {t("raw")} ({r.events.length})
            </summary>
            <pre className="max-h-72 overflow-auto text-xs">
              {r.events
                .slice()
                .reverse()
                .map((e) =>
                  [e.uy, e.code, e.raw, JSON.stringify(e.decoded)].join(" · "),
                )
                .join("\n")}
            </pre>
          </details>
        </>
      ) : (
        <p>{t("empty")}</p>
      )}
    </div>
  );
}
