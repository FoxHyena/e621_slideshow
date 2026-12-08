"use client";

/**
 * Snooze an artist for 7 days (docs/path-a/UX.md "Snooze", DESIGN.md "Snooze"): the pieces the artist page, the Artists
 * rows and a post's ⋯ share. The rule and the store are first load (`lib/snooze.ts`, `state/snoozes.ts`); this is what each
 * of those screens' own chunks draws: the ⋯ row, the note on the artist page, the toasts.
 */
import { Moon, Sun } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import Avatar from "@/components/Avatar";
import type { Site } from "@/lib/ib/ids";
import { SNOOZE_DAYS, untilLabel, untilOf } from "@/lib/snooze";
import { act, ACTION_MS, named } from "@/shell/toastLook";
import { toast } from "@/shell/toast";
import { getFollows, isFollowed } from "@/state/follows";
import { getSnoozes, ibWatching } from "@/state/snoozes";
import { useStore } from "@/state/store";

/** "Snoozed dune jackal for 7 days": the artist's mark, Undo. */
export function snoozeArtist(site: Site, name: string, label: string, photo?: string | null): void {
  const snoozes = getSnoozes();
  snoozes.snooze(site, name);
  toast(named(`Snoozed ${label} for ${SNOOZE_DAYS} days`, label), {
    id: `snooze:${site}:${name}`,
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
  toast(named(`Woke ${label}`, label), {
    id: `snooze:${site}:${name}`,
    icon: <Avatar seed={site === "ib" ? name.toLowerCase() : name} photo={photo} />,
    duration: ACTION_MS,
    action: until === null ? undefined : act("Undo", () => snoozes.snooze(site, name, until)),
  });
}

/** When this artist's snooze ends, or null; ends on its own on screen too, when the time comes. */
export function useSnoozedUntil(site: Site, name: string): number | null {
  const until = useStore(getSnoozes().store, (m) => untilOf(m, site, name, Date.now()));
  const [, tick] = useState(0);
  useEffect(() => {
    if (until === null) return;
    // (a timer holds 31 days at most; a snooze is 7)
    const t = setTimeout(() => tick((n) => n + 1), Math.max(0, until - Date.now()) + 50);
    return () => clearTimeout(t);
  }, [until]);
  return until;
}

/** Whether the artist is one you follow (e621) or watch (Inkbunny): only those can be snoozed. */
export function useCanSnooze(site: Site, name: string): boolean {
  const followed = useStore(getFollows().store, (s) => site === "e6" && isFollowed(s, name));
  const probe = site === "ib" ? ibWatching() : null;
  const watched = useSyncExternalStore(
    (l) => probe?.subscribe(l) ?? (() => {}),
    () => probe?.watching(name) === true,
    () => false,
  );
  useEffect(() => {
    // a post of theirs is on screen, so the Inkbunny chunk is here; the list is read once a visit
    if (probe) void probe.ensure();
  }, [probe]);
  return site === "ib" ? watched : followed;
}

/** The ⋯ sheet's row: "Snooze for 7 days", or "Wake" with the end beside it while snoozed. */
export function SnoozeRow({ site, name, label, photo, close }: { site: Site; name: string; label: string; photo?: string | null; close: () => unknown }) {
  const until = useSnoozedUntil(site, name);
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
    >
      {until === null ? <Moon aria-hidden /> : <Sun aria-hidden />}
      <span>{until === null ? `Snooze for ${SNOOZE_DAYS} days` : "Wake"}</span>
      {until !== null && <small>until {untilLabel(until)}</small>}
    </button>
  );
}

/** The artist page's note under Follow while they sleep: when it ends, and Wake (DESIGN.md "Snooze"). */
export function SnoozeNote({ site, name, label, photo }: { site: Site; name: string; label: string; photo?: string | null }) {
  const until = useSnoozedUntil(site, name);
  if (until === null) return null;
  return (
    <div className="nobody-banner snooze-note" role="note" data-testid="snooze-note">
      <Moon aria-hidden />
      <span>
        <b>Snoozed until {untilLabel(until)}</b>
        <small>Left out of Following</small>
      </span>
      <button type="button" className="nobody-sign-in" onClick={() => wakeArtist(site, name, label, photo)} data-testid="snooze-wake">
        Wake
      </button>
    </div>
  );
}
