"use client";

import { useEffect, useState } from "react";
import type { AnnouncementPlacement, PublicAnnouncement } from "@/lib/announcements";

export function useAnnouncements(
  placement: AnnouncementPlacement,
  calendarId?: string | null
): PublicAnnouncement[] {
  const [announcements, setAnnouncements] = useState<PublicAnnouncement[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ placement });
    if (placement === "dashboard" && calendarId) {
      params.set("calendarId", calendarId);
    }

    fetch(`/api/announcements?${params.toString()}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : { announcements: [] }))
      .then((data) => {
        if (!controller.signal.aborted) {
          setAnnouncements(Array.isArray(data.announcements) ? data.announcements : []);
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted && error?.name !== "AbortError") {
          setAnnouncements([]);
        }
      });

    return () => controller.abort();
  }, [placement, calendarId]);

  return announcements;
}
