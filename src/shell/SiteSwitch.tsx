"use client";

/**
 * The site switch (S5, DESIGN.md "One switch for both sites", docs/inkbunny/UX.md §13): eLicks21 · stInkBunny · Both, one
 * choice for the whole app. On a phone it is the tab bar's right end, showing the mark and the name of the side you are on, with
 * three hands:
 *  - a tap raises three bubbles in a column above it; a tap on one picks it, a tap anywhere else puts them away;
 *  - a flick up or down (more than 14, more up-and-down than sideways, let go within 200 ms) goes to the next side or the
 *    one before, round and round, with no bubbles;
 *  - a press held 200 ms raises the bubbles under the thumb; the bubble under it grows and letting go on one picks it.
 * On a computer (the sidebar) it is the same button with a tap, a click or the keyboard. The new colours are uncovered, never
 * faded: a circle from the switch after a pick, a rise from the bar after a flick (src/app/globals.css, `data-nav`);
 * reduced motion changes them at once. Its own chunk: only Inkbunny-on loads it.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal, flushSync } from "react-dom";
import { SiteMark, SiteName, SITE_LABEL } from "@/components/SiteMark";
import { runTransition } from "@/nav/transition";
import { getPrefs } from "@/state/prefs";
import { currentSite, useSiteChoice } from "@/state/site";
import { SWITCH_SITES, type FeedSite } from "@/state/sources";
import { CAP, capTransform, type TubeGeo } from "./tube";

/** A press held this long raises the bubbles under the thumb; a flick must be over before it. */
const HOLD_MS = 200;
/** A flick: more than this far, more up-and-down than sideways. */
const FLICK = 14;

interface Place {
  /** the switch's centre */
  x: number;
  y: number;
  /** the switch's box, for where the bubbles stand */
  rect: DOMRect;
}

/** Go to a side. A flick (`how` = roll) uncovers the colours from the bar, a pick from the switch. */
function go(next: FeedSite, how: "switch" | "roll", at: { x: number; y: number }, done?: () => void): void {
  if (next === currentSite()) return done?.();
  const root = document.documentElement;
  root.style.setProperty("--sw-x", `${Math.round(at.x)}px`);
  root.style.setProperty("--sw-y", `${Math.round(at.y)}px`);
  root.style.setProperty("--sw-r", `${Math.ceil(Math.hypot(Math.max(at.x, innerWidth - at.x), Math.max(at.y, innerHeight - at.y)))}px`);
  runTransition(how, () => {
    getPrefs().setSite(next);
    done?.();
  });
}

/** `geo`: the tab bar's geometry (the bar variant stands at its right end, after a divider); none in the sidebar. */
export default function SiteSwitch({ geo }: { geo?: TubeGeo }) {
  const variant = geo ? "bar" : "side";
  const style: CSSProperties | undefined = geo ? { transform: capTransform(geo, "cap"), width: CAP, marginLeft: -CAP / 2 } : undefined;
  const site = useSiteChoice();
  const btn = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [hot, setHot] = useState<FeedSite | null>(null);
  // the face rolls in after a flick (up = the next side rises from below)
  const [roll, setRoll] = useState<1 | -1 | 0>(0);
  // the mark's ears grow in once the side has changed, not on the first paint
  const [was, setWas] = useState(site);
  const [fresh, setFresh] = useState(false);
  if (was !== site) {
    setWas(site);
    setFresh(true);
  }
  const open = place !== null;
  // the live values the native handlers read
  const now = useRef({ site, open });
  useEffect(() => {
    now.current = { site, open };
  });

  const here = () => {
    const rect = btn.current!.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, rect };
  };
  const close = (refocus = false) => {
    setPlace(null);
    setHot(null);
    if (refocus) btn.current?.focus();
  };
  const pick = (next: FeedSite) => {
    const at = here();
    // the bubbles go first, so the colours are uncovered over a clean screen
    const back = !!menu.current?.contains(document.activeElement);
    flushSync(() => close(back));
    setRoll(0);
    go(next, "switch", at);
  };
  const flick = (d: 1 | -1) => {
    const next = SWITCH_SITES[(SWITCH_SITES.indexOf(now.current.site) + d + SWITCH_SITES.length) % SWITCH_SITES.length];
    setRoll(d);
    go(next, "roll", { x: innerWidth / 2, y: innerHeight });
  };

  // the three hands, native so they run before the tab bar's own drag (which this switch must not start)
  useEffect(() => {
    const el = btn.current;
    if (!el) return;
    let h: { id: number; x: number; y: number; opened: boolean; was: boolean; timer: ReturnType<typeof setTimeout> } | null = null;
    const under = (e: PointerEvent): FeedSite | null => {
      const b = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-to]");
      return (b?.dataset.to as FeedSite | undefined) ?? null;
    };
    const down = (e: PointerEvent) => {
      if ((e.pointerType === "mouse" && e.button) || !e.isPrimary) return;
      e.stopPropagation();
      const was = now.current.open;
      const id = e.pointerId;
      h = { id, x: e.clientX, y: e.clientY, opened: false, was, timer: setTimeout(() => {
        if (!h || h.id !== id || h.was) return;
        h.opened = true;
        setPlace(here());
      }, HOLD_MS) };
      try {
        el.setPointerCapture(id);
      } catch {}
    };
    const move = (e: PointerEvent) => {
      if (h && e.pointerId === h.id && !h.opened && Math.max(Math.abs(e.clientX - h.x), Math.abs(e.clientY - h.y)) > FLICK) clearTimeout(h.timer);
      if (!h || e.pointerId !== h.id || !(h.opened || h.was)) return;
      setHot(under(e));
    };
    const up = (e: PointerEvent) => {
      if (!h || e.pointerId !== h.id) return;
      const s = h;
      h = null;
      clearTimeout(s.timer);
      const [dx, dy] = [e.clientX - s.x, e.clientY - s.y];
      const hit = s.opened || s.was ? under(e) : null;
      if (hit) return pick(hit);
      if (!s.opened && Math.abs(dy) > FLICK && Math.abs(dy) > Math.abs(dx)) return flick(dy < 0 ? 1 : -1);
      // a slow move that was not a flick is nothing, not a tap
      if (!s.opened && (Math.abs(dy) > FLICK || Math.abs(dx) > FLICK)) return;
      // a press that raised the bubbles and let go elsewhere leaves them open
      if (s.opened) return;
      if (s.was) return close();
      setPlace(here());
    };
    const cancel = () => {
      if (h) clearTimeout(h.timer);
      h = null;
    };
    // the click after a pointer is the pointer's (above); a keyboard's click has no pointer behind it
    const click = (e: MouseEvent) => {
      e.stopPropagation();
      if (e.detail !== 0) return;
      if (now.current.open) close();
      else setPlace(here());
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("click", click);
    return () => {
      cancel();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      el.removeEventListener("click", click);
    };
    // pick/flick/close only read refs and setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Esc puts the bubbles away; the arrow keys walk them; a keyboard opening focuses the side you are on
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const items = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>("[data-to]") ?? [])];
    if (document.activeElement === btn.current) items().find((b) => b.dataset.to === now.current.site)?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(true);
        return;
      }
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLButtonElement);
      if (!list.length) return;
      e.preventDefault();
      list[at < 0 ? (e.key === "ArrowDown" ? 0 : list.length - 1) : (at + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open]);

  const name = SITE_LABEL[site];
  const bar = variant === "bar";
  const bubbles =
    place &&
    createPortal(
      <>
        <div className="sw-scrim" data-variant={variant} onClick={() => close()} aria-hidden />
        <div
          ref={menu}
          className="sw-bubbles"
          data-variant={variant}
          role="menu"
          aria-label="Site"
          data-testid="site-menu"
          style={
            bar
              ? { right: Math.max(8, innerWidth - (place.x + 26)), bottom: innerHeight - place.rect.top + 8 }
              : { left: place.rect.right + 12, top: place.rect.top }
          }
        >
          {SWITCH_SITES.map((s, n) => (
            <button
              key={s}
              type="button"
              role="menuitemradio"
              aria-checked={s === site}
              className="sw-bub"
              data-to={s}
              data-hot={hot === s || undefined}
              data-testid={`site-${s}`}
              style={{ ["--n" as string]: n, ["--d" as string]: SWITCH_SITES.length - 1 - n }}
              onClick={() => pick(s)}
            >
              <i>
                <SiteMark site={s} />
              </i>
              <b>
                <SiteName site={s} />
              </b>
              <span className="sr-only">{SITE_LABEL[s]}</span>
            </button>
          ))}
        </div>
      </>,
      document.body,
    );

  return (
    <>
      {geo && <i className="tube-div" aria-hidden style={{ transform: capTransform(geo, "divider") }} />}
      <button
        ref={btn}
        type="button"
        className={bar ? "tube-tab tube-cap" : "side-switch"}
        style={style}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Showing ${name}. ${bar ? "Choose a side, or flick up or down for the next" : "Choose a side"}`}
        data-testid="site-switch"
        data-site-is={site}
      >
        <span className="sw-face" key={site} data-roll={roll || undefined}>
          <SiteMark site={site} live={fresh} />
          <SiteName site={site} />
        </span>
      </button>
      {bubbles}
    </>
  );
}
