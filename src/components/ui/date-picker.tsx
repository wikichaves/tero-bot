"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { format, isValid, parseISO } from "date-fns";
import { enUS, es } from "date-fns/locale";
import { CalendarIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function DatePicker({ id, label, value, onChange, min, unavailable }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  unavailable?: (date: Date) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const locale = useLocale();
  const t = useTranslations("datePicker");
  const parsed = value ? parseISO(value) : undefined;
  const selected = parsed && isValid(parsed) ? parsed : undefined;
  const minimum = min ? parseISO(min) : undefined;

  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={<Button id={id} type="button" variant="outline" aria-label={label}
      className="mt-1 h-9 w-full min-w-0 justify-between rounded px-2 font-normal shadow-none" />}>
      <span className={selected ? "" : "text-muted-foreground"}>{selected ? format(selected, "dd/MM/yyyy") : t("placeholder")}</span>
      <CalendarIcon className="size-4 shrink-0 text-muted-foreground" />
    </PopoverTrigger>
    <PopoverContent align="start" className="w-auto p-0">
      <Calendar mode="single" autoFocus className="[--cell-size:--spacing(9)]" selected={selected} defaultMonth={selected ?? minimum}
        locale={locale.startsWith("es") ? es : enUS} captionLayout="dropdown"
        startMonth={new Date(2000, 0)} endMonth={new Date(2200, 11)}
        disabled={date => !!((minimum && date < minimum) || unavailable?.(date))}
        onSelect={date => {
          if (date) {
            onChange(format(date, "yyyy-MM-dd"));
            setOpen(false);
          }
        }} />
      {unavailable && <p className="px-3 pb-3 text-xs text-muted-foreground">{t('unavailableHint')}</p>}
    </PopoverContent>
  </Popover>;
}
