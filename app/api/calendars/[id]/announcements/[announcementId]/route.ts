import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { calendarAnnouncements } from "@/lib/db/schema";
import { getSessionUser } from "@/lib/auth/sessions";
import { hasCapability } from "@/lib/auth/permissions";
import { rateLimit } from "@/lib/rate-limiter";
import {
  logUserAction,
  type CalendarAnnouncementDeletedMetadata,
  type CalendarAnnouncementUpdatedMetadata,
} from "@/lib/audit-log";
import { getCalendarName } from "@/lib/auth/permission-bundles-service";
import { sanitizeCalendarAnnouncementInput } from "@/lib/announcements";

/**
 * PATCH  /api/calendars/[id]/announcements/[announcementId]  -- whole announcement, like the admin sheet submits
 * DELETE /api/calendars/[id]/announcements/[announcementId]
 *
 * Permission: manageAnnouncements. The lookup always includes the calendar id,
 * so an announcement of another calendar is a 404, never an edit.
 */
type Row = typeof calendarAnnouncements.$inferSelect;

function forAudit(row: Row) {
  return {
    title: row.title,
    tone: row.tone,
    enabled: row.enabled,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
  };
}

async function loadAnnouncement(calendarId: string, announcementId: string) {
  const [row] = await db
    .select()
    .from(calendarAnnouncements)
    .where(
      and(
        eq(calendarAnnouncements.id, announcementId),
        eq(calendarAnnouncements.calendarId, calendarId)
      )
    );
  return row ?? null;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; announcementId: string }> }
) {
  try {
    const { id: calendarId, announcementId } = await params;
    const user = await getSessionUser(request.headers);

    if (!(await hasCapability(user?.id, calendarId, "manageAnnouncements"))) {
      return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
    }

    const limited = rateLimit(request, user?.id, "calendar-announcement-mutations", calendarId);
    if (limited) return limited;

    const existing = await loadAnnouncement(calendarId, announcementId);
    if (!existing) {
      return NextResponse.json({ error: "Announcement not found" }, { status: 404 });
    }

    const parsed = sanitizeCalendarAnnouncementInput(await request.json());
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const [updated] = await db
      .update(calendarAnnouncements)
      .set(parsed.value)
      .where(
        and(
          eq(calendarAnnouncements.id, announcementId),
          eq(calendarAnnouncements.calendarId, calendarId)
        )
      )
      .returning();

    await logUserAction<CalendarAnnouncementUpdatedMetadata>({
      userId: user?.id,
      action: "calendar.announcement.updated",
      request,
      metadata: {
        calendarId,
        calendarName: await getCalendarName(calendarId),
        before: forAudit(existing),
        after: forAudit(updated),
      },
    });

    return NextResponse.json({ announcement: updated });
  } catch (error) {
    console.error("Failed to update calendar announcement:", error);
    return NextResponse.json({ error: "Failed to update announcement" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; announcementId: string }> }
) {
  try {
    const { id: calendarId, announcementId } = await params;
    const user = await getSessionUser(request.headers);

    if (!(await hasCapability(user?.id, calendarId, "manageAnnouncements"))) {
      return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
    }

    const limited = rateLimit(request, user?.id, "calendar-announcement-mutations", calendarId);
    if (limited) return limited;

    const existing = await loadAnnouncement(calendarId, announcementId);
    if (!existing) {
      return NextResponse.json({ error: "Announcement not found" }, { status: 404 });
    }

    await db
      .delete(calendarAnnouncements)
      .where(
        and(
          eq(calendarAnnouncements.id, announcementId),
          eq(calendarAnnouncements.calendarId, calendarId)
        )
      );

    await logUserAction<CalendarAnnouncementDeletedMetadata>({
      userId: user?.id,
      action: "calendar.announcement.deleted",
      request,
      metadata: {
        calendarId,
        calendarName: await getCalendarName(calendarId),
        title: existing.title,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Failed to delete calendar announcement:", error);
    return NextResponse.json({ error: "Failed to delete announcement" }, { status: 500 });
  }
}
