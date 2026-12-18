import { useState, useCallback, useRef, useEffect } from "react";
import { isSameDay } from "date-fns";
import { ShiftFormData } from "@/components/shift-sheet";
import { ShiftWithCalendar } from "@/lib/types";
import { ShiftPreset } from "@/lib/db/schema";
import { formatDateToLocal, toLocalDate } from "@/lib/date-utils";
import type { TimeRange } from "@/lib/time-ranges";
import type { BulkShiftsInput, BulkShiftsResult } from "@/hooks/useShifts";

interface UseShiftActionsProps {
  shifts: ShiftWithCalendar[];
  presets: (ShiftPreset & { segments?: TimeRange[] })[];
  createShift: (data: ShiftFormData) => Promise<ShiftWithCalendar>;
  createShiftsBulk: (input: BulkShiftsInput) => Promise<BulkShiftsResult>;
  deleteShift: (id: string) => Promise<void>;
  onStatsRefresh?: () => void;
}

export function useShiftActions({
  shifts,
  presets,
  createShift,
  createShiftsBulk,
  deleteShift,
}: UseShiftActionsProps) {
  const [togglingDates, setTogglingDates] = useState<Set<string>>(new Set());
  const togglingDatesRef = useRef(togglingDates);

  // Keep ref in sync with state
  useEffect(() => {
    togglingDatesRef.current = togglingDates;
  }, [togglingDates]);

  const handleShiftSubmit = useCallback(
    async (formData: ShiftFormData) => {
      try {
        await createShift(formData);
      } catch (error) {
        console.error("Failed to create shift:", error);
      }
    },
    [createShift]
  );

  const handleDeleteShift = useCallback(
    async (id: string) => {
      try {
        await deleteShift(id);
      } catch (error) {
        console.error("Failed to delete shift:", error);
      }
    },
    [deleteShift]
  );

  const handleAddShift = useCallback(
    async (date: Date | string, presetIds: string[]) => {
      if (presetIds.length === 0) return;

      const targetDate = toLocalDate(date);
      const dateKey = formatDateToLocal(targetDate);

      if (togglingDatesRef.current.has(dateKey)) return;

      setTogglingDates((prev) => new Set(prev).add(dateKey));

      try {
        await Promise.all(
          presetIds.map(async (presetId) => {
            const preset = presets.find((p) => p.id === presetId);
            if (!preset) return;

            const existingShift = shifts.find(
              (shift) =>
                shift.date &&
                isSameDay(shift.date as Date, targetDate) &&
                shift.title === preset.title &&
                shift.startTime === preset.startTime &&
                shift.endTime === preset.endTime
            );

            if (existingShift) {
              try {
                await deleteShift(existingShift.id);
              } catch (error) {
                console.error("Failed to delete shift:", error);
              }
            } else {
              const shiftData: ShiftFormData = {
                date: dateKey,
                startTime: preset.startTime,
                endTime: preset.endTime,
                title: preset.title,
                color: preset.color,
                notes: preset.notes || "",
                presetId: preset.id,
                isAllDay: preset.isAllDay || false,
                segments: preset.segments ?? [],
              };

              try {
                await createShift(shiftData);
              } catch (error) {
                console.error("Failed to create shift:", error);
              }
            }
          })
        );
      } finally {
        setTogglingDates((prev) => {
          const next = new Set(prev);
          next.delete(dateKey);
          return next;
        });
      }
    },
    [shifts, presets, createShift, deleteShift]
  );

  /** Stamps the presets onto every given day in one request; true on success (the hook toasts the outcome). */
  const handleAddRange = useCallback(
    async (presetIds: string[], dates: string[]): Promise<boolean> => {
      if (presetIds.length === 0 || dates.length === 0) return false;
      try {
        await createShiftsBulk({ presetIds, dates });
        return true;
      } catch {
        // The mutation already showed an error toast
        return false;
      }
    },
    [createShiftsBulk]
  );

  return {
    togglingDates,
    handleAddRange,
    handleShiftSubmit,
    handleDeleteShift,
    handleAddShift,
  };
}
