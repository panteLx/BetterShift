import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { calendarAnnouncements, user as userTable } from "@/lib/db/schema";
import { getSessionUser } from "@/lib/auth/sessions";
import { canViewCalendar, hasCapability } from "@/lib/auth/permissions";
import { rateLimit } from "@/lib/rate-limiter";
import { logUserAction, type CalendarAnnouncementCreatedMetadata } from "@/lib/audit-log";
import { getCalendarName } from "@/lib/auth/permission-bundles-service";
import {
  getVisibleCalendarAnnouncements,
  sanitizeCalendarAnnouncementInput,
} from "@/lib/announcements";

/**
 * Calendar Announcements API
 *
 * GET  /api/calendars/[id]/announcements             -- visible right now; any access to the calendar
 * GET  /api/calendars/[id]/announcements?manage=1    -- every row incl. disabled/expired; manageAnnouncements
 * POST /api/calendars/[id]/announcements             -- manageAnnouncements
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: calendarId } = await params;
    const user = await getSessionUser(request.headers);

    if (request.nextUrl.searchParams.get("manage") === "1") {
      if (!(await hasCapability(user?.id, calendarId, "manageAnnouncements"))) {
        return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
      }

      const rows = await db
        .select({
          id: calendarAnnouncements.id,
          title: calendarAnnouncements.title,
          body: calendarAnnouncements.body,
          tone: calendarAnnouncements.tone,
          enabled: calendarAnnouncements.enabled,
          startsAt: calendarAnnouncements.startsAt,
          endsAt: calendarAnnouncements.endsAt,
          createdAt: calendarAnnouncements.createdAt,
          createdByName: userTable.name,
        })
        .from(calendarAnnouncements)
        .leftJoin(userTable, eq(calendarAnnouncements.createdBy, userTable.id))
        .where(eq(calendarAnnouncements.calendarId, calendarId))
        .orderBy(desc(calendarAnnouncements.createdAt));

      return NextResponse.json({ announcements: rows });
    }

    if (!(await canViewCalendar(user?.id, calendarId))) {
      return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
    }

    return NextResponse.json({ announcements: await getVisibleCalendarAnnouncements(calendarId) });
  } catch (error) {
    console.error("Failed to load calendar announcements:", error);
    return NextResponse.json({ error: "Failed to load announcements" }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: calendarId } = await params;
    const user = await getSessionUser(request.headers);

    if (!(await hasCapability(user?.id, calendarId, "manageAnnouncements"))) {
      return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
    }

    const limited = rateLimit(request, user?.id, "calendar-announcement-mutations", calendarId);
    if (limited) return limited;

    const parsed = sanitizeCalendarAnnouncementInput(await request.json());
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    // createdAt is set explicitly: the SQL default stores text, which the
    // timestamp column mode would read back as a wrong date.
    const [created] = await db
      .insert(calendarAnnouncements)
      .values({
        ...parsed.value,
        calendarId,
        createdBy: user?.id ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();

    await logUserAction<CalendarAnnouncementCreatedMetadata>({
      userId: user?.id,
      action: "calendar.announcement.created",
      request,
      metadata: {
        calendarId,
        calendarName: await getCalendarName(calendarId),
        announcement: {
          title: created.title,
          tone: created.tone,
          enabled: created.enabled,
          startsAt: created.startsAt,
          endsAt: created.endsAt,
        },
      },
    });

    return NextResponse.json({ announcement: created }, { status: 201 });
  } catch (error) {
    console.error("Failed to create calendar announcement:", error);
    return NextResponse.json({ error: "Failed to create announcement" }, { status: 500 });
  }
}
