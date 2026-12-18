import { addDays } from "date-fns";
import { formatDateToLocal, parseLocalDate } from "@/lib/date-utils";

/** Upper bound of days a single range request may cover. */
export const MAX_RANGE_DATES = 366;

/** Weekdays Monday to Sunday, as `Date#getDay()` values. */
export const WEEKDAY_ORDER: readonly number[] = [1, 2, 3, 4, 5, 6, 0];

/** Orders two local `YYYY-MM-DD` strings so `start <= end` (lexicographic order matches date order). */
export function normalizeRange(a: string, b: string): { start: string; end: string } {
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

/**
 * Every local day from start to end (inclusive, ascending, either order of arguments)
 * whose weekday is in `weekdays`. Steps by calendar day, so DST changes cannot skip or repeat a day.
 */
export function expandRange(start: string, end: string, weekdays: readonly number[]): string[] {
  const { start: from, end: to } = normalizeRange(start, end);
  const allowed = new Set(weekdays);
  const days: string[] = [];
  for (let day = parseLocalDate(from); formatDateToLocal(day) <= to; day = addDays(day, 1)) {
    if (allowed.has(day.getDay())) days.push(formatDateToLocal(day));
  }
  return days;
}

/** A pending range as the grids draw it: `end` is unset while only the first day is picked. */
export interface RangeSelection {
  start: string;
  end?: string;
  weekdays: readonly number[];
}

/**
 * Whether the day is part of the selection. With only a start picked just that day counts;
 * once both ends are set the weekday filter applies, so unchecked days stay unmarked.
 */
export function isDayInRange(
  selection: RangeSelection | undefined,
  key: string,
  weekday: number
): boolean {
  if (!selection) return false;
  if (!selection.end) return key === selection.start;
  const { start, end } = normalizeRange(selection.start, selection.end);
  return key >= start && key <= end && selection.weekdays.includes(weekday);
}
