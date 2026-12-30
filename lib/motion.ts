// Mirrors --dur-base in globals.css; the Web Animations API takes numbers only
const DISSOLVE_MS = 200;

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A detached, inert picture of what `element` shows right now, for animating the
 * old content away. Pinned to the visible part, so it neither jumps when the
 * scroller resets nor covers the footer.
 */
export function takeGhost(element: HTMLElement): HTMLElement | null {
  const parent = element.parentElement;
  if (!parent) return null;

  const box = element.getBoundingClientRect();
  const frame = parent.getBoundingClientRect();
  const top = Math.max(box.top, frame.top);
  const ghost = document.createElement("div");
  ghost.dataset.slot = "calendar-ghost";
  ghost.inert = true;
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${box.left}px`,
    top: `${top}px`,
    width: `${box.width}px`,
    height: `${Math.max(0, Math.min(box.bottom, frame.bottom) - top)}px`,
    overflow: "hidden",
    borderRadius: getComputedStyle(element).borderRadius,
    pointerEvents: "none",
  });

  const copy = element.cloneNode(true) as HTMLElement;
  delete copy.dataset.slot;
  Object.assign(copy.style, {
    position: "absolute",
    left: "0",
    top: `${box.top - top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    margin: "0",
    borderRadius: "0",
    animation: "none",
  });
  // A copied entrance would play a second time
  copy.querySelectorAll<HTMLElement>("[data-motion]").forEach((node) => delete node.dataset.motion);
  ghost.append(copy);
  return ghost;
}

/** Puts a ghost on top of `element`, replacing one that is still on its way out */
export function showGhost(element: HTMLElement, ghost: HTMLElement): void {
  const parent = element.parentElement;
  parent?.querySelector('[data-slot="calendar-ghost"]')?.remove();
  parent?.append(ghost);
}

/**
 * Leaves a fading copy of `element` on top of itself, so whatever replaces its
 * content dissolves in. Call it right before the state change. A copy rather
 * than a view transition, because browsers ignore clicks on the elements a
 * view transition captures.
 */
export function dissolve(element: HTMLElement | null): void {
  const ghost = element && !prefersReducedMotion() ? takeGhost(element) : null;
  if (!element || !ghost) return;

  ghost.style.background = "var(--surface-card)";
  showGhost(element, ghost);

  // Clones start scrolled to the top
  const originals = element.querySelectorAll("*");
  ghost.firstElementChild?.querySelectorAll("*").forEach((node, index) => {
    const { scrollTop } = originals[index];
    if (scrollTop > 0) node.scrollTop = scrollTop;
  });

  const animation = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: DISSOLVE_MS,
    easing: "ease-out",
    fill: "forwards",
  });
  animation.onfinish = animation.oncancel = () => ghost.remove();
}
