import { gzipSync, gunzipSync } from "node:zlib";
import { decode, report, type Page, type Profile } from "./breaker-report";
export const step = 600000;
export type Transition = [number, string, string, string[]?];
export function windowFor(now: number, last?: number) {
  const boundary = Math.floor((now - 120000) / step) * step;
  const from = last ?? boundary - step;
  return { from, to: Math.min(from + 2 * step, boundary) };
}
export function pack(
  profile: Profile,
  pages: Page[],
  from: number,
  to: number,
) {
  if (!pages.length || pages.at(-1)?.next !== null)
    throw Error("Incomplete history");
  const r = report(profile, pages, from, to - 1);
  const transitions: Transition[] = [];
  for (const e of r.events) {
    if (e.code === "fault" || e.code === "switch")
      transitions.push([
        e.t,
        e.code,
        e.raw,
        Array.isArray(e.decoded) ? e.decoded : [],
      ]);
  }
  const payload = gzipSync(
    JSON.stringify({
      profile,
      pages: pages.map((p) => ({
        ...p,
        next: null,
        rows: p.rows.filter(
          ([ts, code, value]) =>
            ts >= from &&
            ts < to &&
            decode(code, String(value), profile) !== undefined,
        ),
      })),
    }),
  ).toString("base64");
  return {
    start_ms: from,
    end_ms: to,
    sample_ms: r.events.at(-1)?.t ?? null,
    sample_count: r.events.length,
    transitions,
    payload,
  };
}
export function unpack(payload: string): { profile: Profile; pages: Page[] } {
  return JSON.parse(
    gunzipSync(Buffer.from(payload, "base64"), {
      maxOutputLength: 2000000,
    }).toString(),
  );
}
