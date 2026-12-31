import type { GuestDetails } from "./comparison-data";
import { StayDialog } from "./stay-dialog";
import { ComparisonScroll } from "./comparison-scroll";
import { AvailabilityLegend, occupiedColors } from "./legend";
import { createAdminClient } from "@/lib/supabase/admin";
import { occupancyRuns, type StayLabel } from "./occupancy";
import Link from "next/link";
import { PawPrint } from "lucide-react";
import { PropertyThumb } from "@/components/property-thumb";
import { getLocale, getTranslations } from "next-intl/server";
import type { loadAvailability } from "@/lib/availability/data";
import { overlaps } from "@/lib/availability/core";
import { staySummary } from "./stay";

type Calendar = Awaited<ReturnType<typeof loadAvailability>>;
export async function AvailabilityComparison({ today, focusToday, calendars, properties, month, arrival, departure }: {
  today: string; focusToday: boolean;
  calendars: Calendar[]; properties: Calendar["properties"]; month: string; arrival: string; departure: string;
}) {
  const [t, locale] = await Promise.all([getTranslations("availability"), getLocale()]);
  const days = calendars.flatMap(c => c.days).filter(day => !arrival || !departure || (day >= arrival && day < departure));
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  const monthBoundary = (day: string) => day !== days[0] && day.endsWith("-01");
  const busy = calendars.flatMap(c => c.busy);
  const rates = [...new Map(calendars.flatMap(c => c.rates).map(r => [r.id, r])).values()];
  const multipleCurrencies = new Set(rates.map(r => r.currency)).size > 1;
  const money = (amount: number, currency: string) => new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 2 }).format(amount);
  const summaries = properties.map(p => ({ p, summary: arrival && departure ? staySummary(p, days, busy, rates, arrival, departure) : null }));
  const availableSummaries = summaries.filter(({ summary }) => !summary || summary.status === "available");
  const visibleProperties = availableSummaries.map(({ p }) => p);
  const names = new Map<string, string>();
  const details = new Map<string, GuestDetails>();
  const photos = new Map<string, string>();
  let labels: StayLabel[] = [];
  if (calendars[0].viewer.canSeeNames && days.length && visibleProperties.length) {
    const db = createAdminClient();
    const ids = visibleProperties.map(p => p.id);
    const [guests, groups] = await Promise.all([
      db.from("reservations").select("id,source,guest_name,guest_photo_url,guest_count,guest_adults,guest_children,guest_infants,notes,check_in_time,check_out_time").in("property_id", ids)
        .neq("status","cancelled").lte("check_in", days.at(-1)!).gt("check_out", days[0]),
      db.from("converted_stays").select([
        "property_id,first_night,last_night,label,notes,check_in_time,check_out_time,block_origin,missing_block",
        "guest_adults,guest_children,guest_infants,photo_path,stay_type",
        ...(calendars[0].viewer.admin ? ["agenda_id,amount,currency"] : []),
      ].join(","))
        .in("property_id", ids).lte("first_night", days.at(-1)!).gte("last_night", days[0]),
    ]);
    for (const guest of guests.data ?? []) {
      details.set(guest.id, guest);
      if (guest.guest_name) names.set(guest.id, guest.guest_name);
      if (guest.guest_name?.trim() && guest.guest_photo_url) photos.set(guest.id, guest.guest_photo_url);
    }
    if (groups.error) throw groups.error;
    const rows = (groups.data ?? []) as unknown as (StayLabel & {photo_path:string|null})[];
    labels = await Promise.all(rows.map(async group => {
      if (group.block_origin && !group.photo_path) return group;
      const { data } = await db.storage.from("internal-stay-photos")
        .createSignedUrl(group.photo_path ?? `${group.property_id}/${group.first_night}_${group.last_night}`, 3600);
      return { ...group, photo: data?.signedUrl };
    }));
  }
  return <section className="min-w-0 space-y-3">
    {labels.filter(g=>g.missing_block).map(g=><p key={g.property_id+g.first_night} className="text-sm text-status-warning">{g.label} · {t("stayInfo.warning")}</p>)}
    {visibleProperties.length > 0 && <ComparisonScroll key={month} label={t("compare")} focusToday={focusToday}>
      <table className="w-max border-separate border-spacing-0 text-xs tabular-nums">
        <caption className="sr-only">{t("compare")}</caption>
        <thead><tr><th scope="col" className="sticky left-0 z-20 w-32 min-w-32 border-r border-b bg-card px-2 py-1 text-left sm:w-44 sm:min-w-44">{t("property")}</th>{days.map(day => {
          const date = new Date(`${day}T00:00:00Z`);
          const current = day === today;
          return (
            <th scope="col" key={day} aria-current={current ? "date" : undefined}
              className={`min-w-10 border-b px-1 py-1 text-center sm:min-w-14 ${monthBoundary(day) ? "border-l-2 border-l-foreground/40" : ""} ${arrival && day >= arrival && day < departure ? "bg-accent" : "bg-card"}`}>
              <span className="block font-normal text-muted-foreground">{weekday.format(date)}</span>
              <span className={`mx-auto block size-5 rounded-full leading-5 ${current ? "bg-status-info text-status-info-foreground" : ""}`}>
                {Number(day.slice(-2))}
              </span>
              <span className="block font-normal">{monthLabel.format(date).replace(/\.$/, "")}</span>
            </th>
          );
        })}</tr></thead>
        <tbody>{visibleProperties.map(p => {
          const cells = occupancyRuns(days, busy.filter(e => e.property_id === p.id), names,
            labels.filter(g => g.property_id === p.id));
          return <tr key={p.id}>
          <th scope="row" className="sticky left-0 z-10 border-r border-b bg-card px-2 py-1 text-left"><Link href={`/availability?month=${month}&property=${p.id}&view=calendar&months=${calendars.length}`} className="block w-28 space-y-1 break-words focus-visible:outline-ring sm:w-40"><span className="flex items-center gap-2"><PropertyThumb propertyId={p.id} size="xs" /><span className="min-w-0">{p.name}</span></span><span className="block text-[10px] font-normal leading-[14px] text-muted-foreground sm:text-[12px]">
            {(p.bedrooms != null || p.max_guests != null) && <span className="block">
              {[p.bedrooms != null ? t("propertyDetails.bedrooms", {count: p.bedrooms}) : null, p.max_guests != null ? t("propertyDetails.guestsCompact", {count: p.max_guests}) : null].filter(Boolean).join(" · ")}
            </span>}
            {p.floors != null && <span className="block">{t(p.floors === 1 ? "propertyDetails.oneFloor" : "propertyDetails.twoFloors")}</span>}
          </span>{!p.known && <span className="block text-[10px] font-normal text-status-warning">{t("unknown")}</span>}</Link></th>
          {days.map((day, i) => {
            const cell = cells[i];
            const status = cell?.displayKind ?? (p.known ? "available" : "unknown");
            if (cell) {
              if (!cell.span) return null;
              const guest = cell.group ? {
                guest_count:null, guest_adults:cell.group.guest_adults ?? null,
                guest_children:cell.group.guest_children ?? null, guest_infants:cell.group.guest_infants ?? null,
                notes:cell.group.notes ?? null, check_in_time:cell.group.check_in_time ?? null, check_out_time:cell.group.check_out_time ?? null,
              } : cell.event.kind === "reservation" ? details.get(cell.event.id) : undefined;
              const photo = cell.group?.photo ?? (guest && photos.get(cell.event.id));
              const content = (
                <span className="sticky left-32 flex w-fit max-w-full items-center gap-1.5 px-1.5 font-medium sm:left-44">
                  {photo && cell.span > 1 && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={photo} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-6 shrink-0 rounded-full object-cover" />
                  )}
                  <span className="truncate">{cell.label || t(status)}</span>
                </span>
              );
              return <td key={day} colSpan={cell.span} className="border-b px-0.5 py-1">
                <div className={`relative h-8 rounded-md ${occupiedColors[cell.displayKind]}`}>
                  {calendars[0].viewer.canSeeNames
                    ? <StayDialog admin={calendars[0].viewer.admin} property={p.name} cell={cell} guest={guest} photo={photo}>{content}</StayDialog>
                    : <span className="absolute inset-0 flex items-center">{content}</span>}
                </div>
              </td>;
            }
            const rate = rates.find(r => r.property_id === p.id && overlaps(r.start_date, r.end_date, day));
            const label = `${p.name} · ${day}: ${t(status)}${rate ? ` · ${money(Number(rate.amount),rate.currency)}` : ""}`;
            return <td key={day} aria-label={label} title={label} className={`border-b py-1 text-center ${arrival && day >= arrival && day < departure ? "bg-accent/40" : ""}`}><div className={`flex h-8 items-center justify-center px-0.5 ${status === "available" ? "mx-0.5 rounded-md bg-status-ok/15 text-foreground" : "mx-0.5 rounded-md border border-dashed border-status-warning/50 text-status-warning"}`}><span aria-hidden="true">{rate ? <span>${Number(rate.amount).toLocaleString(locale)}{multipleCurrencies && <span className="block text-[9px]">{rate.currency}</span>}</span> : status === "unknown" ? "?" : "·"}</span></div></td>;
          })}
        </tr>})}</tbody>
      </table>
    </ComparisonScroll>}
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted-foreground">
      <AvailabilityLegend />
      <p>{t("gridRates", {currencies: [...new Set(rates.map(r => r.currency))].join(" / ") || "—"})}</p>
      <p className="flex basis-full items-start gap-2 border-t pt-2"><PawPrint className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span>{t("petPolicy")}</span></p>
    </div>
    {arrival && departure && <div className="space-y-3 pt-3"><h2 className="text-xl">{t("stayResults")}</h2><p className="text-sm text-muted-foreground">{arrival} → {departure} · {t("nights", {count: Math.round((Date.parse(departure)-Date.parse(arrival))/86400000)})}</p>
      {!summaries.some(s => s.summary?.status === "available") && <p className="text-sm">{t("noStay")}</p>}
      {availableSummaries.map(({p,summary}) => <div key={p.id} className="flex flex-wrap justify-between gap-2 rounded-lg border p-3 text-sm"><span className="font-medium">{p.name}</span><span>{t(summary!.status)}{summary!.status === "available" && <> · {summary!.total !== null ? `${money(summary!.total, summary!.currency!)} ${t("stayTotal")}` : t("incompleteRates")}</>}</span></div>)}
      <p className="text-xs text-muted-foreground">{t("totalNote")}</p>
    </div>}
  </section>;
                    }
