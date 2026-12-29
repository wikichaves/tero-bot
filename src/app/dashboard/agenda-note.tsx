"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Highlight } from "./agenda-highlight";
import { StickyNote } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { saveAgendaNote } from "./actions";

export function AgendaNote({ query, internal = false, id, notes }: { query: string; internal?: boolean; id: string; notes: string | null }) {
  const t = useTranslations("dashboard");
  const [edit, setEdit] = useState<{ previous: string | null } | null>(null);
  const [pending, start] = useTransition();
  const internalT = useTranslations("reservationsPage");
  const text = internal ? notes : notes?.replace(/^Airbnb reservation: H[A-Z0-9]{6,12}$/, "");
  return (
    <div className="col-span-full min-w-0 lg:col-span-1">
      {edit ? (
        <form className="grid gap-2" onSubmit={(event) => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get("note") ?? "");
          start(async () => {
            const saved = await saveAgendaNote(id, edit.previous, value, internal).catch(() => false);
            if (saved) setEdit(null);
            else toast.error(t("noteError"));
          });
        }}>
          <p className="text-xs text-muted-foreground">{t("staffNoteHint")}</p>
          <textarea autoFocus name="note" rows={2} maxLength={2000} disabled={pending}
            defaultValue={text ?? ""} aria-label={t("internalNote")} placeholder={t("internalNote")}
            className="w-full rounded-md border bg-transparent p-2 text-sm" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending} type="submit">{t("saveNote")}</Button>
            <Button size="sm" disabled={pending} type="button" variant="ghost"
              onClick={() => setEdit(null)}>{t("cancelNote")}</Button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setEdit({ previous: notes })}
          className="flex max-w-full items-start gap-2 text-left text-xs text-muted-foreground hover:text-foreground">
          <StickyNote className="size-4 shrink-0" aria-hidden />
          <span className="line-clamp-3 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]"><Highlight query={query} exact text={internal ? [internalT("internal"), text].filter(Boolean).join(" · ") : text || t("addNote")} /></span>
        </button>
      )}
    </div>
  );
}
