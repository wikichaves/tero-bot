import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { budget } from "./tuya-budget";
import { serverNow } from "./server-now";

export async function countRequest(
  category: string,
  outcome: "ok" | "quota" | "error",
) {
  try {
    const { error } = await createAdminClient()
      .rpc("count_tuya_request", { category_in: category, outcome_in: outcome })
      .abortSignal(AbortSignal.timeout(1500));
    if (error) throw error;
  } catch {
    console.warn("[tuya-meter] could not record request");
  }
}
export async function monthlyUsage() {
  const month = new Date(serverNow()).toISOString().slice(0, 7) + "-01";
  const { data, error } = await createAdminClient()
    .from("tuya_api_meter")
    .select("category,outcome,requests,first_seen")
    .eq("month_start", month);
  if (error) throw error;
  return { month, ...budget(data, process.env.TUYA_MONTHLY_API_LIMIT) };
}
