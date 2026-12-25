"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Pencil, Check, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatAgendaTime } from "./agenda-time-format";
import { saveAgendaTime } from "./actions";

export function AgendaTime({ internal = false, id, arrival, time }: {
  internal?: boolean; id: string; arrival: boolean; time: string | null;
}) {
  const t = useTranslations("dashboard");
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const label = t(arrival ? "checkInLabel" : "checkOutLabel");
  const value = time?.slice(0, 5) || (arrival ? "16:00" : "");
  if (!editing) return (
    <button type="button" onClick={() => setEditing(true)}
      className="ml-2 inline-flex items-center gap-1 text-muted-foreground hover:text-foreground lg:ml-0 lg:flex">
      <span className="sr-only">{label}: </span>
      {value ? formatAgendaTime(value) : t("setTime")}
      <Pencil className="size-3" aria-hidden />
    </button>
  );
  return (
    <form className="mt-1 grid justify-items-start" onSubmit={(event) => {
      event.preventDefault();
      const next = String(new FormData(event.currentTarget).get("time"));
      if (next === time) return setEditing(false);
      start(async () => {
        const result = await saveAgendaTime({
          internal, id, previous: time, time: next, field: arrival ? "check_in_time" : "check_out_time",
        }).catch(() => "failed");
        if (result === "failed") { toast.error(t("noteError")); return; }
        if (result === "warning") toast.warning(t("alarmResetError"));
        setEditing(false);
      });
    }}>
      <input type="time" name="time" aria-label={label} autoFocus required
        defaultValue={value} disabled={pending} className="w-full max-w-32 rounded-md border p-1" />
      <div>
        <Button type="submit" size="icon" variant="ghost" disabled={pending} aria-label={t("saveNote")}><Check /></Button>
        <Button type="button" size="icon" variant="ghost" disabled={pending} aria-label={t("cancelNote")}
          onClick={() => setEditing(false)}><X /></Button>
      </div>
    </form>
  );
}
