import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { calendars, shifts, shiftPresets } from "@/lib/db/schema";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { getSessionUser } from "@/lib/auth/sessions";
import { getCalendarAccess } from "@/lib/auth/permissions";
import { rateLimit } from "@/lib/rate-limiter";
import { formatDateToLocal, parseLocalDate } from "@/lib/date-utils";
import { MAX_RANGE_DATES } from "@/lib/shift-range";
import { replaceShiftSegments, withPresetSegments } from "@/lib/shift-time-ranges";
import {
  readPresetCustomFieldValues,
  replaceShiftCustomFieldValues,
  type CustomFieldValueRow,
} from "@/lib/shift-custom-fields";
import type { TimeRange } from "@/lib/time-ranges";
import { logUserAction, type ShiftsBulkCreatedMetadata } from "@/lib/audit-log";

const MAX_PRESETS = 20;

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");

// POST: stamp the given presets onto every given day in one transaction.
// Values always come from the preset rows, never from the request body, so
// this is safe for callers who only hold `stampPreset`.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const calendarId = body?.calendarId;
    if (typeof calendarId !== "string" || !calendarId) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }
    if (!isStringList(body?.presetIds) || !isStringList(body?.dates)) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }
    const presetIds = [...new Set(body.presetIds as string[])];
    const dateKeys = [...new Set(body.dates as string[])].sort();
    if (presetIds.length < 1 || presetIds.length > MAX_PRESETS) {
      return NextResponse.json({ error: "Invalid number of presets" }, { status: 400 });
    }
    if (dateKeys.length < 1 || dateKeys.length > MAX_RANGE_DATES) {
      return NextResponse.json({ error: "Invalid number of dates" }, { status: 400 });
    }
    let parsedDates: Date[];
    try {
      parsedDates = dateKeys.map((key) => parseLocalDate(key));
    } catch {
      return NextResponse.json({ error: "Invalid date format" }, { status: 400 });
    }

    const user = await getSessionUser(request.headers);

    const [calendar] = await db.select().from(calendars).where(eq(calendars.id, calendarId));
    if (!calendar) {
      return NextResponse.json({ error: "Calendar not found" }, { status: 404 });
    }

    const access = await getCalendarAccess(user?.id, calendarId);
    if (!access || !(access.can("stampPreset") || access.can("createShift"))) {
      return NextResponse.json(
        { error: "Insufficient permissions. Write access required." },
        { status: 403 }
      );
    }

    const limited = rateLimit(request, user?.id, "shift-bulk");
    if (limited) return limited;

    const presetRows = await db
      .select()
      .from(shiftPresets)
      .where(and(eq(shiftPresets.calendarId, calendarId), inArray(shiftPresets.id, presetIds)));
    if (presetRows.length !== presetIds.length) {
      return NextResponse.json({ error: "Preset not found" }, { status: 404 });
    }
    if (presetRows.some((preset) => preset.archivedAt)) {
      return NextResponse.json({ error: "Preset is archived" }, { status: 400 });
    }

    // Per preset: the values every stamped shift gets, resolved once.
    const prepared = await Promise.all(
      presetRows.map(async (preset) => {
        let segments: TimeRange[] = [];
        if (!preset.isAllDay && calendar.splitShiftsEnabled) {
          const [withSegments] = await withPresetSegments([preset]);
          segments = withSegments.segments;
        }
        const customFields: CustomFieldValueRow[] = await readPresetCustomFieldValues(preset.id);
        return {
          preset,
          segments,
          customFields,
          values: {
            title: preset.title,
            startTime: preset.isAllDay ? "00:00" : preset.startTime,
            endTime: preset.isAllDay ? "23:59" : preset.endTime,
            color: preset.color,
            notes: preset.notes,
            isAllDay: preset.isAllDay,
          },
        };
      })
    );

    // One lookup for the whole span; an existing shift with the same
    // title and times on a day means that pair is skipped, never replaced.
    const from = parsedDates[0];
    const to = new Date(parsedDates[parsedDates.length - 1]);
    to.setHours(23, 59, 59, 999);
    const existing = await db
      .select({
        date: shifts.date,
        title: shifts.title,
        startTime: shifts.startTime,
        endTime: shifts.endTime,
      })
      .from(shifts)
      .where(and(eq(shifts.calendarId, calendarId), gte(shifts.date, from), lte(shifts.date, to)));
    const taken = new Set(
      existing.map((s) => `${formatDateToLocal(s.date)}|${s.title}|${s.startTime}|${s.endTime}`)
    );

    let created = 0;
    let skipped = 0;
    db.transaction((tx) => {
      for (let i = 0; i < dateKeys.length; i++) {
        for (const item of prepared) {
          const key = `${dateKeys[i]}|${item.values.title}|${item.values.startTime}|${item.values.endTime}`;
          if (taken.has(key)) {
            skipped++;
            continue;
          }
          taken.add(key);
          const inserted = tx
            .insert(shifts)
            .values({
              calendarId,
              presetId: item.preset.id,
              date: parsedDates[i],
              ...item.values,
              isSecondary: false,
              signupCapacity: null,
              createdBy: user?.id ?? null,
              createdAt: new Date(),
              updatedAt: new Date(),
            })
            .returning()
            .get();
          replaceShiftSegments(tx, inserted.id, item.segments);
          replaceShiftCustomFieldValues(tx, inserted.id, item.customFields);
          created++;
        }
      }
    });

    if (user) {
      await logUserAction<ShiftsBulkCreatedMetadata>({
        action: "shift.bulk_created",
        userId: user.id,
        resourceType: "calendar",
        resourceId: calendarId,
        metadata: {
          calendarName: calendar.name,
          created,
          skipped,
          from: dateKeys[0],
          to: dateKeys[dateKeys.length - 1],
        },
        request,
      });
    }

    return NextResponse.json({ created, skipped }, { status: 201 });
  } catch (error) {
    console.error("Failed to bulk-create shifts:", error);
    return NextResponse.json({ error: "Failed to create shifts" }, { status: 500 });
  }
}
