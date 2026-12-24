import { decode, type Page, type Profile } from "./breaker-report";

export type Comparison = {
  from: number;
  to: number;
  kWh: number;
  estimated: number;
  errorPct: number;
  passed: boolean;
};
export type Recovery = {
  online: boolean;
  since: number;
  comparison?: Comparison;
  delayed?: boolean;
};
type Block = { profile: Profile; pages: Page[] };
const hour = 3600000;

/** Only single-phase telemetry. Integrate clipped trapezoids on the meter's exact time range. */
export function compareMeter(
  blocks: Block[],
  since: number,
  now: number,
): Comparison | undefined {
  const watts = new Map<number, number>(),
    meter = new Map<number, number>();
  for (const { profile, pages } of blocks) {
    for (const { rows } of pages)
      for (const [time, code, raw] of rows) {
        if (time < since || time > now) continue;
        if (code === "phase_b" || code === "phase_c") return;
        if (code === "total_forward_energy") {
          if (!Number.isInteger(profile.scales[code]) || !/^\d+$/.test(raw))
            return;
          const energy = Number(raw) / 10 ** profile.scales[code];
          if (meter.has(time) && meter.get(time) !== energy) return;
          meter.set(time, energy);
        }
        if (code !== "phase_a") continue;
        const v = decode(code, raw, { ...profile, phaseProvisional: true });
        if (!v || typeof v !== "object" || Array.isArray(v) || !("W" in v))
          return;
        const { V, A, W } = v as Record<string, number>;
        // Plausibility checks, not a certification of voltage or current accuracy.
        if (!(
          V >= 50 &&
          V <= 400 &&
          A >= 0 &&
          A <= 1000 &&
          W >= 0 &&
          W <= V * A * 1.05 + 5
        ))
          return;
        if (watts.has(time) && watts.get(time) !== W) return;
        watts.set(time, W);
      }
  }
  const samples = [...watts].sort((a, b) => a[0] - b[0]);
  if (samples.length < 60 || now - samples.at(-1)![0] > 30 * 60000) return;
  const counters = [...meter]
    .filter(([t]) => t >= samples[0][0] && t <= samples.at(-1)![0])
    .sort((a, b) => a[0] - b[0]);
  if (
    counters.length < 3 ||
    counters.some(([, v], i) => i > 0 && v < counters[i - 1][1])
  )
    return;
  const [from, initial] = counters[0],
    [to, final] = counters.at(-1)!;
  const kWh = final - initial;
  if (to - from < hour || kWh < 0.5 || now - to > hour) return;
  let estimated = 0;
  for (let i = 1; i < samples.length; i++) {
    const [a, p] = samples[i - 1],
      [b, q] = samples[i];
    const left = Math.max(from, a),
      right = Math.min(to, b);
    if (right <= left) continue;
    if (b - a > 90000) return;
    const mean = p + ((q - p) * (left - a + (right - a))) / (2 * (b - a));
    estimated += (mean * (right - left)) / hour / 1000;
  }
  const errorPct = (Math.abs(estimated - kWh) / kWh) * 100;
  return { from, to, kWh, estimated, errorPct, passed: errorPct <= 5 };
}

export function recoveryStep(
  previous: Recovery | undefined,
  online: boolean,
  now: number,
  blocks: Block[],
) {
  if (!online) return { state: { online: false, since: now } as Recovery };
  if (!previous) return { state: undefined };
  if (!previous.online)
    return {
      state: { online: true, since: now } as Recovery,
      notice: "reconnected" as const,
    };
  if (!previous.comparison) {
    const comparison = compareMeter(blocks, previous.since, now);
    if (comparison)
      return {
        state: { ...previous, comparison },
        notice: comparison.passed
          ? ("validated" as const)
          : ("mismatch" as const),
      };
    if (!previous.delayed && now - previous.since >= 24 * hour)
      return {
        state: { ...previous, delayed: true },
        notice: "insufficient" as const,
      };
  }
  return { state: previous };
}
