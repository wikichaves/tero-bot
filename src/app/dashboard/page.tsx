import Form from "next/form";
import { Input } from "@/components/ui/input";
import { agendaSearch } from "./agenda-search";
import { createAdminClient } from "@/lib/supabase/admin";
import { getThumbnailVersions } from "@/lib/properties/thumbnail-versions";
import Link from "next/link";
import { movementFilter, matchesMovement, agendaEvents, shiftDay, formatGuestGroup, type InternalStay } from "./agenda";
import { parseISO } from "date-fns";
import { getLocale, getTranslations } from "next-intl/server";
import {
  Download,
  LogIn,
  CheckCircle2,
  LogOut,
  MapPin,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requireProfile } from "@/lib/auth";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import { getActiveCountry, getCountryPropertyIds } from "@/lib/country";
import { maybeSnapshotIfStale } from "@/lib/tuya/snapshots";
import { maybeSnapshotSensorsIfStale } from "@/lib/sensors/snapshots";
import {
  formatDayShortDate,
  formatLongDate,
  formatShortDate,
} from "@/lib/i18n/date";
import { PropertyThumb } from "@/components/property-thumb";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import type { Reservation, Task } from "@/lib/types";
import { AgendaTime } from "./agenda-time";
import { AgendaNote } from "./agenda-note";
import { ReservationRowActions } from "./reservation-row-actions";
import { SensorAlarmsCard } from "./sensor-alarms-card";
import { EnergySummaryCard } from "./energy-summary-card";
import { PreCheckinCard } from "./pre-checkin-card";

type ReservationWithProperty = Reservation & {
  property: { id: string; name: string } | null;
};

type DashboardProperty = { id: string; name: string; thumbnailVersion?: string };

const PAGE_SIZE = 10;

type DashTask = Task & {
  property: { name: string } | null;
  assignee: { full_name: string | null; email: string } | null;
};

export default async function DashboardPage({ searchParams }: {
  searchParams: Promise<{ q?: string | string[]; kind?: string | string[]; movements?: string | string[] }>;
}) {
  // Scope por property (WIK-94): admin ve todo, gestor/mantenimiento
  // solo sus properties asignadas. Si gestor sin properties, queries
  // devuelven array vacío — correcto.
  const profile = await requireProfile();

  // WIK-119: rol mantenimiento ve un dashboard ultra-simplificado —
  // solo sus tareas. No accede a reservations/sensors/energy (data
  // business-wide que no le toca).
  if (profile.role === "mantenimiento") {
    return <MantenimientoDashboard profileId={profile.id} />;
  }

  const allowedIds = await getAllowedPropertyIds(profile);
  const activeCountry = await getActiveCountry(allowedIds);
  const countryPropertyIds = await getCountryPropertyIds(activeCountry, allowedIds);
  const t = await getTranslations("dashboard");
  const locale = await getLocale();

  // WIK-161: snapshot opportunistically si la última captura tiene
  // >60min. Históricamente esto solo corría en /energy y /rooms, pero
  // Vercel Hobby plan limita el total de cron invocations diarios
  // (~2/día) — con 7 crons declarados, el hourly de energy/sensores
  // termina firing una vez al día. Resultado: gaps de horas en los
  // charts. Añadir el trigger al dashboard (la página que admin/gestor
  // abren varias veces por día) eleva la frecuencia efectiva de
  // snapshots y reduce los gaps visibles. Best-effort, fire-and-
  // forget — errors no rompen el render.
  await Promise.all([
    maybeSnapshotIfStale(60).catch(() => null),
    maybeSnapshotSensorsIfStale(60).catch(() => null),
  ]);

  const supabase = await createClient();
  const today = new Date();


  const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Montevideo", year: "numeric", month: "2-digit", day: "2-digit" }).format(today);
  let reservationsQuery = supabase
    .from("reservations")
    .select("*, property:properties(id, name)")
    .neq("status", "cancelled")
    .gte("check_out", todayIso)
    .order("check_in", { ascending: true });
  reservationsQuery = reservationsQuery.in("property_id", countryPropertyIds);

  let propertiesQuery = supabase
    .from("properties")
    .select("id, name")
    .eq("is_rental", true)
    .order("name");
  propertiesQuery = propertiesQuery.in("id", countryPropertyIds);

  let tasksQuery = supabase
    .from("tasks")
    .select(
      "*, property:properties(name), assignee:profiles!tasks_assigned_to_fkey(full_name, email)",
    )
    .in("status", ["pending", "in_progress"])
    .or(`due_date.lte.${todayIso},due_date.is.null`)
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(20);
  tasksQuery = tasksQuery.in("property_id", countryPropertyIds);

  // WIK-117/119: cards "Insumos" y "Mantenimiento pendiente" eliminadas
  // del dashboard. Las tareas siguen accesibles desde /tasks.

  const internalT = await getTranslations("reservationsPage");
  const [reservationsRes, propertiesRes, tasksRes, versions, internal] = await Promise.all([
    reservationsQuery,
    propertiesQuery,
    tasksQuery,
    getThumbnailVersions(),
    (profile.role === "admin" || profile.role === "gestor") && countryPropertyIds.length
      ? createAdminClient().from("internal_stay_labels")
          .select("property_id,label,first_night,last_night,agenda_id,check_in_time,check_out_time,notes")
          .in("property_id", countryPropertyIds)
          .gte("last_night", shiftDay(todayIso, -1))
          .order("first_night")
      : null,
  ]);

  const { data, error } = reservationsRes;
  const tasks = (tasksRes.data ?? []) as DashTask[];

  const reservations = (data ?? []) as ReservationWithProperty[];
  const properties = ((propertiesRes.data ?? []) as DashboardProperty[]).map((property) => ({
    ...property,
    thumbnailVersion: versions.get(property.id),
  }));
  const { movements, kind, q } = await searchParams;
  const count = typeof movements === "string" ? Number(movements) : 0;
  const limit = Number.isSafeInteger(count) && count > 0 ? count : PAGE_SIZE;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-4xl">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">
          {formatLongDate(today, locale)}
        </p>
      </div>

      {error && (
        <Card>
          <CardContent className="pt-6 text-sm text-destructive">
            {t("errorLoadingReservations", { error: error.message })}
          </CardContent>
        </Card>
      )}

      {internal?.error && <p role="alert">{internalT("internal")} · {internalT("loadError")}</p>}
      <NextStaysCard
        stays={internal?.data ?? []}
        properties={properties}
        reservations={reservations} today={todayIso} limit={limit} query={typeof q === "string" ? q.trim().slice(0, 100) : ""} filter={movementFilter(kind)}
      />

      {/* WIK-117: cards de Ambientes + Energía con resumen y link.
          Antes: Ambientes solo (alarmas). Ahora: ambas en grid 2x para
          dar pulso rápido de las dos métricas críticas. */}
      <div className="grid gap-6 md:grid-cols-2">
        <SensorAlarmsCard countryPropertyIds={countryPropertyIds} />
        <EnergySummaryCard countryPropertyIds={countryPropertyIds} />
      </div>

      {/* WIK-125: card del pre-checkin conditioning. Solo aparece si hay
          reservas próximas (today/tomorrow) en properties con target temps
          configurados — sino el componente devuelve null. */}
      <PreCheckinCard />

      <TodayTasksCard tasks={tasks} todayIso={todayIso} />
    </div>
  );
}

/**
 * WIK-119: dashboard para rol mantenimiento. Mínimo necesario —
 * solo sus tareas asignadas pendientes. No accede a data
 * business-wide (reservas, sensors, energy).
 */
async function MantenimientoDashboard({ profileId }: { profileId: string }) {
  const t = await getTranslations("dashboard");
  const supabase = await createClient();
  const todayIso = new Date().toISOString().slice(0, 10);

  const { data: rows } = await supabase
    .from("tasks")
    .select(
      "*, property:properties(name), assignee:profiles!tasks_assigned_to_fkey(full_name, email)",
    )
    .eq("assigned_to", profileId)
    .in("status", ["pending", "in_progress"])
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });
  const tasks = (rows ?? []) as DashTask[];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-4xl">{t("myTasksTitle")}</h1>
        <p className="text-sm text-muted-foreground">
          {tasks.length === 0
            ? t("myTasksEmpty")
            : t("myTasksCount", { n: tasks.length })}
        </p>
      </div>
      <TodayTasksCard tasks={tasks} todayIso={todayIso} />
    </div>
  );
}

async function TodayTasksCard({
  tasks,
  todayIso,
}: {
  tasks: DashTask[];
  todayIso: string;
}) {
  const t = await getTranslations("dashboard");
  const tKind = await getTranslations("tasks.kind");
  const locale = await getLocale();
  const overdue = tasks.filter(
    (task) => task.due_date && task.due_date < todayIso,
  );
  const dueToday = tasks.filter((task) => task.due_date === todayIso);
  const noDate = tasks.filter((task) => !task.due_date);
  const noDateSuffix =
    noDate.length > 0 ? t("tasksNoDateSuffix", { n: noDate.length }) : "";
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between">
          <span>{t("tasksTitle")}</span>
          <Link
            href="/tasks?status=pending"
            className="text-sm font-normal text-muted-foreground hover:text-foreground"
          >
            {t("viewAll")}
          </Link>
        </CardTitle>
        <CardDescription>
          {overdue.length > 0
            ? t("tasksDescriptionOverdue", {
                overdue: overdue.length,
                s: overdue.length === 1 ? "" : "s",
                today: dueToday.length,
              })
            : t("tasksDescriptionNoOverdue", {
                today: dueToday.length,
                noDateSuffix,
              })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {tasks.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 text-status-ok" />
            {t("tasksAllClear")}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("tableTask")}</TableHead>
                <TableHead className="hidden md:table-cell">
                  {t("tableProperty")}
                </TableHead>
                <TableHead className="hidden lg:table-cell">
                  {t("tableKind")}
                </TableHead>
                <TableHead className="hidden lg:table-cell">
                  {t("tableAssigned")}
                </TableHead>
                <TableHead>{t("tableDue")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...overdue, ...dueToday, ...noDate].map((task) => {
                const isOverdue = !!task.due_date && task.due_date < todayIso;
                return (
                  <TableRow key={task.id}>
                    {/* WIK-174: en mobile (370px) los títulos largos
                        ("Se marcó la pared. Llamar al pintor") se
                        clippeaban porque TableCell default tiene
                        `whitespace-nowrap`. `whitespace-normal break-words`
                        + min-w-0 dejan que el title wrapee en múltiples
                        líneas y los textos largos del summary mobile
                        (assignee name) tampoco corten. */}
                    <TableCell className="min-w-0 font-medium whitespace-normal break-words">
                      <div>{task.title}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground md:hidden">
                        <Badge variant="outline" className="text-xs">
                          {tKind(task.kind)}
                        </Badge>
                        <span>{task.property?.name ?? "—"}</span>
                        <span>·</span>
                        <span>
                          {task.assignee
                            ? (task.assignee.full_name ?? task.assignee.email)
                            : t("unassigned")}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {task.property?.name ?? "—"}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <Badge variant="outline">{tKind(task.kind)}</Badge>
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      {task.assignee ? (
                        task.assignee.full_name ?? task.assignee.email
                      ) : (
                        <span className="text-muted-foreground">
                          {t("unassigned")}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      {task.due_date ? (
                        <span
                          className={
                            isOverdue ? "text-destructive font-medium" : ""
                          }
                        >
                          {isOverdue ? `${t("overdueShort")} ` : ""}
                          {formatShortDate(parseISO(task.due_date), locale)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

async function NextStaysCard({
  stays,
  properties,
  reservations,
  today,
  limit,
  query,
  filter,
}: {
  stays: InternalStay[];
  properties: DashboardProperty[];
  reservations: ReservationWithProperty[];
  today: string;
  limit: number;
  query: string;
  filter: ReturnType<typeof movementFilter>;
}) {
  const t = await getTranslations("dashboard");
  const matches = agendaSearch(query, today);
  const agenda = agendaEvents(properties, reservations, stays, today).filter(event => {
    if (!matchesMovement(event, filter)) return false;
    if (!query) return true;
    const guest = "stay" in event
      ? [event.stay.label, event.stay.notes, "uso interno internal"]
      : [event.reservation.guest_name, event.reservation.guest_location, event.reservation.notes];
    return matches(event.date, event.property.name, [...guest,
      event.dateField === "check_in" ? "entrada llegada checkin" : "salida checkout"]);
  });
  function agendaUrl(kind: string, count?: number, term = query) {
    const params = new URLSearchParams();
    if (kind !== "all") params.set("kind", kind);
    if (term) params.set("q", term);
    if (count) params.set("movements", String(count));
    return params.size ? "/dashboard?" + params : "/dashboard";
  }
  const suffix = filter === "all" ? "" : "kind=" + filter;
  const allLabel = (await getLocale()) === "es" ? "Todas" : "All";
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>{t("nextStaysTitle")}</CardTitle>
          <nav aria-label={t("nextStaysTitle")} className="grid w-full grid-cols-3 rounded-xl bg-muted p-1 sm:ml-auto sm:w-auto">
            {(["all", "check_in", "check_out"] as const).map(kind => (
              <Link key={kind} href={agendaUrl(kind)}
                scroll={false} replace aria-current={filter === kind ? "page" : undefined}
                className="rounded-lg px-1 py-2 text-center text-sm font-medium text-muted-foreground hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm sm:px-3">
                {kind === "all" ? allLabel : t(kind === "check_in" ? "checkInLabel" : "checkOutLabel")}
              </Link>
            ))}
          </nav>
          <a href={"/dashboard/agenda.pdf" + (suffix ? "?" + suffix : "")} download
            className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-accent">
            <Download className="size-4" aria-hidden />
            {t("agendaDownload")}
          </a>
        </div>
        <Form action="/dashboard" scroll={false} replace role="search" className="flex items-center gap-2">
          {filter !== "all" && <input type="hidden" name="kind" value={filter} />}
          <Input key={query} type="search" name="q" maxLength={100} defaultValue={query}
            aria-label={t("agendaSearch")} placeholder={t("agendaSearch")} className="min-w-0 sm:max-w-md" />
          <button type="submit" className="rounded-lg border px-3 py-2 text-sm hover:bg-accent">{t("agendaSubmit")}</button>
          {query && <Link href={agendaUrl(filter, undefined, "")} scroll={false} replace className="text-sm underline">{t("agendaClear")}</Link>}
        </Form>
      </CardHeader>
      <CardContent>
        {agenda.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t(query ? "agendaNoResults" : "noUpcomingStays")}
          </p>
        ) : (
          <ul className="divide-y">
            {agenda.slice(0, limit).map(event => "stay" in event ? (
              <InternalMovement key={event.stay.agenda_id + event.dateField} {...event} />
            ) : (
              <ReservationRow key={event.reservation.id + event.dateField} property={event.property}
                row={event.reservation} dateField={event.dateField} time={event.time} />
            ))}
          </ul>
        )}
        {agenda.length > limit && (
          <Link href={agendaUrl(filter, limit + PAGE_SIZE)} scroll={false}
            replace prefetch={false}
            className="block border-t pt-4 text-center text-sm font-medium hover:underline">
            {t("showMoreMovements")}
          </Link>
        )}
      </CardContent>
    </Card>
  );
}

async function InternalMovement({ property, stay, dateField, time }: {
  property: DashboardProperty; stay: InternalStay; dateField: "check_in" | "check_out"; time: string | null;
}) {
  const { data } = await createAdminClient().storage.from("internal-stay-photos")
    .createSignedUrl(`${property.id}/${stay.first_night}_${stay.last_night}`, 3600);
  return <ReservationRow property={property} dateField={dateField} time={time} row={{
    internal: true, id: stay.agenda_id, guest_name: stay.label, guest_photo_url: data?.signedUrl,
    guest_location: null, notes: stay.notes, check_in: stay.first_night,
    check_out: shiftDay(stay.last_night, 1),
  }} />;
}

type InternalRow = Pick<Reservation, "id" | "guest_name" | "guest_location" | "notes" | "check_in" | "check_out"> & {
  internal: true;
  guest_photo_url?: string;
};

async function ReservationRow({
  property,
  time,
  row,
  dateField,
}: {
  property: DashboardProperty;
  time: Reservation["check_in_time"] | Reservation["check_out_time"];
  row: ReservationWithProperty | InternalRow;
  dateField: "check_in" | "check_out";
}) {
  const t = await getTranslations("dashboard");
  const locale = await getLocale();
  const dateStr = formatDayShortDate(parseISO(row[dateField]), locale);
  const arrival = dateField === "check_in";
  const Icon = arrival ? LogIn : LogOut;
  const internal = "internal" in row;
  const groupStr = internal ? null : await formatGuestGroup(row);
  return (
    <li className="grid grid-cols-[1fr_auto] items-center gap-3 py-4 first:pt-0 last:pb-0 lg:grid-cols-[6.5rem_6.5rem_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.25fr)_auto]">
      <div className="text-sm font-medium tabular-nums">
        {dateStr}
        <AgendaTime internal={internal} key={time} id={row.id} arrival={arrival} time={time} />
      </div>
      <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${arrival
        ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
        : "bg-amber-500/10 text-amber-800 dark:text-amber-300"}`}>
        <Icon className="size-4" aria-hidden />
        {arrival ? t("checkInLabel") : t("checkOutLabel")}
      </span>
      <div className="col-span-2 flex min-w-0 items-center gap-2 text-sm font-medium lg:col-span-1">
        <PropertyThumb
          propertyId={property.id}
          cacheBuster={property.thumbnailVersion}
          size="xs"
          alt=""
        />
        <span className="truncate">{property.name}</span>
      </div>
      <div className="flex min-w-0 items-center gap-3">
        {row.guest_photo_url ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={row.guest_photo_url}
            alt={row.guest_name ?? t("guest")}
            className="size-10 shrink-0 rounded-full border object-cover"
            loading="lazy"
          />
        ) : (
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground">
            {row.guest_name?.[0]?.toUpperCase() ?? "?"}
          </div>
        )}
        <Link
          href={internal ? `/reservations?property=${property.id}` : `/dashboard/reservations/${row.id}`}
          className="min-w-0 flex-1 hover:underline"
        >
          <span className="block truncate text-sm font-medium">{row.guest_name ?? "—"}</span>
          {row.guest_location && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3.5 w-3.5" aria-hidden />
              {row.guest_location}
            </div>
          )}
          {groupStr && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <Users className="h-3.5 w-3.5" aria-hidden />
              {groupStr}
            </div>
          )}
        </Link>
      </div>
      <div className="w-9 lg:order-last">
        {!internal && <ReservationRowActions reservation={row} />}
      </div>
      <AgendaNote internal={internal} id={row.id} notes={row.notes} />
    </li>
  );
}
