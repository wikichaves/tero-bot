export type Notice = {
  key: string;
  at: number;
  state: string;
  reminder?: boolean;
};
export type Journal = {
  cursor?: number;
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
    if (next.current === state) return;
    if (next.current || state !== "closed")
      next.pending.push({ key: at + "-" + state, at, state });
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
  if (live) transition(live, now);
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
