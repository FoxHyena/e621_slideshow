"use client";

/**
 * The site switch (S5, DESIGN.md "One switch for both sites", docs/inkbunny/UX.md §13): eLicks21 · stInkBunny · Both, one
 * choice for the whole app. On a phone it is the tab bar's right end, showing the mark and the name of the side you are on, with
 * three hands:
 *  - a tap raises three bubbles in a column above it; a tap on one picks it, a tap anywhere else puts them away;
 *  - a flick up or down (more than 14, more up-and-down than sideways, let go within 200 ms) goes to the next side or the
 *    one before, round and round, with no bubbles;
 *  - a press held 200 ms raises the bubbles under the thumb; the bubble under it grows and letting go on one picks it.
 * On a computer (the sidebar, DESIGN.md "On a computer the switch is the top of the sidebar, and it opens the Menu", owner 2026-12-01)
 * the sidebar's first row IS the switch: the side's mark and name where the app's stood, a chevron at the row's end. A click,
 * Enter or Space opens the app's own dropdown (the Menu with its sliding capsule, no bubbles); a press held 200 ms opens it
 * under the pointer and letting go on a row picks it; S is the next side, Shift S the one before. The new colours are
 * uncovered, never faded: a circle from the switch after a pick, a rise from the bar (or a sweep from the sidebar) after a
 * flick or the key (src/app/globals.css, `data-nav`); reduced motion changes them at once. Its own chunk: only Inkbunny-on loads it.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronsUpDown } from "lucide-react";
import { createPortal, flushSync } from "react-dom";
import { Menu, MenuRow } from "@/components/Menu";
import { HEX, TRI } from "@/components/Avatar";
import { SiteMark, SiteName, SITE_LABEL, type MarkSite } from "@/components/SiteMark";
import { runTransition } from "@/nav/transition";
import { getPrefs } from "@/state/prefs";
import { currentSite, useSwitch } from "@/state/site";
import { SWITCH_SITES, type FeedSite } from "@/state/sources";
import { Dropdown, type Place as DropPlace } from "./Dropdown";
import { CAP_MARK, capTransform, type TubeGeo } from "./tube";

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

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Where the Menu hangs on a computer: 4 under the row, its left edge on the row's wash (4 past the row; the icon-only sidebar's 52 wash). */
function menuPlace(anchor: HTMLElement | null, _box: HTMLDivElement | null, w: number, vw: number): DropPlace {
  const r = anchor?.getBoundingClientRect();
  if (!r) return { top: 96, left: 16, maxHeight: 400 };
  const left = r.width < 100 ? r.left + r.width / 2 - 26 : r.left - 4;
  return { top: r.bottom + (r.width < 100 ? 8 : 4), left: Math.max(8, Math.min(left, vw - 8 - w)), maxHeight: Math.max(160, innerHeight - r.bottom - 20) };
}

/** Go to a side. A flick (`how` = roll) uncovers the colours from the bar (or the sidebar), a pick from the switch. */
function go(next: FeedSite, how: "switch" | "roll", at: { x: number; y: number }, done?: () => void, side = false): void {
  if (next === currentSite()) return done?.();
  const root = document.documentElement;
  if (side) root.dataset.swFrom = "side";
  else delete root.dataset.swFrom;
  root.style.setProperty("--sw-x", `${Math.round(at.x)}px`);
  root.style.setProperty("--sw-y", `${Math.round(at.y)}px`);
  root.style.setProperty("--sw-r", `${Math.ceil(Math.hypot(Math.max(at.x, innerWidth - at.x), Math.max(at.y, innerHeight - at.y)))}px`);
  runTransition(how, () => {
    getPrefs().setSite(next);
    done?.();
  });
}

/**
 * Where goo covers the switch it shows through in Goo Ink, as a tab's icon and name do (DESIGN.md "Goo beside the switch"): the mark as
 * one-colour hexagon (stInkBunny's with its two ears) with the Play cut out, and the name. Drawn in the tab bar's masked goo group, at the switch's place, and never
 * scrolled with the tabs. Here, not in the bar, so the first load does not carry it (the JS budget).
 */
export function CapInk({ uid, x, transform, site, mark = false }: { uid: string; x: number; transform: string; site: MarkSite; mark?: boolean }) {
  return (
    <g className="goo-ink-cap" transform={transform}>
      <defs>
        <mask id={`goo-play-${uid}`} maskUnits="userSpaceOnUse" x={-1.2} y={-1.2} width={2.4} height={2.4}>
          <rect x={-1.2} y={-1.2} width={2.4} height={2.4} fill="#fff" />
          <path d={TRI} transform="translate(.034 0)" fill="#000" />
        </mask>
      </defs>
      {/* mark alone (a phone narrower than 360): the mark in the middle of the tab's 54, as the switch has it */}
      <g transform={`translate(${x} ${mark ? 32 : 23}) scale(12)`}>
        {/* stInkBunny's mark at 88% and lowered 15.9% of its box (2 units), as the switch draws it (INKBUNNY-SWITCH §8b) */}
        <g transform={site === "ib" ? "translate(0 .318) scale(.88)" : undefined}>
          {/* stInkBunny's two ears, as its mark has them, in the one colour */}
          {site === "ib" &&
            [-1, 1].map((d) => (
              <g key={d} transform={`translate(${d * 0.44} -.6) rotate(${d * 10})`}>
                <rect x="-.21" y="-1.08" width=".42" height="1.25" rx=".21" />
              </g>
            ))}
          <path d={HEX} mask={`url(#goo-play-${uid})`} />
        </g>
      </g>
      {!mark && (
        <text x={x} y={49} textAnchor="middle">
          {SITE_LABEL[site]}
        </text>
      )}
    </g>
  );
}

/** `geo`: the tab bar's geometry (the bar variant stands at its right end, after a divider); none in the sidebar. */
export default function SiteSwitch({ geo }: { geo?: TubeGeo }) {
  const variant = geo ? "bar" : "side";
  const style: CSSProperties | undefined = geo ? { transform: capTransform(geo, "cap"), width: geo.sw, marginLeft: -geo.sw / 2 } : undefined;
  // on a phone narrower than 360 the switch is its mark alone (DESIGN.md, owner "A. Mark only"): no name, the spoken name as ever
  const markOnly = geo?.sw === CAP_MARK;
  const site = useSwitch().choice;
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
    // on a computer the colours come from the mark, not the middle of the row
    const m = (!geo && btn.current!.querySelector(".sitemark")?.getBoundingClientRect()) || rect;
    return { x: m.left + m.width / 2, y: m.top + m.height / 2, rect };
  };
  const close = (refocus = false) => {
    setPlace(null);
    setHot(null);
    if (refocus) btn.current?.focus();
  };
  const pick = (next: FeedSite) => {
    const at = here();
    // the bubbles go first, so the colours are uncovered over a clean screen
    const back = !!document.activeElement?.closest(".sw-bubbles, .drop");
    flushSync(() => close(back));
    setRoll(0);
    go(next, "switch", at, undefined, !geo);
  };
  const flick = (d: 1 | -1) => {
    const next = SWITCH_SITES[(SWITCH_SITES.indexOf(now.current.site) + d + SWITCH_SITES.length) % SWITCH_SITES.length];
    setRoll(d);
    go(next, "roll", geo ? { x: innerWidth / 2, y: innerHeight } : { x: 0, y: innerHeight / 2 }, undefined, !geo);
  };

  // the three hands, native so they run before the tab bar's own drag (which this switch must not start)
  useEffect(() => {
    const el = btn.current;
    if (!el) return;
    let h: { id: number; x: number; y: number; opened: boolean; was: boolean; timer: ReturnType<typeof setTimeout> } | null = null;
    // the pointer's last place while pressed: the bubbles rise (or the Menu opens) under a thumb that may not move again
    let at: { x: number; y: number } | null = null;
    const underAt = (x: number, y: number): FeedSite | null => {
      const b = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-to]");
      return (b?.dataset.to as FeedSite | undefined) ?? null;
    };
    const under = (e: PointerEvent): FeedSite | null => underAt(e.clientX, e.clientY);
    // a bubble that finished rising under a still thumb lights up then, not only on the next move
    const settle = () => {
      if (h && (h.opened || h.was) && at) setHot(underAt(at.x, at.y));
    };
    document.addEventListener("animationend", settle);
    const down = (e: PointerEvent) => {
      if ((e.pointerType === "mouse" && e.button) || !e.isPrimary) return;
      e.stopPropagation();
      at = { x: e.clientX, y: e.clientY };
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
      if (h && e.pointerId === h.id) at = { x: e.clientX, y: e.clientY };
      if (h && e.pointerId === h.id && !h.opened && Math.max(Math.abs(e.clientX - h.x), Math.abs(e.clientY - h.y)) > FLICK) clearTimeout(h.timer);
      if (!h || e.pointerId !== h.id || !(h.opened || h.was)) return;
      setHot(under(e));
    };
    const up = (e: PointerEvent) => {
      if (!h || e.pointerId !== h.id) return;
      const s = h;
      h = null;
      at = null;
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
      at = null;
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
      document.removeEventListener("animationend", settle);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      el.removeEventListener("click", click);
    };
    // pick/flick/close only read refs and setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // On a computer: S is the next side, Shift S the one before (a mouse cannot flick). Not in a field, not under an open dialog,
  // not while the sidebar is away (a viewer over it). Not the wheel: over the tabs it finds Goo.
  useEffect(() => {
    if (geo) return;
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "s" || e.repeat || e.isComposing || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (btn.current?.closest("[inert],[aria-hidden=true]")) return;
      if ([...document.querySelectorAll<HTMLElement>("[role=dialog]")].some((d) => !d.closest("[inert],[aria-hidden=true],[hidden]") && d.getClientRects().length > 0)) return;
      e.preventDefault();
      flick(e.shiftKey ? -1 : 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
    // flick only reads refs and setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo]);

  // Esc puts the bubbles away; the arrow keys walk them; a keyboard opening focuses the side you are on
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || !geo) return;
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
  }, [open, geo]);

  const name = SITE_LABEL[site];
  const bar = variant === "bar";
  // on a computer: the app's own dropdown, the Menu (a row's `data-to` is what a press-and-slide reads)
  const menuBox =
    place &&
    !bar &&
    createPortal(
      <Dropdown anchor="site" label="Site" width={216} menu at={menuPlace} testId="site-menu" onClose={() => close(true)}>
        <Menu label="Site">
          {SWITCH_SITES.map((s) => (
            <MenuRow key={s} on={s === site} onPick={() => pick(s)} testId={`site-${s}`}>
              <span className="sw-opt" data-to={s} data-hot={hot === s || undefined}>
                <SiteMark site={s} />
                <SiteName site={s} />
                <span className="sr-only">{SITE_LABEL[s]}</span>
              </span>
            </MenuRow>
          ))}
        </Menu>
      </Dropdown>,
      document.body,
    );
  const bubbles =
    place &&
    bar &&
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
        className={bar ? "tube-tab tube-cap" : "side-brand side-switch"}
        style={style}
        data-menu={bar ? undefined : "site"}
        aria-haspopup={bar ? "menu" : "dialog"}
        aria-expanded={open}
        aria-label={`Showing ${name}. ${bar ? "Choose a side, or flick up or down for the next" : "Choose a side, or press S for the next"}`}
        data-testid="site-switch"
        data-site-is={site}
        data-mark-only={markOnly || undefined}
      >
        <span className="sw-face" key={site} data-roll={roll || undefined}>
          <SiteMark className={bar ? undefined : "side-mark"} site={site} live={fresh} />
          {!markOnly && <SiteName site={site} />}
        </span>
        {!bar && <ChevronsUpDown aria-hidden className="sw-chev" />}
      </button>
      {bubbles}
      {menuBox}
    </>
  );
}
