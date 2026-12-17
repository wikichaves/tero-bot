"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  formatChartAxisTime,
  formatChartTooltipTime,
} from "@/lib/format";

type Point = {
  ts: number;
  power_w: number | null;
  current_a: number | null;
  voltage_v: number | null;
  total_energy_kwh: number | null;
};

/** Corte de luz a marcar como línea vertical. */
export type OutageMark = {
  /** epoch ms del inicio del corte (fired_at). */
  ts: number;
  /** true si fue micro-corte (< 1 min). */
  micro: boolean;
};

export function DeviceEnergyChart({
  data,
  windowStartMs,
  windowEndMs,
  outages = [],
}: {
  data: Point[];
  windowStartMs: number;
  windowEndMs: number;
  /** Cortes de luz de la property dueña de este device (para marcarlos). */
  outages?: OutageMark[];
}) {
  const t = useTranslations("energyPage.deviceCard");
  const [showAmps, setShowAmps] = useState(false);
  const { chartData, peak } = useMemo(() => {
    const rows = data.filter(p => p.ts <= windowEndMs).sort((a,b) => a.ts - b.ts);
    const chartData: {ts:number; kwh:number | null; amps:number | null}[] = [];
    let peak: {ts:number; kwh:number} | null = null;
    for (const [index, point] of rows.entries()) {
      const {ts, total_energy_kwh: total, current_a: amps} = point;
      if (ts < windowStartMs) continue;
      const prev = rows[index - 1];
      const gap = prev && ts - prev.ts > 90 * 60_000;
      if (gap && prev.ts >= windowStartMs) {
        chartData.push({ts: (prev.ts + ts) / 2, kwh:null, amps:null});
      }
      const before = prev?.total_energy_kwh;
      const kwh = !gap && before != null && total != null && total >= before && ts > prev.ts
        ? total - before : null;
      chartData.push({ts, kwh, amps});
      if (kwh != null && (!peak || kwh > peak.kwh)) peak = {ts, kwh};
    }
    return {chartData, peak};
  }, [data, windowStartMs, windowEndMs]);

  // Sólo marcamos cortes dentro de la ventana visible.
  const visibleOutages = useMemo(
    () =>
      outages.filter((o) => o.ts >= windowStartMs && o.ts <= windowEndMs),
    [outages, windowStartMs, windowEndMs],
  );

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
        {peak ? <span>{t("samplePeak")} · <strong>{peak.kwh.toFixed(2) + " kWh"}</strong> · {formatChartTooltipTime(peak.ts)}</span> : <span>{t("noSamples")}</span>}
        <label className="inline-flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={showAmps} onChange={e => setShowAmps(e.target.checked)} />
          <span className={showAmps ? "text-orange-500" : ""}>{t("showAmps")}</span>
        </label>
        {visibleOutages.length > 0 && <span className="text-destructive">{t("cutMarks", {count: visibleOutages.length})}</span>}
      </div>
      <ResponsiveContainer width="100%" height={200}>
        <LineChart
          data={chartData}
          margin={{ top: 8, right: 8, bottom: 8, left: 0 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="var(--border)"
            opacity={0.5}
          />
          <XAxis
            dataKey="ts"
            type="number"
            scale="time"
            domain={[windowStartMs, windowEndMs]}
            tick={{ fontSize: 11 }}
            tickFormatter={(ms) => formatChartAxisTime(ms as number)}
            minTickGap={60}
          />
          <YAxis yAxisId="metric" width={66} tick={{fontSize: 11}} domain={[0, "auto"]}
            tickFormatter={v => Number(v).toFixed(2)} />
          {showAmps && <YAxis yAxisId="amps" orientation="right" width={54} tick={{fontSize:11}} tickFormatter={v => Number(v).toFixed(1) + " A"} />}
          <Tooltip labelFormatter={ms => formatChartTooltipTime(Number(ms))}
            formatter={(v, name) => name === t("amperes") ? [Number(v).toFixed(2) + " A", name] : [Number(v).toFixed(3) + " kWh", name]} />
          {/* Marcas verticales de cortes de luz (rojas). */}
          {visibleOutages.map((o, i) => (
            <ReferenceLine
              key={`outage-${o.ts}-${i}`}
              yAxisId="metric"
              x={o.ts}
              stroke="oklch(0.6 0.24 25)"
              strokeWidth={o.micro ? 1 : 1.75}
              strokeDasharray={o.micro ? "2 3" : undefined}
              ifOverflow="extendDomain"
            />
          ))}
          <Line
            yAxisId="metric"
            type="linear"
            dataKey="kwh"
            name={t("consumption")}
            stroke="oklch(0.62 0.22 245)"
            strokeWidth={2.5}
            dot={chartData.length < 60 ? { r: 2 } : false}
            connectNulls={false}
            isAnimationActive={false}
          />
          {showAmps && <Line yAxisId="amps" dataKey="amps" name={t("amperes")}
            type="linear" stroke="oklch(0.7 0.22 45)" strokeWidth={2}
            dot={false} connectNulls={false} isAnimationActive={false} />}
          {peak && <ReferenceDot yAxisId="metric" x={peak.ts} y={peak.kwh}
            r={5} fill="oklch(0.62 0.22 245)" stroke="var(--background)" strokeWidth={2} />}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
