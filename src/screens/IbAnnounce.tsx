"use client";

/**
 * The one-time "Inkbunny is here" announcement (docs/inkbunny/UX.md "The announcement"; owner, 2026-12-01: "sheet, once, but
 * want it to also bring user to page to be able to sign in to inkbunny"). A sheet over the first screen, once per device:
 * "Turn on Inkbunny" turns the source on and opens Settings › Account (nothing is pressed for the person there); Close, a tap
 * outside and a drag down are "not now". Its own chunk, and only in a build with the gate (`NEXT_PUBLIC_IB_ANNOUNCE=1`,
 * src/shell/lazy.ts): everyone else's first load never carries a byte of it.
 */
import { useEffect, useState } from "react";
import { SiteMark } from "@/components/SiteMark";
import { IB_WORKER } from "@/lib/ib/worker";
import { storage } from "@/lib/storage";
import { getNav } from "@/nav/history";
import { Sheet, SheetClose } from "@/shell/Sheet";
import { getFollows } from "@/state/follows";
import { getIbFlags } from "@/state/ibFlags";
import { ANNOUNCE_SHEET, announced, markAnnounced, verdict, type Moment } from "@/state/announceIb";
import { getSession } from "@/state/session";
import { ensureInkbunnyOn } from "./ibTurnOn";

/** How long to wait for Following's sign-in check and follows read before leaving it for the next opening. */
const SETTLE_MS = 5000;

/** The app right now, as `verdict` reads it. */
function moment(): Moment {
  const top = getNav().current();
  const onFollowing = top.route.screen.kind === "tab" && top.route.screen.tab === "following";
  const session = getSession().store.get();
  const follows = getFollows().store.get();
  const user = session.link ? null : (session.user?.name ?? null);
  return {
    hasIb: IB_WORKER !== null,
    ibOn: getIbFlags().store.get().on,
    seen: announced(),
    covered: top.sheet !== null || top.route.play != null || !!top.route.view || !!top.route.read,
    onFollowing,
    settling: !session.ready || follows.checking || (user !== null && (follows.status === "idle" || follows.status === "loading")),
    firstRun: user !== null && follows.user === user && follows.status === "ready" && follows.followed.size === 0 && !storage.loadFirstRunSkipped(user),
  };
}

export default function IbAnnounce() {
  const nav = getNav();
  const [open, setOpen] = useState(() => nav.current().sheet === ANNOUNCE_SHEET);

  useEffect(() => {
    if (announced()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let idle: number | undefined;
    const stores = [getSession().store, getFollows().store, nav.store];
    let off: (() => void)[] = [];
    const stop = () => {
      clearTimeout(timer);
      if (idle !== undefined && typeof cancelIdleCallback === "function") cancelIdleCallback(idle);
      for (const f of off) f();
      off = [];
    };
    const decide = () => {
      const v = verdict(moment());
      if (v === "wait") return;
      stop();
      // shown is answered: any way out of it (a reload, Back, anything) ends it for good
      if (v === "show") {
        markAnnounced();
        nav.openSheet(ANNOUNCE_SHEET);
      }
    };
    // once the page is idle, when the first screen has had its moment
    const first = () => {
      decide();
      if (announced() || nav.current().sheet === ANNOUNCE_SHEET) return;
      // waiting on Following's sign-in check and follows read: ask again as they change, and give up after a while
      if (verdict(moment()) !== "wait") return;
      off = stores.map((s) => s.subscribe(decide));
      timer = setTimeout(stop, SETTLE_MS);
    };
    if (typeof requestIdleCallback === "function") idle = requestIdleCallback(first, { timeout: 3000 });
    else timer = setTimeout(first, 1500);
    return stop;
  }, [nav]);

  // the sheet is a history entry: open while the current entry is it
  useEffect(() => {
    const sync = () => setOpen(nav.current().sheet === ANNOUNCE_SHEET);
    sync();
    return nav.store.subscribe(sync);
  }, [nav]);

  return open ? <AnnounceSheet /> : null;
}

/** The sheet: the app's own Sheet with a context row, one wide raised button. Not gold: gold stays Play's. */
function AnnounceSheet() {
  const [busy, setBusy] = useState(false);
  const turnOn = async () => {
    if (busy) return;
    setBusy(true);
    // on, with the switch's first arrival and its toast; false when its code won't load (a toast says so, the sheet stays)
    const on = await ensureInkbunnyOn();
    setBusy(false);
    // Back closed it while it worked: Inkbunny is on, and the person stays where they went
    if (!on || getNav().current().sheet !== ANNOUNCE_SHEET) return;
    await getNav().back();
    getNav().push({ screen: { kind: "settings", section: "account" }, play: null }, { from: "settings" });
  };
  return (
    <Sheet
      title="Inkbunny is here"
      testId="sheet-ib-announce"
      locked={busy}
      head={
        <div className="sheet-ctx">
          <span className="announce-well" aria-hidden>
            <SiteMark site="ib" />
          </span>
          <span className="row-text">
            <b>Inkbunny is here</b>
            <small data-plain>New in this app</small>
          </span>
          <SheetClose disabled={busy} />
        </div>
      }
      footer={
        <button type="button" className="btn-tonal sheet-wide" aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={() => void turnOn()} data-testid="ib-announce-turn-on">
          Turn on Inkbunny
        </button>
      }
    >
      <p className="announce-text">
        You can now browse Inkbunny here: on its own side, or mixed with e621 on Both. Turning it on takes you to Account, where you can sign in to Inkbunny. Later, it is in Settings › Sources.
      </p>
    </Sheet>
  );
}
