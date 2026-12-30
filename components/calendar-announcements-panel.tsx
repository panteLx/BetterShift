"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { PanelBody, PanelFooter } from "@/components/panel-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import {
  ChoiceChips,
  Field,
  ListRow,
  Pill,
  RowIconButton,
  ToggleRow,
  inputClass,
  textareaClass,
} from "@/components/form-kit";
import { Switch } from "@/components/ui/switch";
import {
  BODY_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  getAnnouncementStatus,
  type AnnouncementStatus,
  type AnnouncementTone,
} from "@/lib/announcement-status";
import { fromLocalInput, toLocalInput } from "@/lib/datetime-local";
import { useCalendarPermission } from "@/hooks/useCalendarPermission";
import { useReportDirty } from "@/hooks/useDirtyState";
import {
  useManagedCalendarAnnouncements,
  type CalendarAnnouncement,
} from "@/hooks/useCalendarAnnouncements";
import { useCalendarAnnouncementActions } from "@/hooks/useCalendarAnnouncementActions";
import { useCalendarAnnouncementForm } from "@/hooks/useCalendarAnnouncementForm";

interface CalendarAnnouncementsPanelProps {
  calendarId: string;
  onDirtyChange?: (dirty: boolean) => void;
}

// Static suffixes keep the i18n scanner able to resolve admin.announcements.status* keys.
const STATUS_SUFFIX: Record<AnnouncementStatus, string> = {
  active: "Active",
  scheduled: "Scheduled",
  expired: "Expired",
  off: "Off",
};
const STATUS_TONE: Record<AnnouncementStatus, "success" | "brand" | "neutral"> = {
  active: "success",
  scheduled: "brand",
  expired: "neutral",
  off: "neutral",
};

function AnnouncementRow({
  announcement,
  busy,
  toggleDisabled,
  onToggle,
  onEdit,
  onDelete,
}: {
  announcement: CalendarAnnouncement;
  busy: boolean;
  /** The row being edited: its form holds `enabled`, so a row toggle would be undone by the next save. */
  toggleDisabled: boolean;
  onToggle: (announcement: CalendarAnnouncement, enabled: boolean) => void;
  onEdit: (announcement: CalendarAnnouncement) => void;
  onDelete: (announcement: CalendarAnnouncement) => void;
}) {
  const t = useTranslations();
  const status = getAnnouncementStatus({
    enabled: announcement.enabled,
    startsAt: announcement.startsAt ? new Date(announcement.startsAt) : null,
    endsAt: announcement.endsAt ? new Date(announcement.endsAt) : null,
  });
  return (
    <ListRow className={busy ? "opacity-60" : undefined}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[14px] font-semibold text-fg-strong">
            {announcement.title}
          </span>
          <Pill tone={STATUS_TONE[status]}>
            {t(`admin.announcements.status${STATUS_SUFFIX[status]}`)}
          </Pill>
        </div>
        {announcement.body && (
          <p className="truncate text-[12.5px] text-fg-tertiary">{announcement.body}</p>
        )}
      </div>
      <Switch
        checked={announcement.enabled}
        onCheckedChange={(enabled) => onToggle(announcement, enabled)}
        disabled={busy || toggleDisabled}
        aria-label={t("admin.announcements.enabled")}
      />
      <RowIconButton
        icon={Pencil}
        label={t("admin.announcements.edit")}
        onClick={() => onEdit(announcement)}
        disabled={busy}
      />
      <RowIconButton
        icon={Trash2}
        label={t("admin.announcements.delete")}
        tone="danger"
        onClick={() => onDelete(announcement)}
        disabled={busy}
      />
    </ListRow>
  );
}

/** Calendar settings section for managing the calendar's own announcements. */
export function CalendarAnnouncementsPanel({
  calendarId,
  onDirtyChange,
}: CalendarAnnouncementsPanelProps) {
  const t = useTranslations();
  const permission = useCalendarPermission(calendarId);
  const canManage = permission.can("manageAnnouncements");
  const { announcements, isLoading } = useManagedCalendarAnnouncements(calendarId, canManage);
  const actions = useCalendarAnnouncementActions(calendarId);
  const form = useCalendarAnnouncementForm();

  const [isSaving, setIsSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CalendarAnnouncement | null>(null);

  useReportDirty(form.isDirty, onDirtyChange);

  if (!canManage) return null;

  const handleSave = async () => {
    const payload = form.validate();
    if (!payload) return;
    setIsSaving(true);
    try {
      const ok = form.editing
        ? await actions.update(form.editing.id, payload)
        : await actions.create(payload);
      if (ok) form.reset();
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = async (announcement: CalendarAnnouncement, enabled: boolean) => {
    setBusyId(announcement.id);
    try {
      await actions.toggle(announcement.id, enabled);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    const target = deleteTarget;
    if (!target) return;
    setDeleteTarget(null);
    setBusyId(target.id);
    try {
      const ok = await actions.remove(target.id);
      if (ok && form.editing?.id === target.id) form.reset();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <PanelBody>
        <div className="flex flex-col gap-4">
          {announcements.length === 0 && !isLoading && (
            <p className="rounded-[11px] border border-dashed border-control px-4 py-5 text-center text-[13px] text-fg-tertiary">
              {t("calendarAnnouncements.empty")}
            </p>
          )}

          {announcements.length > 0 && (
            <div className="flex flex-col gap-2">
              {announcements.map((announcement) => (
                <AnnouncementRow
                  key={announcement.id}
                  announcement={announcement}
                  // Optimistic rows have no server id yet; PATCH/DELETE on them would 404.
                  busy={busyId === announcement.id || announcement.id.startsWith("temp-")}
                  toggleDisabled={form.open && form.editing?.id === announcement.id}
                  onToggle={handleToggle}
                  onEdit={form.startEdit}
                  onDelete={setDeleteTarget}
                />
              ))}
            </div>
          )}

          {form.open && (
            <div className="flex flex-col gap-4 border-t border-line pt-4">
              <Field label={t("admin.announcements.fieldTitle")} htmlFor="calendar-announcement-title">
                <Input
                  id="calendar-announcement-title"
                  className={inputClass}
                  value={form.form.title}
                  maxLength={TITLE_MAX_LENGTH}
                  onChange={(e) => form.patch({ title: e.target.value })}
                  placeholder={t("admin.announcements.fieldTitlePlaceholder")}
                  disabled={isSaving}
                  autoFocus
                />
              </Field>

              <Field label={t("admin.announcements.fieldBody")} htmlFor="calendar-announcement-body">
                <Textarea
                  id="calendar-announcement-body"
                  className={textareaClass}
                  rows={4}
                  value={form.form.body ?? ""}
                  maxLength={BODY_MAX_LENGTH}
                  onChange={(e) => form.patch({ body: e.target.value || null })}
                  placeholder={t("admin.announcements.fieldBodyPlaceholder")}
                  disabled={isSaving}
                />
              </Field>

              <Field label={t("admin.announcements.fieldTone")}>
                <ChoiceChips<AnnouncementTone>
                  value={form.form.tone}
                  onChange={(tone) => form.patch({ tone })}
                  options={[
                    { value: "info", label: t("admin.announcements.toneInfo") },
                    { value: "warning", label: t("admin.announcements.toneWarning") },
                    { value: "danger", label: t("admin.announcements.toneDanger") },
                  ]}
                />
              </Field>

              <ToggleRow
                id="calendar-announcement-enabled"
                title={t("admin.announcements.enabled")}
                description={t("admin.announcements.enabledHint")}
                checked={form.form.enabled}
                onCheckedChange={(enabled) => form.patch({ enabled })}
                disabled={isSaving}
              />

              <Field
                label={t("admin.announcements.startsAt")}
                htmlFor="calendar-announcement-starts-at"
                hint={t("admin.announcements.windowHint")}
              >
                <Input
                  id="calendar-announcement-starts-at"
                  type="datetime-local"
                  className={inputClass}
                  value={toLocalInput(form.form.startsAt)}
                  onChange={(e) => form.patch({ startsAt: fromLocalInput(e.target.value) })}
                  disabled={isSaving}
                />
              </Field>
              <Field label={t("admin.announcements.endsAt")} htmlFor="calendar-announcement-ends-at">
                <Input
                  id="calendar-announcement-ends-at"
                  type="datetime-local"
                  className={inputClass}
                  value={toLocalInput(form.form.endsAt)}
                  onChange={(e) => form.patch({ endsAt: fromLocalInput(e.target.value) })}
                  disabled={isSaving}
                />
              </Field>

              {form.error && <p className="text-[12px] text-danger">{form.error}</p>}
            </div>
          )}
        </div>
      </PanelBody>

      <PanelFooter>
        {form.open ? (
          <>
            <Button
              type="button"
              variant="outline"
              className="h-10 flex-1 font-semibold"
              onClick={form.reset}
              disabled={isSaving}
            >
              {t("common.cancel")}
            </Button>
            <Button
              aria-busy={isSaving}
              type="button"
              className="h-10 flex-1 font-semibold"
              onClick={handleSave}
              disabled={isSaving || !form.form.title.trim() || (!!form.editing && !form.isDirty)}
            >
              {t("common.save")}
            </Button>
          </>
        ) : (
          <Button type="button" className="h-10 w-full font-semibold" onClick={form.startCreate}>
            <Plus className="size-4" />
            {t("calendarAnnouncements.addButton")}
          </Button>
        )}
      </PanelFooter>

      <ConfirmationDialog
        open={!!deleteTarget}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        title={t("admin.announcements.deleteTitle")}
        description={t("admin.announcements.deleteDescription")}
        cancelText={t("common.cancel")}
        confirmText={t("common.delete")}
        confirmVariant="destructive"
      />
    </>
  );
}
