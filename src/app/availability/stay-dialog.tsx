import { CancelStay } from "./cancel-stay";
import { StayEditor } from "./stay-editor";
import { getLocale, getTranslations } from "next-intl/server";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatGuestGroup, shiftDay } from "../dashboard/agenda";
import { formatAgendaTime } from "../dashboard/agenda-time-format";
import type { occupancyRuns } from "./occupancy";

import { guestTotal, type GuestDetails } from "./comparison-data";

export async function StayDialog({ admin, cell, property, guest, photo, children }: {
  admin: boolean;
  cell: NonNullable<ReturnType<typeof occupancyRuns>[number]>;
  property: string;
  guest?: GuestDetails;
  photo?: string;
  children: React.ReactNode;
}) {
  const [t, locale] = await Promise.all([getTranslations("availability"), getLocale()]);
  const { group, event } = cell;
  const details = group ?? guest;
  const start = group?.first_night ?? event.start_date;
  const end = group ? shiftDay(group.last_night, 1) : event.end_date;
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const date = (day: string, time?: string | null) =>
    formatter.format(new Date(day + "T00:00:00Z")) + (time ? " · " + formatAgendaTime(time) : "");
  const kind = group ? t(group.stay_type==="direct"?"stayInfo.direct":"stayInfo.internal") : t(event.kind);
  const title = cell.label || kind;
  const notes = details?.notes?.trim().replace(/^Airbnb reservation: H[A-Z0-9]{6,12}$/, "");
  const breakdown = guest && await formatGuestGroup(guest);
  const total = guestTotal(guest);
  return <Dialog>
    <DialogTrigger aria-label={`${property} · ${title} · ${date(start)} – ${date(end)}`}
      className="absolute inset-0 cursor-pointer rounded-md text-left hover:bg-background/10 focus-visible:ring-2 focus-visible:ring-ring">
      {children}
    </DialogTrigger>
    <DialogContent mobileSheet>
      <DialogHeader className="pr-8">
        <DialogTitle className="flex items-center gap-3">
          {photo && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={photo} alt="" referrerPolicy="no-referrer" className="size-12 rounded-full object-cover" />
          )}
          <span className="min-w-0 break-words">{title}</span>
        </DialogTitle>
        <DialogDescription>{property}{cell.label && ` · ${kind}`}</DialogDescription>
      </DialogHeader>
      <dl className="grid grid-cols-2 gap-4 text-sm">
        <div><dt className="text-muted-foreground">{t("checkIn")}</dt><dd>{date(start, details?.check_in_time)}</dd></div>
        <div><dt className="text-muted-foreground">{t("checkOut")}</dt><dd>{date(end, details?.check_out_time)}</dd></div>
        {cell.displayKind === "reservation" && <>
          <div className="col-span-2 border-t pt-3">
            <dt className="text-muted-foreground">{t("stayInfo.people")}</dt>
            <dd className="text-lg font-semibold">{total || t("stayInfo.unknown")}</dd>
            {breakdown && (guest?.guest_adults || guest?.guest_children || guest?.guest_infants) ? <dd>{breakdown}</dd> : null}
          </div>
          <div className="col-span-2 rounded-lg bg-muted p-3">
            <dt className="mb-1 font-semibold">{t("stayInfo.notes")}</dt>
            <dd className="whitespace-pre-wrap break-words">{notes || t("stayInfo.empty")}</dd>
          </div>
        </>}
      </dl>
      {group?.missing_block && <p className="text-status-warning">{t("stayInfo.warning")}</p>}
      {admin && (group || event.kind==="block") && <StayEditor property={event.property_id} start={start} end={end} stay={group}/>}
      {admin && (group?.agenda_id || (!group && event.kind === "reservation" && guest?.source === "manual")) &&
        <CancelStay target={{property: event.property_id, id: group?.agenda_id ?? event.id,
          kind: group ? "stay" : "manual", start, end}}
          summary={`${title} · ${property} · ${date(start)} – ${date(end)}`} />}
    </DialogContent>
  </Dialog>;
}
