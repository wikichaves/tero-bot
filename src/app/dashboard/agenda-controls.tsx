"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { List, LogIn, LogOut, LoaderCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { CardTitle } from "@/components/ui/card";
import { agendaUrl } from "./agenda-url";

export function AgendaControls({ query, filter, children }: {
  query: string;
  filter: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("dashboard");
  const router = useRouter();
  const [value, setValue] = useState(query);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  function search(term: string) {
    clearTimeout(timer.current);
    startTransition(() => router.replace(agendaUrl(filter, term.trim()), { scroll: false }));
  }

  return (
    <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>{t("nextStaysTitle")}</CardTitle>
          <nav aria-label={t("nextStaysTitle")} className="grid w-full grid-cols-3 rounded-xl bg-muted p-1 sm:ml-auto sm:w-auto">
            {([
              ["all", List, t("agendaAll")],
              ["check_in", LogIn, t("checkInLabel")],
              ["check_out", LogOut, t("checkOutLabel")],
            ] as const).map(([kind, Icon, label]) => (
              <Link key={kind} href={agendaUrl(kind, value.trim())} title={label} prefetch={false}
                onNavigate={() => clearTimeout(timer.current)}
                scroll={false} replace aria-current={filter === kind ? "page" : undefined}
                className="flex min-h-11 items-center justify-center gap-2 rounded-lg px-1 py-2 text-sm sm:min-h-0 font-medium text-muted-foreground hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm sm:px-3">
                <Icon className="size-5 shrink-0 sm:size-4" aria-hidden />
                <span className="sr-only sm:not-sr-only">{label}</span>
              </Link>
            ))}
          </nav>
          {children}
        </div>
        <form role="search" action="/dashboard" className="flex items-center gap-2"
          onSubmit={event => { event.preventDefault(); search(value); }}>
          {filter !== "all" && <input type="hidden" name="kind" value={filter} />}
          <Input ref={input} type="search" name="q" maxLength={100} value={value}
            aria-label={t("agendaSearch")} placeholder={t("agendaSearch")} className="min-w-0 sm:max-w-md"
            onChange={event => {
              const next = event.target.value;
              setValue(next);
              clearTimeout(timer.current);
              if (!next.trim()) search("");
              else timer.current = setTimeout(() => search(next), 300);
            }} />
          {pending && <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin" />}
          {value && <button type="button" className="text-sm underline" onClick={() => {
            setValue("");
            search("");
            input.current?.focus();
          }}>{t("agendaClear")}</button>}
        </form>
    </>
  );
}
