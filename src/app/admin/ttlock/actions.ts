"use server";

import { getTranslations } from "next-intl/server";
import { sendKapsoText } from "@/lib/whatsapp";
import { confirmedRecipient, firstCreation, gateRecipient } from "@/lib/ttlock/share";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { gateCodes, digits } from "@/lib/ttlock/codes";
import { MODULES } from "@/lib/ttlock/config";
import { createTTLockReadClient } from "@/lib/ttlock";

const date = z
  .string()
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)
  .transform((v) => Date.parse(v + ":00-03:00"))
  .pipe(z.number().finite());
const request = z.object({
  action: z.enum(["create", "remove", "change", "link", "unlink", "reveal"]),
  side: z.enum(["Adentro", "Afuera"]),
  code: z.number().int().positive().optional(),
  profile: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(40).optional(),
  pin: digits.optional(),
  range: z.object({ start: date, end: date }).optional(),
  permanent: z.boolean().optional(),
});

export async function manage(
  input: unknown,
): Promise<{
  status: "verified" | "uncertain" | "invalid" | "blocked";
  pin?: string;
  creationId?: string;
  recipient?: ReturnType<typeof gateRecipient>;
}> {
  const actor = await requireRole(["admin"]);
  const parsed = request.safeParse(input);
  if (!parsed.success) return { status: "invalid" };
  const { action, side, profile, name, pin, range, permanent } = parsed.data;
  let code = parsed.data.code;
  const device = MODULES.find((m) => m.name === side);
  if (
    !device ||
    (action === "create"
      ? code ||
        !pin ||
        (!profile && !name) ||
        (permanent
          ? !profile || range
          : !range || range.start >= range.end || range.end <= Date.now())
      : !code) ||
    (action === "link" && !profile) ||
    (action === "change" && !pin)
  )
    return { status: "invalid" };
  const lockId = device.lockId;
  let started = false;
  try {
    const db = createAdminClient();
    const person = profile
      ? (
          await db
            .from("profiles")
            .select("full_name, whatsapp")
            .eq("id", profile)
            .single()
            .throwOnError()
        ).data
      : null;
    const authorized = await createTTLockReadClient().listAuthorizedLocks();
    if (!authorized.locks.some((k) => k.lockId === lockId))
      return { status: "blocked" };
    const api = gateCodes(lockId);
    const rows = await api.list();
    const current = rows.find((r) => r.keyboardPwdId === code);
    if (action !== "create" && !current) return { status: "blocked" };
    if (
      (action === "create" || action === "change") &&
      pin &&
      rows.some((r) => r.keyboardPwd === pin)
    )
      return { status: "invalid" };
    const linked = code
      ? (
          await db
            .from("gate_links")
            .select("profile_id")
            .eq("lock_id", lockId)
            .eq("code_id", code)
            .maybeSingle()
            .throwOnError()
        ).data
      : null;
    if (
      action === "link"
        ? linked
        : action !== "create" && (linked?.profile_id ?? undefined) !== profile
    )
      return { status: "blocked" };
    if (action === "unlink" && !linked) return { status: "blocked" };
    const audit = await db
      .from("gate_activity")
      .insert({
        actor: actor.id,
        profile_id: profile,
        operation: action,
        lock_id: lockId,
        code_id: code,
      })
      .select("id")
      .single();
    if (!audit.data) return { status: "blocked" };
    started = true;
    let revealed: string | undefined;
    let recipient: ReturnType<typeof gateRecipient>;
    try {
      if (action === "create") {
        code = await api.create(
          person?.full_name?.trim().slice(0, 40) || name || side,
          pin!,
          range,
        );
      } else if (action === "change") await api.change(code!, pin!);
      else if (action === "remove") await api.remove(code!);
      else if (action === "reveal")
        revealed = digits.parse(current?.keyboardPwd);
      if (["create", "change", "remove"].includes(action)) {
        const after = (await api.list()).find((r) => r.keyboardPwdId === code);
        if (
          action === "remove"
            ? !!after
            : !after ||
              after.keyboardPwd !== pin ||
              (after.status != null && after.status !== 1) ||
              (action === "create" &&
                (range
                  ? after.startDate !== range.start ||
                    after.endDate !== range.end
                  : after.keyboardPwdType !== 2))
        )
          throw Error("verify");
        if (action === "create" && after && person && profile)
          recipient = gateRecipient(after, person.whatsapp, Date.now());
      }
      if ((action === "link" || action === "create") && profile)
        await db
          .from("gate_links")
          .insert({ profile_id: profile, lock_id: lockId, code_id: code })
          .throwOnError();
      if ((action === "unlink" || action === "remove") && linked)
        await db
          .from("gate_links")
          .delete()
          .eq("profile_id", profile!)
          .eq("lock_id", lockId)
          .eq("code_id", code!)
          .select("code_id")
          .single()
          .throwOnError();
      await db
        .from("gate_activity")
        .update({ outcome: "verified", code_id: code })
        .eq("id", audit.data.id)
        .throwOnError();
      return {
        status: "verified",
        pin: revealed,
        creationId: action === "create" ? audit.data.id : undefined,
        recipient,
      };
    } catch {
      await db
        .from("gate_activity")
        .update({ outcome: "uncertain", code_id: code })
        .eq("id", audit.data.id);
      return { status: "uncertain" };
    }
  } catch {
    return { status: started ? "uncertain" : "blocked" };
  }
}

// Creation and delivery stay in the same server invocation. There is no
// send-only endpoint accepting an arbitrary PIN or an arbitrary destination.
export async function createAndNotify(input: unknown) {
  await requireRole(["admin"]);
  const parsed = request.extend({
    action: z.literal("create"),
    side: z.enum(["Adentro", "Afuera", "both"]),
    profile: z.string().uuid(),
    phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
    pin: digits,
  }).safeParse(input);
  if (!parsed.success) return { status: "invalid" } as const;
  const { side, profile, phone, pin } = parsed.data;
  const db = createAdminClient();
  const verified = [];
  const ids: string[] = [];
  for (const gateModule of MODULES.filter(m => side === "both" || m.name === side)) {
    const result = await manage({ ...(input as Record<string, unknown>), side: gateModule.name });
    if (result.status !== "verified" || !result.creationId)
      return {status: ids.length ? "uncertain" : result.status} as const;
    verified.push({side: gateModule.name, recipient: result.recipient});
    ids.push(result.creationId);
  }
  const recipient = confirmedRecipient(side, verified);
  if (!recipient || recipient.phone !== phone) return {status: "notShared"} as const;
  const manual = {status: "manualShare", recipient} as const;
  const sender = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!sender || !process.env.KAPSO_API_KEY) return manual;
  try {
    const {data: person} = await db.from("profiles").select("whatsapp,language")
      .eq("id", profile).single();
    if (!person || person.whatsapp !== recipient.phone) return {status: "notShared"} as const;
    const {data: history, error} = await db.from("gate_activity").select("id")
      .eq("profile_id", profile).eq("operation","create").eq("outcome","verified").limit(3);
    if (error || !history || !firstCreation(ids, history)) return manual;
    const t = await getTranslations({
      locale: person.language === "en" ? "en" : "es", namespace: "adminPage.cards.ttlock",
    });
    const gateModule = t(side === "both" ? "both" : side === "Adentro" ? "inside" : "outside");
    if (recipient.until && recipient.until <= Date.now()) return {status: "notShared"} as const;
    const result = await sendKapsoText(sender, recipient.phone, t("shareText", {side: gateModule, pin}));
    return {status: result.messageId ? "shareAccepted" : "shareUncertain"} as const;
  } catch (error) {
    // Never log provider payloads or resend after an ambiguous transport error.
    if (error instanceof Error && error.message.startsWith("WhatsApp template required:")) return manual;
    return {status: "shareUncertain"} as const;
  }
}
