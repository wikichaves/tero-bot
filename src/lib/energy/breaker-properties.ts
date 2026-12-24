export type BreakerProperty = {
  code: string;
  value: string | number | boolean;
  time: number;
  dp_id: number;
};

// Only recognize the two exact DP17 layouts observed on the same four devices.
// Never infer a trip setting from leakage_current or a closed relay.
export function wifiTrip(raw: unknown) {
  if (raw === "AwEADQQBAB4=") return "ON";
  if (raw === "AwEADQQAAAA=") return "OFF";
  return null;
}

export function leakageSummary(
  properties: BreakerProperty[],
  now: number,
  offline: boolean,
) {
  const config = properties.find(
    (p) => p.code === "alarm_set_1" && p.dp_id === 17,
  );
  const current = properties.find(
    (p) => p.code === "leakage_current" && p.dp_id === 15,
  );
  const fresh = (time: number) =>
    !offline && time <= now + 30000 && time > now - 20 * 60000;
  return {
    setting: config && fresh(config.time) ? wifiTrip(config.value) : null,
    configAt: config?.time,
    ma:
      current &&
      fresh(current.time) &&
      typeof current.value === "number" &&
      Number.isFinite(current.value) &&
      current.value >= 0
        ? current.value
        : null,
    measuredAt: current?.time,
  };
}

export function tripChanges(
  events: { t: number; code: string; raw: string }[],
) {
  const settings = events
    .filter((e) => e.code === "alarm_set_1")
    .map((e) => ({ t: e.t, setting: wifiTrip(e.raw) }));
  return settings.filter(
    (s, i) =>
      i > 0 &&
      s.setting &&
      settings[i - 1].setting &&
      s.setting !== settings[i - 1].setting,
  );
}
