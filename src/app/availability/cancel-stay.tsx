"use client";

import { DialogClose } from "@/components/ui/dialog";
import { useRef, useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cancelStay, type CancelTarget } from "./cancel-action";

export function CancelStay({target, summary}: {target: CancelTarget; summary: string}) {
  const es = useLocale().startsWith("es");
  const close = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [pending, run] = useTransition();
  const label = es ? "Cancelar reserva" : "Cancel reservation";
  return <>
    <DialogClose ref={close} hidden aria-hidden="true" tabIndex={-1} />
    <Button type="button" variant="ghost" className="text-destructive" disabled={pending}
      onClick={() => {
        const note = es
          ? "Solo se cancela en tero.bot. Los bloqueos independientes se mantienen. No se avisa al huésped."
          : "Only cancels in tero.bot. Separate blocks remain. The guest will not be notified.";
        if (!window.confirm([label + "?", summary, note].join("\n\n"))) return;
        setFailed(false);
        run(async () => {
          try {
            if (await cancelStay(target)) { close.current?.click(); router.refresh(); return; }
          } catch { /* show a retryable error */ }
          setFailed(true);
        });
      }}>{pending ? (es ? "Cancelando…" : "Cancelling…") : label}</Button>
    {failed && <p role="alert" className="text-sm text-destructive">{es
      ? "No se pudo confirmar la cancelación. Actualizá el calendario."
      : "Could not confirm cancellation. Refresh the calendar."}</p>}
  </>;
}
