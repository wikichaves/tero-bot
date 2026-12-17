import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile, UserRole } from "@/lib/types";

export async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return user;
}

async function readProfile(): Promise<Profile> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    // This runs on every authenticated page/action. Keep the payload aligned
    // with Profile instead of fetching every future column by default.
    .select(
      "id, email, full_name, role, whatsapp, created_at, language, telegram_chat_id",
    )
    .eq("id", user.id)
    .single();
  if (error || !data) {
    // Profile missing — auth row exists but profile wasn't created. Force re-login.
    await supabase.auth.signOut();
    redirect("/login");
  }
  // WIK-310: el rol `guest` no tiene acceso al dashboard — sólo interactúa
  // con el bot de WhatsApp. Normalmente nunca llega acá (se crea sin
  // password usable, así que no puede loguearse), pero por defensa-en-
  // profundidad cerramos la sesión y lo mandamos a /login si lo intentara.
  // Este es el choke point central: todas las pages autenticadas pasan por
  // requireProfile/requireRole.

  if ((data as Profile).role === "guest") {
    await supabase.auth.signOut();
    redirect("/login");
  }
  if ((data as Profile).role === "agency") redirect("/availability");
  return data as Profile;
}

export async function requireProfile(): Promise<Profile> {
  const profile = await readProfile();
  if (profile.role === "proveedor") redirect("/energy");
  return profile;
}

export async function requireEnergyProfile(): Promise<Profile> {
  const profile = await readProfile();
  if (!["admin", "gestor", "proveedor"].includes(profile.role)) redirect("/dashboard");
  return profile;
}

export async function requireRole(roles: UserRole[]): Promise<Profile> {
  const profile = await requireProfile();
  // Cualquier user que falla el role check va a /dashboard. El page condiciona
  // el render: admin/gestor ven vista business-wide; mantenimiento ve solo sus
  // tareas (WIK-119). Antes había un helper `homeForRole(role)` por si los
  // roles divergían — historia preservada en git, ahora todos van al mismo
  // path.
  if (!roles.includes(profile.role)) redirect("/dashboard");
  return profile;
}
