"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

export function ComparisonScroll({ children, label, focusToday }: {
  children: ReactNode;
  label: string;
  focusToday: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const region = viewport.current;
    if (!region || !focusToday) return;
    const today = region.querySelector('th[aria-current="date"]');
    const fixed = region.querySelector("thead th:first-child");
    if (!today || !fixed) return;

    // Keep yesterday for context when there is enough room for upcoming days.
    const day = today.getBoundingClientRect();
    const column = fixed.getBoundingClientRect();
    const context = region.clientWidth - column.width >= 4 * day.width ? day.width : 0;
    region.scrollLeft += day.left - column.right - context;
  }, [focusToday]);

  return (
    <div ref={viewport} tabIndex={0} role="region" aria-label={label}
      className="max-w-full overflow-x-auto overscroll-x-contain rounded-xl border focus-visible:outline-ring">
      {children}
    </div>
  );
}
