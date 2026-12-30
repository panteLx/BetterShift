import { formatDateToLocal } from "@/lib/date-utils";
import type { ShiftWithCalendar } from "@/lib/types";

export type ShiftMotion = "enter" | "leave";

export interface ShiftDiff {
  /** Ids that are really new */
  entering: Set<string>;
  /** Shifts that are really gone */
  leaving: ShiftWithCalendar[];
  /** New id → old id where the server's row replaced an optimistic one */
  renamed: Map<string, string>;
}

/** What makes two rows the same shift to a viewer, whatever their ids. */
function signature(shift: ShiftWithCalendar): string {
  const day = shift.date ? formatDateToLocal(shift.date) : "";
  return JSON.stringify([
    day,
    shift.startTime,
    shift.endTime,
    shift.isAllDay,
    shift.title,
    shift.color,
  ]);
}

export function diffShifts(prev: ShiftWithCalendar[], next: ShiftWithCalendar[]): ShiftDiff {
  const prevIds = new Set(prev.map((shift) => shift.id));
  const nextIds = new Set(next.map((shift) => shift.id));

  const goneBySignature = new Map<string, ShiftWithCalendar[]>();
  for (const shift of prev) {
    if (nextIds.has(shift.id)) continue;
    const key = signature(shift);
    const list = goneBySignature.get(key);
    if (list) list.push(shift);
    else goneBySignature.set(key, [shift]);
  }

  const entering = new Set<string>();
  const renamed = new Map<string, string>();
  for (const shift of next) {
    if (prevIds.has(shift.id)) continue;
    const twin = goneBySignature.get(signature(shift))?.shift();
    if (twin) renamed.set(shift.id, twin.id);
    else entering.add(shift.id);
  }

  return { entering, leaving: [...goneBySignature.values()].flat(), renamed };
}
