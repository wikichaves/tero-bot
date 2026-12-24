import type { Transition } from "./breaker-block";
export type DeviceLog = {
  event_time: number;
  event_id?: number;
  code?: string;
  value?: unknown;
  event_value?: unknown;
  event_from?: unknown;
  status?: unknown;
};
const kinds = {
  1: "online",
  2: "offline",
  3: "activation",
  4: "reset",
  5: "command",
  6: "firmware",
  8: "signal",
  9: "restart",
  10: "timer",
} as const;
export type Kind = (typeof kinds)[keyof typeof kinds];
export const operationTypes = Object.keys(kinds).join(",");
const digits = (v: unknown) => (/^\d{1,4}$/.test(String(v)) ? String(v) : "");
export function operation(log: DeviceLog): Transition | null {
  const kind = kinds[Number(log.event_id) as keyof typeof kinds];
  if (!kind || !Number.isSafeInteger(log.event_time)) return null;
  const code =
    log.code && /^[a-z][a-z_0-9]{0,39}$/.test(log.code) ? log.code : "";
  let value = "";
  if (kind === "signal" && /^-\d{1,3}$/.test(String(log.event_value)))
    value = String(log.event_value);
  if (kind === "command" || kind === "timer") {
    value = code;
    if (code === "switch" && /^(true|false|0|1)$/.test(String(log.value)))
      value += "=" + log.value;
    if (
      (code === "alarm_set_1" || code === "alarm_set_2") &&
      /^[a-zA-Z0-9+/]{8,64}={0,2}$/.test(String(log.value))
    )
      value += "=" + log.value;
  }
  return [
    log.event_time,
    "op:" + kind,
    value,
    [digits(log.event_from), digits(log.status)],
  ];
}
export function uniqueEvents(events: Transition[]) {
  return [...new Map(events.map((e) => [JSON.stringify(e), e])).values()].sort(
    (a, b) => a[0] - b[0],
  );
}
export type Entry = {
  device: string;
  time: number;
  kind: string;
  detail: string;
  duration?: number;
  nearby?: string[];
};
export function timeline(device: string, events: Transition[]) {
  const result: Entry[] = [];
  const open = new Map<string, Entry>();
  const previous = new Map<string, string>();
  for (const [time, code, value, labels] of uniqueEvents(events)) {
    const key =
      code === "op:online" || code === "op:offline" ? "connection" : code;
    const kind =
      code === "fault"
        ? value === "0"
          ? "clear"
          : "fault"
        : code === "switch"
          ? value === "true"
            ? "closed"
            : "open"
          : code.replace(/^op:/, "");
    const detail =
      code === "fault" && value !== "0"
        ? [value, ...(labels ?? [])].join(" · ")
        : code === "switch" || code === "fault"
          ? ""
          : value;
    const entry: Entry = { device, time, kind, detail };
    if (code === "fault" || code === "switch") {
      if (previous.get(code) === value) continue;
      previous.set(code, value);
    }
    const pending = open.get(key);
    if (
      pending &&
      ((key === "connection" && kind === "online") ||
        (key === "fault" && kind === "clear") ||
        (key === "switch" && kind === "closed"))
    ) {
      pending.duration = time - pending.time;
      open.delete(key);
    }
    if (!open.has(key) && ["offline", "fault", "open"].includes(kind))
      open.set(key, entry);
    result.push(entry);
  }
  return result;
}
export function correlate(entries: Entry[]) {
  const sorted = entries.slice().sort((a, b) => a.time - b.time);
  const recent = new Map<string, Entry[]>();
  for (const row of sorted) {
    if (
      !["online", "offline", "open", "fault", "restart", "gap"].includes(
        row.kind,
      )
    )
      continue;
    const peers = (recent.get(row.kind) ?? []).filter(
      (p) => row.time - p.time <= 15000,
    );
    for (const peer of peers) {
      if (peer.device === row.device) continue;
      for (const [a, b] of [
        [row, peer],
        [peer, row],
      ]) {
        a.nearby ??= [];
        if (!a.nearby.includes(b.device)) a.nearby.push(b.device);
      }
    }
    recent.set(row.kind, [...peers, row]);
  }
  return sorted.reverse();
}
