import { and, desc, eq, gt, isNull, lte, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { announcements, calendars } from "@/lib/db/schema";
import { canManageSystemSettings } from "@/lib/auth/admin";
import type { AdminUser } from "@/lib/auth/admin-helpers";

export const ANNOUNCEMENT_TONES = ["info", "warning", "danger"] as const;
export type AnnouncementTone = (typeof ANNOUNCEMENT_TONES)[number];

export interface SanitizedAnnouncementInput {
  calendarId: string | null;
  title: string;
  body: string | null;
  tone: AnnouncementTone;
  showOnAuth: boolean;
  showOnDashboard: boolean;
  enabled: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
}

export type SanitizeAnnouncementResult =
  | { ok: true; value: SanitizedAnnouncementInput }
  | { ok: false; error: string };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOptionalDate(
  value: unknown,
  fieldName: "startsAt" | "endsAt"
): { ok: true; date: Date | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === "") {
    return { ok: true, date: null };
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return { ok: false, error: `${fieldName} is an invalid date` };
    }
    return { ok: true, date: value };
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value > 1e12 ? value : value * 1000;
    const parsed = new Date(ms);
    if (Number.isNaN(parsed.getTime())) {
      return { ok: false, error: `${fieldName} is an invalid timestamp` };
    }
    return { ok: true, date: parsed };
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return { ok: true, date: null };

    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      const parsed = new Date(num > 1e12 ? num : num * 1000);
      if (!Number.isNaN(parsed.getTime())) {
        return { ok: true, date: parsed };
      }
    }

    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      return { ok: false, error: `${fieldName} must be a valid ISO date or timestamp` };
    }
    return { ok: true, date: parsed };
  }

  return { ok: false, error: `${fieldName} must be a date, timestamp, or null` };
}

function parseBooleanWithDefault(
  value: unknown,
  defaultValue: boolean,
  fieldName: string
): { ok: true; value: boolean } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: true, value: defaultValue };
  }
  if (typeof value === "boolean") {
    return { ok: true, value };
  }
  return { ok: false, error: `${fieldName} must be a boolean` };
}

/**
 * Validates and normalizes announcement payloads for creation or update.
 * - calendarId === null means a global announcement.
 * - Calendar-specific announcements force showOnAuth = false.
 */
export function sanitizeAnnouncementInput(raw: unknown): SanitizeAnnouncementResult {
  if (!isPlainRecord(raw)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }

  // Title
  if (typeof raw.title !== "string") {
    return { ok: false, error: "Title is required" };
  }
  const title = raw.title.trim();
  if (!title) {
    return { ok: false, error: "Title cannot be empty" };
  }
  if (title.length > 160) {
    return { ok: false, error: "Title must be 160 characters or fewer" };
  }

  // Body (optional / nullable in schema)
  let body: string | null = null;
  if (raw.body !== undefined && raw.body !== null) {
    if (typeof raw.body !== "string") {
      return { ok: false, error: "Body must be a string or null" };
    }
    const trimmedBody = raw.body.trim();
    if (trimmedBody.length > 2000) {
      return { ok: false, error: "Body must be 2000 characters or fewer" };
    }
    body = trimmedBody.length > 0 ? trimmedBody : null;
  }

  // Calendar ID (null = global)
  let calendarId: string | null = null;
  if (raw.calendarId !== undefined && raw.calendarId !== null) {
    if (typeof raw.calendarId !== "string") {
      return { ok: false, error: "calendarId must be a string or null" };
    }
    const trimmedCalendarId = raw.calendarId.trim();
    calendarId = trimmedCalendarId.length > 0 ? trimmedCalendarId : null;
  }

  // Tone
  let tone: AnnouncementTone = "info";
  if (raw.tone !== undefined && raw.tone !== null) {
    if (
      typeof raw.tone !== "string" ||
      !ANNOUNCEMENT_TONES.includes(raw.tone as AnnouncementTone)
    ) {
      return {
        ok: false,
        error: `Tone must be one of: ${ANNOUNCEMENT_TONES.join(", ")}`,
      };
    }
    tone = raw.tone as AnnouncementTone;
  }

  // Visibility and enabled flags
  const rawShowOnAuth = parseBooleanWithDefault(
    raw.showOnAuth,
    calendarId === null,
    "showOnAuth"
  );
  if (!rawShowOnAuth.ok) return rawShowOnAuth;

  const showOnDashboard = parseBooleanWithDefault(
    raw.showOnDashboard,
    true,
    "showOnDashboard"
  );
  if (!showOnDashboard.ok) return showOnDashboard;

  const enabled = parseBooleanWithDefault(raw.enabled, true, "enabled");
  if (!enabled.ok) return enabled;

  // Calendar-scoped announcements never display on unauthenticated auth pages
  const showOnAuth = calendarId !== null ? false : rawShowOnAuth.value;

  // Schedule window
  const startsAtResult = parseOptionalDate(raw.startsAt, "startsAt");
  if (!startsAtResult.ok) return startsAtResult;

  const endsAtResult = parseOptionalDate(raw.endsAt, "endsAt");
  if (!endsAtResult.ok) return endsAtResult;

  if (
    startsAtResult.date &&
    endsAtResult.date &&
    endsAtResult.date.getTime() < startsAtResult.date.getTime()
  ) {
    return { ok: false, error: "endsAt cannot be earlier than startsAt" };
  }

  return {
    ok: true,
    value: {
      calendarId,
      title,
      body,
      tone,
      showOnAuth,
      showOnDashboard: showOnDashboard.value,
      enabled: enabled.value,
      startsAt: startsAtResult.date,
      endsAt: endsAtResult.date,
    },
  };
}

/**
 * Checks whether a user owns the specified calendar.
 */
export async function getOwnedCalendar(calendarId: string, userId: string) {
  const [calendar] = await db
    .select({
      id: calendars.id,
      name: calendars.name,
      ownerId: calendars.ownerId,
    })
    .from(calendars)
    .where(and(eq(calendars.id, calendarId), eq(calendars.ownerId, userId)))
    .limit(1);

  return calendar ?? null;
}

/**
 * Returns all calendars owned by a user (useful for populating UI selectors).
 */
export async function listOwnedCalendars(userId: string) {
  return db
    .select({
      id: calendars.id,
      name: calendars.name,
      color: calendars.color,
    })
    .from(calendars)
    .where(eq(calendars.ownerId, userId));
}

export type AnnouncementPermissionResult =
  | { allowed: true; isGlobalAdmin: boolean }
  | { allowed: false; status: 403; error: string };

/**
 * Verifies permission to create/target an announcement:
 * - Global (calendarId === null): system admins only
 * - Calendar-specific (calendarId !== null): system admins or the calendar owner
 */
export async function canCreateAnnouncementForCalendar(
  currentUser: Pick<AdminUser, "id" | "role">,
  calendarId: string | null
): Promise<AnnouncementPermissionResult> {
  const isGlobalAdmin = canManageSystemSettings(currentUser as AdminUser);

  if (calendarId === null) {
    if (!isGlobalAdmin) {
      return {
        allowed: false,
        status: 403,
        error: "Admin access required to create global announcements",
      };
    }
    return { allowed: true, isGlobalAdmin: true };
  }

  if (isGlobalAdmin) {
    return { allowed: true, isGlobalAdmin: true };
  }

  const owned = await getOwnedCalendar(calendarId, currentUser.id);
  if (!owned) {
    return {
      allowed: false,
      status: 403,
      error: "You do not have permission to post announcements to this calendar",
    };
  }

  return { allowed: true, isGlobalAdmin: false };
}

/**
 * Fetches currently active announcements for a calendar view, combining
 * global announcements (calendarId IS NULL) and announcements for activeCalendarId.
 */
export async function getActiveCalendarAnnouncements(
  activeCalendarId: string,
  now: Date = new Date()
) {
  return db
    .select()
    .from(announcements)
    .where(
      and(
        eq(announcements.enabled, true),
        eq(announcements.showOnDashboard, true),
        or(
          eq(announcements.calendarId, activeCalendarId),
          isNull(announcements.calendarId)
        ),
        or(isNull(announcements.startsAt), lte(announcements.startsAt, now)),
        or(isNull(announcements.endsAt), gt(announcements.endsAt, now))
      )
    )
    .orderBy(desc(announcements.createdAt));
}

export const ANNOUNCEMENT_PLACEMENTS = ["auth", "dashboard"] as const;
export type AnnouncementPlacement = (typeof ANNOUNCEMENT_PLACEMENTS)[number];

export async function getVisibleAnnouncements(
  placement: AnnouncementPlacement,
  activeCalendarId?: string | null
) {
  const now = new Date();
  const placementFilter =
    placement === "auth"
      ? eq(announcements.showOnAuth, true)
      : eq(announcements.showOnDashboard, true);

  const scopeFilter =
    placement === "auth"
      ? isNull(announcements.calendarId)
      : activeCalendarId
        ? or(
            eq(announcements.calendarId, activeCalendarId),
            isNull(announcements.calendarId)
          )
        : isNull(announcements.calendarId);

  return db
    .select()
    .from(announcements)
    .where(
      and(
        eq(announcements.enabled, true),
        placementFilter,
        scopeFilter,
        or(isNull(announcements.startsAt), lte(announcements.startsAt, now)),
        or(isNull(announcements.endsAt), gt(announcements.endsAt, now))
      )
    )
    .orderBy(desc(announcements.createdAt));
}

export interface PublicAnnouncement {
  id: string;
  calendarId: string | null;
  title: string;
  body: string | null;
  tone: AnnouncementTone;
  showOnAuth: boolean;
  showOnDashboard: boolean;
  enabled: boolean;
  startsAt: Date | string | null;
  endsAt: Date | string | null;
  createdAt?: Date | string | null;
}
