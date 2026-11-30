"use client";

/**
 * Back to top (DESIGN.md "Back to top", owner-locked 2026-11-30): a 44 navy round button at the
 * right, on Play's centre line. It shows once the screen is more than three screens down, steps
 * aside with Play while you scroll down (back on scroll up or after 1 s idle), and leaves within
 * three screens of the top. A press glides to the top; from further than two screens down it first
 * jumps to two screens down, so the glide is short from anywhere. Written straight to the button,
 * so scrolling never re-renders it.
 */
import { ArrowUp } from "lucide-react";
import { useEffect, useRef } from "react";
import { isLocked, scrollY } from "@/nav/scroll";

/** Shown past this many screens down; a press jumps to `JUMP` screens down first. */
const SHOW = 3;
const JUMP = 2;

export function BackToTop() {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let last = scrollY();
    let rest: ReturnType<typeof setTimeout> | undefined;
    const apply = (away: boolean) => {
      const el = ref.current;
      if (!el) return;
      const far = scrollY() > SHOW * window.innerHeight;
      el.toggleAttribute("data-far", far);
      el.toggleAttribute("data-away", away);
      // out of sight is out of the tab order and the accessibility tree too; but with keyboard focus it
      // stays (pressed from the keyboard, focus would fall to the page): it goes on blur
      const gone = (!far || away) && !el.matches(":focus-visible");
      el.inert = gone;
      if (gone) el.setAttribute("aria-hidden", "true");
      else el.removeAttribute("aria-hidden");
    };
    const button = ref.current;
    const onBlur = () => apply(button?.hasAttribute("data-away") ?? false);
    button?.addEventListener("blur", onBlur);
    const onScroll = () => {
      // a sheet or the player holds the page still: it stays as it was
      if (isLocked()) return;
      const y = scrollY();
      // the same step-aside as Play (src/screens/feedParts.tsx)
      apply(y > last && y > 8);
      last = y;
      clearTimeout(rest);
      rest = setTimeout(() => apply(false), 1000);
    };
    apply(false);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      clearTimeout(rest);
      button?.removeEventListener("blur", onBlur);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);
  const toTop = () => {
    if (isLocked()) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return window.scrollTo(0, 0);
    const near = JUMP * window.innerHeight;
    if (window.scrollY > near) window.scrollTo(0, near);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  return (
    <button ref={ref} type="button" className="back-to-top" aria-label="Back to top" title="Back to top" onClick={toTop} data-testid="back-to-top" inert aria-hidden>
      <ArrowUp aria-hidden />
    </button>
  );
}
