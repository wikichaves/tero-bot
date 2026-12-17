"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import {
  normalizePhone,
  persistMessage,
  sendKapsoTemplateWithFallback,
  upsertConversation,
} from "@/lib/whatsapp";
import { buildWelcomeContent } from "@/lib/whatsapp/welcome";
import { ALL_ROLES } from "@/lib/roles";

// WIK-118: teléfono obligatorio, email opcional. Si el user solo
// tiene phone, sintetizamos un email fake `<phone>@phone.tero.local`
// para satisfacer el requirement de Supabase Auth (que pide email
// or phone+OTP — y queremos mantener password auth, no OTP).
//
// El login con phone (WIK-113) hace lookup en `profiles.whatsapp`
// para resolver el email asociado, así que el user nunca ve ni usa
// el email sintetizado.
const createSchema = z.object({
  // Email ahora opcional: si viene vacío, lo sintetizamos.
  email: z
    .string()
    .email("Email inválido.")
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : null)),
  // WIK-310: password opcional — el rol `guest` no se loguea (sin password
  // usable), así que para guests sintetizamos un password aleatorio fuerte
  // que nadie usa. Para el resto sigue siendo obligatorio (validado abajo
  // en `createUser`, no acá, para poder condicionar por rol).
  password: z
    .string()
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : null)),
  full_name: z.string().min(1, "Falta el nombre.").max(100),
  role: z.enum(ALL_ROLES),
  // Teléfono ahora obligatorio.
  whatsapp: z.string().min(1, "El teléfono es obligatorio."),
  // WIK-155: idioma preferido. Default `en` a nivel DB; opcional acá.
  language: z
    .string()
    .optional()
    .or(z.literal(""))
    .transform((v) =>
      v === "en" || v === "es" ? (v as "en" | "es") : undefined,
    ),
});

/**
 * Genera un email sintético determinístico desde un phone normalizado.
 * Formato: `<phone-sin-+>@phone.tero.local`. El dominio `.local` no
 * existe en internet — útil para detectar emails sintéticos en logs
 * o en queries futuras.
 */
function synthesizeEmail(normalizedPhone: string): string {
  const digits = normalizedPhone.replace(/^\+/, "");
  return `${digits}@phone.tero.local`;
}

/**
 * WIK-311: parsea el chat_id de Telegram desde un input de texto libre.
 * Devuelve `undefined` = no tocar el campo (input vacío no vino), `null` =
 * limpiar el vínculo (el admin borró el valor), o el número. Telegram usa
 * ids enteros (pueden ser grandes → validamos que sean solo dígitos, sin
 * castear a Number para no perder precisión en el límite; la columna es
 * bigint y supabase-js serializa el número JS bien hasta 2^53, más que
 * suficiente para chat_ids de usuario).
 */
function parseTelegramChatId(
  raw: FormDataEntryValue | null | undefined,
): number | null | undefined {
  if (raw === null || raw === undefined) return undefined;
  const v = String(raw).trim();
  if (v === "") return null; // vino el campo pero vacío → limpiar
  if (!/^-?\d+$/.test(v)) return "invalid" as unknown as number; // marca de error
  return Number.isSafeInteger(Number(v)) && Number(v) !== 0 ? Number(v) : "invalid" as unknown as number;
}

export async function createUser(formData: FormData) {
  await requireRole(["admin"]);

  const parsed = createSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    full_name: formData.get("full_name"),
    role: formData.get("role"),
    whatsapp: formData.get("whatsapp"),
    language: formData.get("language"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  }

  const { full_name, role } = parsed.data;
  const whatsapp = normalizePhone(parsed.data.whatsapp);
  if (!whatsapp) {
    return { error: "Teléfono inválido. Usá formato +598... o 099..." };
  }

  // WIK-310: password obligatorio salvo para `guest` (que no se loguea).
  // Para guest sin password, sintetizamos uno aleatorio fuerte e inusable
  // (el guest sólo interactúa con el bot). Para el resto, exigimos min 8.
  let password = parsed.data.password;
  if (role === "proveedor") {
    password = randomUUID();
    if (formData.get("telegram_chat_id")) return { error: "Proveedor solo admite WhatsApp." };
  } else if (role === "guest") {
    if (!password) password = `guest-${randomUUID()}`;
  } else if (!password || password.length < 8) {
    return { error: "La contraseña debe tener al menos 8 caracteres." };
  }

  const grants = z.array(z.string().uuid()).min(1).safeParse(formData.getAll("property_ids"));
  if (role === "proveedor" && !grants.success) return {error:"Asigná al menos una casa."};
  if (role === "agency") {
    if (!grants.success) return { error: "Elegí al menos una propiedad de alquiler válida." };
    if (password.length < 12) return { error: "Agency requiere una contraseña de al menos 12 caracteres." };
  }

  // Si el admin dio email lo usamos. Sino sintetizamos uno desde phone
  // para que Supabase pueda crear el auth user.
  const email = parsed.data.email ?? synthesizeEmail(whatsapp);

  const admin = createAdminClient();

  // SECURITY: do NOT pass `role` in user_metadata. The DB trigger ignores it
  // (always assigns 'gestor' on insert) — we explicitly assign the requested
  // role below using the service-role client.
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    // The signup trigger defaults to Manager. Block login until grants are committed.
    ...(role === "agency" || role === "proveedor" ? { ban_duration: "876000h" } : {}),
    user_metadata: { full_name, whatsapp },
  });
  if (error) return { error: error.message };
  if (!created.user) {
    return { error: "No se pudo crear el usuario." };
  }

  // WIK-311: chat_id de Telegram (opcional). En create solo lo seteamos si
  // vino un valor válido; vacío/ausente = no tocar (queda null por default).
  const tgCreate = parseTelegramChatId(formData.get("telegram_chat_id"));
  if ((tgCreate as unknown) === "invalid") {
    // Rollback del auth user para no dejar huérfanos.
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: "El chat_id de Telegram debe ser un número entero." };
  }
  const patch = {
    role,
    full_name,
    whatsapp,
    ...(parsed.data.language ? { language: parsed.data.language } : {}),
    telegram_alerts: !!tgCreate && (role === "admin" || role === "gestor") && formData.has("telegram_alerts"),
    ...(typeof tgCreate === "number" ? { telegram_chat_id: tgCreate } : {}),
  };
  if (role === "agency" && grants.success) {
    const id = created.user.id;
    const { error: provisionError } = await admin.rpc("update_user_profile_admin", {
      p_id: id, p_patch: patch, p_properties: grants.data,
    });
    if (provisionError) {
      await admin.auth.admin.deleteUser(id);
      return { error: "No se pudo asignar Agency. Revisá las propiedades de alquiler y el teléfono." };
    }
    const { error: activationError } = await admin.auth.admin.updateUserById(id, { ban_duration: "none" });
    if (activationError) {
      await admin.auth.admin.deleteUser(id);
      return { error: "No se pudo activar la cuenta de Agency." };
    }
    revalidatePath("/admin/users");
    return { ok: true };
  }
  const { error: profileError } = await admin.from("profiles").update(patch).eq("id", created.user.id);
  if (profileError) {
    // Roll back the auth user so we don't leave orphans with the default role.
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: `No se pudo asignar el rol: ${profileError.message}` };
  }

  // WIK-242: scope de propiedades (movido al modal de creación). Solo
  // no-admin (admin = acceso global). Best-effort: si falla, el user igual
  // queda creado (aparece "sin asignar") y el admin lo arregla editando.
  if (role !== "admin") {
    const propertyIds = formData
      .getAll("property_ids")
      .map(String)
      .filter((v) => /^[0-9a-f-]{36}$/i.test(v));
    if (propertyIds.length > 0) {
      const rows = propertyIds.map((pid) => ({
        profile_id: created.user.id,
        property_id: pid,
      }));
      const { error: scopeErr } = await admin
        .from("profile_properties")
        .insert(rows);
      if (scopeErr) {
        console.warn(
          `[createUser] scope insert falló para ${created.user.id}: ${scopeErr.message}`,
        );
      }
    }
  }

  revalidatePath("/admin/users");
  return { ok: true };
}

const updateProfileSchema = z.object({
  id: z.string().uuid(),
  email: z.string().trim().toLowerCase().pipe(z.string().email("Email inválido.").or(z.literal(""))).optional(),
  full_name: z.string().min(1, "Falta el nombre.").max(100),
  whatsapp: z.string().trim().min(1, "El teléfono es obligatorio."),
  // WIK-155: idioma preferido. Opcional — si no viene, no se toca.
  language: z
    .string()
    .optional()
    .or(z.literal(""))
    .transform((v) =>
      v === "en" || v === "es" ? (v as "en" | "es") : undefined,
    ),
  // WIK-248: el rol se edita dentro del modal (antes era un dropdown
  // aparte en el row). Opcional — si no viene, no se toca.
  role: z.enum(ALL_ROLES).optional(),
});

export async function updateProfile(input: {
  id: string;
  email?: string;
  full_name: string;
  whatsapp: string;
  language?: string;
  /** WIK-248: rol editado dentro del modal. `undefined` = no tocar. */
  role?: string;
  /** WIK-311: chat_id de Telegram. `undefined` = no tocar, `null` = limpiar
   *  el vínculo, número = setear. */
  telegram_chat_id?: number | null;
  telegram_alerts?: boolean;
  /** WIK-242: scope de propiedades editado dentro del modal. `undefined`
   *  = no tocar el scope (caso admin). Array (incl. vacío) = reemplazar
   *  el set completo. */
  propertyIds?: string[];
}) {
  const me = await requireRole(["admin"]);
  const parsed = updateProfileSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  }
  const whatsapp = normalizePhone(parsed.data.whatsapp);
  if (!whatsapp) {
    return { error: "Teléfono inválido. Usá formato +598... o 099..." };
  }
  // WIK-248: mismo guard que tenía `updateRole` — un admin no puede
  // quitarse a sí mismo el rol de admin (se quedaría sin acceso).
  if (
    parsed.data.role &&
    parsed.data.id === me.id &&
    parsed.data.role !== "admin"
  ) {
    return { error: "No podés quitarte el rol de admin a vos mismo." };
  }
  const ids = input.propertyIds === undefined ? null : z.array(z.string().uuid()).safeParse(input.propertyIds);
  if (ids && !ids.success) return {error:"Propiedades inválidas."};
  if (input.telegram_chat_id != null && (!Number.isSafeInteger(input.telegram_chat_id) || input.telegram_chat_id === 0)) return {error:"Chat ID inválido."};
  const admin = createAdminClient();
  const {error} = await admin.rpc("update_user_profile_admin", {
    p_id: parsed.data.id,
    p_patch: {
      full_name:parsed.data.full_name,
      whatsapp,
      ...(parsed.data.language ? {language:parsed.data.language} : {}),
      ...(parsed.data.role ? {role:parsed.data.role} : {}),
      ...(typeof input.telegram_alerts === "boolean" ? {telegram_alerts: input.telegram_alerts} : {}),
      ...(input.telegram_chat_id !== undefined ? {telegram_chat_id:input.telegram_chat_id} : {}),
    },
    p_properties: ids?.success ? ids.data : null,
  });
  if (error) return {error:error.message};
  revalidatePath("/admin/users");
  revalidatePath("/admin/agencies");
  revalidatePath("/availability");
  // Auth owns login credentials; keep the profile lookup used by phone login
  // synchronized. Never report a failed email change as a successful save.
  if (parsed.data.email !== undefined) {
    // Blank means phone-only login, just like user creation.
    const email = parsed.data.email || synthesizeEmail(whatsapp);
    const { data, error: lookupError } = await admin.auth.admin.getUserById(parsed.data.id);
    if (lookupError || !data.user?.email) {
      return { error: "Perfil guardado, pero no se pudo consultar el email de acceso. Reintentá." };
    }
    const previousEmail = data.user.email;
    const emailChanged = previousEmail !== email;
    if (emailChanged) {
      const { error: authError } = await admin.auth.admin.updateUserById(parsed.data.id, {
        email,
        email_confirm: true,
      });
      if (authError) return { error: `Perfil guardado, pero no se pudo cambiar el email: ${authError.message}` };
    }
    const { data: updatedProfile, error: emailError } = await admin.from("profiles")
      .update({ email }).eq("id", parsed.data.id).select("id").single();
    if (emailError || !updatedProfile) {
      if (emailChanged) {
        const { error: rollbackError } = await admin.auth.admin.updateUserById(parsed.data.id, {
          email: previousEmail,
          email_confirm: true,
        });
        if (rollbackError) {
          return { error: "No se pudo sincronizar ni restaurar el email de acceso. Revisá el usuario antes de continuar." };
        }
      }
      return { error: "Perfil guardado, pero no se pudo sincronizar el email. Reintentá." };
    }
  }
  return { ok: true };
}

// WIK-248: `updateRole` se eliminó — el cambio de rol ahora viaja dentro
// de `updateProfile` (campo `role`), editable desde el modal de edición.

/**
 * WIK-94: setear las property scopes de un profile. Admin-only.
 * Reemplaza el set completo (delete + insert) — no es incremental.
 */
const setPropertiesSchema = z.object({
  profileId: z.string().uuid(),
  propertyIds: z.array(z.string().uuid()),
});

export async function setProfileProperties(input: {
  profileId: string;
  propertyIds: string[];
}) {
  await requireRole(["admin"]);
  const parsed = setPropertiesSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Input inválido." };
  }
  const admin = createAdminClient();
  // Delete actuales del profile.
  const { error: delErr } = await admin
    .from("profile_properties")
    .delete()
    .eq("profile_id", parsed.data.profileId);
  if (delErr) return { error: `delete falló: ${delErr.message}` };
  if (parsed.data.propertyIds.length > 0) {
    const rows = parsed.data.propertyIds.map((pid) => ({
      profile_id: parsed.data.profileId,
      property_id: pid,
    }));
    const { error: insErr } = await admin
      .from("profile_properties")
      .insert(rows);
    if (insErr) return { error: `insert falló: ${insErr.message}` };
  }
  revalidatePath("/admin/users");
  return { ok: true };
}

/** Admin-only preference backed by the existing alarm recipient assignments. */
export async function setPowerOutageWhatsAppAlerts(profileId: string, enabled: boolean) {
  await requireRole(["admin"]);
  const id = z.string().uuid().safeParse(profileId);
  if (!id.success || typeof enabled !== "boolean") return { error: "Usuario inválido." };
  const admin = createAdminClient();
  const { data: target, error: targetError } = await admin
    .from("profiles").select("id, role").eq("id", profileId).single();
  if (targetError || !target || !["admin", "gestor", "proveedor"].includes(target.role)) {
    return { error: "Rol no habilitado para estas alertas." };
  }
  const { data: grants, error: grantsError } = await admin
    .from("profile_properties").select("property_id").eq("profile_id", profileId);
  if (grantsError) return { error: grantsError.message };
  const propertyIds = (grants ?? []).map((r) => r.property_id as string);
  let rulesQuery = admin.from("alarm_rules")
    .select("id, property_id").eq("metric", "power_outage").eq("enabled", true);
  if (target.role !== "admin") {
    if (!propertyIds.length) return { error: "El usuario no tiene casas asignadas." };
    rulesQuery = rulesQuery.in("property_id", propertyIds);
  }
  const { data: rules, error: rulesError } = await rulesQuery;
  if (rulesError) return { error: rulesError.message };
  if (!rules?.length) return { error: "No hay reglas activas de cortes de luz." };
  const ruleIds = rules.map((r) => r.id as string);
  const { data: current, error: currentError } = await admin
    .from("alarm_rule_recipients").select("rule_id, profile_id").in("rule_id", ruleIds);
  if (currentError) return { error: currentError.message };
  const byRule = new Map<string, string[]>();
  for (const row of current ?? []) byRule.set(row.rule_id, [...(byRule.get(row.rule_id) ?? []), row.profile_id]);
  const additions: {rule_id:string; profile_id:string}[] = [];
  const removals: string[] = [];
  const legacy = ruleIds.filter(ruleId => !byRule.has(ruleId));
  if (legacy.length) {
    const fallback = await admin.from("profiles").select("id").in("role", ["admin", "gestor"]).not("whatsapp", "is", null);
    if (fallback.error) return { error: fallback.error.message };
    for (const ruleId of legacy) {
      const ids = new Set((fallback.data ?? []).map(p => p.id as string));
      if (ids.has(profileId) === enabled) continue;
      if (enabled) ids.add(profileId); else ids.delete(profileId);
      if (!ids.size) return {error: "Agregá otro destinatario antes de quitar al último."};
      for (const recipient of ids) additions.push({rule_id:ruleId, profile_id:recipient});
    }
  }
  for (const [ruleId, ids] of byRule) {
    if (enabled && !ids.includes(profileId)) additions.push({rule_id:ruleId, profile_id:profileId});
    if (!enabled && ids.includes(profileId)) {
      if (ids.length === 1) return {error: "Agregá otro destinatario antes de quitar al último."};
      removals.push(ruleId);
    }
  }
  if (additions.length) {
    const {error} = await admin.from("alarm_rule_recipients").upsert(additions, {onConflict:"rule_id,profile_id", ignoreDuplicates:true});
    if (error) return {error:error.message};
  }
  if (removals.length) {
    const {error} = await admin.from("alarm_rule_recipients").delete().eq("profile_id",profileId).in("rule_id",removals);
    if (error) return {error:error.message};
  }
  revalidatePath("/admin/users");
  return { ok: true };
}

export async function deleteUser(id: string) {
  const me = await requireRole(["admin"]);
  if (id === me.id) {
    return { error: "No podés eliminarte a vos mismo." };
  }
  const admin = createAdminClient();
  const { error } = await admin.auth.admin.deleteUser(id);
  if (error) return { error: error.message };
  revalidatePath("/admin/users");
  return { ok: true };
}

/**
 * Resetear el password de cualquier usuario (WIK-106). Sólo admin.
 * El user recibe el nuevo password en el chat con el admin — no se
 * manda email automático ni nada (los users son staff conocido).
 *
 * Mínimo 8 chars (mismo schema que `createUser`). Para reset el
 * propio password el user puede hacerlo desde Supabase, este endpoint
 * está orientado al caso "se olvidó el password".
 */
const resetPasswordSchema = z.object({
  id: z.string().uuid("ID inválido."),
  password: z
    .string()
    .min(8, "La contraseña debe tener al menos 8 caracteres."),
});

export async function resetUserPassword(input: {
  id: string;
  password: string;
}) {
  await requireRole(["admin"]);
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  }
  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(parsed.data.id, {
    password: parsed.data.password,
  });
  if (error) return { error: error.message };
  revalidatePath("/admin/users");
  return { ok: true };
}

/**
 * WIK-177: manda el template de bienvenida por WhatsApp al profile
 * indicado. Pensado para el primer contacto con un gestor/mantenimiento
 * nuevo — abre la ventana de 24h sin requerir que ellos escriban primero.
 *
 * Estrategia (WIK-239): intenta `staff_welcome_v3` (UTILITY, "se activó
 * tu acceso de operador en {{2}}") con la lista de propiedades. Ante
 * CUALQUIER error (típico: v3 PENDING hasta que Meta lo apruebe) cae al
 * v1 (`staff_welcome`, APPROVED). Self-healing: cuando Meta apruebe v3,
 * el primer try gana solo. v2 quedó deprecado (Meta lo clasificó
 * MARKETING → no entregaba confiable).
 *
 * Variables v3:
 *   {{1}} = primer nombre del staff (extraído de profiles.full_name)
 *   {{2}} = lista natural de propiedades asignadas
 *
 * Para admin (sin scope explícito) usa **todas** las properties — el
 * UI igual esconde el botón para admin, pero por defensiva.
 *
 * Requiere: admin role, profile con `whatsapp` configurado, env vars
 * `WHATSAPP_PHONE_NUMBER_ID` + `KAPSO_API_KEY`.
 */
/**
 * WIK-277: persiste el envío de la bienvenida en `whatsapp_messages`. Antes
 * no se registraba (solo los textos), así que la bienvenida no dejaba
 * rastro: sin fila, el webhook de status no tenía qué actualizar y "no
 * llegó" era indiagnosticable. Con la fila + `external_id = wamid`, el
 * webhook puede marcarla `delivered`/`failed` y adjuntar el motivo de Meta.
 *
 * Best-effort: el envío ya ocurrió, así que un fallo de persistencia no
 * debe romper el action — solo se loguea.
 */
async function persistWelcomeOutbound(opts: {
  to: string;
  displayName: string | null;
  templateName: string;
  messageId: string | null;
}): Promise<void> {
  try {
    const conv = await upsertConversation({
      phone_number: opts.to,
      display_name: opts.displayName,
    });
    await persistMessage({
      conversation_id: conv.id,
      external_id: opts.messageId,
      direction: "outbound",
      type: "template",
      template_name: opts.templateName,
      body: `Bienvenida de operador (${opts.templateName})`,
      // "accepted" = Meta devolvió wamid; el webhook lo pasa a
      // sent/delivered/failed. Sin wamid no hay nada que correlacionar.
      status: opts.messageId ? "accepted" : null,
    });
  } catch (e) {
    console.warn(
      `[sendStaffWelcome] persist outbound falló: ${(e as Error).message}`,
    );
  }
}

export async function sendStaffWelcome(profileId: string): Promise<
  | {
      ok: true;
      /** Template que Meta ACEPTÓ (no implica entrega). */
      templateUsed: "staff_welcome_v3" | "staff_welcome";
      /** wamid devuelto por Meta — confirma aceptación, no entrega. */
      messageId: string | null;
      /** true si cayó al idioma `es` por fallback de variante. */
      fellBack: boolean;
    }
  | { error: string }
> {
  await requireRole(["admin"]);

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const apiKey = process.env.KAPSO_API_KEY;
  if (!phoneNumberId || !apiKey) {
    return { error: "WhatsApp no está configurado en este entorno." };
  }

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("id, full_name, email, whatsapp, language, role")
    .eq("id", profileId)
    .maybeSingle();
  if (!profile) return { error: "Usuario no encontrado." };
  if (!profile.whatsapp) {
    return {
      error: "Este usuario no tiene teléfono de WhatsApp configurado.",
    };
  }

  const {
    firstName,
    propertyList,
    language: preferredLanguage,
  } = await buildWelcomeContent(profile);

  // Intentar v2 (personalizado con propiedades). Si falla por CUALQUIER
  // motivo, caer a v1 (`staff_welcome`, APPROVED) — el template
  // conocido-bueno. Solo devolvemos error si v1 TAMBIÉN falla.
  //
  // WIK-239: antes el fallback solo disparaba si el error de v2 matcheaba
  // un regex angosto de "template not found". Pero v2 está PENDING en Meta
  // (esperando aprobación) y Meta devuelve un error distinto ("not
  // approved" / 132016) que NO matcheaba → el action devolvía error y NO
  // mandaba nada (la bienvenida no llegaba). Ahora el fallback es
  // incondicional: probamos lo lindo (v2), y ante cualquier problema
  // usamos v1. Self-healing: cuando Meta apruebe v2, el primer try gana
  // solo, sin más cambios.
  try {
    const r = await sendKapsoTemplateWithFallback({
      phoneNumberId,
      to: profile.whatsapp,
      templateName: "staff_welcome_v3",
      preferredLanguage,
      bodyVariables: [firstName, propertyList],
    });
    await persistWelcomeOutbound({
      to: profile.whatsapp,
      displayName: profile.full_name ?? null,
      templateName: "staff_welcome_v3",
      messageId: r.messageId ?? null,
    });
    return {
      ok: true,
      templateUsed: "staff_welcome_v3",
      messageId: r.messageId ?? null,
      fellBack: r.fellBack,
    };
  } catch (e) {
    const msg = (e as Error).message;
    console.warn(
      `[sendStaffWelcome] staff_welcome_v3 falló (${msg.slice(
        0,
        150,
      )}). Fallback a v1 (staff_welcome).`,
    );
    try {
      const r = await sendKapsoTemplateWithFallback({
        phoneNumberId,
        to: profile.whatsapp,
        templateName: "staff_welcome",
        preferredLanguage,
        bodyVariables: [firstName],
      });
      await persistWelcomeOutbound({
        to: profile.whatsapp,
        displayName: profile.full_name ?? null,
        templateName: "staff_welcome",
        messageId: r.messageId ?? null,
      });
      return {
        ok: true,
        templateUsed: "staff_welcome",
        messageId: r.messageId ?? null,
        fellBack: r.fellBack,
      };
    } catch (e2) {
      return { error: (e2 as Error).message };
    }
  }
}
