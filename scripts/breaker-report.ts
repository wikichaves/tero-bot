import { writeFileSync } from "node:fs";
import { join } from "node:path";

export type Page = {
  received: number;
  rows: [number, string, string][];
  next: string | null;
};
export type Profile = {
  name: string;
  model: string;
  units: Record<string, string>;
  labels: string[];
  phaseVerified: boolean;
  scales: Record<string, number>;
  online: boolean;
  at: number;
};
const local = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Montevideo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  fractionalSecondDigits: 3,
});
const utc = (t: number) => new Date(t).toISOString();
export function decode(code: string, value: string, p: Profile) {
  if (["energy_reset", "switch"].includes(code) && /^(true|false)$/.test(value))
    return value === "true";
  if (
    [
      "cycle_time",
      "phase_a",
      "phase_b",
      "phase_c",
      "alarm_set_1",
      "alarm_set_2",
    ].includes(code)
  ) {
    const b = Buffer.from(value, "base64");
    if (!b.length || b.length > 64 || b.toString("base64") !== value)
      return undefined;
    if (code === "phase_a" && p.phaseVerified && b.length === 8)
      return {
        V: b.readUInt16BE() / 10,
        A: b.readUIntBE(2, 3) / 1000,
        W: b.readUIntBE(5, 3),
      };
    if (code.startsWith("alarm_set") && b.length % 4 === 0)
      return {
        unverifiedWords: Array.from({ length: b.length / 4 }, (_, i) => [
          b[i * 4],
          b[i * 4 + 1],
          b.readUInt16BE(i * 4 + 2),
        ]),
      };
    return null;
  }
  if (!/^-?\d{1,12}$/.test(value)) return undefined;
  const n = Number(value);
  if (code === "countdown_1") return null;
  if (code === "fault" && n >= 0)
    return [...n.toString(2)]
      .reverse()
      .flatMap((v, i) =>
        v === "1" ? [p.labels[i] || "unknown_bit_" + i] : [],
      );
  if (
    [
      "total_forward_energy",
      "reverse_energy_total",
      "leakage_current",
      "temp_current",
      "frequency",
      "power_factor",
    ].includes(code)
  )
    return Number.isInteger(p.scales[code]) ? n / 10 ** p.scales[code] : null;
}
export function report(
  profile: Profile,
  pages: Page[],
  from: number,
  to: number,
) {
  const seen = new Set<string>();
  let duplicates = 0,
    excluded = 0;
  const events = pages
    .flatMap(({ rows, received }) =>
      rows.flatMap(([t, code, value]) => {
        const raw = String(value),
          decoded = decode(code, raw, profile);
        if (
          decoded === undefined ||
          !Number.isSafeInteger(t) ||
          t < from ||
          t > to
        ) {
          excluded++;
          return [];
        }
        const key = JSON.stringify([t, code, raw]);
        if (seen.has(key)) {
          duplicates++;
          return [];
        }
        seen.add(key);
        return [
          {
            t,
            utc: utc(t),
            uy: local.format(t),
            receivedUtc: utc(received),
            code,
            raw,
            decoded,
          },
        ];
      }),
    )
    .sort((a, b) => a.t - b.t);
  const intervals = (code: string, normal: string) => {
    let start = 0;
    const out: {
      start: string;
      end: string | null;
      ms: number | null;
      raw: string;
    }[] = [];
    for (const e of events.filter((e) => e.code === code)) {
      const last = out.at(-1);
      if (last && last.end === null) {
        if (e.raw === last.raw) continue;
        last.end = e.uy;
        last.ms = e.t - start;
      }
      if (e.raw !== normal) {
        start = e.t;
        out.push({ start: e.uy, end: null, ms: null, raw: e.raw });
      }
    }
    return out;
  };
  const phase = events.filter((e) => e.code === "phase_a");
  const points = [from, ...phase.map((e) => e.t), to];
  const gaps = points.flatMap((x, i) =>
    i && x - points[i - 1] > 20000
      ? [
          {
            from: local.format(points[i - 1]),
            to: local.format(x),
            ms: x - points[i - 1],
          },
        ]
      : [],
  );
  function stats(samples: typeof events) {
    const values = new Map<string, number[]>();
    for (const { code, decoded } of samples) {
      const readings =
        typeof decoded === "number"
          ? { [code]: decoded }
          : decoded && typeof decoded === "object" && !Array.isArray(decoded)
            ? decoded
            : {};
      for (const [k, v] of Object.entries(readings)) {
        if (typeof v !== "number") continue;
        if (!values.has(k)) values.set(k, []);
        values.get(k)!.push(v);
      }
    }
    return Object.fromEntries(
      [...values].map(([key, a]) => [
        key,
        {
          count: a.length,
          min: Math.min(...a),
          max: Math.max(...a),
          mean: a.reduce((x, y) => x + y, 0) / a.length,
        },
      ]),
    );
  }
  const context = events
    .filter((e) => e.code === "fault")
    .filter((e, i, a) => e.raw !== "0" && a[i - 1]?.raw !== e.raw)
    .map((e) => ({
      at: e.uy,
      before5min: stats(events.filter((x) => x.t >= e.t - 300000 && x.t < e.t)),
      after5min: stats(events.filter((x) => x.t >= e.t && x.t <= e.t + 300000)),
    }));
  const { at, ...device } = profile;
  return {
    device,
    stats: stats(events),
    context,
    onlineCheckedUtc: utc(at),
    from: utc(from),
    to: utc(to),
    pages: pages.length,
    finished: pages.at(-1)?.next === null,
    duplicates,
    excluded,
    first: events[0]?.uy,
    last: events.at(-1)?.uy,
    phaseAGapsOver20s: gaps,
    faultStates: intervals("fault", "0"),
    relayOff: intervals("switch", "true"),
    events,
  };
}
export function save(dir: string, devices: ReturnType<typeof report>[]) {
  const data = {
    version: 1,
    source: "Tuya Device Logs type 7",
    zone: "America/Montevideo",
    schema:
      "t = Unix ms; receivedUtc = page download; intervals = reported transitions, null end = unresolved; missing phase_a does not establish outage; null decoded = unverified layout. alarm_set words are tentative.",
    devices,
  };
  const rows = [
    ["device", "utc", "uy", "receivedUtc", "code", "raw", "decoded"],
  ];
  for (const d of devices)
    for (const e of d.events)
      rows.push([
        d.device.name,
        e.utc,
        e.uy,
        e.receivedUtc,
        e.code,
        e.raw,
        JSON.stringify(e.decoded),
      ]);
  const quote = (v: string) =>
    '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : "") + v.replaceAll('"', '""') + '"';
  for (const [ext, body] of [
    ["json", JSON.stringify(data)],
    ["csv", rows.map((row) => row.map(quote).join(",")).join("\r\n")],
  ])
    writeFileSync(join(dir, "diagnostico." + ext), body, { mode: 0o600 });
}
export function profileFor(
  name: string,
  phaseVerified: boolean,
  model: { model: string; product_name: string; online: boolean; at: number },
  status: { code: string; values: string }[],
): Profile {
  const profile: Profile = {
    name,
    phaseVerified,
    model: model.model || model.product_name,
    online: model.online,
    at: model.at,
    labels: [],
    units: {},
    scales: {},
  };
  for (const dp of status) {
    if (!dp.values) continue;
    const spec = JSON.parse(dp.values);
    if (dp.code === "fault" && Array.isArray(spec.label))
      profile.labels = spec.label;
    if (
      [
        "total_forward_energy",
        "reverse_energy_total",
        "leakage_current",
        "temp_current",
        "frequency",
        "power_factor",
      ].includes(dp.code)
    ) {
      profile.units[dp.code] = spec.unit;
      profile.scales[dp.code] = spec.scale;
    }
  }
  return profile;
}
