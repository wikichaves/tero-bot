export const quotaMessage = "IoT Core trial quota is exhausted";
export const reminderMs = 6 * 60 * 60 * 1000;
export function isTuyaQuota(error: unknown) {
  return String(error).includes(quotaMessage);
}
export function quotaAlert(cron: string, error: string) {
  return (
    (cron === "breaker-archive" || cron === "power-outage") &&
    isTuyaQuota(error)
  );
}
