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
export async function AvailabilityComparison({ calendars, properties, month, arrival, departure }: {
  calendars: Calendar[]; properties: Calendar["properties"]; month: string; arrival: string; departure: string;
}) {
  const [t, locale] = await Promise.all([getTranslations("availability"), getLocale()]);
  const days = calendars.flatMap(c => c.days).filter(day => !arrival || !departure || (day >= arrival && day < departure));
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
  const photos = new Map<string, string>();
  let labels: StayLabel[] = [];
  if (calendars[0].viewer.canSeeNames && days.length && visibleProperties.length) {
    const db = createAdminClient();
    const ids = visibleProperties.map(p => p.id);
    const [guests, groups] = await Promise.all([
      db.from("reservations").select("id,guest_name,guest_photo_url").in("property_id", ids)
        .neq("status","cancelled").lte("check_in", days.at(-1)!).gt("check_out", days[0]),
      db.from("internal_stay_labels").select("property_id,first_night,last_night,label")
        .in("property_id", ids).lte("first_night", days.at(-1)!).gte("last_night", days[0]),
    ]);
    for (const guest of guests.data ?? []) {
      if (guest.guest_name) names.set(guest.id, guest.guest_name);
      if (guest.guest_name?.trim() && guest.guest_photo_url) photos.set(guest.id, guest.guest_photo_url);
    }
    labels = await Promise.all((groups.data ?? []).map(async group => {
      const { data } = await db.storage.from("internal-stay-photos")
        .createSignedUrl(`${group.property_id}/${group.first_night}_${group.last_night}`, 3600);
      return { ...group, photo: data?.signedUrl };
    }));
  }
  return <section className="min-w-0 space-y-3">
    {visibleProperties.length > 0 && <div className="max-w-full overflow-x-auto overscroll-x-contain rounded-xl border focus-visible:outline-ring" tabIndex={0} role="region" aria-label={t("compare")}>
      <table className="w-max border-separate border-spacing-0 text-xs tabular-nums">
        <caption className="sr-only">{t("compare")}</caption>
        <thead><tr><th scope="col" className="sticky left-0 z-20 w-32 min-w-32 border-r border-b bg-card px-2 py-1 text-left sm:w-44 sm:min-w-44">{t("property")}</th>{days.map(day => <th scope="col" key={day} className={`min-w-10 border-b px-1 py-1 text-center sm:min-w-14 ${monthBoundary(day) ? "border-l-2 border-l-foreground/40" : ""} ${arrival && day >= arrival && day < departure ? "bg-accent" : "bg-card"}`}><span className="block font-normal text-muted-foreground">{new Intl.DateTimeFormat(locale, {weekday:"short", timeZone:"UTC"}).format(new Date(`${day}T00:00:00Z`))}</span><span className="block">{Number(day.slice(-2))}</span><span className="block font-normal">{monthLabel.format(new Date(`${day}T00:00:00Z`)).replace(/\.$/, "")}</span></th>)}</tr></thead>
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
            const status = cell?.event.kind ?? (p.known ? "available" : "unknown");
            const occupied = !!cell;
            const photo = cell?.groupPhoto ?? (cell?.event.kind === "reservation" ? photos.get(cell.event.id) : undefined);
            const previous = cell?.span === 0;
            const next = cells[i+1]?.span === 0;
            const rate = rates.find(r => r.property_id === p.id && overlaps(r.start_date, r.end_date, day));
            const label = `${p.name} · ${day}: ${t(status)}${cell?.label ? " · " + cell.label : ""}${rate ? ` · ${money(Number(rate.amount),rate.currency)}` : ""}`;
            return <td key={day} aria-label={label} title={label} className={`border-b py-1 text-center ${arrival && day >= arrival && day < departure ? "bg-accent/40" : ""}`}><div className={`relative flex h-8 items-center justify-center px-0.5 ${occupied ? `bg-foreground text-background ${!previous ? "ml-0.5 rounded-l-md border-l" : ""} ${!next ? "mr-0.5 rounded-r-md border-r" : ""}` : status === "available" ? "mx-0.5 rounded-md bg-status-ok/15 text-foreground" : "mx-0.5 rounded-md border border-dashed border-status-warning/50 text-status-warning"}`}><span aria-hidden="true">{occupied ? (cell && cell.span > 0 && <span
              className="pointer-events-none absolute inset-y-0 left-0 z-[1] flex items-center gap-1.5 overflow-hidden px-1.5 text-left font-medium"
              style={{width: `calc(${cell.span * 100}% - 3px)`}}>
              {photo && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={photo} alt="" loading="lazy" referrerPolicy="no-referrer"
                  className={`size-6 shrink-0 rounded-full object-cover ${cell.span === 1 ? "hidden" : ""}`} />
              )}
              <span className="truncate">{cell.label || t(status)}</span>
            </span>) : rate ? <span>${Number(rate.amount).toLocaleString(locale)}{multipleCurrencies && <span className="block text-[9px]">{rate.currency}</span>}</span> : status === "unknown" ? "?" : "·"}</span></div></td>;
          })}
        </tr>})}</tbody>
      </table>
    </div>}
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted-foreground">
      <div className="flex flex-wrap gap-x-4 gap-y-2">{(["available", "reservation", "unknown"] as const).map(status => <span key={status} className="flex items-center gap-1.5"><span className={`size-3 rounded-sm ${status === "available" ? "bg-status-ok/30" : status === "reservation" ? "bg-foreground" : "border border-dashed border-status-warning"}`} />{status === "reservation" ? `${t("reservation")} / ${t("block")}` : t(status)}</span>)}</div>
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
