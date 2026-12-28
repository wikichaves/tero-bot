import { overlaps, type Busy } from "../../lib/availability/core";

export type StayLabel = { property_id: string; first_night: string; last_night: string; label: string; photo?: string; notes?: string | null; check_in_time?: string | null; check_out_time?: string | null };

export function occupancyRuns(days: string[], events: Busy[], names: Map<string,string>, groups: StayLabel[]) {
  const cells = days.map(day => {
    const event = events.find(e => overlaps(e.start_date, e.end_date, day));
    if (!event) return null;
    const name = event.kind === "reservation" ? names.get(event.id)?.trim() : undefined;
    const group = name ? undefined : groups.find(g => g.first_night <= day && day <= g.last_night);
    return {
      displayKind: group ? "reservation" as const : event.kind,
      event, group, label: name || (group ? group.label.trim() : ""),
      key: group ? "group:" + group.first_night : event.kind + ":" + event.id,
      span: 1,
    };
  });
  for (let i = cells.length - 2; i >= 0; i--) {
    const cell = cells[i], next = cells[i + 1];
    if (cell && next && cell.key === next.key) {
      cell.span += next.span;
      next.span = 0;
    }
  }
  return cells;
}
