"use client";

import { useState } from "react";
import Image from "next/image";
import { Building2 } from "lucide-react";
import { propertyThumbnailUrl } from "@/lib/properties/thumbnails";
import { cn } from "@/lib/utils";

/**
 * Thumbnail or placeholder for a property. Uses the convention-based URL
 * (`property-thumbnails/<id>`) and falls back to a building icon when the
 * underlying file doesn't exist (the bucket returns 404 → onError).
 *
 * Sizes are in rem so the bumped html font-size scales them too.
 */
export function PropertyThumb({
  propertyId,
  cacheBuster,
  size = "sm",
  alt = "",
  className,
  eager = false,
}: {
  propertyId: string;
  /** Any string that changes when the thumbnail does — e.g. the file's
   *  updated_at, or a manually-bumped revision number. */
  cacheBuster?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "cover";
  alt?: string;
  className?: string;
  eager?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = propertyThumbnailUrl(propertyId, cacheBuster);
  const dimClass = {
    xs: "h-6 w-6",
    sm: "h-18 w-18", // doubled from h-9 — used in /admin/properties list
    md: "h-14 w-14",
    lg: "h-24 w-24",
    cover: "aspect-video w-full",
  }[size];
  const iconClass = {
    xs: "h-3 w-3",
    sm: "h-8 w-8", // doubled with the dim
    md: "h-6 w-6",
    lg: "h-10 w-10",
    cover: "h-10 w-10",
  }[size];

  if (!url || failedUrl === url) {
    return (
      <div
        className={cn(dimClass, "flex shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground", className)}
        aria-hidden="true"
      >
        <Building2 className={iconClass} />
      </div>
    );
  }

  return (
    <div className={cn(dimClass, "relative shrink-0 overflow-hidden rounded-md", className)}>
      <Image src={url} alt={alt} fill loading={eager ? "eager" : "lazy"}
        sizes={size === "cover" ? "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 600px" : size === "xs" ? "32px" : size === "sm" ? "96px" : size === "md" ? "64px" : "112px"}
        className="object-cover" onError={() => setFailedUrl(url)} />
    </div>
  );
}
