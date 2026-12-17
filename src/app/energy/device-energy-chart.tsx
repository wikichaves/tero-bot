"use client";

import { useTranslations } from "next-intl";
import { useMemo } from "react";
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
  formatPower,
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
  const { chartData, peak } = useMemo(() => {
    const rows = data.filter(p => p.ts >= windowStartMs && p.ts <= windowEndMs)
      .sort((a,b) => a.ts - b.ts);
    const chartData: {ts:number; power_w:number | null}[] = [];
    let peak: {ts:number; power_w:number} | null = null;
    for (const {ts, power_w} of rows) {
      const previous = chartData.at(-1);
      // Do not interpolate across missing hourly readings.
      if (previous && ts - previous.ts > 90 * 60_000) {
        chartData.push({ts: (previous.ts + ts) / 2, power_w:null});
      }
      chartData.push({ts, power_w});
      if (power_w != null && (!peak || power_w > peak.power_w)) peak = {ts, power_w};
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
        {peak ? <span>{t("samplePeak")} · <strong>{formatPower(peak.power_w)}</strong> · {formatChartTooltipTime(peak.ts)}</span> : <span>{t("noSamples")}</span>}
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
            tickFormatter={v => formatPower(Number(v))} />
          <Tooltip labelFormatter={ms => formatChartTooltipTime(Number(ms))}
            formatter={v => [formatPower(Number(v)), t("power")]} />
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
            dataKey="power_w"
            name={t("power")}
            stroke="oklch(0.62 0.22 245)"
            strokeWidth={2.5}
            dot={chartData.length < 60 ? { r: 2 } : false}
            connectNulls={false}
            isAnimationActive={false}
          />
          {peak && <ReferenceDot yAxisId="metric" x={peak.ts} y={peak.power_w}
            r={5} fill="oklch(0.62 0.22 245)" stroke="var(--background)" strokeWidth={2} />}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
