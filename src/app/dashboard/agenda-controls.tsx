"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { List, LogIn, LogOut, LoaderCircle, Search, X } from "lucide-react";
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

  const SearchIcon = pending ? LoaderCircle : Search;
  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex items-center justify-between gap-3">
        <CardTitle>{t("nextStaysTitle")}</CardTitle>
        <div inert={pending || value.trim() !== query} className="shrink-0 inert:opacity-50">
          {children}
        </div>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <form role="search" action="/dashboard" className="relative min-w-0 flex-1"
          onSubmit={event => { event.preventDefault(); search(value); }}>
          {filter !== "all" && <input type="hidden" name="kind" value={filter} />}
          <SearchIcon aria-hidden className={`pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground ${pending ? "animate-spin" : ""}`} />
          <Input ref={input} type="search" name="q" maxLength={100} value={value}
            aria-label={t("agendaSearch")} placeholder={t("agendaPlaceholder")}
            className="px-10 sm:text-sm [&::-webkit-search-cancel-button]:hidden"
            onChange={event => {
              const next = event.target.value;
              setValue(next);
              clearTimeout(timer.current);
              if (!next.trim()) search("");
              else timer.current = setTimeout(() => search(next), 300);
            }} />
          {value && (
            <button type="button" aria-label={t("agendaClear")}
              className="absolute top-0 right-0 grid size-10 place-items-center rounded-xl text-muted-foreground hover:text-foreground"
              onClick={() => {
                setValue("");
                search("");
                input.current?.focus();
              }}>
              <X aria-hidden className="size-4" />
            </button>
          )}
        </form>
        <nav aria-label={t("nextStaysTitle")} className="grid w-full grid-cols-3 rounded-xl bg-muted p-1 h-12 sm:h-10 sm:w-auto">
          {([
            ["all", List, t("agendaAll")],
            ["check_in", LogIn, t("checkInLabel")],
            ["check_out", LogOut, t("checkOutLabel")],
          ] as const).map(([kind, Icon, label]) => (
            <Link key={kind} href={agendaUrl(kind, value.trim())} title={label} prefetch={false}
              onNavigate={() => clearTimeout(timer.current)}
              scroll={false} replace aria-current={filter === kind ? "page" : undefined}
              className="flex min-w-0 items-center justify-center gap-2 rounded-lg px-1 text-sm font-medium text-muted-foreground hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm sm:px-2 lg:px-3">
              <Icon className="size-5 shrink-0 sm:size-4" aria-hidden />
              <span className="sr-only sm:not-sr-only">{label}</span>
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
