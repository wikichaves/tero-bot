"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { canSelectTelegramAlerts } from "@/lib/telegram/alert-preference";

export function TelegramFields({ role, initialId, enabled }: {
  role: string;
  initialId?: number | null;
  enabled?: boolean;
}) {
  const t = useTranslations("usersPage");
  const [id, setId] = useState(initialId?.toString() ?? "");
  const [checked, setChecked] = useState(Boolean(initialId) && enabled !== false);
  const available = canSelectTelegramAlerts(role, id);
  return (
    <div className="grid gap-2">
      <Label htmlFor="telegram_chat_id">{t("fields.telegramChatId")}</Label>
      <Input id="telegram_chat_id" disabled={role === "proveedor"}
        name="telegram_chat_id" inputMode="numeric" value={id}
        onChange={event => setId(event.target.value)} placeholder="123456789" />
      <p className="text-xs text-muted-foreground">{t("fields.telegramChatIdHint")}</p>
      <label className="flex items-start gap-2 has-[:disabled]:opacity-50">
        <input type="checkbox" name="telegram_alerts" disabled={!available}
          checked={available && checked} onChange={event => setChecked(event.target.checked)}
          className="mt-0.5 h-4 w-4 accent-primary" />
        <span className="font-medium">{t("fields.telegramAlerts")}</span>
      </label>
      <p className="text-xs text-muted-foreground">{t("fields.telegramAlertsHint")}</p>
    </div>
  );
}
