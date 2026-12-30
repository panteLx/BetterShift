import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

function Bone({ className }: { className?: string }) {
  return <span className={cn("skeleton-bone block rounded-md bg-surface-sunken", className)} />;
}

const DAYS = Array.from({ length: 35 }, (_, index) => index);
const COLUMNS = DAYS.slice(0, 7);
// Days with a placeholder entry; irregular, so it reads as a plan and not as a table
const FILLED = new Set([1, 2, 3, 7, 8, 11, 12, 15, 16, 17, 20, 22, 23, 24, 28, 29]);

/**
 * Stands in for the calendar while it loads. Mirrors the measures of AppHeader,
 * CalendarWorkspace and MonthGrid, so nothing jumps once the data is there.
 * Sized by breakpoints only: the server does not know the viewport.
 */
export function CalendarSkeleton() {
  const t = useTranslations();
  return (
    <div role="status" data-slot="calendar-skeleton" className="flex h-dvh flex-col bg-canvas">
      <span className="sr-only">{t("common.loading")}</span>

      <div data-slot="skeleton-header" className="on-canvas shrink-0">
        <div className="flex h-14 items-center gap-3 px-4 lg:h-16">
          <Bone className="size-[30px]" />
          <Bone className="h-9 w-32" />
          <Bone className="hidden h-9 w-64 lg:block" />
          <span className="flex-1" />
          <Bone className="size-9" />
          <Bone className="size-9" />
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col lg:pb-4 lg:pl-4 lg:pt-1">
          <div className="on-canvas flex items-center px-3.5 pb-3 pt-2 lg:hidden">
            <Bone className="h-6 w-36" />
            <span className="flex-1" />
            <Bone className="h-9 w-48" />
          </div>

          <div className="panel-card mx-2 mb-2.5 flex min-h-0 flex-1 flex-col pb-1.5 pt-3 lg:mx-0 lg:mb-0 lg:pb-2.5 lg:pt-0">
            <div className="grid grid-cols-7 px-1 pb-[5px] lg:px-3.5 lg:pb-0 lg:pt-4">
              {COLUMNS.map((column) => (
                <span
                  key={column}
                  className="flex items-center px-1 text-[10.5px] lg:px-2.5 lg:pb-2 lg:text-[11.5px]"
                >
                  {/* Keeps the line height of the real weekday label */}
                  &nbsp;
                  <Bone className="h-2.5 w-6 lg:w-16" />
                </span>
              ))}
            </div>

            <div
              data-slot="skeleton-grid"
              className="grid min-h-0 flex-1 grid-cols-7 grid-rows-5 gap-[2px] px-1 lg:mx-3.5 lg:gap-px lg:bg-line-grid lg:px-0"
            >
              {DAYS.map((day) => (
                <span key={day} className="flex flex-col gap-1.5 bg-surface-cell px-0.5 py-1.5 lg:p-2.5">
                  <Bone className="size-[18px]" />
                  {FILLED.has(day) && <Bone className="h-[19px]" />}
                </span>
              ))}
          </div>
          </div>

          <div className="flex h-[152px] shrink-0 flex-col justify-between rounded-t-3xl bg-surface-card shadow-panel px-3.5 py-3 lg:hidden">
            <span className="flex gap-2">
              <Bone className="h-12 flex-1" />
              <Bone className="h-12 flex-1" />
            </span>
            <span className="flex items-center justify-between">
              <Bone className="h-9 w-48" />
              <Bone className="size-10" />
            </span>
          </div>
        </div>

        <div className="hidden w-[352px] shrink-0 flex-col gap-3 pb-4 pl-3.5 pr-4 pt-1 lg:flex">
          <div className="panel-card flex flex-col gap-3 p-[18px]">
            <Bone className="h-3 w-16" />
            <Bone className="h-6 w-44" />
            <Bone className="h-9 w-56" />
          </div>
          <div className="panel-card flex flex-1 flex-col gap-2 p-3.5">
            <Bone className="h-16" />
            <Bone className="h-16" />
          </div>
          <div className="panel-card flex h-[200px] flex-col gap-3 p-[18px]">
            <Bone className="h-3 w-28" />
            <Bone className="h-9 w-56" />
            <Bone className="h-9 w-56" />
          </div>
        </div>
      </div>
    </div>
  );
}
