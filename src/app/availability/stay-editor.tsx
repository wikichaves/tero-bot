"use client";

import { useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { StayLabel } from "./occupancy";
import { saveStay } from "./convert";

export function StayEditor({property,start,end,stay}: {
  property:string; start:string; end:string; stay?:StayLabel;
}) {
  const t = useTranslations("availability.stayInfo");
  const [editing,setEditing] = useState(false);
  const [direct,setDirect] = useState(stay?.stay_type==="direct");
  const [failed,setFailed] = useState(false);
  const [pending,run] = useTransition();
  const close = useRef<HTMLButtonElement>(null);

  if (!editing) return <Button onClick={()=>setEditing(true)}>{t(stay ? "edit" : "convert")}</Button>;
  return <form className="grid grid-cols-2 gap-3 border-t pt-3 text-sm [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1"
    onSubmit={event=>{
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const revert = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("name")==="revert";
      if (revert) {
        if (!confirm(t("confirm"))) return;
        data.set("revert","yes");
      }
      setFailed(false);
      run(async()=>{
        try {
          const file = data.get("photo");
          if (!revert && file instanceof File && file.size>800000) {
            const image = await createImageBitmap(file);
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 512;
            const side = Math.min(image.width,image.height);
            canvas.getContext("2d")!.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,512,512);
            image.close();
            const blob = await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",0.85));
            if (!blob) throw new Error();
            data.set("photo",blob,"photo.jpg");
          }
          if (revert) data.delete("photo");
          if (await saveStay(property,stay?.agenda_id ?? null,data)) close.current?.click();
          else setFailed(true);
        } catch { setFailed(true); }
      });
    }}>
    <label className="col-span-2">{t("type")}
      <select className="rounded-md border bg-background p-2" name="stay_type" value={direct?"direct":"internal"} onChange={e=>setDirect(e.target.value==="direct")}>
        <option value="internal">{t("internal")}</option><option value="direct">{t("direct")}</option>
      </select>
    </label>
    <label className="col-span-2">{t("name")}<Input name="label" required maxLength={200} defaultValue={stay?.label}/></label>
    <label className="col-span-2">{t("photo")}<Input type="file" name="photo" accept="image/jpeg,image/png,image/webp"/></label>
    {(["start","end"] as const).map(k=><label key={k}>{t(k)}<Input type="date" required name={k} min={start} max={end} readOnly={!!stay} defaultValue={k==="start"?start:end}/></label>)}
    {(["check_in_time","check_out_time"] as const).map(k=><label key={k}>{t(k)}<Input type="time" name={k} required defaultValue={stay?.[k]?.slice(0,5) ?? (k==="check_in_time"?"16:00":"10:00")}/></label>)}
    <div className="col-span-2 grid grid-cols-3 gap-2">
      {(["guest_adults","guest_children","guest_infants"] as const).map(k=><label key={k}>{t(k)}<Input name={k} type="number" min={k==="guest_adults"?1:0} max={100} required defaultValue={stay?.[k] ?? (k==="guest_adults"?1:0)}/></label>)}
    </div>
    {direct && <>
      <label>{t("amount")}<Input type="number" name="amount" min="0" step="0.01" defaultValue={stay?.amount ?? ""}/></label>
      <label>{t("currency")}<select className="rounded-md border bg-background p-2" name="currency" defaultValue={stay?.currency ?? "USD"}>
        {["USD","UYU","ARS"].map(code=><option key={code}>{code}</option>)}
      </select></label>
    </>}
    <label className="col-span-2">{t("notes")}<textarea className="rounded-md border p-2" name="notes" maxLength={4000} defaultValue={stay?.notes ?? ""}/></label>
    {failed && <p role="alert" className="col-span-2 text-destructive">{t("failed")}</p>}
    <DialogClose ref={close} disabled={pending} render={<Button type="button" variant="outline"/>}>{t("cancel")}</DialogClose>
    <Button disabled={pending} type="submit">{t("save")}</Button>
    {stay?.block_origin && !stay.missing_block && <Button className="col-span-2" type="submit" formNoValidate name="revert" disabled={pending} variant="ghost">{t("revert")}</Button>}
  </form>;
}
