/**
 * Query Key Factory for TanStack Query
 *
 * Provides consistent, type-safe query keys for all data fetching operations.
 * Follow the structure: [entity, ...params] for proper cache invalidation.
 *
 * @see https://tanstack.com/query/latest/docs/framework/react/guides/query-keys
 */

export const queryKeys = {
  // Calendar Data
  calendars: {
    all: ["calendars"] as const,
    byId: (id: string) => ["calendars", id] as const,
  },
  shifts: {
    all: ["shifts"] as const,
    byCalendar: (calendarId: string) => ["shifts", calendarId] as const,
  },
  shiftSignups: {
    byShift: (shiftId: string) => ["shift-signups", shiftId] as const,
  },
  calendarMembers: {
    byCalendar: (calendarId: string) => ["calendar-members", calendarId] as const,
  },
  presets: {
    all: ["presets"] as const,
    byCalendar: (calendarId: string) => ["presets", calendarId] as const,
  },
  customFields: {
    all: ["custom-fields"] as const,
    byCalendar: (calendarId: string) => ["custom-fields", calendarId] as const,
  },
  notes: {
    all: ["notes"] as const,
    byCalendar: (calendarId: string) => ["notes", calendarId] as const,
  },
  stats: {
    shifts: (calendarId: string, period: string, date: string) =>
      ["stats", "shifts", calendarId, period, date] as const,
  },
  externalSyncs: {
    byCalendar: (calendarId: string) => ["external-syncs", calendarId] as const,
    logs: (calendarId: string) => ["sync-logs", calendarId] as const,
  },
  announcements: {
    all: ["announcements"] as const,
    byPlacement: (placement: string) => ["announcements", placement] as const,
  },
  // Calendar-scoped announcements; "visible" feeds the banners, "manage" the settings list.
  calendarAnnouncements: {
    all: ["calendar-announcements"] as const,
    visible: (calendarId: string) => ["calendar-announcements", calendarId, "visible"] as const,
    manage: (calendarId: string) => ["calendar-announcements", calendarId, "manage"] as const,
  },

  // Admin Data
  admin: {
    stats: ["admin", "stats"] as const,
    users: {
      all: ["admin", "users"] as const,
      lists: ["admin", "users", "list"] as const,
      list: (params: object) => ["admin", "users", "list", params] as const,
      detail: (userId: string) => ["admin", "users", "detail", userId] as const,
    },
    calendars: {
      all: ["admin", "calendars"] as const,
      lists: ["admin", "calendars", "list"] as const,
      list: (params: object) => ["admin", "calendars", "list", params] as const,
      detail: (calendarId: string) =>
        ["admin", "calendars", "detail", calendarId] as const,
      bundles: (calendarId: string) =>
        ["admin", "calendars", "bundles", calendarId] as const,
    },
    workspaces: {
      all: ["admin", "workspaces"] as const,
      list: ["admin", "workspaces", "list"] as const,
      members: (workspaceId: string) => ["admin", "workspaces", "members", workspaceId] as const,
    },
    auditLogsAll: ["admin", "audit-logs"] as const,
    auditLogs: (filters?: object) => ["admin", "audit-logs", filters] as const,
    systemSettings: ["admin", "system-settings"] as const,
    announcements: ["admin", "announcements"] as const,
    telemetryPayload: (profile: string) =>
      ["admin", "telemetry-payload", profile] as const,
  },

  // Calendar Features
  shares: {
    byCalendar: (calendarId: string) => ["shares", calendarId] as const,
  },
  tokens: {
    byCalendar: (calendarId: string) => ["tokens", calendarId] as const,
  },
  feedToken: {
    byCalendar: (calendarId: string) => ["feed-token", calendarId] as const,
  },
  permissionBundles: {
    byCalendar: (calendarId: string) =>
      ["permission-bundles", calendarId] as const,
  },
  subscriptions: {
    all: ["subscriptions"] as const,
  },

  // Per-account preferences
  userPreferences: {
    viewSettings: (userId: string) =>
      ["user-preferences", userId, "view-settings"] as const,
  },

  // User Activity Logs
  activityLogsAll: ["activity-logs"] as const,
  activityLogs: (filters?: object) => ["activity-logs", filters] as const,

  // App version / update check
  version: ["version"] as const,

  // Multi-tenancy: current request's workspace
  workspace: ["workspace"] as const,
  workspaces: {
    mine: ["workspaces", "mine"] as const,
    members: ["workspaces", "members"] as const,
    joinLinks: ["workspaces", "join-links"] as const,
    settings: ["workspaces", "settings"] as const,
    stats: ["workspaces", "stats"] as const,
    slug: (slug: string) => ["workspaces", "slug", slug] as const,
    join: (token: string) => ["workspaces", "join", token] as const,
    adminUser: (userId: string) => ["admin", "users", "workspaces", userId] as const,
  },
} as const;
