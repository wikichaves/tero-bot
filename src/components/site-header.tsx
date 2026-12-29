import { openAlerts } from "@/app/energy/open-alerts";
import { CommandSearch } from "./command-search";
import { sections } from "@/app/admin/sections";
import Link from "next/link";
import { Bird, ChevronDown, Menu } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { UserDropdown } from "@/components/user-dropdown";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";
import { getActiveCountry, getAllowedCountries, getCountryPropertyIds } from "@/lib/country";
import { CountrySwitcher } from "@/components/country-switcher";

/** Navegación agrupada por rol, con la misma jerarquía en desktop y móvil.
 * Los permisos existentes deciden los destinos; un grupo con un solo destino
 * se presenta como link directo. */

type NavLeaf = {
  href: string;
  label: string;
  badge?: number;
  urgent?: boolean;
};

type NavGroup = {
  label: string;
  items: NavLeaf[];
};

export async function SiteHeader({ profile, countryScope }: { profile: Profile; countryScope?: string[] | null }) {
  const t = await getTranslations("nav");
  // WIK-74: "limpieza" se unificó en "mantenimiento". Antes el chequeo
  // era `role === "limpieza" || role === "mantenimiento"`.
  const isStaff = profile.role === "mantenimiento";
  const homeHref = profile.role === "agency" ? "/availability" : "/dashboard";
  const allowedCountryIds = countryScope === undefined ? await getAllowedPropertyIds(profile) : countryScope;
  const activeCountry = await getActiveCountry(allowedCountryIds);
  const allowedCountries = await getAllowedCountries(allowedCountryIds);

  // Counts for the nav badges. We track overdue separately so we can color
  // the badge red when something needs urgent attention.
  const supabase = await createClient();
  const todayIso = new Date().toISOString().slice(0, 10);

  const visibleIds = await getCountryPropertyIds(activeCountry, allowedCountryIds);
  const [myOpenRes, myOverdueRes] = await Promise.all([
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("assigned_to", profile.id)
      .in("property_id", visibleIds)
      .in("status", ["pending", "in_progress"]),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("assigned_to", profile.id)
      .in("property_id", visibleIds)
      .in("status", ["pending", "in_progress"])
      .lt("due_date", todayIso),
  ]);
  const myOpen = myOpenRes.count ?? 0;
  const myOverdue = myOverdueRes.count ?? 0;

  const alerts = profile.role === "admin" || profile.role === "gestor"
    ? await openAlerts() : { sensors: 0, unread: 0 };

  // WIK-109: una sola sección "Tareas" → /tasks para los 3 roles.
  // El filtro de qué se muestra ahí depende del role (admin todas,
  // gestor suyas+las que asignó, mantenimiento solo suyas).
  //
  // Badge en el menú = SOLO tareas asignadas a mí (`myOpen`). Si un
  // admin ve N tareas pero ninguna le toca, no aparece badge — eso
  // es lo que pidió el ticket: "Si sos Admin y ves 2 tareas pero
  // ninguna está asignada a ti, no mostrar badge".
  const staffLeaves: NavLeaf[] = isStaff
    ? [
        { href: "/dashboard", label: t("staffAgenda") },
        {
          href: "/tasks",
          label: t("tasks"),
          badge: myOpen,
          urgent: myOverdue > 0,
        },
      ]
    : [];

  const operationalLeaves: NavLeaf[] = profile.role === "agency"
    ? [{ href: "/availability", label: t("availability") }]
    : [];

  const navGroups: NavGroup[] =
    profile.role === "admin" || profile.role === "gestor"
      ? [
          {
            label: t("operations"),
            items: [
              { href: "/tasks", label: t("tasks"), badge: myOpen, urgent: myOverdue > 0 },
              { href: "/rooms", label: t("rooms"), badge: alerts.sensors, urgent: alerts.sensors > 0 },
              { href: "/cameras", label: t("cameras") },
            ],
          },
          {
            label: t("rentals"),
            items: [
              { href: "/reservations", label: t("reservations") },
              { href: "/availability", label: t("availability") },
            ],
          },
          {
            label: t("money"),
            items: [
              { href: "/energy", label: t("energy"), badge: alerts.unread, urgent: alerts.unread > 0 },
              { href: "/bills", label: t("bills") },
              { href: "/expenses", label: t("expenses") },
              { href: "/earnings", label: t("earnings") },
            ],
          },
          {
            label: t("commercial"),
            items: [
              { href: "/leads", label: t("leads") },
              ...(profile.role === "admin" ? [{ href: "/whatsapp", label: t("whatsappInbox") }] : []),
            ],
          },
        ]
      : [];

  const adminLeaf: NavLeaf | null =
    profile.role === "admin"
      ? { href: "/admin", label: t("admin") }
      : null;

  const tr = await getTranslations();
  const pages = [
    ...(!isStaff && profile.role !== "agency" ? [{ href: homeHref, title: t("home"), group: t("operations") }] : []),
    ...staffLeaves.map(item => ({ href:item.href, title:item.label, group:t("operations") })),
    ...operationalLeaves.map(item => ({ href:item.href, title:item.label, group:t("rentals") })),
    ...navGroups.flatMap(group => group.items.map(item => ({ href:item.href, title:item.label, group:group.label }))),
  ];
  if (pages.some(p => p.href === "/availability")) {
    for (const view of ["calendar","compare"] as const) {
      pages.push({ href:"/availability?view="+view, title:tr("availability."+view), group:t("availability") });
    }
  }
  if (adminLeaf) {
    pages.push({href:adminLeaf.href, title:adminLeaf.label, group:t("admin")});
    for (const section of sections) for (const card of section.cards) {
      pages.push({ href:card.href, title:tr("adminPage.cards."+card.key+".title"), group:t("admin") });
    }
    pages.push({href:"/energy/breakers", title:tr("breakerPanel.title"), group:t("energy")});
  }

  return (
    <>
      {/* WIK-247: pull-to-refresh para la PWA instalada (en standalone el
          gesto nativo está deshabilitado por WIK-240). Se monta una vez acá
          porque SiteHeader es el único componente compartido por todas las
          páginas logged-in. No hace nada fuera de standalone. */}
      <PullToRefresh />
      {/* WIK-152: matchear el header del landing — sticky top + backdrop
          blur + mismo padding (py-4 px-5/sm:px-8) para que la transición
          landing → dashboard se sienta sin saltos visuales.
          WIK-240: pt incluye env(safe-area-inset-top) para que en la PWA iOS
          (statusBarStyle black-translucent + viewport-fit cover) el contenido
          del header no quede bajo el notch/status bar. En browser el inset es
          0px (fallback), así que el padding queda en el py-4 de siempre. */}
      <header className="sticky top-0 z-40 flex items-center justify-between gap-2 border-b border-border/60 bg-background/80 px-3 pb-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] backdrop-blur-md supports-[backdrop-filter]:bg-background/60 sm:gap-3 sm:px-8">
      <div className="flex min-w-0 items-center gap-1 sm:gap-6">
        {/* Mobile sheet con la misma jerarquía del nav desktop. */}
        <Sheet>
          <SheetTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="min-[1120px]:hidden"
                aria-label={t("openMenu")}
              />
            }
          >
            <Menu className="h-5 w-5" />
          </SheetTrigger>
          <SheetContent side="left" className="w-80 max-w-[85vw] overflow-y-auto">
            <SheetHeader className="pt-[calc(1rem+env(safe-area-inset-top,0px))]">
              <SheetTitle>{t("openMenu")}</SheetTitle>
            </SheetHeader>
            <nav className="flex flex-col gap-5 px-4 pb-6">
              <div className="flex flex-col gap-1">
                {[...staffLeaves, ...operationalLeaves].map((it) => (
                  <MobileNavLink key={it.href} item={it} />
                ))}
              </div>
              {navGroups.filter(group => group.items.length > 0).map((group) => group.items.length === 1 ? (
                <MobileNavLink key={group.label} item={group.items[0]} />
              ) : (
                <div key={group.label} className="flex flex-col gap-1">
                  <p className="px-3 py-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    {group.label}
                  </p>
                  {group.items.map((it) => (
                    <MobileNavLink key={it.href} item={it} />
                  ))}
                </div>
              ))}
              {adminLeaf && (
                <div className="border-t border-border/60 pt-4">
                  <MobileNavLink item={adminLeaf} />
                </div>
              )}
            </nav>
          </SheetContent>
        </Sheet>

        {/* WIK-114: bird icon a la izquierda del título. Mismo color
            que el texto para que se sienta una sola unidad. */}
        <Link
          href={homeHref}
          className="flex shrink-0 items-center gap-2 text-base font-semibold tracking-tight"
        >
          <Bird className="h-5 w-5" />
          <span className="hidden min-[365px]:inline">tero.bot</span>
        </Link>

        {/* Desktop inline nav. */}
        <nav className="hidden min-w-0 items-center gap-4 whitespace-nowrap text-sm font-medium text-muted-foreground min-[1120px]:flex">
          {staffLeaves.map((it) => (
            <NavLink key={it.href} {...it} overdueTooltip={t("overdueTooltip")} />
          ))}
          {operationalLeaves.map((it) => (
            <NavLink key={it.href} {...it} overdueTooltip={t("overdueTooltip")} />
          ))}
          {navGroups.filter(group => group.items.length > 0).map((group) => group.items.length === 1 ? (
            <NavLink key={group.label} {...group.items[0]} overdueTooltip={t("overdueTooltip")} />
          ) : (
            <NavDropdown key={group.label} group={group} />
          ))}
          {adminLeaf && <NavLink {...adminLeaf} />}
        </nav>
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <CommandSearch key={profile.id + profile.role + activeCountry} pages={pages} />
        {!isStaff && <CountrySwitcher country={activeCountry} countries={allowedCountries} />}
        {/* WIK-151: ModeToggle se movió al footer global (junto con
            LanguageSelector). Acá queda solo el user dropdown. */}
        {/* WIK-112: el span con email + form Salir se reemplazó por un
            dropdown con info del user + Editar + Salir. */}
        <UserDropdown profile={profile} />
      </div>
    </header>
    </>
  );
}

function MobileNavLink({ item }: { item: NavLeaf }) {
  return (
    <SheetClose
      render={
        <Link
          href={item.href}
          className="flex min-h-10 items-center rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted"
        />
      }
    >
      <NavRow {...item} />
    </SheetClose>
  );
}

/** Row content reusada por dropdown items y por leafs — label izquierda,
 *  badge opcional a la derecha. */
function NavRow({
  label,
  badge,
  urgent = false,
}: {
  label: string;
  badge?: number;
  urgent?: boolean;
}) {
  return (
    <>
      <span className="flex-1">{label}</span>
      {badge != null && badge > 0 && (
        <span
          className={`ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-medium ${
            urgent
              ? "bg-destructive text-destructive-foreground"
              : "bg-muted text-foreground"
          }`}
        >
          {badge}
        </span>
      )}
    </>
  );
}

/** Item plano del nav inline (desktop). Usa hover:text-foreground para
 *  match con el estilo previo.
 *
 *  El `overdueTooltip` viene como prop porque NavLink es una pure
 *  function (no async server component), así que no puede llamar a
 *  `getTranslations` directamente — el SiteHeader lo resuelve y se lo
 *  pasa. (WIK-151) */
function NavLink({
  href,
  label,
  badge,
  urgent = false,
  overdueTooltip,
}: NavLeaf & { overdueTooltip?: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-1.5 hover:text-foreground"
    >
      <span>{label}</span>
      {badge != null && badge > 0 && (
        <span
          className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-medium ${
            urgent
              ? "bg-destructive text-destructive-foreground"
              : "bg-muted text-foreground"
          }`}
          title={urgent ? overdueTooltip : undefined}
        >
          {badge}
        </span>
      )}
    </Link>
  );
}

/** Dropdown agrupador (Dinero / Comercial). El trigger es un botón
 *  con look de link de nav (text-muted-foreground + hover) y un chevron.
 *  Si CUALQUIER sub-item está urgent, el chevron del padre también va rojo
 *  para no esconder el aviso detrás del menú cerrado. */
function NavDropdown({ group }: { group: NavGroup }) {
  const totalBadge = group.items.reduce(
    (sum, it) => sum + (it.badge ?? 0),
    0,
  );
  const anyUrgent = group.items.some((it) => it.urgent && (it.badge ?? 0) > 0);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
          />
        }
      >
        <span>{group.label}</span>
        {totalBadge > 0 && (
          <span
            className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-medium ${
              anyUrgent
                ? "bg-destructive text-destructive-foreground"
                : "bg-muted text-foreground"
            }`}
          >
            {totalBadge}
          </span>
        )}
        <ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {group.items.map((it) => (
          <DropdownMenuItem key={it.href} render={<Link href={it.href} />}>
            <NavRow {...it} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
