"use client";

import { useEffect, useMemo, useState } from "react";
import { diffShifts, type ShiftMotion } from "@/lib/shift-presence";
import type { ShiftWithCalendar } from "@/lib/types";

// Past the CSS durations (--dur-base for enter, --dur-fast for leave) in globals.css
const ENTER_MS = 300;
const LEAVE_MS = 120;

export interface ShiftPresence {
  /** The current shifts plus those still fading out */
  shifts: ShiftWithCalendar[];
  motion: Map<string, ShiftMotion>;
  /** React key that survives the server's id replacing the optimistic one */
  keyOf: (id: string) => string;
}

interface State {
  scope: string;
  ready: boolean;
  source: ShiftWithCalendar[];
  entering: Set<string>;
  leaving: ShiftWithCalendar[];
  aliases: Map<string, string>;
}

const baseline = (scope: string, ready: boolean, source: ShiftWithCalendar[]): State => ({
  scope,
  ready,
  source,
  entering: new Set(),
  leaving: [],
  aliases: new Map(),
});

function advance(state: State, source: ShiftWithCalendar[]): State {
  const diff = diffShifts(state.source, source);
  const ids = new Set(source.map((shift) => shift.id));

  const aliases = diff.renamed.size > 0 ? new Map(state.aliases) : state.aliases;
  // Kept identical when nothing changed, so the clean-up timers are not restarted by every refetch
  let entering = state.entering;
  if (diff.entering.size > 0 || diff.renamed.size > 0) {
    entering = new Set([...state.entering, ...diff.entering]);
    for (const [id, previousId] of diff.renamed) {
      aliases.set(id, aliases.get(previousId) ?? previousId);
      if (entering.delete(previousId)) entering.add(id);
    }
  }

  const back = state.leaving.some((shift) => ids.has(shift.id));
  const leaving =
    diff.leaving.length > 0 || back
      ? [...state.leaving.filter((shift) => !ids.has(shift.id)), ...diff.leaving]
      : state.leaving;

  return { ...state, source, entering, leaving, aliases };
}

/**
 * Decides which shifts pop in and which fade out. A new `scope` (another
 * calendar or filter) and lists that are still loading start over silently.
 */
export function useShiftPresence(
  shifts: ShiftWithCalendar[],
  scope: string,
  ready: boolean
): ShiftPresence {
  const [state, setState] = useState(() => baseline(scope, ready, shifts));

  // Adjusted during render so a new shift never shows up for a frame without its motion.
  // A query without data hands out a fresh [] each time, which must not loop.
  let current = state;
  if (state.scope !== scope || state.ready !== ready) {
    current = baseline(scope, ready, shifts);
  } else if (state.source !== shifts && (state.source.length > 0 || shifts.length > 0)) {
    current = ready ? advance(state, shifts) : baseline(scope, ready, shifts);
  }
  if (current !== state) setState(current);

  const { entering, leaving } = current;
  useEffect(() => {
    if (entering.size === 0) return;
    const timer = setTimeout(
      () => setState((s) => (s.entering === entering ? { ...s, entering: new Set() } : s)),
      ENTER_MS
    );
    return () => clearTimeout(timer);
  }, [entering]);
  useEffect(() => {
    if (leaving.length === 0) return;
    const timer = setTimeout(
      () => setState((s) => (s.leaving === leaving ? { ...s, leaving: [] } : s)),
      LEAVE_MS
    );
    return () => clearTimeout(timer);
  }, [leaving]);

  const { source, aliases } = current;
  return useMemo(() => {
    const motion = new Map<string, ShiftMotion>();
    for (const id of entering) motion.set(id, "enter");
    for (const shift of leaving) motion.set(shift.id, "leave");
    return {
      shifts: leaving.length > 0 ? [...source, ...leaving] : source,
      motion,
      keyOf: (id) => aliases.get(id) ?? id,
    };
  }, [source, entering, leaving, aliases]);
}
