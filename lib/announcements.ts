import { and, desc, eq, gt, isNull, lte, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { announcements, calendarAnnouncements } from "@/lib/db/schema";
import {
  ANNOUNCEMENT_PLACEMENTS,
  ANNOUNCEMENT_TONES,
  BODY_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  getAnnouncementStatus,
  isVisibleNow,
  type AnnouncementPlacement,
  type AnnouncementStatus,
  type AnnouncementTone,
} from "@/lib/announcement-status";

// Re-exported so existing server-side consumers keep importing from this
// module; client components should import these from lib/announcement-status
// directly to avoid pulling lib/db into the browser bundle.
export {
  ANNOUNCEMENT_PLACEMENTS,
  ANNOUNCEMENT_TONES,
  BODY_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  getAnnouncementStatus,
  isVisibleNow,
};
export type { AnnouncementPlacement, AnnouncementStatus, AnnouncementTone };

/** Exactly what the public route returns -- no creator, no timestamps. */
export interface PublicAnnouncement {
  id: string;
  title: string;
  body: string | null;
  tone: AnnouncementTone;
}

export interface AnnouncementInput {
  title: string;
  body: string | null;
  tone: AnnouncementTone;
  showOnAuth: boolean;
  showOnDashboard: boolean;
  enabled: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  /** null = shown in every workspace; omitted when the payload leaves it out, so an update keeps it. */
  workspaceId?: string | null;
}

export type AnnouncementInputError =
  | "INVALID_BODY_PAYLOAD"
  | "TITLE_REQUIRED"
  | "TITLE_TOO_LONG"
  | "BODY_TOO_LONG"
  | "INVALID_TONE"
  | "NO_PLACEMENT"
  | "INVALID_STARTS_AT"
  | "INVALID_ENDS_AT"
  | "INVALID_WINDOW"
  | "INVALID_WORKSPACE_ID";

/** undefined means "present but unparseable", which the caller rejects. */
function parseTimestamp(value: unknown): Date | null | undefined {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export type CalendarAnnouncementInput = Omit<AnnouncementInput, "showOnAuth" | "showOnDashboard" | "workspaceId">;

type CoreInput = CalendarAnnouncementInput;

/** Validation shared by instance and calendar announcements; placement is the caller's concern. */
function sanitizeCore(
  input: Record<string, unknown>
): { ok: true; value: CoreInput } | { ok: false; error: AnnouncementInputError } {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) return { ok: false, error: "TITLE_REQUIRED" };
  if (title.length > TITLE_MAX_LENGTH) return { ok: false, error: "TITLE_TOO_LONG" };

  const trimmedBody = typeof input.body === "string" ? input.body.trim() : "";
  if (trimmedBody.length > BODY_MAX_LENGTH) return { ok: false, error: "BODY_TOO_LONG" };
  const body = trimmedBody === "" ? null : trimmedBody;

  if (!ANNOUNCEMENT_TONES.includes(input.tone as AnnouncementTone)) {
    return { ok: false, error: "INVALID_TONE" };
  }
  const tone = input.tone as AnnouncementTone;

  const enabled = input.enabled !== false;

  const startsAt = parseTimestamp(input.startsAt);
  if (startsAt === undefined) return { ok: false, error: "INVALID_STARTS_AT" };
  const endsAt = parseTimestamp(input.endsAt);
  if (endsAt === undefined) return { ok: false, error: "INVALID_ENDS_AT" };
  if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
    return { ok: false, error: "INVALID_WINDOW" };
  }

  return { ok: true, value: { title, body, tone, enabled, startsAt, endsAt } };
}

export function sanitizeAnnouncementInput(
  raw: unknown
): { ok: true; value: AnnouncementInput } | { ok: false; error: AnnouncementInputError } {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "INVALID_BODY_PAYLOAD" };
  }
  const input = raw as Record<string, unknown>;

  const core = sanitizeCore(input);
  if (!core.ok) return core;

  const showOnAuth = input.showOnAuth === true;
  const showOnDashboard = input.showOnDashboard === true;
  // An announcement with neither placement can never be seen; that is a mistake,
  // not a configuration.
  if (!showOnAuth && !showOnDashboard) return { ok: false, error: "NO_PLACEMENT" };

  const value: AnnouncementInput = { ...core.value, showOnAuth, showOnDashboard };
  // An unknown id is safe: the announcement just never matches a request's workspace.
  if ("workspaceId" in input) {
    if (input.workspaceId === null) {
      value.workspaceId = null;
    } else if (typeof input.workspaceId === "string" && input.workspaceId.trim() !== "") {
      value.workspaceId = input.workspaceId.trim();
    } else {
      return { ok: false, error: "INVALID_WORKSPACE_ID" };
    }
  }

  return { ok: true, value };
}

export function sanitizeCalendarAnnouncementInput(
  raw: unknown
):
  | { ok: true; value: CalendarAnnouncementInput }
  | { ok: false; error: Exclude<AnnouncementInputError, "NO_PLACEMENT" | "INVALID_WORKSPACE_ID"> } {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "INVALID_BODY_PAYLOAD" };
  }
  const core = sanitizeCore(raw as Record<string, unknown>);
  if (!core.ok) {
    return { ok: false, error: core.error as Exclude<AnnouncementInputError, "NO_PLACEMENT" | "INVALID_WORKSPACE_ID"> };
  }
  return core;
}

/** workspaceId null (the portal) sees only instance-wide announcements. */
export async function getVisibleAnnouncements(
  placement: AnnouncementPlacement,
  workspaceId: string | null
): Promise<PublicAnnouncement[]> {
  const now = new Date();
  const placementColumn =
    placement === "auth" ? announcements.showOnAuth : announcements.showOnDashboard;

  return db
    .select({
      id: announcements.id,
      title: announcements.title,
      body: announcements.body,
      tone: announcements.tone,
    })
    .from(announcements)
    .where(
      and(
        eq(announcements.enabled, true),
        eq(placementColumn, true),
        or(isNull(announcements.startsAt), lte(announcements.startsAt, now)),
        or(isNull(announcements.endsAt), gt(announcements.endsAt, now)),
        workspaceId
          ? or(isNull(announcements.workspaceId), eq(announcements.workspaceId, workspaceId))
          : isNull(announcements.workspaceId)
      )
    )
    .orderBy(desc(announcements.createdAt));
}

export async function getVisibleCalendarAnnouncements(
  calendarId: string
): Promise<PublicAnnouncement[]> {
  const now = new Date();

  return db
    .select({
      id: calendarAnnouncements.id,
      title: calendarAnnouncements.title,
      body: calendarAnnouncements.body,
      tone: calendarAnnouncements.tone,
    })
    .from(calendarAnnouncements)
    .where(
      and(
        eq(calendarAnnouncements.calendarId, calendarId),
        eq(calendarAnnouncements.enabled, true),
        or(isNull(calendarAnnouncements.startsAt), lte(calendarAnnouncements.startsAt, now)),
        or(isNull(calendarAnnouncements.endsAt), gt(calendarAnnouncements.endsAt, now))
      )
    )
    .orderBy(desc(calendarAnnouncements.createdAt));
}
