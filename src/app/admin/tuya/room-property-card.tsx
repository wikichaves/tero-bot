import { requireRole } from "@/lib/auth";
import { getTranslations } from "next-intl/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { listHomePlaces } from "@/lib/tuya/room-property-mapping";
import { RoomPropertyForm } from "./room-property-form";

export async function RoomPropertyCard({homes,properties}:{homes:{id:string;name:string}[];properties:{id:string;name:string}[]}) {
  await requireRole(["admin"]);
  const t = await getTranslations("tuyaRoomMapping");
  const {data,error} = await createAdminClient().from("tuya_room_property_mappings").select("tuya_home_id,tuya_room_id,property_id");
  if(error) return <p role="alert" className="text-destructive">{t("unavailable")}</p>;
  return <section className="rounded-xl border p-5 space-y-4">
    <h2 className="text-xl">{t("title")}</h2><p className="text-sm text-muted-foreground">{t("description")}</p>
    {await Promise.all(homes.map(async home=> {
      try {
        const places = await listHomePlaces(home.id);
        return <RoomPropertyForm key={home.id} home={home} properties={properties} rooms={places.map(place=>({...place,property_id:data?.find(m=>m.tuya_home_id===home.id && m.tuya_room_id===place.id)?.property_id ?? null}))} />;
      } catch { return <p key={home.id} role="alert">{home.name}: {t("unavailable")}</p>; }
    }))}
  </section>;
}
