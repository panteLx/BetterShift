"use client";

import { useCallback, useSyncExternalStore } from "react";
import { AVAILABLE_VIEW_MODES, type CalendarViewMode } from "@/lib/view-settings";

export { AVAILABLE_VIEW_MODES };
export type { CalendarViewMode };

// Per-device like the view-setting keys in useViewSettings.ts, never synced to the account
const STORAGE_KEY = "calendar-view-mode";
const CHANGE_EVENT = "calendar-view-mode-change";

// Keeps the choice for the session when storage is unavailable (private mode)
let memory: CalendarViewMode | null = null;

/** The device's own choice, or null while this device has not picked a view yet. */
function readMode(): CalendarViewMode | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY) as CalendarViewMode | null;
    // No stored value yet (or invalid) — fall back to the session's in-memory choice
    return stored && AVAILABLE_VIEW_MODES.includes(stored) ? stored : memory;
  } catch {
    return memory;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/**
 * Own choice on this device → `fallback` (the calendar's default view) → "month".
 * Only an explicit switch is stored, so a default set later still reaches everyone who never switched.
 */
export function useCalendarViewMode(fallback: CalendarViewMode = "month") {
  // The server snapshot keeps the first client render identical to SSR
  const own = useSyncExternalStore(subscribe, readMode, () => null);
  const mode = own ?? fallback;
  const setMode = useCallback((next: CalendarViewMode) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      memory = next;
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  return [mode, setMode] as const;
}
