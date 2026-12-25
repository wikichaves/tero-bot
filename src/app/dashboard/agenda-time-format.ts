// Format a local wall-clock time without converting it to another time zone.
export function formatAgendaTime(value: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::\d{2})?$/.exec(value);
  if (!match) return value;
  const hour = Number(match[1]);
  const minutes = match[2] === "00" ? "" : `:${match[2]}`;
  return `${hour % 12 || 12}${minutes}${hour < 12 ? "am" : "pm"}`;
}
