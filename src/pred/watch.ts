/** Turns what the surfaces say (src/state/pred.ts) into looks: one post at a time, the one on top, while it can be seen. */
import { artists } from "@/lib/feed/format";
import { mediaKind, type Post } from "@/lib/e621/types";
import { e6Number, siteOf } from "@/lib/ib/ids";
import { GridSeen, LookClock, type Look, type Media, type Surface } from "@/lib/recommend/pred/looks";
import { getNav } from "@/nav/history";
import { inFront, isNoted, listen, type InFront, type Layer } from "@/state/pred";

const SURFACE: Record<Layer, Surface> = { feed: "feed", page: "page", viewer: "viewer", auto: "play", play: "play" };
/** Input that says someone is there. (Not `scroll`: a list changing above the view fires it too.) */
const INPUT = ["pointerdown", "pointermove", "keydown", "wheel", "touchmove"] as const;

/** `acted`: saved, shared, or a favorite taken back, wherever that was. `emit`: a look has ended, or is told so far. `hidden`: the page was hidden, maybe for good, all of it told. `back`: it can be seen again. */
export function watch(emit: (l: Look, post: Post) => void, acted: (id: number, saved?: Post) => void, hidden: () => void, back: () => void, now: () => number = Date.now): () => void {
  const nav = getNav();
  /** posts by id, for the looks that end after their post has gone */
  let last: InFront | null = null;
  let layer: Layer | null = null;
  const tiles = new Map<number, Post>();
  const clock = new LookClock((l) => last && emit(l, last.post), now());
  const grid = new GridSeen((id, at) => {
    const post = tiles.get(id);
    if (post) emit({ id, at, s: "grid", m: mediaKind(post) as Media }, post);
  });

  /** The layer on top, by where the app is: one that hasn't its post yet still covers what is under it. */
  const top = (): Layer => {
    const r = nav.current().route;
    if (r.read || r.view) return inFront.auto ? "auto" : "viewer";
    if (r.play !== null) return "play";
    return inFront.page ? "page" : "feed";
  };
  const settle = () => {
    const t = now();
    const covered = nav.current().sheet !== null;
    const l = top();
    const f = inFront[l];
    // on its way to full screen, with no post there yet: the one in the feed waits, its clock stopped, to hear whether it's the one opened
    if (!f && last && layer === "feed" && (l === "viewer" || l === "auto")) {
      clock.setCovered(true, t);
      return grid.inView([], t);
    }
    const e6 = f && siteOf(f.post.id) === "e6" && mediaKind(f.post) !== "other" ? f : null;
    // opened from the feed: the post in front there is the one on top now
    const opened = !!e6 && !!last && layer === "feed" && l !== "feed" && l !== "play" && last.post.id === e6.post.id;
    if (opened) clock.did("open", t);
    if (!e6) clock.front(null, t);
    else if (last?.post.id !== e6.post.id || layer !== l) clock.front(null, t);
    last = e6;
    layer = l;
    if (e6) clock.front({ id: e6Number(e6.post.id), s: SURFACE[l], m: mediaKind(e6.post) as Media, n: e6.n, length: e6.post.files.meta.duration ?? undefined }, t);
    // …and there, too: how long they stay says whether they meant it
    if (opened && l !== "auto") clock.did("open", t);
    clock.setCovered(covered || (!!e6 && isNoted(e6.post.id)), t);
    const shown = l === "feed" && !covered && document.visibilityState === "visible" ? (inFront.grid ?? []).filter((p) => siteOf(p.id) === "e6" && mediaKind(p) !== "other") : [];
    for (const p of shown) tiles.set(e6Number(p.id), p);
    grid.inView(shown.map((p) => e6Number(p.id)), t);
  };
  // several surfaces change in one commit: looked at once, when they all have
  let queued = false;
  const soon = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (on) settle();
    });
  };
  let on = true;

  const onNav = () => {
    const s = nav.current().route.screen;
    if (last && s.kind === "artist" && artists(last.post).some((a) => a.toLowerCase() === s.name.toLowerCase())) clock.did("artist", now());
    soon();
  };
  const onVisible = () => {
    clock.setVisible(document.visibilityState === "visible", now());
    settle();
    // hiding may be the last thing this page does: the look so far is told, and goes on if you come back
    if (document.visibilityState !== "visible") {
      clock.soFar(now());
      hidden();
    } else back();
  };
  const onLeave = () => {
    clock.soFar(now());
    grid.inView([], now());
    hidden();
    settle();
  };
  const onInput = () => clock.touched(now());

  const unlisten = listen({
    changed: soon,
    did(what, post, whole) {
      if (siteOf(post.id) !== "e6") return;
      if (what === "unfav") clock.unfav(e6Number(post.id));
      else clock.did(what, now(), e6Number(post.id));
      if (what === "save" || what === "share" || what === "unfav") acted(e6Number(post.id), whole);
    },
  });
  const unNav = nav.store.subscribe(onNav);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pagehide", onLeave);
  for (const e of INPUT) window.addEventListener(e, onInput, { passive: true, capture: true });
  clock.setVisible(document.visibilityState === "visible", now());
  settle();
  return () => {
    on = false;
    unlisten();
    unNav();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("pagehide", onLeave);
    for (const e of INPUT) window.removeEventListener(e, onInput, { capture: true });
    clock.close(now());
    grid.inView([], now());
  };
}
