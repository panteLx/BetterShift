"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "@/lib/motion";

interface Period {
  /** Which unit is paged; switching it is a view change, not a page turn */
  unit: "month" | "week";
  /** Sortable start of the period, its sign against the previous one gives the direction */
  start: number;
}

/**
 * Lets the calendar glide in from the side it was paged to. Animates the
 * wrapper in place, so the grids keep their measured size and never remount.
 */
export function usePeriodMotion(ref: RefObject<HTMLElement | null>, { unit, start }: Period): void {
  const previous = useRef<Period | null>(null);
  const running = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = { unit, start };
    if (!last || last.unit !== unit || last.start === start) return;

    const element = ref.current;
    running.current?.cancel();
    if (!element || prefersReducedMotion()) return;

    const slide = start > last.start ? "24px" : "-24px";
    // No end keyframe: it runs to the element's own values, such as the offline dimming
    running.current = element.animate([{ opacity: 0, translate: `${slide} 0` }], {
      duration: 280,
      easing: "cubic-bezier(0.2, 0, 0, 1)",
    });
  }, [ref, unit, start]);
}
