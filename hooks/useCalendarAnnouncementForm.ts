"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type {
  CalendarAnnouncement,
  CalendarAnnouncementPayload,
} from "@/hooks/useCalendarAnnouncements";

const EMPTY: CalendarAnnouncementPayload = {
  title: "",
  body: null,
  tone: "info",
  enabled: true,
  startsAt: null,
  endsAt: null,
};

function payloadOf(announcement: CalendarAnnouncement): CalendarAnnouncementPayload {
  return {
    title: announcement.title,
    body: announcement.body,
    tone: announcement.tone,
    enabled: announcement.enabled,
    startsAt: announcement.startsAt,
    endsAt: announcement.endsAt,
  };
}

/**
 * Owns the inline create/edit form of the announcements settings section:
 * which announcement is being edited (null = creating), the draft, and
 * save-time validation. `open` is false while only the list is shown.
 */
export function useCalendarAnnouncementForm() {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarAnnouncement | null>(null);
  const [initial, setInitial] = useState<CalendarAnnouncementPayload>(EMPTY);
  const [form, setForm] = useState<CalendarAnnouncementPayload>(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const begin = (announcement: CalendarAnnouncement | null) => {
    const next = announcement ? payloadOf(announcement) : EMPTY;
    setEditing(announcement);
    setInitial(next);
    setForm(next);
    setError(null);
    setOpen(true);
  };

  const reset = () => {
    setOpen(false);
    setEditing(null);
    setForm(EMPTY);
    setInitial(EMPTY);
    setError(null);
  };

  const patch = (next: Partial<CalendarAnnouncementPayload>) =>
    setForm((current) => ({ ...current, ...next }));

  const isDirty = open && JSON.stringify(form) !== JSON.stringify(initial);

  /** Returns the payload to submit, or null with `error` set. */
  const validate = (): CalendarAnnouncementPayload | null => {
    if (!form.title.trim()) {
      setError(t("admin.announcements.errorTitleRequired"));
      return null;
    }
    if (form.startsAt && form.endsAt && new Date(form.endsAt) <= new Date(form.startsAt)) {
      setError(t("admin.announcements.errorWindow"));
      return null;
    }
    setError(null);
    return { ...form, title: form.title.trim() };
  };

  return { open, editing, form, patch, error, isDirty, startCreate: () => begin(null), startEdit: begin, reset, validate };
}
