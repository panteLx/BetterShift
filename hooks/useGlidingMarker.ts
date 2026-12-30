"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

// The layout effect is a no-op on the server; React would warn about it there
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Moves one marker element behind the active item of a list, so a selection
 * glides instead of jumping. The active item carries `data-marker-active`, the
 * list is the positioned ancestor. Only a changed `activeKey` animates; first
 * placement and resizes snap.
 */
export function useGlidingMarker<L extends HTMLElement>(activeKey: string | null | undefined) {
  const listRef = useRef<L>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const placedKey = useRef<string | null | undefined>(undefined);
  const placedBox = useRef("");

  const place = useCallback((animate: boolean) => {
    const marker = markerRef.current;
    if (!marker) return;
    // Offsets, not client rects: a dialog may still be scaling in
    const item = listRef.current?.querySelector<HTMLElement>("[data-marker-active]");
    const box = item
      ? `${item.offsetLeft} ${item.offsetTop} ${item.offsetWidth} ${item.offsetHeight}`
      : "";
    // An unchanged target must not cut a running glide short
    if (box === placedBox.current) return;
    const hadBox = placedBox.current !== "";
    placedBox.current = box;

    marker.style.opacity = item ? "1" : "0";
    if (!item) return;
    marker.style.transitionProperty = animate && hadBox ? "translate, width, height" : "none";
    marker.style.translate = `${item.offsetLeft}px ${item.offsetTop}px`;
    marker.style.width = `${item.offsetWidth}px`;
    marker.style.height = `${item.offsetHeight}px`;
  }, []);

  // Every render: a label may have changed its width without the key changing
  useIsomorphicLayoutEffect(() => {
    place(placedKey.current !== undefined && placedKey.current !== activeKey);
    placedKey.current = activeKey;
  });

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new ResizeObserver(() => place(false));
    observer.observe(list);
    for (const child of list.children) {
      if (child !== markerRef.current) observer.observe(child);
    }
    return () => observer.disconnect();
  }, [place]);

  return { listRef, markerRef };
}

/** Shared by every marker; size and position come from the hook. */
export const markerClass =
  "pointer-events-none absolute left-0 top-0 opacity-0 duration-(--dur-base) ease-(--ease-smooth)";
