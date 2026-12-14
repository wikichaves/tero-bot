import "server-only";
import { tuyaFetch } from "./client";

/**
 * WIK-281: lectura del DP `fault` de breakers dlq (ETU9) vía device logs.
 *
 * El breaker reporta cortes de luz como un fault de subtensión/outage. A
 * diferencia del estado `online` (que no cambia si el modem sobrevive por UPS,
 * y que tarda ~3min en detectarse), los device logs guardan CADA transición
 * del DP con timestamp exacto — así captamos micro-cortes de ~5s de forma
 * retroactiva, aunque hayan empezado y terminado entre dos corridas del cron.
 *
 * Docs: https://developer.tuya.com/en/docs/cloud/f1ca997d52?id=Kawfjj7n8tdcw
 */

export type TuyaLogEntry = {
  code: string;
  /** Valor del DP serializado como string (para `fault` es el bitmap entero). */
  value: string;
  /** Epoch en milisegundos del evento. */
  event_time: number;
};

type LogsResponse = {
  logs?: { code: string; value: string; event_time: number }[];
  has_next?: boolean;
  current_row_key?: string;
};

export function decodeFault(code: number, bitmap: string[]) {
  if (!Number.isSafeInteger(code) || code < 0 || code > 0xffffffff)
    throw new Error("Invalid fault code");
  const labels: string[] = [];
  for (let i = 0; i < 32; i++)
    if (code & (1 << i)) labels.push(bitmap[i] ?? "bit_" + i);
  return {
    code,
    labels,
    isPowerLoss: labels.some((x) =>
      /^(undervoltage|miss_phase|phase_loss|outage)(_alarm)?$/.test(x),
    ),
  };
}

/**
 * Trae los logs del DP `fault` del device en [startMs, endMs], en orden
 * cronológico ascendente. Pagina por has_next/current_row_key (cap a 20
 * páginas = 2000 entradas, más que suficiente para una ventana de cron).
 */
export async function getDeviceFaultLogs(
  deviceId: string,
  startMs: number,
  endMs: number,
): Promise<TuyaLogEntry[]> {
  const out: TuyaLogEntry[] = [];
  let rowKey: string | undefined;

  for (let page = 0; page < 20; page++) {
    const query: Record<string, string | number> = {
      start_time: startMs,
      end_time: endMs,
      // type=7 → "Data report" (reportes de DP). Es donde aparece `fault`.
      type: 7,
      // Filtra server-side solo el DP `fault`: sin esto el endpoint devuelve
      // TODOS los reportes (voltaje/corriente/energía…), miles por ventana →
      // pagina 20 veces y choca el rate limit "log query too frequent".
      codes: "fault",
      size: 100,
    };
    if (rowKey) query.start_row_key = rowKey;

    const res = await tuyaFetch<LogsResponse>(
      "GET",
      `/v1.0/devices/${deviceId}/logs`,
      { query },
    );

    for (const e of res.logs ?? []) {
      if (e.code === "fault") {
        out.push({ code: e.code, value: e.value, event_time: e.event_time });
      }
    }

    if (!res.has_next) break;
    if (!res.current_row_key || page === 19)
      throw new Error("Incomplete fault history");
    rowKey = res.current_row_key;
  }

  out.sort((a, b) => a.event_time - b.event_time);
  return out;
}

// Fault bit positions vary by firmware. Use the device's ordered DP labels.
export async function faultLabels(id: string): Promise<string[]> {
  const spec = await tuyaFetch<{ status: { code: string; values: string }[] }>(
    "GET",
    `/v1.0/devices/${id}/specifications`,
  );
  const values = spec.status.find((s) => s.code === "fault")?.values;
  const labels = values && JSON.parse(values).label;
  if (
    !Array.isArray(labels) ||
    !labels.length ||
    !labels.every((x) => typeof x === "string")
  )
    throw new Error("Missing fault bitmap");
  return labels;
}
