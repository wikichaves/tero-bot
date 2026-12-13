"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import {
  isDeviceKind,
  suggestDeviceKind,
} from "@/lib/tuya/property-devices";
import type { TuyaDevice } from "@/lib/tuya/devices";

const assignSchema = z.object({
  tuya_device_id: z.string().min(1),
  tuya_device_name: z.string().optional().nullable(),
  property_id: z.string().uuid(),
  device_kind: z.string().refine(isDeviceKind, {
    message: "Tipo de dispositivo inválido.",
  }),
  is_primary: z.boolean(),
});

export async function assignDevice(input: {
  tuya_device_id: string;
  tuya_device_name?: string | null;
  property_id: string;
  device_kind: string;
  is_primary: boolean;
}) {
  await requireRole(["admin", "gestor"]);
  const parsed = assignSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  }
  const admin = createAdminClient();

  const {data: previousDevice,error: previousError} = await admin.from("property_devices")
    .select("property_id,room_id").eq("tuya_device_id",parsed.data.tuya_device_id).maybeSingle();
  if (previousError) return {error:previousError.message};

  // If marking as primary, clear any other primary in this (property, kind).
  if (parsed.data.is_primary) {
    const { error: clearError } = await admin
      .from("property_devices")
      .update({ is_primary: false })
      .eq("property_id", parsed.data.property_id)
      .eq("device_kind", parsed.data.device_kind)
      .eq("is_primary", true)
      .neq("tuya_device_id", parsed.data.tuya_device_id);
    if (clearError) return { error: clearError.message };
  }

  // Upsert the device assignment.
  const { error } = await admin.from("property_devices").upsert(
    {
      tuya_device_id: parsed.data.tuya_device_id,
      tuya_device_name: parsed.data.tuya_device_name ?? null,
      property_id: parsed.data.property_id,
      device_kind: parsed.data.device_kind,
      is_primary: parsed.data.is_primary,
      assignment_manual: true,
      room_id: previousDevice?.property_id === parsed.data.property_id ? previousDevice.room_id : null,
    },
    { onConflict: "tuya_device_id" },
  );
  if (error) return { error: error.message };

  revalidatePath("/admin/tuya");
  return { ok: true };
}

const bulkAssignSchema = z.object({
  property_id: z.string().uuid(),
  devices: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().nullable().optional(),
        category: z.string().nullable().optional(),
        category_name: z.string().nullable().optional(),
      }),
    )
    .min(1, "Sin devices para asignar."),
});

/**
 * Bulk-assign all devices passed in to the given property. The kind of each
 * device is auto-suggested from its Tuya category. Existing assignments
 * (same tuya_device_id) get overwritten via upsert.
 */
export async function bulkAssignDevicesToProperty(input: {
  property_id: string;
  devices: Array<Pick<TuyaDevice, "id" | "name" | "category" | "category_name">>;
}) {
  await requireRole(["admin", "gestor"]);
  const parsed = bulkAssignSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  }

  const admin = createAdminClient();
  const {data: previousDevices,error: previousError} = await admin.from("property_devices")
    .select("tuya_device_id,property_id,room_id").in("tuya_device_id",parsed.data.devices.map(d=>d.id));
  if(previousError) return {error:previousError.message};
  const previousById = new Map((previousDevices ?? []).map(d=>[d.tuya_device_id,d]));
  const rows = parsed.data.devices.map((d) => ({
    tuya_device_id: d.id,
    tuya_device_name: d.name ?? null,
    property_id: parsed.data.property_id,
    device_kind: suggestDeviceKind({
      id: d.id,
      name: d.name ?? "",
      online: false,
      category: d.category ?? undefined,
      category_name: d.category_name ?? undefined,
    }),
    is_primary: false,
    assignment_manual: true,
    room_id: previousById.get(d.id)?.property_id === parsed.data.property_id ? previousById.get(d.id)?.room_id ?? null : null,
  }));

  const { error } = await admin
    .from("property_devices")
    .upsert(rows, { onConflict: "tuya_device_id" });
  if (error) return { error: error.message };

  revalidatePath("/admin/tuya");
  return { ok: true, assigned: rows.length };
}

export async function unassignDevice(tuyaDeviceId: string) {
  await requireRole(["admin", "gestor"]);
  if (!tuyaDeviceId) return { error: "Falta el ID del dispositivo." };
  const admin = createAdminClient();
  const { error } = await admin
    .from("property_devices")
    .delete()
    .eq("tuya_device_id", tuyaDeviceId);
  if (error) return { error: error.message };
  revalidatePath("/admin/tuya");
  return { ok: true };
}

/**
 * WIK-95: upsert/remove de un override de Tuya home → property.
 *
 *   action="set"    + propertyId → setea el mapping
 *   action="ignore"               → guarda con property_id=null (skip explícito)
 *   action="remove"               → borra el row (vuelve a name-match auto)
 *
 * Solo admin (escritura en `tuya_home_overrides` por RLS).
 */
export async function saveTuyaHomeMapping(input: {
  homeId: string;
  action: "set" | "ignore" | "remove";
  propertyId: string | null;
}) {
  await requireRole(["admin"]);
  const admin = createAdminClient();
  const {data: placeMappings,error: mappingError} = await admin.from("tuya_room_property_mappings").select("tuya_room_id").eq("tuya_home_id",input.homeId).limit(1);
  if(mappingError) return {error:mappingError.message};
  if(placeMappings?.length) return {error:"Este hogar se administra por lugar, no como una sola casa."};
  if (input.action === "remove") {
    const { error } = await admin
      .from("tuya_home_overrides")
      .delete()
      .eq("tuya_home_id", input.homeId);
    if (error) return { error: error.message };
  } else {
    const propertyId = input.action === "ignore" ? null : input.propertyId;
    const { error } = await admin
      .from("tuya_home_overrides")
      .upsert(
        {
          tuya_home_id: input.homeId,
          property_id: propertyId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "tuya_home_id" },
      );
    if (error) return { error: error.message };
  }
  revalidatePath("/admin/tuya");
  return { ok: true };
}

const roomMappingsSchema = z.object({
  homeId: z.string().min(1).max(100),
  mappings: z.array(z.object({room_id:z.string().min(1).max(100),property_id:z.string().uuid().nullable()})).min(1).max(100),
});
export async function saveRoomPropertyMappings(input: z.infer<typeof roomMappingsSchema>) {
  await requireRole(["admin"]);
  const parsed = roomMappingsSchema.safeParse(input);
  if (!parsed.success) return {error:"Invalid room mappings"};
  try {
    const {applyRoomPropertyMapping} = await import("@/lib/tuya/room-property-mapping");
    await applyRoomPropertyMapping(parsed.data.homeId,parsed.data.mappings);
    revalidatePath("/admin/tuya");
    return {ok:true};
  } catch (error) { return {error: error instanceof Error ? error.message : "Could not save mappings"}; }
}
