"use client";

/**
 * Watch on an Inkbunny artist's page (owner-locked 2026-12-01, "Yes, lock it"; DESIGN.md "Watch on an Inkbunny
 * artist's page", INKBUNNY-SWITCH.md §9). The parts are the app's own: the artist page's wide Follow button with
 * Inkbunny's words, the titled sheet for Unwatch, and "Inkbunny suggests" as the artist cards with previews in
 * their snapping row (the owner's ask). Left out on purpose: Watch on a post's card, in its ⋯ menu, in
 * Artists › Following.
 */
import { Check, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import { ibImage } from "@/lib/ib/adapt";
import { ibQueue } from "@/lib/ib/feeds";
import type { IbQueue } from "@/lib/ib/queue";
import type { WebMember } from "@/lib/ib/web";
import { ibWatch } from "@/lib/ib/watch";
import { parseBlacklist } from "@/lib/query/blacklist";
import type { Post } from "@/lib/e621/types";
import { getNav } from "@/nav/history";
import { Sheet } from "@/shell/Sheet";
import { getIbFlags } from "@/state/ibFlags";
import { getIbSession } from "@/state/ib";
import { getIbWatches } from "@/state/ibWatches";
import { blacklistOf, getPrefs } from "@/state/prefs";
import { useStore } from "@/state/store";
import { PreviewWell } from "@/feed/picWait";
import { openIbArtist } from "./nav";
import { countLine, decodeArtist } from "./params";

const label = (name: string) => name.replaceAll("_", " ");

/** The sheet's name in the URL: one per artist, so Back closes it. */
export const UNWATCH_SHEET = "ib-unwatch:";
export const unwatchSheetOf = (sheet: string | null): string | null => (sheet?.startsWith(UNWATCH_SHEET) ? sheet.slice(UNWATCH_SHEET.length) : null);

/** Pictures this visit knows for a name (the suggestions' icons), so the sheet and the toast can show them. */
const icons = new Map<string, string>();
export const knownIcon = (name: string): string | null => icons.get(name.toLowerCase()) ?? null;

/** Signed in with a website session (not Reading only): Watch can write. */
export function useCanWatch(): boolean {
  const user = useStore(getIbFlags().store, (f) => f.user);
  const blob = useStore(getIbSession().store, (s) => s.session);
  return !!user && !!blob;
}

/** Whether you watch this name: null while signed out or the list isn't read; asks for the list once a visit. */
export function useWatching(name: string): boolean | null {
  const user = useStore(getIbFlags().store, (f) => f.user);
  const w = getIbWatches();
  const state = useStore(w.store, (s) => s);
  useEffect(() => {
    if (user) void w.ensure();
  }, [user, w]);
  if (!user || state.user !== user.toLowerCase() || state.status !== "ready") return null;
  const n = name.toLowerCase();
  return state.watches.some((x) => x.name.toLowerCase() === n);
}

/**
 * The artist page's wide button (the e621 page's `follow-button`): "Watch" raised with the plus, "Watching" the
 * quiet outline with a check. Watching asks first (the sheet). `onWatched` gets Inkbunny's suggestions.
 */
export function WatchButton({ name, icon, watching, onWatched, onUndo }: { name: string; icon: string | null; watching: boolean; onWatched: (members: WebMember[]) => void; onUndo: () => void }) {
  // each tap and each Undo: suggestions that come back after an Undo (or a later tap) open nothing
  const tap = useRef(0);
  return (
    <div className="follow-hero">
      <button
        type="button"
        className="btn-tonal follow-button"
        aria-label={`Watch ${label(name)}`}
        aria-pressed={watching}
        aria-haspopup={watching ? "dialog" : undefined}
        onClick={() => {
          if (watching) return getNav().openSheet(UNWATCH_SHEET + name);
          const mine = ++tap.current;
          const undo = () => {
            tap.current++;
            onUndo();
          };
          void ibWatch(name, true, { icon, suggest: true, onUndo: undo }).then((r) => {
            if (r.ok && r.members?.length && tap.current === mine) onWatched(r.members);
          });
        }}
        data-testid="ib-watch-button"
      >
        {watching ? <Check aria-hidden className="follow-check" /> : <Plus aria-hidden className="follow-plus" />}
        {watching ? "Watching" : "Watch"}
      </button>
    </div>
  );
}

/** "Unwatch pastelbat?": one wide raised button; ✕, the dim or a drag down keeps the watch. */
export function UnwatchSheet({ name, icon }: { name: string; icon: string | null }) {
  return (
    <Sheet
      title={`Unwatch ${label(name)}?`}
      testId="sheet-ib-unwatch"
      footer={
        <button
          type="button"
          className="btn-tonal sheet-wide"
          onClick={async () => {
            await getNav().back();
            void ibWatch(name, false, { icon });
          }}
          data-testid="ib-unwatch"
        >
          Unwatch
        </button>
      }
    >
      <p className="sheet-note">Their new posts stop coming to Following. Notice settings you chose for them on Inkbunny are lost.</p>
    </Sheet>
  );
}

/** "Inkbunny suggests": a label row with Hide, then the artist cards in their snapping row. */
export function IbSuggests({ members, onHide }: { members: readonly WebMember[]; onHide: () => void }) {
  return (
    <section className="ib-suggests" aria-labelledby="ib-suggests-h" data-testid="ib-suggests">
      <div className="list-label">
        <h2 id="ib-suggests-h">Inkbunny suggests</h2>
        <button type="button" onClick={onHide} data-testid="ib-suggests-hide">
          Hide
        </button>
      </div>
      <div className="feed-sugg-row">
        {members.map((m) => (
          <SuggestCard key={m.name.toLowerCase()} m={m} />
        ))}
      </div>
    </section>
  );
}

type Fill = { posts: Post[]; total: number | null; done: boolean };

/**
 * An artist's first posts and their count, read when the card comes into view (one search and its details, at
 * Inkbunny's pace): the feed's own queue, so the blacklist, your ratings and the media setting apply as on their
 * page. Nothing visible (or a failed read): the collage stays empty Well and the line says "Inkbunny"; no retry.
 */
function useFill(name: string, start: boolean): Fill {
  const [fill, setFill] = useState<Fill>({ posts: [], total: null, done: false });
  useEffect(() => {
    if (!start) return;
    const prefs = getPrefs().store.get();
    let q: IbQueue | null = null;
    const read = () => {
      if (!q) return;
      const done = q.posts.length >= 3 || q.exhausted || q.error !== null;
      setFill({ posts: q.posts.slice(0, 3), total: q.total, done });
    };
    q = ibQueue(
      { kind: "artist", name },
      // a preview: six posts in the background lane, not a page of 100 at your priority (six cards could spend the hour)
      { ratings: prefs.search.ratings, media: decodeArtist("").media, user: getIbFlags().store.get().user, bridge: false, preview: true },
      parseBlacklist(blacklistOf(prefs)),
      read,
    );
    // its one page read: what it has is what the card shows (fewer than three left by the filters too). Not once it is disposed
    // (another screen opened over the page): its read was dropped, not done, and the card reads again when the page shows
    let live = true;
    const finish = () => live && q && setFill({ posts: q.posts.slice(0, 3), total: q.total, done: true });
    void q.ensure(2).then(finish, finish);
    return () => {
      live = false;
      q?.dispose();
    };
  }, [name, start]);
  return fill;
}

function SuggestCard({ m }: { m: WebMember }) {
  const box = useRef<HTMLElement>(null);
  // without IntersectionObserver every card fills at once (in turn, at Inkbunny's pace)
  const [seen, setSeen] = useState(() => typeof IntersectionObserver !== "function");
  const photo = ibImage(m.icon);
  if (photo) icons.set(m.name.toLowerCase(), photo);
  useEffect(() => {
    const el = box.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((e) => {
      if (e.some((x) => x.isIntersecting)) setSeen(true);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  const fill = useFill(m.name, seen);
  const line = fill.done && fill.posts.length > 0 ? countLine(fill.total, "gallery") : null;
  const open = () => openIbArtist(m.name);
  return (
    <article ref={box} className="sugg-card" data-testid="ib-sugg-card" data-artist={m.name} aria-label={label(m.name)}>
      <button type="button" className="sugg-tiles" onClick={open} aria-label={`Open ${label(m.name)}`} tabIndex={-1}>
        {[0, 1, 2].map((i) => {
          const p = fill.posts[i];
          const src = p ? (i === 0 ? (p.files.sample.jpg ?? p.files.preview.jpg) : (p.files.preview.jpg ?? p.files.sample.jpg)) : null;
          return (
            <PreviewWell key={i} src={src} pending={!fill.done} />
          );
        })}
      </button>
      <div className="sugg-head">
        <button type="button" className="sugg-who" onClick={open}>
          <Avatar seed={m.name.toLowerCase()} photo={photo} className="post-avatar" />
          <span className="post-idn">
            <b className="post-name">
              <span>{label(m.name)}</span>
            </b>
            <span className="post-when" data-testid="ib-sugg-line">
              {line ?? "Inkbunny"}
            </span>
          </span>
        </button>
        <WatchPill name={m.name} icon={photo} />
      </div>
    </article>
  );
}

/** A card's small Watch pill (`follow-pill`): Watch, or the quiet "✓ Watching" that asks before it unwatches. */
function WatchPill({ name, icon }: { name: string; icon: string | null }) {
  const watching = useWatching(name);
  if (watching === null) return null;
  return (
    <button
      type="button"
      className="follow-pill"
      aria-pressed={watching}
      aria-label={`Watch ${label(name)}`}
      aria-haspopup={watching ? "dialog" : undefined}
      onClick={(e) => {
        e.stopPropagation();
        // a watch from a card asks for no more suggestions
        if (watching) getNav().openSheet(UNWATCH_SHEET + name);
        else void ibWatch(name, true, { icon });
      }}
      data-testid="ib-watch-pill"
    >
      {watching ? <Check aria-hidden className="follow-check" /> : <Plus aria-hidden className="follow-plus" />}
      {watching ? "Watching" : "Watch"}
    </button>
  );
}
