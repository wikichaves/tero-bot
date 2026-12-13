import "server-only";
import {randomUUID} from "node:crypto";
import {createAdminClient} from "@/lib/supabase/admin";
import {listDevicesGroupedByHome} from "@/lib/tuya/devices";
import {getDeviceStatus} from "@/lib/tuya/energy";
import {escapeHtml,getAdminChatId,getOpsBotToken,sendTelegramMessage} from "@/lib/telegram";
import {breakerState} from "./breaker-state";

/** At-least-once delivery; checkpoints after send may duplicate on a process crash. */
export async function monitorBreakers() {
  const db=createAdminClient(), token=getOpsBotToken();
  if(!token) throw new Error("Ops Telegram token missing");
  const [{data:devices,error},{data:profiles,error:profileError}] = await Promise.all([
    db.from("property_devices").select("id,tuya_device_id,tuya_device_name,property:properties(name)").eq("device_kind","breaker"),
    db.from("profiles").select("telegram_chat_id,language").in("role",["admin","gestor"]).not("telegram_chat_id","is",null),
  ]);
  if(error) throw error; if(profileError) throw profileError;
  const recipients=new Map<string,string>((profiles ?? []).map(p=>[String(p.telegram_chat_id),p.language ?? "es"]));
  const adminChat=getAdminChatId(); if(adminChat && !recipients.has(String(adminChat))) recipients.set(String(adminChat),"es");
  if(!recipients.size) throw new Error("No Telegram recipients for breaker monitoring");
  const inventory=await listDevicesGroupedByHome();
  const byId=new Map(inventory.homes.flatMap(h=>h.devices.map(d=>[d.id,d] as const)));
  let checked=0, sent=0;
  const failures:string[]=[];
  for(const device of devices ?? []) {
    const live=byId.get(device.tuya_device_id); if(!live || typeof live.online !== "boolean") { failures.push(device.id); continue; }
    const lease=randomUUID();
    const {error:insertError}=await db.from("breaker_observations").upsert({property_device_id:device.id},{onConflict:"property_device_id",ignoreDuplicates:true});
    if(insertError) throw insertError;
    const {data:claimed,error:claimError}=await db.from("breaker_observations")
      .update({lease_token:lease,lease_until:new Date(Date.now()+120000).toISOString()})
      .eq("property_device_id",device.id).lt("lease_until",new Date().toISOString()).select("delivered").maybeSingle();
    if(claimError) throw claimError; if(!claimed) continue;
    try {
      const state=breakerState(live.online,live.online ? await getDeviceStatus(live.id) : []);
      if(!state) {failures.push(device.id);continue;}
      checked++;
      const delivered={...(claimed.delivered as Record<string,string>)};
      const {error:observationError}=await db.from("breaker_observations").update({state,observed_at:new Date().toISOString()}).eq("property_device_id",device.id).eq("lease_token",lease);
      if(observationError) throw observationError;
      for(const [chatId,language] of recipients) {
        if(delivered[chatId]===state) continue;
        // Establish a healthy baseline silently; report an initially abnormal state.
        if(state!=="closed" || delivered[chatId]) {
          const en=language==="en";
          const descriptions:Record<string,string> = en ? {
            offline:"Offline: could be power, Wi-Fi or internet. An outage is not confirmed.",
            open:"Relay open: could be manual switching or a trip; cause not confirmed.",
            fault:"Breaker reports a fault. Check the device in Smart Life; the model's fault code needs verification.",
            closed:"Relay reports closed again. This does not prove supply voltage is present.",
          } : {
            offline:"Sin conexión: puede ser luz, Wi-Fi o internet. No confirma un corte.",
            open:"Relé abierto: puede ser apagado manual o disparo; causa no confirmada.",
            fault:"El breaker reporta una falla. Revisalo en Smart Life; hay que verificar el código de este modelo.",
            closed:"El relé vuelve a reportar cerrado. Esto no garantiza que haya tensión de red.",
          };
          const prop=Array.isArray(device.property)?device.property[0]:device.property;
          const response=await sendTelegramMessage({token,chatId,text:`<b>${escapeHtml(prop?.name ?? "—")} · ${escapeHtml(device.tuya_device_name ?? live.name)}</b>\n${descriptions[state]}`,parseMode:"HTML"});
          if(!response) {failures.push(device.id);continue;} sent++;
        }
        delivered[chatId]=state;
        const {error:saveError}=await db.from("breaker_observations").update({delivered}).eq("property_device_id",device.id).eq("lease_token",lease);
        if(saveError) throw saveError;
      }
    } catch {failures.push(device.id);}
    finally {
      const {error:releaseError}=await db.from("breaker_observations").update({lease_until:new Date(0).toISOString(),lease_token:null}).eq("property_device_id",device.id).eq("lease_token",lease);
      if(releaseError) throw releaseError;
    }
  }
  if(failures.length) throw new Error(`Breaker monitoring incomplete: ${new Set(failures).size} devices; ${sent} notifications sent`);
  return {checked,sent};
}
