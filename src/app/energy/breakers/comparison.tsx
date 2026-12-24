import { getTranslations } from "next-intl/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { tuyaFetch } from "@/lib/tuya/client";
import { serverNow } from "@/lib/util/server-now";
import { type Transition, unpack } from "@/lib/energy/breaker-block";
import { report } from "@/lib/energy/breaker-report";
import { wifiTrip } from "@/lib/energy/breaker-properties";
import {
  type DeviceLog,
  type Entry,
  operation,
  operationTypes,
  correlate,
  timeline,
} from "@/lib/energy/breaker-operations";
import { Card, CardContent } from "@/components/ui/card";

type Device = { name: string; id: string; tuyaId: string };
const recent = new Map<
  string,
  {
    until: number;
    request: Promise<{ events: Transition[]; complete: boolean }>;
  }
>();
function latest(id: string) {
  const now = serverNow(),
    prev = recent.get(id);
  if (prev && now < prev.until) return prev.request;
  const request = tuyaFetch<{ logs: DeviceLog[]; has_next: boolean }>(
    "GET",
    "/v1.0/devices/" + encodeURIComponent(id) + "/logs",
    {
      query: {
        type: operationTypes,
        start_time: now - 3600000,
        end_time: now,
        size: 100,
      },
    },
  )
    .then((r) => ({
      events: r.logs.map(operation).filter((e): e is Transition => !!e),
      complete: r.has_next === false,
    }))
    .catch(() => ({ events: [], complete: false }));
  recent.set(id, { until: now + 300000, request });
  return request;
}

type Block = {
  payload: string | null;
  transitions: Transition[];
  start_ms: number;
  end_ms: number;
};
function summarize(
  device: Device,
  blocks: Block[],
  live: Transition[],
  start: number,
  end: number,
) {
  const parts = blocks.flatMap((b) => (b.payload ? [unpack(b.payload)] : []));
  const profile = parts.at(-1)?.profile;
  const verified =
    process.env.BREAKER_PHASE_IDS?.split(",").includes(device.id) ?? false;
  const provisional =
    process.env.BREAKER_PROVISIONAL_IDS?.split(",").includes(device.id) ??
    false;
  const r = profile
    ? report(
        { ...profile, phaseVerified: verified, phaseProvisional: provisional },
        parts.flatMap((p) => p.pages),
        start,
        end,
      )
    : null;
  const data = blocks
    .flatMap((b) => b.transitions)
    .concat(live)
    .filter((e) => e[0] >= start && e[0] <= end);
  const events = timeline(device.id, data);
  const prev = new Map<string, string>();
  const derived: number[] = [];
  let last = 0;
  const periods: number[] = [];
  for (const e of r?.events ?? []) {
    if (e.code === "phase_a") {
      if (last) {
        const delta = e.t - last;
        periods.push(delta);
        if (delta > 60000)
          events.push({
            time: last,
            kind: "gap",
            detail: "",
            duration: delta,
            device: device.id,
          });
      }
      last = e.t;
      const v = e.decoded;
      if (
        v &&
        typeof v === "object" &&
        "V" in v &&
        typeof v.V === "number" &&
        typeof v.A === "number" &&
        typeof v.W === "number" &&
        v.V * v.A >= 10 &&
        v.W <= v.V * v.A
      )
        derived.push(v.W / (v.V * v.A));
    }
    if (e.code.startsWith("alarm_set_") || e.code === "switch_prepayment") {
      if (prev.has(e.code) && e.raw !== prev.get(e.code))
        events.push({
          device: device.id,
          time: e.t,
          kind: "setting",
          detail: e.code + " · " + (wifiTrip(e.raw) ?? e.raw),
        });
      prev.set(e.code, e.raw);
    }
  }
  const signal = events.filter((e) => e.kind === "signal" && e.detail).at(-1);
  const stats = r?.stats;
  const phases = ["", "B.", "C."].filter((prefix) => stats?.[prefix + "V"]);
  return {
    device,
    events,
    stats,
    phases,
    provisional,
    signal,
    period: periods.sort((a, b) => a - b)[Math.floor(periods.length / 2)],
    factor: derived.length
      ? derived.reduce((s, v) => s + v, 0) / derived.length
      : null,
  };
}

export async function Comparison({
  devices,
  start,
  end,
  time,
}: {
  devices: Device[];
  start: number;
  end: number;
  time: (t: number) => string;
}) {
  const db = createAdminClient(),
    t = await getTranslations("breakerPanel");
  const enabled = process.env.BREAKER_ARCHIVE_IDS?.split(",");
  const included = devices.filter((d) => !enabled || enabled.includes(d.id));
  const rows = await Promise.all(
    included.map(async (d) => {
      const [res, now] = await Promise.all([
        db
          .from("breaker_blocks")
          .select("start_ms,end_ms,payload,transitions")
          .eq("device_id", d.id)
          .gt("end_ms", start)
          .lte("start_ms", end)
          .order("start_ms"),
        end > serverNow() - 3600000
          ? latest(d.tuyaId)
          : { events: [], complete: true },
      ]);
      return {
        ...summarize(d, res.data ?? [], now.events, start, end),
        partial: !!res.error || !now.complete,
      };
    }),
  );
  const names = new Map(rows.map((r) => [r.device.id, r.device.name]));
  const entries = correlate(rows.flatMap((r) => r.events));
  const kinds: Record<string, string> = {
    online: t("online"),
    offline: t("lost"),
    activation: t("activation"),
    reset: t("reset"),
    command: t("command"),
    firmware: t("firmware"),
    signal: t("signal"),
    restart: t("restart"),
    timer: t("timer"),
    gap: t("gapEvent"),
    setting: t("setting"),
    open: t("open"),
    closed: t("closed"),
    fault: t("fault"),
    clear: t("clear"),
  };
  function item(e: Entry) {
    return (
      <li
        key={JSON.stringify([e.device, e.time, e.kind, e.detail])}
        className="flex flex-wrap gap-x-4 gap-y-1 border-t py-2 text-sm"
      >
        <a
          href={"?minutes=15&at=" + e.time + "&device=" + e.device}
          className="underline underline-offset-4 tabular-nums"
        >
          {time(e.time)} · {names.get(e.device)}
        </a>
        <span className="break-all">
          {kinds[e.kind]} {e.detail}
        </span>
        {e.duration != null && <span>{(e.duration / 1000).toFixed(1)} s</span>}
        {e.nearby && (
          <span className="text-muted-foreground">
            {t("nearby")} {e.nearby.map((id) => names.get(id)).join(", ")}
          </span>
        )}
      </li>
    );
  }
  const related = entries.filter((e) => e.nearby);
  return (
    <Card>
      <CardContent className="space-y-4">
        <h3 className="font-semibold">{t("compare")}</h3>
        <p className="text-sm text-muted-foreground">
          {time(start)} – {time(end)} · {t("method")}
        </p>
        <div className="overflow-auto">
          <table className="w-full whitespace-nowrap text-left text-sm tabular-nums">
            <thead>
              <tr>
                {[
                  t("property"),
                  "V",
                  "A",
                  "W",
                  "mA",
                  t("factor"),
                  t("signal"),
                  t("cadence"),
                ].map((k) => (
                  <th className="p-2" key={k}>
                    {k}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.flatMap(
                ({
                  device,
                  stats,
                  phases,
                  period,
                  factor,
                  signal,
                  provisional,
                }) =>
                  (phases.length ? phases : [""]).map((prefix) => (
                    <tr key={device.id + prefix} className="border-t">
                      <td className="p-2">
                        {device.name}
                        {phases.length > 1 ? " · " + (prefix[0] || "A") : ""}
                        {provisional ? " *" : ""}
                      </td>
                      {[
                        prefix + "V",
                        prefix + "A",
                        prefix + "W",
                        "leakage_current",
                      ].map((key) => {
                        const m = stats?.[key];
                        return (
                          <td className="p-2" key={key}>
                            {m
                              ? [m.min, +m.mean.toFixed(2), m.max].join(" / ")
                              : "—"}
                          </td>
                        );
                      })}
                      <td className="p-2">
                        {prefix || factor === null
                          ? "—"
                          : "≈ " + factor.toFixed(2)}
                      </td>
                      <td className="p-2">
                        {signal ? (
                          <>
                            {signal.detail} <small>{time(signal.time)}</small>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="p-2">
                        {period ? (period / 1000).toFixed(1) + " s" : "—"}
                      </td>
                    </tr>
                  )),
              )}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">{t("limits")}</p>
        {rows.some((r) => r.partial) && (
          <p className="text-sm">{t("partial")}</p>
        )}
        <details open={related.length > 0}>
          <summary className="cursor-pointer">
            {t("coincidences")} ({related.length})
          </summary>
          <ul className="max-h-64 overflow-auto">{related.map(item)}</ul>
        </details>
        <details>
          <summary className="cursor-pointer">
            {t("allEvents")} ({entries.length})
          </summary>
          <ul className="max-h-96 overflow-auto">{entries.map(item)}</ul>
        </details>
      </CardContent>
    </Card>
  );
}
