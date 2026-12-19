"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { WEEKDAY_ORDER, MAX_RANGE_DATES } from "@/lib/shift-range";
import { isTypingTarget } from "@/hooks/useStampShortcuts";

const WEEKDAY_KEYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

interface RangeStampBarProps {
  pick: { start?: string; end?: string };
  weekdays: number[];
  onWeekdaysChange: (next: number[]) => void;
  /** Shifts that Create would add: days in the span times armed presets */
  count: number;
  /** Days in the span after the weekday filter */
  dayCount: number;
  onConfirm: () => void;
  onCancel: () => void;
  busy: boolean;
  /** Both sit in the page flow so no calendar day is covered; desktop leaves room for the floating stamp dock below */
  variant: "desktop" | "phone";
}

/** Second step of range stamping: weekday filter, summary and Create/Cancel for the picked span. */
export function RangeStampBar({
  pick,
  weekdays,
  onWeekdaysChange,
  count,
  dayCount,
  onConfirm,
  onCancel,
  busy,
  variant,
}: RangeStampBarProps) {
  const t = useTranslations();
  const complete = !!pick.start && !!pick.end;
  const tooMany = dayCount > MAX_RANGE_DATES;
  const canCreate = complete && dayCount > 0 && !tooMany && !busy;

  // Escape works like Cancel (first press drops a pending pick, the next leaves range mode);
  // capture phase + stopImmediatePropagation keeps it from also disarming the presets
  // (useStampShortcuts listens on the same window).
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Like the stamp shortcuts: a typing field or an open dialog/sheet owns Escape
      if (isTypingTarget(event.target)) return;
      if (document.querySelector("[role='dialog'][data-state='open']")) return;
      event.stopImmediatePropagation();
      onCancel();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onCancel]);

  const toggle = (day: number) =>
    onWeekdaysChange(
      weekdays.includes(day) ? weekdays.filter((d) => d !== day) : [...weekdays, day]
    );

  return (
    <div
      role="group"
      className={cn(
        "flex flex-wrap items-center gap-2 border-line bg-surface-panel text-[12.5px] text-fg-secondary",
        variant === "desktop"
          ? "mx-[18px] mb-[62px] mt-2 self-center rounded-xl border px-3 py-2 shadow-dock"
          : "border-t px-3 py-2"
      )}
    >
      <span className="font-medium text-fg-strong">
        {!pick.start
          ? t("calendarView.rangeHintStart")
          : !pick.end
            ? t("calendarView.rangeHintEnd")
            : tooMany
              ? t("calendarView.rangeTooMany")
              : t("calendarView.rangeSummary", { count })}
      </span>
      <div className="flex gap-1" role="group" aria-label={t("calendarView.rangeWeekdays")}>
        {WEEKDAY_ORDER.map((day) => {
          const on = weekdays.includes(day);
          return (
            <button
              key={day}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(day)}
              className={cn(
                "h-7 min-w-7 rounded-md border px-1.5 text-[11.5px] font-semibold transition-colors",
                on
                  ? "border-brand bg-brand-soft text-brand-ink"
                  : "border-line text-fg-tertiary hover:bg-surface-sunken"
              )}
            >
              {t(`calendarView.weekdayShort.${WEEKDAY_KEYS[day]}`)}
            </button>
          );
        })}
      </div>
      <div className="ml-auto flex gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          className="h-8 rounded-lg px-3 font-medium text-fg-secondary hover:bg-surface-sunken"
        >
          {t("calendarView.rangeCancel")}
        </button>
        <button
          type="button"
          disabled={!canCreate}
          onClick={onConfirm}
          className="h-8 rounded-lg bg-brand px-3 font-semibold text-white disabled:opacity-40"
        >
          {t("calendarView.rangeCreate")}
        </button>
      </div>
    </div>
  );
}
