/**
 * The installed app on iOS, after the keyboard: iOS scrolls the window to keep a field in sight while
 * the keyboard is up, and after it goes down it can leave the window scrolled past the page's end
 * (or, under a sheet's scroll lock, past 0), so the app sits too high with a strip of nothing under
 * it (owner, 2026-12-07: "an empty bar will appear at the bottom of the screen"). Once no field is
 * focused and the visible area is the whole window again, scroll back inside the page.
 */

const isField = (el: Element | null): boolean =>
  el instanceof HTMLElement &&
  (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|range|button|submit|reset|color|file|image)$/i.test((el as HTMLInputElement).type)));

/** How far past the page's end the window is scrolled (0 when it isn't). */
export function overscrolled(scrollY: number, scrollHeight: number, innerHeight: number): number {
  return Math.max(0, scrollY - Math.max(0, scrollHeight - innerHeight));
}

export function installViewportFix(): () => void {
  const vv = window.visualViewport;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fix = () => {
    if (isField(document.activeElement)) return;
    // still shrunk: the keyboard is on its way down
    if (vv && vv.height < window.innerHeight - 1 && vv.scale <= 1.01) return;
    const past = overscrolled(window.scrollY, document.documentElement.scrollHeight, window.innerHeight);
    if (past > 0.5) window.scrollTo(window.scrollX, window.scrollY - past);
  };
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(fix, 120);
  };
  document.addEventListener("focusout", soon);
  vv?.addEventListener("resize", soon);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("focusout", soon);
    vv?.removeEventListener("resize", soon);
  };
}
