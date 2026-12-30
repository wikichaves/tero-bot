import "server-only";
import Link from "next/link";
import { parseISO } from "date-fns";
import { Download, Users, StickyNote, LogIn, LogOut } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDayShortDate } from "@/lib/i18n/date";
import { agendaLimit, movementFilter, PAGE_SIZE } from "./agenda";
import { Highlight } from "./agenda-highlight";
import { AgendaControls } from "./agenda-controls";
import { buttonVariants } from "@/components/ui/button";
import { formatAgendaTime } from "./agenda-time-format";
import { agendaUrl } from "./agenda-url";
import { staffMovements, visibleStaffAgenda } from "./staff-movements";

export async function StaffAgenda({profileId, today, params}: {
  profileId: string; today: string; params: Record<string, string | string[] | undefined>;
}) {
  const [t, locale, rows] = await Promise.all([
    getTranslations("dashboard"), getLocale(), staffMovements(profileId, today).catch(() => null),
  ]);
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const filter = movementFilter(params.kind);
  const limit = agendaLimit(params.movements);
  const events = rows && visibleStaffAgenda(rows, query, today, filter, locale);
  return <Card>
    <CardHeader>
      <CardTitle>{t("agendaHeading")}</CardTitle>
      <AgendaControls query={query} filter={filter} staff>
        {events && <a href={agendaUrl(filter, query, limit, "/dashboard/agenda.pdf")} download
          className={buttonVariants({variant: "outline", size: "lg"})}>
          <Download className="size-4" aria-hidden />{t("agendaDownload")}
        </a>}
      </AgendaControls>
    </CardHeader>
    <CardContent>
      {!events ? <p role="alert">{t("staffLoadError")}</p> : !events.length ?
        <p className="text-sm text-muted-foreground">{t("agendaEmpty")}</p> :
        <ul className="divide-y">
          {events.slice(0, limit).map((row, index) => {
            const arrival = row.kind === "check_in";
            const Icon = arrival ? LogIn : LogOut;
            return <li key={index} className="grid grid-cols-2 items-center gap-2 py-4 text-sm lg:grid-cols-[6.5rem_6.5rem_1fr_1.4fr_1.4fr]">
              <div>{formatDayShortDate(parseISO(row.date), locale)}
                <strong className="block">{row.time ? formatAgendaTime(row.time) : arrival ? t("staffDefaultTime", {time: formatAgendaTime("16:00")}) : t("staffNoTime")}</strong>
              </div>
              <span className={`flex w-fit items-center gap-1 rounded-full px-2 py-1 font-medium ${arrival ? "bg-status-ok/10 text-status-ok" : "bg-status-warning/10 text-status-warning"}`}>
                <Icon className="size-4" aria-hidden />{t(arrival ? "checkInLabel" : "checkOutLabel")}
              </span>
              <strong className="col-span-full lg:col-span-1"><Highlight text={row.house} query={query} /></strong>
              <div className="col-span-full flex min-w-0 items-center gap-3 lg:col-span-1">
                {row.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={row.photo} alt="" className="size-10 shrink-0 rounded-full border object-cover" loading="lazy" />
                ) : <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted" aria-hidden>{row.guest?.[0] || <Users className="size-4" />}</span>}
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="font-medium"><Highlight text={row.guest || t("guest")} query={query} /></span>
                  <div className="text-xs text-muted-foreground"><Highlight text={row.detail} query={query} /></div>
                </div>
              </div>
              <div className="col-span-full flex min-w-0 items-start gap-2 lg:col-span-1">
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
