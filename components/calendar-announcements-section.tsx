"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/form-kit";
import { AnnouncementEditSheet } from "@/components/admin/announcement-edit-sheet";
import type { AdminAnnouncement, AnnouncementPayload } from "@/hooks/useAdminAnnouncements";

interface CalendarAnnouncementsSectionProps {
  calendarId: string;
}

export function CalendarAnnouncementsSection({
  calendarId,
}: CalendarAnnouncementsSectionProps) {
  const [items, setItems] = useState<AdminAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<AdminAnnouncement | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadAnnouncements = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        calendarId,
        scope: "calendar",
      });
      const res = await fetch(`/api/admin/announcements?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Failed to load calendar announcements");
        setItems([]);
      } else {
        const list: AdminAnnouncement[] = Array.isArray(data.announcements)
          ? data.announcements
          : [];
        setItems(list.filter((a) => (a as AdminAnnouncement & { calendarId?: string | null }).calendarId === calendarId));
      }
    } catch {
      setError("Failed to load calendar announcements");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [calendarId]);

  useEffect(() => {
    void loadAnnouncements();
  }, [loadAnnouncements]);

  const handleCreate = () => {
    setEditing(null);
    setSheetOpen(true);
  };

  const handleEdit = (item: AdminAnnouncement) => {
    setEditing(item);
    setSheetOpen(true);
  };

  const handleSubmit = async (payload: AnnouncementPayload) => {
    setSaving(true);
    try {
      const body = {
        ...payload,
        calendarId,
      };
      const url = editing
        ? `/api/admin/announcements/${editing.id}`
        : "/api/admin/announcements";
      const method = editing ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to save announcement");
      }
      await loadAnnouncements();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/admin/announcements/${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setItems((prev) => prev.filter((item) => item.id !== id));
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <SectionLabel className="mb-0">Calendar announcements</SectionLabel>
        <Button
          type="button"
          size="sm"
          onClick={handleCreate}
          className="h-8 gap-1.5"
        >
          <Plus className="size-3.5" />
          New announcement
        </Button>
      </div>

      <p className="text-xs text-fg-tertiary">
        Shown on this calendar when enabled and within any active schedule window. Global system announcements remain managed in Admin.
      </p>

      {loading && (
        <p className="py-4 text-xs text-fg-tertiary">Loading announcements...</p>
      )}

      {!loading && error && (
        <p className="rounded-md border border-danger/30 bg-danger/10 p-3 text-xs text-danger">
          {error}
        </p>
      )}

      {!loading && !error && items.length === 0 && (
        <div className="rounded-lg border border-dashed border-line p-4 text-center text-xs text-fg-tertiary">
          No calendar-specific announcements yet.
        </div>
      )}

      {!loading && !error && items.length > 0 && (
        <div className="flex flex-col gap-2">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-start justify-between gap-3 rounded-lg border border-line bg-surface p-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium text-fg-strong">
                    {item.title}
                  </span>
                  <span className="rounded bg-surface-sunken px-1.5 py-0.5 text-[11px] capitalize text-fg-secondary">
                    {item.tone}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[11px] ${
                      item.enabled
                        ? "bg-emerald-500/15 text-emerald-500"
                        : "bg-surface-sunken text-fg-tertiary"
                    }`}
                  >
                    {item.enabled ? "Enabled" : "Disabled"}
                  </span>
                </div>
                {item.body && (
                  <p className="mt-1 whitespace-pre-line text-xs text-fg-secondary">
                    {item.body}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleEdit(item)}
                  aria-label={`Edit ${item.title}`}
                  className="h-8 w-8 p-0"
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={deletingId === item.id}
                  onClick={() => handleDelete(item.id)}
                  aria-label={`Delete ${item.title}`}
                  className="h-8 w-8 p-0 text-danger hover:text-danger"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <AnnouncementEditSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        announcement={editing}
        onSubmit={handleSubmit}
        isSaving={saving}
      />
    </section>
  );
}
