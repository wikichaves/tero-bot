import "server-only";
import { tuyaFetch } from "./client";
import { listDevicesGroupedByHome } from "./devices";
import { suggestDeviceKind } from "./property-devices";
import { createAdminClient } from "@/lib/supabase/admin";
export type RoomMapping = {room_id: string; property_id: string | null};
export async function listHomePlaces(homeId: string) {
  const response = await tuyaFetch<{room_id: string | number; name: string}[] | {rooms?: {room_id: string | number; name: string}[]}>("GET",`/v1.0/homes/${encodeURIComponent(homeId)}/rooms`);
  const rooms = Array.isArray(response) ? response : response.rooms;
  if (!rooms) throw new Error("Tuya rooms response missing");
  return rooms.map(r => ({id:String(r.room_id), name:r.name}));
}
export async function applyRoomPropertyMapping(homeId: string, mappings: RoomMapping[]) {
  const inventory = await listDevicesGroupedByHome();
  const home = inventory.homes.find(h => String(h.home.home_id) === homeId);
  if (!home) throw new Error("Unknown Tuya home");
  const rooms = await listHomePlaces(homeId);
  if (new Set(mappings.map(m=>m.room_id)).size !== mappings.length || mappings.length !== rooms.length || rooms.some(r=>!mappings.some(m=>m.room_id===r.id))) throw new Error("Room list changed; refresh before saving");
  const byDevice = new Map<string, string | null>();
  for (const room of rooms) {
    const response = await tuyaFetch<{id?: string; device_id?: string}[] | {devices?: {id?: string; device_id?: string}[]}>("GET",`/v1.0/homes/${encodeURIComponent(homeId)}/rooms/${encodeURIComponent(room.id)}/devices`);
    const devices = Array.isArray(response) ? response : response.devices;
    if (!devices) throw new Error("Tuya room inventory missing");
    for (const d of devices) {
      const id = d.id ?? d.device_id;
      if (!id || byDevice.has(id) || !home.devices.some(item=>item.id===id)) throw new Error("Inconsistent Tuya device inventory");
      byDevice.set(id, mappings.find(m=>m.room_id===room.id)!.property_id);
    }
  }
  const {error} = await createAdminClient().rpc("apply_tuya_room_mapping", {
    home_id:homeId, mappings,
    devices:home.devices.map(d=>({id:d.id,name:d.name,kind:suggestDeviceKind(d),property_id:byDevice.get(d.id) ?? null})),
  });
  if (error) throw error;
}
