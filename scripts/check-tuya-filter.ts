// Read-only comparison on one closed 20 minute window. Never print raw device data.
import { setTimeout as wait } from "node:timers/promises";
import { createAdminClient } from "../src/lib/supabase/admin";
import { tuyaFetch } from "../src/lib/tuya/client";
import { compareArchive, type LogPage } from "../src/lib/energy/filter-check";
async function main() {
  const id = process.env.CHECK_BREAKER_ID;
  if (!id) throw Error();
  const { data, error } = await createAdminClient()
    .from("property_devices")
    .select("tuya_device_id")
    .eq("id", id)
    .eq("device_kind", "breaker")
    .single();
  if (error || !data) throw Error();
  const result = await compareArchive(Date.now(), async (query) => {
    await wait(1600);
    return tuyaFetch<LogPage>(
      "GET",
      "/v1.0/devices/" + encodeURIComponent(data.tuya_device_id) + "/logs",
      { query },
    );
  });
  console.log(result);
  if (result.verdict !== "verified") process.exitCode = 1;
}
main().catch(() => {
  console.error("Comparison incomplete. Keep full archive.");
  process.exitCode = 1;
});
