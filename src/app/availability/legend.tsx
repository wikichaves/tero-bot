import { useTranslations } from "next-intl";

export const occupiedColors = {
  reservation: "bg-foreground text-background",
  block: "bg-muted text-foreground",
};

const swatches = {
  available: "bg-status-ok/30",
  reservation: occupiedColors.reservation,
  block: occupiedColors.block + " border",
  unknown: "border border-dashed border-status-warning",
};

export function AvailabilityLegend() {
  const t = useTranslations("availability");
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
      {(["available", "reservation", "block", "unknown"] as const).map(status => (
        <span key={status} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`size-3 rounded-sm ${swatches[status]}`} />
          {t(status)}
        </span>
      ))}
    </div>
  );
}
