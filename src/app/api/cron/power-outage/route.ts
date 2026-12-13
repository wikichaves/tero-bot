import { monitorBreakers } from "@/lib/energy/breaker-monitor";
import { NextResponse } from "next/server";
import { evaluatePowerOutages } from "@/lib/sensors/power-outage";
import { withCronAlerts } from "@/lib/util/cron-alert";

export const maxDuration = 60;

/**
 * WIK-280 — cron de detección de corte de luz. Cada ~10 min revisa el estado
 * de los logs de falla de cada propiedad con una regla `power_outage`
 * habilitada y observa desconexión/relé/fallas sin inferir su causa. Configurado en
 * `vercel.json`. Vercel manda el `CRON_SECRET` como Bearer token.
 *
 * Emite un structured log filtrable por `event=cron.power_outage`
 * (logCronSnapshot no aplica — su shape es por-device para snapshots T/H).
 */
export const GET = withCronAlerts("power-outage", async (request: Request) => {
  const authHeader = request.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET ?? ""}`;
  if (!process.env.CRON_SECRET || authHeader !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const start = Date.now();
  try {
    const result = await evaluatePowerOutages();
    const breakers = await monitorBreakers();
    console.log(
      JSON.stringify({
        event: "cron.power_outage",
        ranAt: new Date().toISOString(),
        totalMs: Date.now() - start,
        ...result,
        breakers,
      }),
    );
    return NextResponse.json({...result,breakers});
  } catch (e) {
    const msg = (e as Error).message;
    console.log(
      JSON.stringify({
        event: "cron.power_outage.failed",
        ranAt: new Date().toISOString(),
        totalMs: Date.now() - start,
        error: msg.slice(0, 500),
      }),
    );
    return NextResponse.json({ error: msg }, { status: 500 });
  }
});
