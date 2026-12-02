"use client";

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "bettershift.hideWeekends";
const CHANGE_EVENT = "bettershift:hide-weekends-change";
let memory: boolean | null = null;

function readHideWeekends(): boolean {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "true") return true;
    if (stored === "false") return false;
    return memory ?? false;
  } catch {
    return memory ?? false;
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

export function useHideWeekends() {
  const hideWeekends = useSyncExternalStore(
    subscribe,
    readHideWeekends,
    () => false,
  );

  const setHideWeekends = useCallback((next: boolean) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      memory = next;
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  const toggleHideWeekends = useCallback(() => {
    setHideWeekends(!readHideWeekends());
  }, [setHideWeekends]);

  return [hideWeekends, setHideWeekends, toggleHideWeekends] as const;
}
