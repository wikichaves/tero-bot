import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminChatId } from "@/lib/telegram";
import { alertDestinations } from "./alert-preference";

export async function loadAlertDestinations(db: SupabaseClient) {
  const { data, error } = await db.from("profiles")
    .select("telegram_chat_id,telegram_alerts,role,language")
    .not("telegram_chat_id", "is", null);
  // During a rolling upgrade, preserve legacy routing only if the column is absent.
  if (error?.code === "42703" && error.message.includes("telegram_alerts")) {
    const legacy = await db.from("profiles").select("telegram_chat_id,role,language")
      .not("telegram_chat_id", "is", null);
    if (legacy.error) throw legacy.error;
    return alertDestinations(legacy.data.map(row => ({ ...row, telegram_alerts: true })), getAdminChatId());
  }
  if (error) throw error;
  return alertDestinations(data ?? [], getAdminChatId());
}
