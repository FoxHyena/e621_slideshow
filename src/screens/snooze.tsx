"use client";

/**
 * Snooze an artist for 7 days (docs/path-a/UX.md "Snooze", DESIGN.md "Snoozing an artist"): the pieces the artist page, the Artists
 * rows and a post's ⋯ share. The rule and the store are first load (`lib/snooze.ts`, `state/snoozes.ts`); this is what each
 * of those screens' own chunks draws: the ⋯ row, the note on the artist page, the toasts.
 */
import { Moon, Sun } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Avatar from "@/components/Avatar";
import type { Site } from "@/lib/ib/ids";
import { SNOOZE_DAYS, untilLabel, untilOf } from "@/lib/snooze";
import { getNav } from "@/nav/history";
import { act, ACTION_MS, named } from "@/shell/toastLook";
import { toast } from "@/shell/toast";
import { getFollows, isFollowed } from "@/state/follows";
import { getSnoozes, ibWatching } from "@/state/snoozes";
import { useStore } from "@/state/store";

/** How an artist is named in a toast and a label: an Inkbunny member says which site, as the blacklist's row does. */
export const shownName = (site: Site, label: string): string => (site === "ib" ? `${label} (Inkbunny)` : label);

/** "Snoozed dune jackal" with "Left out of Following for 7 days" under it, the artist's mark, Undo. */
export function snoozeArtist(site: Site, name: string, label: string, photo?: string | null): void {
  const snoozes = getSnoozes();
  snoozes.snooze(site, name);
  const who = shownName(site, label);
  toast(named(`Snoozed ${who}`, who), {
    id: `snooze:${site}:${name}`,
    description: `Left out of Following for ${SNOOZE_DAYS} days`,
    icon: <Avatar seed={site === "ib" ? name.toLowerCase() : name} photo={photo} />,
    duration: ACTION_MS,
    action: act("Undo", () => snoozes.wake(site, name)),
  });
}

/** "Woke dune jackal": Undo puts the snooze back, to the end it had. */
export function wakeArtist(site: Site, name: string, label: string, photo?: string | null): void {
  const snoozes = getSnoozes();
  const until = snoozes.until(site, name);
  snoozes.wake(site, name);
  const who = shownName(site, label);
  toast(named(`Woke ${who}`, who), {
    id: `snooze:${site}:${name}`,
    icon: <Avatar seed={site === "ib" ? name.toLowerCase() : name} photo={photo} />,
    duration: ACTION_MS,
    action: until === null ? undefined : act("Undo", () => snoozes.snooze(site, name, until)),
  });
}

/** The local day, as a string: it changes at midnight, so a label that says "today" is said again. */
function subscribeDay(listener: () => void): () => void {
  let t: ReturnType<typeof setTimeout>;
  const arm = () => {
    const n = new Date();
    t = setTimeout(
      () => {
        listener();
        arm();
      },
      new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 1).getTime() - n.getTime(),
    );
  };
  arm();
  return () => clearTimeout(t);
}
/** Reading it makes a screen draw its snooze dates again when the day changes. */
export function useToday(): string {
  return useSyncExternalStore(subscribeDay, () => new Date().toDateString(), () => "");
}

/** When this artist's snooze ends, or null. The store ends it on its own when the time comes (one timer, `state/snoozes.ts`). */
export function useSnoozedUntil(site: Site, name: string): number | null {
  return useStore(getSnoozes().store, (m) => untilOf(m, site, name, Date.now()));
}

/**
 * Whether the artist is one you follow (e621) or watch (Inkbunny): only those can be snoozed. `null` while Inkbunny's list isn't read
 * yet, which a ⋯ menu answers with a held place, so the rows under the finger don't move when it comes.
 */
export function useCanSnooze(site: Site, name: string): boolean | null {
  const followed = useStore(getFollows().store, (s) => site === "e6" && isFollowed(s, name));
  const probe = site === "ib" ? ibWatching() : null;
  const watched = useSyncExternalStore(
    (l) => probe?.subscribe(l) ?? (() => {}),
    () => probe?.watching(name) ?? null,
    () => null,
  );
  useEffect(() => {
    // a post of theirs is on screen, so the Inkbunny chunk is here; the list is read once a visit
    if (probe) void probe.ensure();
  }, [probe]);
  return site === "ib" ? watched : followed;
}

/** Of a post's artists, the one the menu offers Snooze (or Wake) for: one asleep, else the first you follow or watch. */
export function useSnoozeTarget(site: Site, names: readonly string[]): { name: string | null; pending: boolean } {
  const asleep = useStore(getSnoozes().store, (m) => names.find((n) => untilOf(m, site, n, Date.now()) !== null) ?? null);
  const followed = useStore(getFollows().store, (s) => (site === "e6" ? (names.find((n) => isFollowed(s, n)) ?? null) : null));
  const probe = site === "ib" ? ibWatching() : null;
  const watching = useSyncExternalStore(
    (l) => probe?.subscribe(l) ?? (() => {}),
    () => (probe ? (names.map((n) => probe.watching(n)).includes(true) ? (names.find((n) => probe.watching(n) === true) ?? null) : names.every((n) => probe.watching(n) === false) ? "" : null) : ""),
    () => "",
  );
  useEffect(() => {
    if (probe) void probe.ensure();
  }, [probe]);
  if (asleep) return { name: asleep, pending: false };
  if (site === "e6") return { name: followed, pending: false };
  // "" is a list that is read and has none of them; null is a list not read yet
  return watching === null ? { name: null, pending: true } : { name: watching || null, pending: false };
}

/** The ⋯ sheet's row: "Snooze for 7 days", or "Wake" with the end beside it while snoozed. */
export function SnoozeRow({ site, name, label, photo, close }: { site: Site; name: string; label: string; photo?: string | null; close: () => unknown }) {
  const until = useSnoozedUntil(site, name);
  useToday();
  return (
    <button
      type="button"
      className="well-row"
      onClick={async () => {
        await close();
        if (until === null) snoozeArtist(site, name, label, photo);
        else wakeArtist(site, name, label, photo);
      }}
      data-testid="artist-snooze"
      aria-label={until === null ? `Snooze ${shownName(site, label)} for ${SNOOZE_DAYS} days` : `Wake, until ${untilLabel(until)}`}
    >
      {until === null ? <Moon aria-hidden /> : <Sun aria-hidden />}
      <span aria-hidden>{until === null ? `Snooze for ${SNOOZE_DAYS} days` : "Wake"}</span>
      {until !== null && <small aria-hidden>until {untilLabel(until)}</small>}
    </button>
  );
}

/** Its place in a menu while Inkbunny's list is still being read: the row's height, nothing drawn. */
export function SnoozeHold() {
  return <div className="well-row" aria-hidden data-testid="artist-snooze-hold" style={{ visibility: "hidden" }} />;
}

/** The artist page's note under Follow while they sleep: when it ends, and Wake (DESIGN.md "Snoozing an artist"). */
export function SnoozeNote({ site, name, label, photo }: { site: Site; name: string; label: string; photo?: string | null }) {
  const until = useSnoozedUntil(site, name);
  useToday();
  // the note slides open and shut (200 ms); on a page that opens with it there is no slide. It stays drawn while it leaves.
  const [phase, setPhase] = useState<"off" | "shut" | "open" | "closing">(until === null ? "off" : "open");
  // the end the note says while it leaves, after the snooze is gone
  const [last, setLast] = useState(until);
  /* eslint-disable react-hooks/set-state-in-effect -- a small state machine: each step waits for a frame or the slide */
  useEffect(() => {
    if (until !== null) {
      setLast(until);
      if (phase === "off" || phase === "closing") setPhase("shut");
      else if (phase === "shut") {
        const f = requestAnimationFrame(() => setPhase("open"));
        return () => cancelAnimationFrame(f);
      }
    } else if (phase === "open" || phase === "shut") setPhase("closing");
    else if (phase === "closing") {
      const t = setTimeout(() => setPhase("off"), 220);
      return () => clearTimeout(t);
    }
  }, [until, phase]);
  /* eslint-enable react-hooks/set-state-in-effect */
  // A hero that grows or shrinks above the feed would move what is in view. Where the page is scrolled past it, the scroll goes to
  // where it was plus the change: an absolute place, so a browser that anchors the scroll by itself (and has already moved it by the
  // same change, or not yet) is neither doubled nor missed. `y0` is where the page was scrolled before this frame's layout.
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = slot.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let was = el.offsetHeight;
    let y0 = window.scrollY;
    const onScroll = () => void (y0 = window.scrollY);
    // the browser's own anchoring (Chrome) is off while the note moves, so only this moves the page
    const root = document.documentElement;
    let anchor: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      const h = el.offsetHeight;
      const d = h - was;
      was = h;
      if (d !== 0 && el.getBoundingClientRect().top < 0) {
        root.style.overflowAnchor = "none";
        clearTimeout(anchor);
        anchor = setTimeout(() => root.style.removeProperty("overflow-anchor"), 400);
        const to = Math.max(0, y0 + d);
        if (Math.abs(window.scrollY - to) >= 1) window.scrollTo({ top: to, behavior: "instant" });
      }
      y0 = window.scrollY;
    });
    ro.observe(el);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      clearTimeout(anchor);
      root.style.removeProperty("overflow-anchor");
    };
  }, [phase === "off"]); // eslint-disable-line react-hooks/exhaustive-deps -- the element is there or not
  if (phase === "off") return null;
  const end = until ?? last ?? 0;
  return (
    <div ref={slot} className="snooze-slot" data-open={phase === "open" || undefined}>
      <div>
        <div className="nobody-banner snooze-note" role="note" data-testid="snooze-note">
          <Moon aria-hidden />
          <span>
            <b>Snoozed until {untilLabel(end)}</b>
            <small>Left out of Following</small>
          </span>
          <button type="button" className="nobody-sign-in" onClick={() => wakeArtist(site, name, label, photo)} aria-label={`Wake ${shownName(site, label)}`} data-testid="snooze-wake">
            Wake
          </button>
        </div>
      </div>
    </div>
  );
}

/** "See your artists": the empty Following says its posts are from snoozed artists, and here they are. */
export function SeeArtists() {
  return (
    <button type="button" className="btn-tonal" onClick={() => void getNav().goTab("artists")} data-testid="see-artists">
      See your artists
    </button>
  );
}
