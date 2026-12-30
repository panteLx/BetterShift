// Mirrors --dur-base in globals.css; the Web Animations API takes numbers only
const DISSOLVE_MS = 200;

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Leaves a fading copy of `element` on top of itself, so whatever replaces its
 * content dissolves in. Call it right before the state change. A copy rather
 * than a view transition, because browsers ignore clicks on the elements a
 * view transition captures.
 */
export function dissolve(element: HTMLElement | null): void {
  const parent = element?.parentElement;
  if (!element || !parent || prefersReducedMotion()) return;

  const ghost = element.cloneNode(true) as HTMLElement;
  ghost.dataset.slot = "calendar-ghost";
  ghost.inert = true;
  Object.assign(ghost.style, {
    position: "absolute",
    left: `${element.offsetLeft}px`,
    top: `${element.offsetTop}px`,
    width: `${element.offsetWidth}px`,
    height: `${element.offsetHeight}px`,
    overflow: "hidden",
    background: "var(--background)",
    pointerEvents: "none",
  });

  parent.querySelector('[data-slot="calendar-ghost"]')?.remove();
  parent.append(ghost);

  // Clones start scrolled to the top
  const originals = element.querySelectorAll("*");
  ghost.querySelectorAll("*").forEach((node, index) => {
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
