"use client";

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import type { AnnouncementTone, PublicAnnouncement } from "@/lib/announcements";

/** One row of the management list: every announcement incl. disabled and expired ones. */
export interface CalendarAnnouncement {
  id: string;
  title: string;
  body: string | null;
  tone: AnnouncementTone;
  enabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  createdByName: string | null;
}

export interface CalendarAnnouncementPayload {
  title: string;
  body: string | null;
  tone: AnnouncementTone;
  enabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
}

async function fetchAnnouncements<T>(calendarId: string, manage: boolean): Promise<T[]> {
  const response = await fetch(
    `/api/calendars/${calendarId}/announcements${manage ? "?manage=1" : ""}`
  );
  if (!response.ok) {
    throw new Error(`Fetch calendar announcements failed: ${response.status}`);
  }
  const data = await response.json();
  return data.announcements ?? [];
}

/** Banner list. Supplementary like the instance announcements: a failure returns an empty list. */
export function useCalendarAnnouncements(calendarId: string | null | undefined): PublicAnnouncement[] {
  const { data } = useQuery({
    queryKey: queryKeys.calendarAnnouncements.visible(calendarId ?? ""),
    queryFn: () => fetchAnnouncements<PublicAnnouncement>(calendarId as string, false),
    enabled: !!calendarId,
    staleTime: 60 * 1000,
    retry: 1,
    refetchInterval: false,
  });
  return data ?? [];
}

/** Management list for the settings section; pass `enabled: false` when the caller lacks manageAnnouncements. */
export function useManagedCalendarAnnouncements(
  calendarId: string | null | undefined,
  enabled: boolean
) {
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.calendarAnnouncements.manage(calendarId ?? ""),
    queryFn: () => fetchAnnouncements<CalendarAnnouncement>(calendarId as string, true),
    enabled: enabled && !!calendarId,
  });
  return { announcements: data ?? [], isLoading };
}
