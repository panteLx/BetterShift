"use client";

import { markerClass, useGlidingMarker } from "@/hooks/useGlidingMarker";
import { cn } from "@/lib/utils";

interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: React.ReactNode; ariaLabel?: string; badge?: React.ReactNode }[];
  label: string;
  size?: "md" | "lg";
  className?: string;
}

/** Track with at most three segments; a card surface glides under the active one. */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  label,
  size = "md",
  className,
}: SegmentedControlProps<T>) {
  const { listRef, markerRef } = useGlidingMarker<HTMLDivElement>(value);

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      className={cn("relative flex rounded-lg bg-surface-sunken p-[3px]", className)}
    >
      <span
        ref={markerRef}
        data-marker=""
        aria-hidden
        className={cn(markerClass, "rounded-[9px] bg-surface-card shadow-segment dark:bg-control")}
      />
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            data-marker-active={active ? "" : undefined}
            aria-label={option.ariaLabel}
            title={option.ariaLabel}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative flex flex-1 items-center justify-center gap-1.5 rounded-[9px] font-medium",
              size === "lg" ? "h-[34px] text-[13.5px]" : "h-[30px] text-[13px]",
              active
                ? "font-semibold text-fg-strong"
                : "text-fg-secondary hover:text-fg-strong"
            )}
          >
            {option.label}
            {option.badge}
          </button>
        );
      })}
    </div>
  );
}
