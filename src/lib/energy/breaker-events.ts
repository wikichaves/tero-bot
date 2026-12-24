export type Notice = {
  key: string;
  at: number;
  state: string;
  reminder?: boolean;
  comparison?: import("./breaker-validation").Comparison;
  durationMs?: number;
};
export type Journal = {
  cursor?: number;
  faultSince?: number;
  current?: string;
  last?: number;
  pending: Notice[];
};
export function planEvents(
  j: Journal,
  logs: { event_time: number; value: string }[] | null,
  live: string | null,
  now: number,
) {
  const next = { ...j, pending: [...j.pending] };
  function transition(state: string, at: number) {
    if (state.startsWith("fault:") && next.faultSince === undefined)
      next.faultSince = at;
    if (next.current === state) return;
    const durationMs =
      state === "clear" &&
      next.faultSince !== undefined &&
      at >= next.faultSince
        ? at - next.faultSince
        : undefined;
    if (!state.startsWith("fault")) delete next.faultSince;
    if (next.current || state !== "closed")
      next.pending.push({
        key: at + "-" + state,
        at,
        state,
        ...(durationMs === undefined ? {} : { durationMs }),
      });
    next.current = state;
    next.last = at;
  }
  if (logs) {
    for (const row of logs) {
      if (row.event_time <= (j.cursor ?? 0) || row.event_time > now) continue;
      if (!/^\d+$/.test(String(row.value)))
        throw new Error("Invalid fault log");
      if (Number(row.value))
        transition("fault:" + Number(row.value), row.event_time);
      else if (next.current?.startsWith("fault"))
        transition("clear", row.event_time);
    }
    next.cursor = now;
  }
  if (live === "closed" && next.current === "clear") next.current = "closed";
  if (live) {
    const since = next.faultSince;
    transition(live, now);
    // A current status snapshot cannot establish the original alarm timestamp.
    if (live.startsWith("fault") && since === undefined) delete next.faultSince;
  }
  if (
    live &&
    live !== "closed" &&
    now - (next.last ?? 0) >= 3600000 &&
    !next.pending.length
  ) {
    next.pending.push({
      key: now + "-reminder",
      at: now,
      state: live,
      reminder: true,
    });
    next.last = now;
  }
  return next;
}
