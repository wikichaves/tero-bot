"use server";

import { getTranslations } from "next-intl/server";
import { requireUser } from "@/lib/auth";
import { getAllowedPropertyIds } from "@/lib/auth/scope";
import { availabilityViewer } from "@/lib/availability/data";
import { getActiveCountry } from "@/lib/country";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { normalize, permissions, searchTerm, type Hit } from "./policy";

export async function searchRecords(
  value: string,
): Promise<{ hits: Hit[]; failed?: boolean }> {
  const term = searchTerm(value);
  if (!term) return { hits: [] };
  const user = await requireUser();
  const db = await createClient();
  const { data: profile } = await db
    .from("profiles")
    .select("id,role")
    .eq("id", user.id)
    .single();
  if (!profile) return { hits: [] };
  const access = permissions(profile.role);
  if (!access.tasks && !access.calendar) return { hits: [] };
  const scope =
    profile.role === "agency"
      ? (await availabilityViewer()).ids
      : await getAllowedPropertyIds(profile);
  if (!access.admin && !scope?.length) return { hits: [] };
  const country = await getActiveCountry(scope);
  const service = createAdminClient();
  let props = service
    .from("properties")
    .select("id,name,is_rental")
    .order("name");
  if (country !== "ALL") props = props.eq("country", country);
  if (scope !== null) props = props.in("id", scope);
  if (!access.tasks) props = props.eq("is_rental", true);
  const { data: homes, error } = await props;
  if (error) throw new Error("Search scope unavailable");
  const ids = homes.map((p) => p.id);
  const names = new Map(homes.map((p) => [p.id, p.name]));
  const t = await getTranslations();
  const hits: Hit[] = [];
  const matching = homes.filter((p) =>
    normalize(p.name).includes(normalize(term)),
  );
  for (const home of matching.slice(0, 8)) {
    const href = access.admin
      ? "/admin/properties/" + home.id
      : access.calendar && home.is_rental
        ? "/availability?view=calendar&property=" + home.id
        : "/tasks?property=" + home.id;
    hits.push({ title: home.name, href, group: t("nav.properties") });
  }
  if (!access.tasks) return { hits };

  const pattern = "*" + term.split(" ").join("*") + "*";
  const filter = (...columns: string[]) =>
    [
      ...columns.map((c) => c + ".ilike." + pattern),
      ...matching.map((p) => "property_id.eq." + p.id),
    ].join(",");
  const jobs: Promise<Hit[]>[] = [];
  function add<T>(
    group: string,
    query: PromiseLike<{ data: T[] | null; error: unknown }>,
    project: (row: T) => Omit<Hit, "group">,
  ) {
    jobs.push(
      Promise.resolve(query).then(({ data, error }) => {
        if (error) throw new Error("Search unavailable");
        return (data ?? []).map((row) => ({ group, ...project(row) }));
      }),
    );
  }
  let tasks = service
    .from("tasks")
    .select("id,title,property_id,due_date")
    .in("property_id", ids);
  if (!access.manager) tasks = tasks.eq("assigned_to", user.id);
  add(
    t("nav.tasks"),
    tasks
      .or(filter("title"))
      .order("due_date", { ascending: false, nullsFirst: false })
      .limit(5),
    (r) => ({
      title: r.title,
      detail: [names.get(r.property_id), r.due_date]
        .filter(Boolean)
        .join(" · "),
      href: access.manager
        ? "/tasks/" + r.id
        : "/tasks?property=" + r.property_id + "#task-" + r.id,
    }),
  );
  if (access.manager) {
    add(
      t("nav.reservations"),
      db
        .from("reservations")
        .select("id,guest_name,property_id,check_in,check_out")
        .in("property_id", ids)
        .neq("status", "cancelled")
        .or(filter("guest_name", "reservation_code"))
        .order("check_in", { ascending: false })
        .limit(6),
      (r) => ({
        title: r.guest_name || names.get(r.property_id),
        detail: [names.get(r.property_id), r.check_in, r.check_out].join(" · "),
        href: "/dashboard/reservations/" + r.id,
      }),
    );
    add(
      t("reservationsPage.internal"),
      service
        .from("internal_stay_labels")
        .select("label,property_id,first_night,last_night")
        .in("property_id", ids)
        .or(filter("label"))
        .limit(5),
      (r) => ({
        title: r.label,
        detail: [names.get(r.property_id), r.first_night, r.last_night].join(
          " · ",
        ),
        href: "/reservations?property=" + r.property_id,
      }),
    );
    add(
      t("nav.rooms"),
      db
        .from("rooms")
        .select("id,name,property_id")
        .in("property_id", ids)
        .or(filter("name"))
        .limit(6),
      (r) => ({
        title: r.name,
        detail: names.get(r.property_id),
        href: "/rooms/" + r.id,
      }),
    );
    add(
      t("nav.cameras"),
      db
        .from("property_cameras")
        .select("id,name,property_id")
        .in("property_id", ids)
        .or(filter("name", "location"))
        .limit(5),
      (r) => ({
        title: r.name,
        detail: names.get(r.property_id),
        href: "/cameras#camera-" + r.id,
      }),
    );
    add(
      t("nav.bills"),
      db
        .from("utility_bills")
        .select("id,provider,property_id,issue_date")
        .in("property_id", ids)
        .or(filter("provider"))
        .order("issue_date", { ascending: false })
        .limit(5),
      (r) => ({
        title: r.provider,
        detail: [names.get(r.property_id), r.issue_date]
          .filter(Boolean)
          .join(" · "),
        href: "/bills?bill=" + r.id + "#bill-" + r.id,
      }),
    );
    let leads = db.from("leads").select("id,first_name,last_name,property_id");
    let expenses = db
      .from("expenses")
      .select("id,vendor,category,expense_date,property_id");
    if (country !== "ALL") {
      leads = leads.eq("country", country);
      expenses = expenses.eq("country", country);
    }
    if (!access.admin) {
      leads = leads.in("property_id", ids);
      expenses = expenses.in("property_id", ids);
    }
    add(
      t("nav.leads"),
      leads.or(filter("first_name", "last_name")).limit(5),
      (r) => ({
        title: [r.first_name, r.last_name].filter(Boolean).join(" "),
        detail: names.get(r.property_id),
        href: "/leads#lead-" + r.id,
      }),
    );
    add(
      t("nav.expenses"),
      expenses
        .or(filter("vendor", "description"))
        .order("expense_date", { ascending: false })
        .limit(5),
      (r) => ({
        title: r.vendor || r.category,
        detail: r.expense_date,
        href: "/expenses?expense=" + r.id + "#expense-" + r.id,
      }),
    );
  }
  if (access.admin) {
    add(
      t("nav.users"),
      db
        .from("profiles")
        .select("id,full_name")
        .ilike("full_name", pattern)
        .limit(5),
      (r) => ({ title: r.full_name, href: "/admin/users#user-" + r.id }),
    );
    add(
      t("nav.whatsappInbox"),
      db
        .from("whatsapp_conversations")
        .select("id,display_name")
        .ilike("display_name", pattern)
        .limit(5),
      (r) => ({ title: r.display_name, href: "/whatsapp/" + r.id }),
    );
    add(
      t("breakerPanel.title"),
      service
        .from("property_devices")
        .select("id,tuya_device_name,property_id")
        .in("property_id", ids)
        .eq("device_kind", "breaker")
        .or(filter("tuya_device_name"))
        .limit(5),
      (r) => ({
        title: names.get(r.property_id),
        detail: r.tuya_device_name,
        href: "/energy/breakers?device=" + r.id,
      }),
    );
  }
  const completed = await Promise.allSettled(jobs);
  return {
    hits: hits.concat(
      ...completed.flatMap((result) =>
        result.status === "fulfilled" ? [result.value] : [],
      ),
    ),
    failed: completed.some((result) => result.status === "rejected"),
  };
}
