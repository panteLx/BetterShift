import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { queryKeys } from "@/lib/query-keys";
import { generateTempId } from "@/lib/utils";
import { isRateLimitError, handleRateLimitError } from "@/lib/rate-limit-client";
import type {
  CalendarAnnouncement,
  CalendarAnnouncementPayload,
} from "@/hooks/useCalendarAnnouncements";

/** Thrown instead of a plain Error on a 429 so onError can show the rate-limit toast. */
class RateLimitError extends Error {
  constructor(public response: Response) {
    super("Rate limit exceeded");
    this.name = "RateLimitError";
  }
}

async function request(url: string, method: string, body?: CalendarAnnouncementPayload) {
  const response = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (isRateLimitError(response)) throw new RateLimitError(response);
  if (!response.ok) throw new Error(`${method} ${url} failed: ${response.status}`);
}

interface Context {
  previous?: CalendarAnnouncement[];
}

/**
 * CRUD for a calendar's announcements, optimistic on the management list per
 * the onMutate/onError/onSettled pattern in hooks/useShifts.ts. Each mutation
 * invalidates the banner list too, so the change shows up without a reload.
 */
export function useCalendarAnnouncementActions(calendarId: string) {
  const t = useTranslations();
  const queryClient = useQueryClient();
  const manageKey = queryKeys.calendarAnnouncements.manage(calendarId);
  const base = `/api/calendars/${calendarId}/announcements`;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: manageKey });
    queryClient.invalidateQueries({
      queryKey: queryKeys.calendarAnnouncements.visible(calendarId),
    });
  };

  const onMutate =
    (patch: (list: CalendarAnnouncement[]) => CalendarAnnouncement[]) =>
    async (): Promise<Context> => {
      await queryClient.cancelQueries({ queryKey: manageKey });
      const previous = queryClient.getQueryData<CalendarAnnouncement[]>(manageKey);
      queryClient.setQueryData<CalendarAnnouncement[]>(manageKey, (old = []) => patch(old));
      return { previous };
    };

  const onError =
    (message: () => string) => async (err: Error, _vars: unknown, context?: Context) => {
      if (context?.previous) queryClient.setQueryData(manageKey, context.previous);
      console.error("Calendar announcement mutation failed:", err);
      if (err instanceof RateLimitError) {
        await handleRateLimitError(err.response, t);
        return;
      }
      toast.error(message());
    };

  const createMutation = useMutation<void, Error, CalendarAnnouncementPayload, Context>({
    mutationFn: (payload) => request(base, "POST", payload),
    onMutate: (payload) =>
      onMutate((list) => [
        {
          id: `temp-${generateTempId()}`,
          createdAt: new Date().toISOString(),
          createdByName: null,
          ...payload,
        },
        ...list,
      ])(),
    onError: onError(() => t("calendarAnnouncements.saveFailed")),
    onSettled: invalidate,
  });

  const updateMutation = useMutation<
    void,
    Error,
    { id: string; payload: CalendarAnnouncementPayload },
    Context
  >({
    mutationFn: ({ id, payload }) => request(`${base}/${id}`, "PATCH", payload),
    onMutate: ({ id, payload }) =>
      onMutate((list) => list.map((a) => (a.id === id ? { ...a, ...payload } : a)))(),
    onError: onError(() => t("calendarAnnouncements.saveFailed")),
    onSettled: invalidate,
  });

  const deleteMutation = useMutation<void, Error, string, Context>({
    mutationFn: (id) => request(`${base}/${id}`, "DELETE"),
    onMutate: (id) => onMutate((list) => list.filter((a) => a.id !== id))(),
    onError: onError(() => t("calendarAnnouncements.deleteFailed")),
    onSettled: invalidate,
  });

  const attempt = async (run: () => Promise<unknown>) => {
    try {
      await run();
      return true;
    } catch {
      return false;
    }
  };

  return {
    create: (payload: CalendarAnnouncementPayload) =>
      attempt(() => createMutation.mutateAsync(payload)),
    update: (id: string, payload: CalendarAnnouncementPayload) =>
      attempt(() => updateMutation.mutateAsync({ id, payload })),
    remove: (id: string) => attempt(() => deleteMutation.mutateAsync(id)),
    /** The PATCH route takes the whole announcement, so the toggle resends the cached row with `enabled` flipped. */
    toggle: (id: string, enabled: boolean) => {
      const row = queryClient
        .getQueryData<CalendarAnnouncement[]>(manageKey)
        ?.find((a) => a.id === id);
      if (!row) return Promise.resolve(false);
      return attempt(() =>
        updateMutation.mutateAsync({
          id,
          payload: {
            title: row.title,
            body: row.body,
            tone: row.tone,
            enabled,
            startsAt: row.startsAt,
            endsAt: row.endsAt,
          },
        })
      );
    },
  };
}
