import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { announcements, calendars, user as userTable } from "@/lib/db/schema";
import {
  getValidatedAdminUser,
  isErrorResponse,
} from "@/lib/auth/admin-helpers";
import { canManageSystemSettings } from "@/lib/auth/admin";
import {
  canCreateAnnouncementForCalendar,
  listOwnedCalendars,
  sanitizeAnnouncementInput,
} from "@/lib/announcements";
import { rateLimit } from "@/lib/rate-limiter";
import { logAdminAction, type AdminAnnouncementCreatedMetadata } from "@/lib/audit-log";

function toDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === "number") {
    return new Date(value > 1e12 ? value : value * 1000);
  }
  if (typeof value === "string") {
    if (/^\d+$/.test(value)) {
      const num = Number(value);
      return new Date(num > 1e12 ? num : num * 1000);
    }
    const utc = new Date(`${value.replace(" ", "T")}Z`);
    return isNaN(utc.getTime()) ? new Date(value) : utc;
  }
  return new Date();
}

const createdAtEpoch = sql<number>`case when typeof(${announcements.createdAt}) = 'text' then cast(strftime('%s', ${announcements.createdAt}) as integer) else ${announcements.createdAt} end`;

export async function GET(request: NextRequest) {
  const currentUser = await getValidatedAdminUser(request);
  if (isErrorResponse(currentUser)) return currentUser;

  const isGlobalAdmin = canManageSystemSettings(currentUser);
  const ownedCalendars = isGlobalAdmin ? [] : await listOwnedCalendars(currentUser.id);

  if (!isGlobalAdmin && ownedCalendars.length === 0) {
    return NextResponse.json({ error: "Admin or calendar owner access required" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const calendarId = searchParams.get("calendarId");
  const scope = searchParams.get("scope");

  const conditions = [];

  if (!isGlobalAdmin) {
    const ownedIds = ownedCalendars.map((c) => c.id);
    if (calendarId) {
      if (!ownedIds.includes(calendarId)) {
        return NextResponse.json({ announcements: [] });
      }
      conditions.push(eq(announcements.calendarId, calendarId));
    } else {
      conditions.push(inArray(announcements.calendarId, ownedIds));
    }
  } else {
    if (scope === "global") {
      conditions.push(isNull(announcements.calendarId));
    } else if (calendarId) {
      conditions.push(eq(announcements.calendarId, calendarId));
    }
  }

  try {
    const rows = await db
      .select({
        id: announcements.id,
        calendarId: announcements.calendarId,
        calendarName: calendars.name,
        title: announcements.title,
        body: announcements.body,
        tone: announcements.tone,
        showOnAuth: announcements.showOnAuth,
        showOnDashboard: announcements.showOnDashboard,
        enabled: announcements.enabled,
        startsAt: announcements.startsAt,
        endsAt: announcements.endsAt,
        createdAt: sql<unknown>`${announcements.createdAt}`,
        createdByName: userTable.name,
      })
      .from(announcements)
      .leftJoin(calendars, eq(announcements.calendarId, calendars.id))
      .leftJoin(userTable, eq(announcements.createdBy, userTable.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(createdAtEpoch));

    const items = rows.map((row) => ({ ...row, createdAt: toDate(row.createdAt) }));

    return NextResponse.json({ announcements: items });
  } catch (err) {
    console.error("Failed to list announcements:", err);
    return NextResponse.json({ error: "Failed to list announcements" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const currentUser = await getValidatedAdminUser(request);
  if (isErrorResponse(currentUser)) return currentUser;

  const rateLimitResponse = rateLimit(request, currentUser.id, "admin-announcement-mutations");
  if (rateLimitResponse) return rateLimitResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = sanitizeAnnouncementInput(rawBody);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const permission = await canCreateAnnouncementForCalendar(
      currentUser,
      parsed.value.calendarId
    );
    if (!permission.allowed) {
      return NextResponse.json({ error: permission.error }, { status: permission.status });
    }

    const [created] = await db
      .insert(announcements)
      .values({ ...parsed.value, createdBy: currentUser.id })
      .returning();

    await logAdminAction<AdminAnnouncementCreatedMetadata>({
      action: "admin.announcement.create",
      userId: currentUser.id,
      resourceType: "announcement",
      resourceId: created.id,
      metadata: {
        announcement: {
          title: created.title,
          tone: created.tone,
          showOnAuth: created.showOnAuth,
          showOnDashboard: created.showOnDashboard,
          enabled: created.enabled,
          startsAt: created.startsAt,
          endsAt: created.endsAt,
        },
      },
      request,
    });

    return NextResponse.json(
      { announcement: { ...created, createdAt: toDate(created.createdAt) } },
      { status: 201 }
    );
  } catch (err) {
    console.error("Failed to create announcement:", err);
    return NextResponse.json({ error: "Failed to create announcement" }, { status: 500 });
  }
}

export async function requireAnnouncementAccess(request: NextRequest) {
  const currentUser = await getValidatedAdminUser(request);
  if (isErrorResponse(currentUser)) {
    return { error: currentUser, currentUser: null as never };
  }
  return { error: null, currentUser };
}
