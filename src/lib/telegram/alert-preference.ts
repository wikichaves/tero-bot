export function canSelectTelegramAlerts(role: string, raw: string) {
  const id = raw.trim();
  return (role === "admin" || role === "gestor") &&
    /^-?\d+$/.test(id) && Number.isSafeInteger(Number(id)) && Number(id) !== 0;
}

type Destination = {
  telegram_chat_id: number | null;
  telegram_alerts: boolean;
  role: string;
  language?: string | null;
};

export function alertDestinations(rows: Destination[], adminChat: number | null) {
  const ops = new Map<number, string>();
  for (const row of rows) {
    const id = row.telegram_chat_id;
    if (row.telegram_alerts && id && canSelectTelegramAlerts(row.role, String(id))) {
      ops.set(id, row.language ?? "es");
    }
  }
  // Keep legacy standalone admin chats, but never override a linked opt-out.
  const linked = adminChat && rows.some(row => row.telegram_chat_id === adminChat);
  return { ops, admin: linked && !ops.has(adminChat) ? null : adminChat };
}
