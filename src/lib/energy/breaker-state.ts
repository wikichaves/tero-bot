export function breakerState(online: boolean, status: {code:string;value:unknown}[]): string | null {
  if (!online) return "offline";
  const fault = status.find(s=>s.code==="fault")?.value;
  if (fault !== undefined && fault !== null && ![0,"0","normal","none","",false].includes(fault as string | number | boolean)) return "fault";
  const relay = status.find(s=>["switch","switch_1"].includes(s.code))?.value;
  if (relay === false || relay === "false" || relay === 0) return "open";
  if (relay === true || relay === "true" || relay === 1) return "closed";
  return null; // Missing telemetry is not a healthy circuit or a confirmed outage.
}
