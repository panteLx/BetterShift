import { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const TONES = {
  brand: "bg-brand-soft text-brand",
  neutral: "bg-surface-sunken text-fg-secondary",
  danger: "bg-danger-soft text-danger",
};

/** Centered icon tile, title and next step for empty and blocked screens. */
export function EmptyStateBlock({
  icon: Icon,
  tone = "neutral",
  title,
  description,
  actions,
}: {
  icon: LucideIcon;
  tone?: keyof typeof TONES;
  title: ReactNode;
  description: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="panel-card rise flex w-full max-w-[520px] flex-col items-center gap-4 rounded-3xl px-6 py-10 text-center sm:px-10 sm:py-12">
      <div
        className={cn(
          "flex size-[60px] items-center justify-center rounded-2xl",
          TONES[tone]
        )}
      >
        <Icon className="size-6" />
      </div>
      <div>
        <h1 className="text-[24px] font-bold leading-tight tracking-[-0.02em] text-fg-strong">
          {title}
        </h1>
        <p className="mt-[7px] text-pretty text-[14.5px] leading-[1.6] text-fg-secondary">
          {description}
        </p>
      </div>
      {actions && (
        <div className="mt-1 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
          {actions}
        </div>
      )}
    </div>
  );
}

/** Button sizing for the actions of an EmptyStateBlock; give icons `size-[17px]`. */
export const stateActionClass =
  "h-11 gap-2 rounded-md px-[18px] text-[14px] font-semibold has-[>svg]:px-[18px]";
