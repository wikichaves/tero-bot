"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { searchRecords } from "@/app/search/actions";
import { normalize, searchTerm, type Hit } from "@/app/search/policy";

export function CommandSearch({
  pages,
  localOnly = false,
}: {
  pages: Hit[];
  localOnly?: boolean;
}) {
  const t = useTranslations("quickSearch");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [response, setResponse] = useState<{
    query: string;
    hits: Hit[];
    failed?: boolean;
  }>();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const remote = !localOnly && !!searchTerm(query);
  const pending = remote && response?.query !== query;
  const results = pages
    .filter((p) =>
      normalize(p.title + " " + p.group).includes(normalize(query)),
    )
    .concat(remote && response?.query === query ? response.hits : []);
  const active = Math.min(index, Math.max(0, results.length - 1));

  function toggle(next: boolean) {
    setOpen(next);
    setIndex(0);
    setQuery("");
    setResponse(undefined);
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k" &&
        !e.repeat
      ) {
        e.preventDefault();
        toggle(!open);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [open]);
  useEffect(() => {
    if (!open || !remote) return;
    let ignore = false;
    const timer = setTimeout(() => {
      searchRecords(query)
        .then((result) => {
          if (!ignore) setResponse({ query, ...result });
        })
        .catch(() => {
          if (!ignore) setResponse({ query, hits: [], failed: true });
        });
    }, 280);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [open, query, remote]);
  useEffect(() => {
    if (open)
      document
        .getElementById(id + active)
        ?.scrollIntoView({ block: "nearest" });
  }, [id, active, open, query, results.length]);

  function go(hit: Hit) {
    toggle(false);
    const mobile = hit.href.includes("#user-")
      ? "(max-width: 47.99rem)"
      : "(max-width: 39.99rem)";
    const href = window.matchMedia(mobile).matches
      ? hit.href.replace(/#(user|task)-/, "#mobile-$1-")
      : hit.href;
    router.push(href);
  }
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger
        aria-label={t("title")}
        aria-keyshortcuts="Meta+k Control+k"
        title={t("title") + " (⌘K / Ctrl+K)"}
        className="inline-flex size-9 shrink-0 items-center justify-center gap-2 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground xl:w-auto xl:border xl:px-2"
      >
        <Search className="size-4" />
        <span className="hidden text-sm xl:inline">{t("title")}</span>
        <kbd className="hidden rounded bg-muted px-1 text-xs xl:inline">
          ⌘ K
        </kbd>
      </DialogTrigger>
      <DialogContent
        initialFocus={input}
        className="gap-0 overflow-hidden p-0 sm:max-w-xl"
      >
        <DialogTitle className="sr-only">{t("title")}</DialogTitle>
        <div className="flex items-center gap-3 border-b px-4 pr-12">
          <Search className="size-5 shrink-0 text-muted-foreground" />
          <input
            ref={input}
            type="text"
            autoComplete="off"
            maxLength={80}
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            aria-controls={id}
            aria-label={t("title")}
            aria-activedescendant={results.length ? id + active : undefined}
            value={query}
            placeholder={t("placeholder")}
            className="h-14 w-full min-w-0 bg-transparent text-base outline-none"
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || !results.length) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setIndex(
                  (active + (e.key === "ArrowDown" ? 1 : -1) + results.length) %
                    results.length,
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(results[active]);
              }
            }}
          />
        </div>
        <div className="max-h-[54dvh] overflow-y-auto overscroll-contain p-2">
          <div role="listbox" id={id} aria-label={t("title")}>
            {results.map((hit, i) => (
              <div key={i} role="presentation">
                {results[i - 1]?.group !== hit.group && (
                  <div
                    aria-hidden
                    className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground"
                  >
                    {hit.group}
                  </div>
                )}
                <div
                  id={id + i}
                  role="option"
                  aria-selected={active === i}
                  aria-label={[hit.group, hit.title, hit.detail]
                    .filter(Boolean)
                    .join(" · ")}
                  onPointerMove={(e) => {
                    if (e.pointerType === "mouse") setIndex(i);
                  }}
                  onClick={() => go(hit)}
                  className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 aria-selected:bg-accent aria-selected:text-accent-foreground"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{hit.title}</div>
                    {hit.detail && (
                      <div className="truncate text-xs text-muted-foreground">
                        {hit.detail}
                      </div>
                    )}
                  </div>
                  {active === i && <ArrowUpRight className="size-4 shrink-0" />}
                </div>
              </div>
            ))}
          </div>
          <div role="status" className="p-3 text-muted-foreground empty:hidden">
            {pending
              ? t("loading")
              : remote && response?.failed
                ? t("failed")
                : !results.length
                  ? t("empty")
                  : null}
          </div>
        </div>
        <div className="hidden border-t px-5 py-3 text-xs text-muted-foreground sm:block">
          {t("keys")}
        </div>
      </DialogContent>
    </Dialog>
  );
}
