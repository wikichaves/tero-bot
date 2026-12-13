"use client";
import {useState,useTransition} from "react";
import {useTranslations} from "next-intl";
import {useRouter} from "next/navigation";
import {Button} from "@/components/ui/button";
import {saveRoomPropertyMappings} from "./actions";
export function RoomPropertyForm({home,rooms,properties}:{home:{id:string;name:string};rooms:{id:string;name:string;property_id:string|null}[];properties:{id:string;name:string}[]}) {
  const t=useTranslations("tuyaRoomMapping"); const router=useRouter();
  const [values,setValues]=useState(()=>Object.fromEntries(rooms.map(r=>[r.id,r.property_id ?? ""])));
  const [pending,startTransition]=useTransition(); const [status,setStatus]=useState("");
  return <form className="space-y-3" onSubmit={e=>{e.preventDefault();setStatus("");startTransition(async()=>{
    const result=await saveRoomPropertyMappings({homeId:home.id,mappings:rooms.map(r=>({room_id:r.id,property_id:values[r.id] || null}))});
    setStatus(result.error ? `${t("failed")}: ${result.error}` : t("saved")); if(!result.error) router.refresh();
  });}}>
    <h3 className="font-medium">{home.name}</h3>
    {rooms.map(room=><label key={room.id} className="flex flex-wrap items-center gap-3"><span className="min-w-40">{room.name}</span><select className="rounded border bg-background p-2" disabled={pending} value={values[room.id]} onChange={e=>setValues(v=>({...v,[room.id]:e.target.value}))}>
      <option value="">{t("unmapped")}</option>{properties.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>)}
    <Button type="submit" disabled={pending || !rooms.length}>{pending?t("saving"):t("save")}</Button>
    {status && <p role="status" className="text-sm">{status}</p>}
  </form>;
}
