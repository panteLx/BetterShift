"use client";

import { Component, createRef, type ReactNode } from "react";
import { prefersReducedMotion, showGhost, takeGhost } from "@/lib/motion";
import { cn } from "@/lib/utils";

const TURN: KeyframeAnimationOptions = {
  duration: 380,
  easing: "cubic-bezier(0.22, 0.8, 0.2, 1)",
};

interface PeriodStageProps {
  /** Which unit is paged; switching it is a view change, not a page turn */
  unit: "month" | "week";
  /** Sortable start of the period, its sign against the previous one gives the direction */
  start: number;
  className?: string;
  children: ReactNode;
}

/**
 * Turns the calendar page: the old period slides out while the new one slides in
 * right behind it. A class component, because only getSnapshotBeforeUpdate can
 * copy the old period before React replaces it. The grid itself never remounts,
 * so it keeps its measured size.
 */
export class PeriodStage extends Component<PeriodStageProps> {
  private readonly stage = createRef<HTMLDivElement>();
  private running: Animation[] = [];

  getSnapshotBeforeUpdate(previous: PeriodStageProps): HTMLElement | null {
    const { unit, start } = this.props;
    if (previous.unit !== unit || previous.start === start) return null;
    const stage = this.stage.current;
    return stage && !prefersReducedMotion() ? takeGhost(stage) : null;
  }

  componentDidUpdate(previous: PeriodStageProps, _state: unknown, ghost: HTMLElement | null) {
    const stage = this.stage.current;
    const page = stage?.firstElementChild;
    const oldPage = ghost?.firstElementChild;
    if (!stage || !page || !ghost || !oldPage) return;

    this.running.forEach((animation) => animation.cancel());
    showGhost(stage, ghost);

    const side = this.props.start > previous.start ? 1 : -1;
    const leave = oldPage.animate(
      [{ translate: "0 0" }, { translate: `${-100 * side}% 0` }],
      { ...TURN, fill: "forwards" }
    );
    const enter = page.animate([{ translate: `${100 * side}% 0` }, { translate: "0 0" }], TURN);
    leave.onfinish = leave.oncancel = () => ghost.remove();
    this.running = [leave, enter];
  }

  componentWillUnmount() {
    this.running.forEach((animation) => animation.cancel());
  }

  render() {
    return (
      <div
        ref={this.stage}
        data-slot="calendar-surface"
        className={cn("flex flex-col overflow-x-clip", this.props.className)}
      >
        {this.props.children}
      </div>
    );
  }
}
