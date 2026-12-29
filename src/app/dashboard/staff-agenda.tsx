import "server-only";
import Link from "next/link";
import { parseISO } from "date-fns";
import { StickyNote, LogIn, LogOut } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import { formatDayShortDate } from "@/lib/i18n/date";
import { createAdminClient } from "@/lib/supabase/admin";
import { agendaEvents, agendaLimit, movementFilter, PAGE_SIZE, shiftDay } from "./agenda";
import { Highlight } from "./agenda-highlight";
import { AgendaControls } from "./agenda-controls";
import { agendaSearch } from "./agenda-search";
import { formatAgendaTime } from "./agenda-time-format";
import { agendaUrl } from "./agenda-url";
import { staffNotes } from "./staff-notes";

async function staffMovements(profileId: string, today: string) {
  const ids = await getAllowedPropertyIds({id: profileId, role: "mantenimiento"});
  if (!ids?.length) return [];
  const db = createAdminClient();
  const {data: houses} = await db.from("properties").select("id,name")
    .in("id", ids).eq("is_rental", true).throwOnError();
  if (!houses.length) return [];
  const rentals = houses.map(h => h.id);
  const [reservations, internal] = await Promise.all([
    db.from("reservations").select("property_id,check_in,check_out,check_in_time,check_out_time,notes")
      .in("property_id", rentals).in("status", ["confirmed", "altered"])
      .gte("check_out", today).order("check_in").throwOnError(),
    db.from("internal_stay_labels").select("property_id,first_night,last_night,check_in_time,check_out_time,notes")
      .in("property_id", rentals).gte("last_night", shiftDay(today, -1)).throwOnError(),
  ]);
  const stays = internal.data.map(s => ({
    property_id: s.property_id, check_in: s.first_night, check_out: shiftDay(s.last_night, 1),
    check_in_time: s.check_in_time, check_out_time: s.check_out_time, notes: s.notes,
  }));
  return agendaEvents(houses, [...reservations.data, ...stays], [], today).flatMap(event =>
    "reservation" in event ? [{
      house: event.property.name, date: event.date, time: event.time,
      kind: event.dateField, notes: staffNotes(event.reservation.notes),
    }] : []);
}

export async function StaffAgenda({profileId, today, params}: {
  profileId: string; today: string; params: Record<string, string | string[] | undefined>;
}) {
  const [t, locale, rows] = await Promise.all([
    getTranslations("dashboard"), getLocale(), staffMovements(profileId, today).catch(() => null),
  ]);
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const filter = movementFilter(params.kind);
  const limit = agendaLimit(params.movements);
  const matches = agendaSearch(query, today);
  const events = rows?.filter(row => (filter === "all" || row.kind === filter) &&
    (!query || matches(row.date, row.house, [t(row.kind === "check_in" ? "checkInLabel" : "checkOutLabel")], row.notes)));
  return <Card>
    <CardHeader>
      <CardTitle>{t("agendaHeading")}</CardTitle>
      <AgendaControls query={query} filter={filter} staff />
    </CardHeader>
    <CardContent>
      {!events ? <p role="alert">{t("staffLoadError")}</p> : !events.length ?
        <p className="text-sm text-muted-foreground">{t("agendaEmpty")}</p> :
        <ul className="divide-y">
          {events.slice(0, limit).map((row, index) => {
            const arrival = row.kind === "check_in";
            const Icon = arrival ? LogIn : LogOut;
            return <li key={index} className="grid grid-cols-2 items-center gap-2 py-4 text-sm sm:grid-cols-[8rem_8rem_1fr_2fr]">
              <div>{formatDayShortDate(parseISO(row.date), locale)}
                <strong className="block">{row.time ? formatAgendaTime(row.time) : arrival ? t("staffDefaultTime", {time: formatAgendaTime("16:00")}) : t("staffNoTime")}</strong>
              </div>
              <span className={`flex w-fit items-center gap-1 rounded-full px-2 py-1 font-medium ${arrival ? "bg-status-ok/10 text-status-ok" : "bg-status-warning/10 text-status-warning"}`}>
                <Icon className="size-4" aria-hidden />{t(arrival ? "checkInLabel" : "checkOutLabel")}
              </span>
              <strong className="col-span-full sm:col-span-1"><Highlight text={row.house} query={query} /></strong>
              <div className="col-span-full flex min-w-0 items-start gap-2 sm:col-span-1">
                <StickyNote className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {row.notes ? <Highlight text={row.notes} query={query} exact /> : t("staffNoNotes")}
                </span>
              </div>
            </li>;
          })}
        </ul>}
      {events && events.length > limit && <Link className="block border-t pt-4 text-center text-sm" scroll={false}
        href={agendaUrl(filter, query, limit + PAGE_SIZE)}>{t("showMoreMovements")}</Link>}
    </CardContent>
  </Card>;
}
