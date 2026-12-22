/**
 * What a pick on the site switch does (docs/inkbunny/DECISIONS.md 2026-12-21, "The switch never contradicts the page"): the same
 * subject on the chosen side, or a line saying there's none there, and then nothing changes. In the switch's own chunk.
 */
import { Flame, RotateCw } from "lucide-react";
import { knownPost } from "@/feed/postCache";
import { skipBackOff } from "@/lib/e621/client";
import { getNav, isOverlay } from "@/nav/history";
import { screenKey, tabRoot, type Screen } from "@/nav/routes";
import { isExact, ownSite, switchFace } from "@/nav/theme";
import { getPrefs } from "@/state/prefs";
import { getSession } from "@/state/session";
import { currentSite } from "@/state/site";
import type { FeedSite } from "@/state/sources";
import { ibCore } from "./lazy";
import { toast } from "./toast";
import { act, actionLook } from "./toastLook";

const NAME: Record<FeedSite, string> = { e6: "e621", ib: "Inkbunny", both: "Both" };
/** One line at a time: looking, none there, couldn't look. */
const ID = "site-switch";
/** A look-up quicker than this says nothing. */
const LOOKING_MS = 500;
const TOAST_MS = 4000;
/** A look-up longer than this (a site that is down, a pause after "slow down") has failed: nobody waits a minute for a switch. */
const GIVE_UP_MS = 15_000;

/** "Looking…" is up: it has no end of its own, so whatever ends the look-up takes it away or writes over it. */
let saying = false;
/** The look-up on its way: a later pick, or leaving the page, ends it. */
let looking: AbortController | null = null;
/** The side last tried from this page, so a second flick goes on from there and not to the same one again. */
let tried: { at: string; site: FeedSite } | null = null;

const here = () => {
  const e = getNav().current();
  return { entry: e, at: `${e.key}:${screenKey(e.route.screen)}` };
};

/** Sonner writes a toast over the one with its id and keeps what the new one doesn't name: a failure's red mark and its Try again go here. */
const PLAIN = { id: ID, type: "default", action: undefined, classNames: undefined } as const;
const say = (text: string, more: object = {}) => {
  saying = false;
  toast(text, { ...PLAIN, duration: TOAST_MS, ...more });
};
/** Whatever the last pick said goes. */
const hush = () => {
  saying = false;
  toast.dismiss(ID);
};

/** The side a flick starts from: the one tried last on this page, else the one the switch shows. */
export function flickFrom(face: FeedSite): FeedSite {
  return tried?.at === here().at ? tried.site : face;
}

/**
 * Go to a side. `commit` makes the change with the switch's own motion; it is called once, and only when there is a change to show.
 */
export async function switchTo(next: FeedSite, commit: (change: () => void) => void, again = false): Promise<void> {
  looking?.abort();
  looking = null;
  const nav = getNav();
  const { entry, at } = here();
  const screen = entry.route.screen;
  const choice = currentSite();
  const face = switchFace(screen, choice);
  if (next === face && next === choice) {
    tried = null;
    return hush();
  }
  const change = (to?: Screen, note?: string) =>
    commit(() => {
      // the change waits a frame for its motion: the page may have been left in it
      if (to && (here().at !== at || nav.leaving())) return hush();
      tried = null;
      getPrefs().setSite(next);
      if (to) nav.replace({ screen: to, play: null });
      if (note) say(note);
      else hush();
    });
  const own = ownSite(screen);
  // the page shows on that side as it is: every screen that follows the switch, a page's own side, and Both for a page of one side
  if (own === null || own === next || (next === "both" && !isExact(screen))) {
    return change();
  }

  const ctl = new AbortController();
  looking = ctl;
  tried = { at, site: next };
  const stop = nav.store.subscribe(() => {
    if (here().at !== at || isOverlay(nav.current())) ctl.abort();
  });
  const slow = setTimeout(() => {
    saying = true;
    toast(`Looking on ${NAME[next]}…`, { ...PLAIN, duration: Infinity });
  }, LOOKING_MS);
  let late = false;
  const cap = setTimeout(() => {
    late = true;
    ctl.abort();
  }, GIVE_UP_MS);
  // who didn't answer: finding a page's twin can ask both sites (Inkbunny's own code not coming is Inkbunny's)
  let asked: FeedSite = "ib";
  let paused = () => false;
  const gone = new Promise<never>((_, no) => ctl.signal.addEventListener("abort", () => no(new Error("left"))));
  try {
    const { creds, user } = getSession().store.get();
    const look = async () => {
      const ib = await ibCore();
      asked = "e6";
      paused = () => ib.ibPausedUntil() > Date.now();
      if (again) {
        // a tap on Try again asks now, as the busy panel's Try now does
        ib.skipIbBackOff();
        skipBackOff();
      }
      return ib.crossTo(screen, own, next, { creds, signal: ctl.signal, loaded: (id) => knownPost(user?.name, id) ?? undefined });
    };
    const found = await Promise.race([look(), gone]);
    clearTimeout(slow);
    if (found.kind === "none") {
      const { near } = found;
      // the toast can outlive the page, as Try again's
      const open = () => void (here().at === at && nav.push({ screen: near!.screen, play: null }, { from: tabRoot(screen) ?? undefined }));
      return say(found.why, near && { ...actionLook(), action: act(near.name, open, Flame) });
    }
    stop();
    // from here the commit has the last word on the line that shows
    saying = false;
    change(found.screen, found.note);
  } catch (e) {
    if (ctl.signal.aborted && !late) return;
    saying = false;
    // the toast can outlive the page: then there is nothing to try again
    const retry = () => void (here().at === at && switchTo(next, commit, true));
    const who = late ? (paused() ? "ib" : next) : e instanceof Error && e.name === "IbError" ? "ib" : asked;
    toast.error(`Couldn't look on ${NAME[who]}`, { ...actionLook(), id: ID, action: act("Try again", retry, RotateCw) });
  } finally {
    clearTimeout(slow);
    clearTimeout(cap);
    stop();
    if (looking === ctl) {
      looking = null;
      if (saying) hush();
    }
  }
}
