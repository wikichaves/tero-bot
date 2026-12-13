/** Counter deltas only: never extrapolate missing hours or treat resets as zero. */
export type CounterSample = { taken_at: string; total_energy_kwh: number | null };
export function rollingConsumption(samples: CounterSample[], now: number, factor = 1) {
  const start = now - 24 * 3600000;
  const rows = samples.filter(s => s.total_energy_kwh !== null && Number.isFinite(Number(s.total_energy_kwh)) && Number(s.total_energy_kwh) >= 0 && Date.parse(s.taken_at) >= start && Date.parse(s.taken_at) <= now)
    .sort((a,b) => Date.parse(a.taken_at) - Date.parse(b.taken_at));
  if (rows.length < 2 || !Number.isFinite(factor) || factor <= 0) return null;
  const first = rows[0], last = rows[rows.length-1];
  const reset = rows.some((s,i) => i > 0 && Number(s.total_energy_kwh) < Number(rows[i-1].total_energy_kwh));
  const gap = rows.some((s,i) => i > 0 && Date.parse(s.taken_at) - Date.parse(rows[i-1].taken_at) > 2 * 3600000);
  return { kwh: reset ? null : (Number(last.total_energy_kwh)-Number(first.total_energy_kwh))*factor,
    hours: (Date.parse(last.taken_at)-Date.parse(first.taken_at))/3600000,
    stale: now-Date.parse(last.taken_at)>2*3600000, reset, gap,
    lastAt: last.taken_at };
}
