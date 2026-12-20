import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLogs, calendars } from "@/lib/db/schema";
import { getClientIp } from "@/lib/ip-utils";
import { getRequestWorkspace, resolveWorkspaceFromHost } from "@/lib/workspace";

// =====================================================
// Typed Metadata Interfaces
// =====================================================

export interface LoginFailedMetadata {
  email: string;
  reason: "invalid_password" | "user_not_found" | "rate_limited";
}

export interface LoginSuccessMetadata {
  email: string;
  newDevice: boolean;
  provider?: string; // OAuth/OIDC provider ID (e.g., "google", "custom-oidc")
  method: "email" | "oauth" | "oidc";
}

export interface UserRegisteredMetadata {
  email: string;
  name: string | null;
  registrationMethod:
    | "email"
    | "oauth_google"
    | "oauth_github"
    | "oauth_discord"
    | "oidc_custom";
  provider?: string; // OAuth/OIDC provider ID (e.g., "google", "custom-oidc")
}

export interface ProfileUpdatedMetadata {
  changes: string[]; // e.g., ["name", "email", "avatar"]
  oldValues?: {
    name?: string;
    email?: string;
  };
  newValues?: {
    name?: string;
    email?: string;
  };
}

export interface PasswordChangedMetadata {
  sessionsRevoked: number;
}

export interface AccountDeletedMetadata {
  calendarsDeleted: number;
}

export interface SessionRevokedMetadata {
  revokedBy: "user" | "password_change" | "admin";
  sessionId?: string; // For single session revocation
  count?: number; // For bulk revocation
}

export interface CalendarCreatedMetadata {
  calendarName: string;
  color: string;
}

export interface ShiftsBulkCreatedMetadata {
  calendarName: string;
  created: number;
  skipped: number;
  from: string;
  to: string;
}

export interface CalendarDeletedMetadata {
  calendarName: string;
  shiftsDeleted: number;
  presetsDeleted: number;
  notesDeleted: number;
}

export interface CalendarUpdatedMetadata {
  calendarName: string;
  changes: string[]; // e.g., ["name", "color", "guestBundleId", "viewSettings"]
  viewSettings?: "enabled" | "updated" | "disabled";
}

export interface CalendarSharedMetadata {
  calendarName: string;
  sharedWith: string; // user email
  bundleId: string;
  bundleName: string;
}

export interface CalendarShareRemovedMetadata {
  calendarName: string;
  removedUser: string;
  removedBy: "owner" | "admin" | "self";
}

export interface CalendarPermissionChangedMetadata {
  calendarName: string;
  user: string;
  oldBundleId: string;
  oldBundleName: string;
  newBundleId: string;
  newBundleName: string;
}

export interface CalendarGuestBundleChangedMetadata {
  calendarName: string;
  oldBundleId: string | null;
  oldBundleName: string | null;
  newBundleId: string | null;
  newBundleName: string | null;
}

export interface CalendarTokenCreatedMetadata {
  tokenId: string;
  tokenName: string;
  calendarName: string;
  bundleId: string;
  bundleName: string;
  expiresAt: string | null;
}

export interface CalendarFeedTokenMetadata {
  calendarName: string;
  rotated?: boolean;
}

export interface SyncCreatedMetadata {
  calendarName: string;
  syncUrl: string;
  syncName: string;
}

export interface SyncDeletedMetadata {
  calendarName: string;
  syncUrl: string;
  syncName: string;
}

export interface SyncExecutedMetadata {
  calendarName: string;
  syncName: string;
  shiftsAdded: number;
  shiftsUpdated: number;
  shiftsDeleted: number;
  success: boolean;
  error?: string;
}

export interface RateLimitHitMetadata {
  endpoint: string;
  limit: number;
  resetTime: number;
}

export interface AdminUserDeleteMetadata {
  deletedUser: string;
  calendarsTransferred: number;
}

export interface AdminCalendarTransferMetadata {
  calendarId: string;
  calendarName: string;
  previousOwnerId: string | null;
  newOwnerId: string;
  newOwnerEmail: string;
  transferredBy: string;
  assignedToSelf: boolean;
  /** True when the new owner was added to the calendar's workspace as part of the transfer. */
  addedToWorkspace: boolean;
  workspaceSlug: string | null;
}

export interface AdminCalendarBulkTransferMetadata {
  count: number;
  calendarIds: string[];
  calendarNames: string[];
  newOwnerId: string;
  newOwnerEmail: string;
  transferredBy: string;
  previousOwners: Array<{ calendarId: string; previousOwnerId: string | null }>;
  /** Workspaces the new owner was added to as part of the transfer. */
  addedToWorkspaces: Array<{ id: string; slug: string | null }>;
}

export interface AdminPasswordResetMetadata {
  targetUser: string;
}

// Mirrors SystemSettings minus telemetryInstanceId: the instance id must never
// reach an audit log, which admins can export.
interface AuditedSystemSettings {
  updateCheckEnabled: boolean;
  updateBannerVisibility: string;
  allowGuestAccess: boolean;
  telemetryEnabled: boolean | null;
  telemetryConsentedSchema: number | null;
  telemetryDecidedAt: Date | null;
}

export interface AdminSystemSettingsUpdatedMetadata {
  before: AuditedSystemSettings;
  after: AuditedSystemSettings;
}

export interface AdminTelemetryConsentMetadata {
  before: boolean | null;
  after: boolean;
  schemaVersion: number;
}

// Title only: an announcement body can be long and an audit log is exportable.
interface AuditedAnnouncement {
  title: string;
  tone: string;
  showOnAuth: boolean;
  showOnDashboard: boolean;
  enabled: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
}

export interface AdminAnnouncementCreatedMetadata {
  announcement: AuditedAnnouncement;
}

export interface AdminAnnouncementUpdatedMetadata {
  before: AuditedAnnouncement;
  after: AuditedAnnouncement;
}

export interface AdminAnnouncementDeletedMetadata {
  title: string;
}

// Outcome only: the endpoint URL can be private and must not reach an exportable log.
// Shared by the admin button and the daily timer.
export interface TelemetrySendMetadata {
  result: "sent" | "failed";
  reason?: "timeout" | "network" | "http";
}

export interface AdminUserCreateMetadata {
  createdUser: string;
  role: string;
  createdBy: string;
}

export interface CalendarBundleCreatedMetadata {
  calendarName: string;
  bundleName: string;
  capabilities: string[];
}

export interface CalendarBundleUpdatedMetadata {
  calendarName: string;
  bundleName: string;
  addedCapabilities: string[];
  removedCapabilities: string[];
  renamed?: { from: string; to: string };
}

export interface CalendarBundleClonedMetadata {
  calendarName: string;
  sourceBundleName: string;
  newBundleName: string;
}

export interface CalendarBundleDeletedMetadata {
  calendarName: string;
  bundleName: string;
}

export interface CustomFieldCreatedMetadata {
  calendarId: string;
  calendarName: string;
  fieldKey: string;
  fieldLabel: string;
  fieldType: string;
}

export interface CustomFieldUpdatedMetadata {
  calendarId: string;
  calendarName: string;
  fieldKey: string;
  fieldLabel: string;
}

export interface CustomFieldDeletedMetadata {
  calendarId: string;
  calendarName: string;
  fieldKey: string;
  fieldLabel: string;
  affectedShifts: number;
  affectedPresets: number;
}

export interface WorkspaceCreatedMetadata {
  workspaceName: string;
  slug: string;
}

export interface WorkspaceJoinLinkMetadata {
  linkId: string;
  maxUses?: number | null;
  expiresInDays?: number | null;
  role?: string;
}

export interface WorkspaceJoinedMetadata {
  linkId: string;
  workspaceName: string;
}

export interface WorkspaceMembershipEndedMetadata {
  targetUser: string;
  calendarsTransferred: number;
  removedBy: "self" | "workspace" | "admin";
}

export interface AdminWorkspaceMembershipMetadata {
  targetUser: string;
  workspaceSlug: string;
  role?: string;
  calendarsTransferred?: number;
}

export interface WorkspaceRoleChangedMetadata {
  targetUser: string;
  from: string;
  to: string;
}

export interface WorkspaceOwnerTransferredMetadata {
  /** null when an ownerless workspace got its first owner. */
  fromUser: string | null;
  toUser: string;
  byInstanceAdmin: boolean;
}

export interface WorkspaceRenamedMetadata {
  from: string;
  to: string;
}

export interface WorkspaceSlugChangedMetadata {
  from: string;
  to: string;
}

export interface WorkspaceSettingsMetadata {
  allowGuestAccess: boolean | null;
}

export interface WorkspaceDeletedMetadata {
  slug: string;
  name: string;
  members: number;
  calendars: number;
  byInstanceAdmin: boolean;
}

// Title only: an announcement body can be long and an audit log is exportable.
interface AuditedCalendarAnnouncement {
  title: string;
  tone: string;
  enabled: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
}

export interface CalendarAnnouncementCreatedMetadata {
  calendarId: string;
  calendarName: string;
  announcement: AuditedCalendarAnnouncement;
}

export interface CalendarAnnouncementUpdatedMetadata {
  calendarId: string;
  calendarName: string;
  before: AuditedCalendarAnnouncement;
  after: AuditedCalendarAnnouncement;
}

export interface CalendarAnnouncementDeletedMetadata {
  calendarId: string;
  calendarName: string;
  title: string;
}

// Union type for all metadata
export type AuditLogMetadata =
  | LoginFailedMetadata
  | LoginSuccessMetadata
  | PasswordChangedMetadata
  | AccountDeletedMetadata
  | SessionRevokedMetadata
  | CalendarCreatedMetadata
  | CalendarDeletedMetadata
  | CalendarUpdatedMetadata
  | CalendarSharedMetadata
  | CalendarShareRemovedMetadata
  | CalendarPermissionChangedMetadata
  | CalendarGuestBundleChangedMetadata
  | CalendarTokenCreatedMetadata
  | CalendarFeedTokenMetadata
  | ShiftsBulkCreatedMetadata
  | SyncCreatedMetadata
  | SyncDeletedMetadata
  | SyncExecutedMetadata
  | RateLimitHitMetadata
  | AdminUserDeleteMetadata
  | AdminUserCreateMetadata
  | AdminCalendarTransferMetadata
  | AdminCalendarBulkTransferMetadata
  | AdminPasswordResetMetadata
  | AdminSystemSettingsUpdatedMetadata
  | AdminTelemetryConsentMetadata
  | AdminAnnouncementCreatedMetadata
  | AdminAnnouncementUpdatedMetadata
  | AdminAnnouncementDeletedMetadata
  | TelemetrySendMetadata
  | CalendarBundleCreatedMetadata
  | CalendarBundleUpdatedMetadata
  | CalendarBundleClonedMetadata
  | CalendarBundleDeletedMetadata
  | CustomFieldCreatedMetadata
  | CustomFieldUpdatedMetadata
  | CustomFieldDeletedMetadata
  | WorkspaceCreatedMetadata
  | WorkspaceJoinLinkMetadata
  | WorkspaceJoinedMetadata
  | WorkspaceMembershipEndedMetadata
  | AdminWorkspaceMembershipMetadata
  | WorkspaceRoleChangedMetadata
  | WorkspaceOwnerTransferredMetadata
  | WorkspaceRenamedMetadata
  | WorkspaceSlugChangedMetadata
  | WorkspaceSettingsMetadata
  | WorkspaceDeletedMetadata
  | CalendarAnnouncementCreatedMetadata
  | CalendarAnnouncementUpdatedMetadata
  | CalendarAnnouncementDeletedMetadata;

// =====================================================
// Audit Log Types
// =====================================================

export type AuditLogSeverity = "info" | "warning" | "error" | "critical";

export interface LogAuditEventOptions<T = AuditLogMetadata> {
  action: string;
  userId?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  metadata?: T;
  request?: NextRequest | Request; // Support both types
  severity?: AuditLogSeverity;
  isUserVisible?: boolean;
  /** Explicit workspace (null = instance-level); resolved automatically when omitted. */
  workspaceId?: string | null;
}

// =====================================================
// Core Logging Function
// =====================================================

/**
 * Log an audit event to the database.
 * Uses fire-and-forget pattern (queueMicrotask) to avoid blocking requests.
 */
export async function logAuditEvent<T = AuditLogMetadata>(
  options: LogAuditEventOptions<T>
): Promise<void> {
  const {
    action,
    userId = null,
    resourceType = null,
    resourceId = null,
    metadata = undefined,
    request,
    severity = "info",
    isUserVisible = false,
    workspaceId: explicitWorkspaceId,
  } = options;

  // Extract IP and user agent from request if provided
  const ipAddress = request ? getClientIp(request) : null;
  const userAgent = request ? request.headers.get("user-agent") : null;
  const workspaceId = await resolveAuditWorkspaceId(
    explicitWorkspaceId,
    resourceType,
    resourceId,
    request
  );

  // Fire-and-forget: don't block the request
  queueMicrotask(async () => {
    try {
      await db.insert(auditLogs).values({
        userId,
        action,
        resourceType,
        resourceId,
        metadata: metadata ? JSON.stringify(metadata) : null,
        ipAddress,
        userAgent,
        severity,
        isUserVisible,
        workspaceId,
        timestamp: new Date(),
      });
    } catch (error) {
      // Log error but don't throw (fire-and-forget)
      console.error("Failed to log audit event:", error);
    }
  });
}

/**
 * Explicit option → workspace of a calendar-typed resourceId → request host → null.
 * Never throws: audit logging must not break a request or a background job.
 */
async function resolveAuditWorkspaceId(
  explicit: string | null | undefined,
  resourceType: string | null,
  resourceId: string | null,
  request: NextRequest | Request | undefined
): Promise<string | null> {
  if (explicit !== undefined) return explicit;

  try {
    if (resourceType === "calendar" && resourceId) {
      const [row] = await db
        .select({ workspaceId: calendars.workspaceId })
        .from(calendars)
        .where(eq(calendars.id, resourceId))
        .limit(1);
      if (row) return row.workspaceId;
    }

    // headers() is unavailable in proxy.ts and background jobs, so prefer the passed request.
    if (request) {
      const resolution = await resolveWorkspaceFromHost(request.headers.get("host"));
      return resolution.kind === "workspace" ? resolution.workspace.id : null;
    }
    return (await getRequestWorkspace())?.id ?? null;
  } catch {
    return null;
  }
}

// =====================================================
// Helper Functions for Common Use Cases
// =====================================================

/**
 * Log a security-related event (critical severity, user-visible)
 */
export async function logSecurityEvent<T = AuditLogMetadata>(
  options: Omit<LogAuditEventOptions<T>, "severity" | "isUserVisible">
): Promise<void> {
  return logAuditEvent({
    ...options,
    severity: "critical",
    isUserVisible: true,
  });
}

/**
 * Log a user action (info severity, user-visible)
 */
export async function logUserAction<T = AuditLogMetadata>(
  options: Omit<LogAuditEventOptions<T>, "severity" | "isUserVisible">
): Promise<void> {
  return logAuditEvent({
    ...options,
    severity: "info",
    isUserVisible: true,
  });
}

/**
 * Log an admin action (warning severity, NOT user-visible)
 */
export async function logAdminAction<T = AuditLogMetadata>(
  options: Omit<LogAuditEventOptions<T>, "severity" | "isUserVisible">
): Promise<void> {
  return logAuditEvent({
    ...options,
    severity: "warning",
    isUserVisible: false,
  });
}

/**
 * Log a system event (info severity, NOT user-visible)
 */
export async function logSystemEvent<T = AuditLogMetadata>(
  options: Omit<LogAuditEventOptions<T>, "severity" | "isUserVisible">
): Promise<void> {
  return logAuditEvent({
    ...options,
    severity: "info",
    isUserVisible: false,
  });
}
