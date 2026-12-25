import { monthlyUsage } from "@/lib/util/tuya-meter";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getAdminChatId,
  getOpsBotToken,
  sendTelegramMessage,
} from "@/lib/telegram";

export async function checkBudget() {
  try {
    const chatId = getAdminChatId();
    if (!chatId) return;
    const { month, used, max, level } = await monthlyUsage();
    if (!level) return;
    const db = createAdminClient();
    const incident = "tuya-budget-" + month + "-" + level;
    const claimed_at = new Date().toISOString();
    const { error } = await db
      .from("cron_alert_cooldowns")
      .insert({ incident, claimed_at });
    if (error?.code === "23505") return;
    if (error) throw error;
    const sent = await sendTelegramMessage({
      chatId,
      token: getOpsBotToken(),
      text: `Tuya · Umbral del ${level}% alcanzado. Tero registró ${used} consultas de un presupuesto mensual de ${max} (UTC). Verificá el consumo oficial en Tuya.`,
    });
    if (!sent) {
      await db
        .from("cron_alert_cooldowns")
        .delete()
        .eq("incident", incident)
        .eq("claimed_at", claimed_at);
      throw Error();
    }
  } catch {
    console.warn("[tuya-meter] budget check failed");
  }
}
