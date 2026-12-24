import { writeFileSync } from "node:fs";
import { join } from "node:path";

import type {report} from "../src/lib/energy/breaker-report"
export * from "../src/lib/energy/breaker-report"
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
