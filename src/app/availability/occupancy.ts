import { overlaps, type Busy } from "../../lib/availability/core";

export type StayLabel = {
  agenda_id?: string; block_origin?: string | null; missing_block?: boolean;
  stay_type?: string; amount?: number | null; currency?: string | null;
  guest_adults?: number | null; guest_children?: number | null; guest_infants?: number | null;
  property_id: string; first_night: string; last_night: string; label: string; photo?: string; notes?: string | null; check_in_time?: string | null; check_out_time?: string | null };

export function occupancyRuns(days: string[], events: Busy[], names: Map<string,string>, groups: StayLabel[]) {
  const cells = days.map(day => {
    let event = events.find(e => overlaps(e.start_date, e.end_date, day));
    if (!event) return null;
    const name = event.kind === "reservation" ? names.get(event.id)?.trim() : undefined;
    const group = name ? undefined : groups.find(g => g.first_night <= day && day <= g.last_night);
    // Editing the remaining gray segment must not include an adjacent conversion.
    if (event.kind === "block" && !group && groups.length) {
      event = { ...event };
      for (const stay of groups) {
        if (stay.last_night < day && stay.last_night >= event.start_date) {
          const next = new Date(stay.last_night + "T00:00:00Z");
          next.setUTCDate(next.getUTCDate() + 1);
          event.start_date = next.toISOString().slice(0,10);
        }
        if (stay.first_night > day && stay.first_night < event.end_date) event.end_date = stay.first_night;
      }
    }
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
