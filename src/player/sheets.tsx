"use client";

/**
 * The player's sheets (DESIGN.md "Player sheets"): Quick settings (the sliders button) and Post info
 * (ⓘ). Both are the app's Panel sheet, not glass; opening one pauses the slideshow.
 */
import { NotInterested } from "@/feed/notInterested";
import { ArrowUp, ChevronDown, ChevronRight, ExternalLink, Heart, Sparkles } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/shell/toast";
import { named } from "@/shell/toastLook";
import Avatar from "@/components/Avatar";
import { Menu, MenuRow } from "@/components/Menu";
import { tagTargets, useTagHold, type TagAction } from "@/components/TagActions";
import TagActionsOverlay from "@/components/TagTargets";
import { Seg, Stepper, SwitchRow } from "@/components/v6";
import { DText } from "@/lib/e621/dtext";
import { TAG_CATEGORY_COLORS, type Post, type Rating, type TagCategoryName } from "@/lib/e621/types";
import { decodeResults } from "@/lib/feed/filters";
import { PostIdWords, SiteWord } from "@/components/PostFoot";
import { ago, artistLabel, artists, compact } from "@/lib/feed/format";
import type { PlaybackSettings } from "@/lib/settings";
import { getNav, type Entry } from "@/nav/history";
import { blacklistLine, openResults } from "@/screens/actions";
import { ensureInkbunnyOn } from "@/screens/ibTurnOn";
import { plainDescription } from "@/nav/description";
import { artistScreen, postRef, postScreen, siteName } from "@/nav/postLinks";
import { resultsScreen, sitePostUrl } from "@/nav/siteLinks";
import { Dropdown } from "@/shell/Dropdown";
import { underRow } from "@/shell/rowMenu";
import { Sheet, SheetClose } from "@/shell/Sheet";
import { DevSlot } from "@/state/dev";
import { getPrefs } from "@/state/prefs";
import { predStore } from "@/state/pred";
import { getRec, reasonsOf, reasonTags, shownMarksOf, shownListOf } from "@/state/rec";
import type { Why as PredWhy } from "@/lib/recommend/pred/why";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";
import { StyleRow } from "./styles";
import { setVisitPlayback, visitTarget, type VisitTarget } from "./visit";
import { idFrom, siteOf } from "@/lib/ib/ids";

const FITS: { value: PlaybackSettings["fit"]; label: string }[] = [
  { value: "contain", label: "Fit" },
  { value: "cover", label: "Fill" },
  { value: "original", label: "1:1" },
];
const QUALITY: { value: PlaybackSettings["quality"]; label: string }[] = [
  { value: "sample", label: "Sample" },
  { value: "original", label: "Original" },
];
const TARGETS: { value: VisitTarget; label: string }[] = [
  { value: "visit", label: "This visit only" },
  { value: "default", label: "Save as default" },
];

/** A share link's visit: its own playback is showing. */
const linkVisit = (base: Entry) => base.route.screen.kind === "results" && decodeResults(base.route.screen.params).link?.kind === "share";

/** Change playback: your defaults, or on a link, this visit (and your defaults too when asked). */
export function usePlaybackSetter(base: Entry) {
  const target = useStore(visitTarget, (t) => t[base.key] ?? "visit");
  const fromLink = linkVisit(base);
  const set = (patch: Partial<PlaybackSettings>) => {
    if (fromLink) setVisitPlayback(base.key, patch);
    if (!fromLink || target === "default") getPrefs().setPlayback({ ...getPrefs().store.get().playback, ...patch });
  };
  return { set, fromLink, target };
}

/** A comic page's time in the reader (DESIGN.md "Comics, part two", Its time): its own, not Seconds per slide. */
export const COMIC_TIMES = [10, 20, 30, 45];

/** Style, speed, fit, mute and quality, straight on the sheet. */
export function QuickSettingsSheet({
  base,
  playback,
  picking = false,
  pickingComic = false,
}: {
  base: Entry;
  playback: PlaybackSettings;
  picking?: boolean;
  pickingComic?: boolean;
}) {
  const { set, fromLink, target } = usePlaybackSetter(base);
  const p = playback;
  return (
    <Sheet title="Quick settings" testId="sheet-quick-settings">
      {fromLink && (
        <Seg
          label="Where changes go"
          big
          className="quick-target"
          options={TARGETS}
          value={target}
          onChange={(t) => visitTarget.set((all) => ({ ...all, [base.key]: t }))}
          testId="quick-target"
        />
      )}
      <StyleRow value={p.style} onChange={(style) => set({ style })} testId="quick-style" />
      <div className="sheet-rows">
        <div className="list-row">
          <span className="row-text">
            <b>Seconds per slide</b>
          </span>
          <Stepper
            label="seconds per slide"
            value={p.intervalSec}
            min={1}
            max={60}
            format={(v) => `${v} s`}
            onChange={(intervalSec) => set({ intervalSec })}
            testId="quick-seconds"
          />
        </div>
        <button
          type="button"
          className="list-row"
          onClick={() => getNav().openSheet("player-comic-time")}
          aria-haspopup="dialog"
          aria-expanded={pickingComic}
          data-menu="player-comic-time"
          data-testid="quick-comic-time"
        >
          <span className="row-text">
            <b>Comic page time</b>
          </span>
          <span className="row-value">{p.comicPageSec ?? 20} s</span>
          <ChevronDown aria-hidden className="row-chev row-drop" />
        </button>
        {p.style === "classic" && (
          <div className="list-row">
            <span className="row-text">
              <b>Fit</b>
            </span>
            <Seg label="Fit" className="quick-fit" options={FITS} value={p.fit} onChange={(fit) => set({ fit })} testId="quick-fit" />
          </div>
        )}
        <SwitchRow title="Mute videos" on={p.videoMuted} set={(videoMuted) => set({ videoMuted })} testId="quick-mute" />
        <button
          type="button"
          className="list-row"
          onClick={() => getNav().openSheet("player-quality")}
          aria-haspopup="dialog"
          aria-expanded={picking}
          data-menu="player-quality"
          data-testid="quick-quality"
        >
          <span className="row-text">
            <b>Quality</b>
          </span>
          <span className="row-value">{QUALITY.find((q) => q.value === p.quality)?.label}</span>
          <ChevronDown aria-hidden className="row-chev row-drop" />
        </button>
      </div>
      <button
        type="button"
        className="link-row sheet-more"
        onClick={async () => {
          await getNav().back();
          getNav().push({ screen: { kind: "settings", section: "slideshow" }, play: null }, { from: "settings" });
        }}
      >
        More in Settings <ChevronRight aria-hidden />
      </button>
    </Sheet>
  );
}

/** Comic page time, dropped from its row in Quick settings as Quality is; Back returns to it. */
export function ComicTimeSheet({ playback }: { playback: PlaybackSettings }) {
  return (
    <Dropdown anchor="player-comic-time" label="Comic page time" width={220} menu at={underRow} testId="sheet-comic-time">
      <Menu label="Comic page time">
        {COMIC_TIMES.map((sec) => (
          <MenuRow
            key={sec}
            on={(playback.comicPageSec ?? 20) === sec}
            onPick={() => {
              // your own way of reading, so your default even on a link's visit
              getPrefs().setPlayback({ ...getPrefs().store.get().playback, comicPageSec: sec });
              void getNav().back();
            }}
            testId={`comic-time-${sec}`}
          >
            {sec} s
          </MenuRow>
        ))}
      </Menu>
    </Dropdown>
  );
}

/** Quality, the chip's menu dropped from its row in Quick settings (designer, 2026-11-27); Back returns to it. */
export function QualitySheet({ base, playback }: { base: Entry; playback: PlaybackSettings }) {
  const { set } = usePlaybackSetter(base);
  return (
    <Dropdown anchor="player-quality" label="Quality" width={220} menu at={underRow} testId="sheet-quality">
      <Menu label="Quality">
        {QUALITY.map((q) => (
          <MenuRow
            key={q.value}
            on={playback.quality === q.value}
            onPick={() => {
              set({ quality: q.value });
              void getNav().back();
            }}
            testId={`quality-${q.value}`}
          >
            {q.label}
          </MenuRow>
        ))}
      </Menu>
    </Dropdown>
  );
}

/** e621's order; an Artists group only when a post credits more than one artist. */
export const KINDS: [TagCategoryName, string][] = [
  ["artist", "Artists"],
  ["copyright", "Copyrights"],
  ["character", "Characters"],
  ["species", "Species"],
  ["general", "General"],
  ["meta", "Meta"],
  ["lore", "Lore"],
];
export const RATING: Record<Rating, string> = { s: "Safe", q: "Questionable", e: "Explicit" };

type Why = PredWhy | { kind: "favs"; tags: string[] };

/**
 * "For you because you fav otter and cozy a lot": the post's two tags that counted most in its ranking
 * and say most about it: the ones its card marks, from the list For You has on show (rec.ts `shownMarksOf`).
 */
function useWhy(post: Post, forYou: boolean): Why {
  const rec = useStore(getRec().store, (r) => r);
  const shown = forYou ? shownMarksOf() : null;
  const reasons = useMemo(() => (forYou && !shown ? reasonsOf(rec) : null), [forYou, shown, rec]);
  // Pred mode's list says when it's for something else
  const other = forYou ? shownListOf()?.why?.(post) : null;
  if (other) return other;
  return { kind: "favs", tags: shown ? shown(post) : reasons ? reasonTags(post, reasons) : [] };
}

export const fileSize = (bytes: number) => (bytes >= 1 << 20 ? `${(bytes / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * Post info's line under the name: the site (an Inkbunny post's always, e621's while Inkbunny is on), the number and when. An
 * e621 post's is mono throughout, as it was; an Inkbunny post's is plain footnote text with only its number in mono
 * (DESIGN.md "The Two Voices Rule").
 */
function InfoLine({ post, now }: { post: Post; now: number }) {
  const ib = siteOf(post.id) === "ib";
  return (
    <small data-site={ib ? "ib" : undefined} data-testid="info-line">
      <SiteWord post={post} />
      {/* an Inkbunny post's in the footnote's order, site · when · number (UX §0.3); e621's as it was */}
      {ib ? (
        <>
          {ago(post.created_at, now)} · <PostIdWords post={post} mono />
        </>
      ) : (
        <>
          <PostIdWords post={post} mono={false} /> · {ago(post.created_at, now)}
        </>
      )}
    </small>
  );
}

/** Who, three stats, why For You picked it, every tag by kind, and the file. Tap a tag for its targets. */
export function PlayerInfoSheet({ post, base }: { post: Post; base: Entry }) {
  const screen = base.route.screen;
  // For You's ranked feed (signed in with your own account); signed out it shows Popular, no profile
  const signedIn = useStore(getSession().store, (s) => !!s.creds && !!s.user && !s.link);
  const forYou = siteOf(post.id) === "e6" && signedIn && screen.kind === "tab" && screen.tab === "for-you";
  const by = artists(post)[0];
  const name = by ? artistLabel(post, by) : undefined;
  const site = siteOf(post.id);
  const why = useWhy(post, forYou);
  const act = async (tag: string, action: TagAction) => {
    if (action === "blacklist") {
      // an Inkbunny artist's line is `ib:<name>`, as the ⋯ menu's (UX §15; S1e round 3, #6)
      if (site === "ib" && artists(post).includes(tag)) return blacklistLine(`ib:${tag}`, `${artistLabel(post, tag)} (Inkbunny)`);
      return blacklistLine(tag);
    }
    if (action === "pin") {
      if (getRec().store.get().overrides.pinned.includes(tag)) return void toast(named(`${tag.replaceAll("_", " ")} is already pinned`, tag.replaceAll("_", " ")));
      getRec().togglePin(tag);
      return void toast(named(`Pinned ${tag.replaceAll("_", " ")}. ${predStore.get().pred ? "It counts from the next ranking." : "Update ranking to use it."}`, tag.replaceAll("_", " ")));
    }
    // an Inkbunny feed opened with Inkbunny off turns it on first, with its toast (UX §13); if it can't, nothing more happens
    if (site === "ib" && !(await ensureInkbunnyOn())) return;
    // Close the sheet and the player, then go.
    await getNav().back();
    await getNav().back();
    // on the post's own site: an Inkbunny keyword searches Inkbunny (UX §5), its artist is Inkbunny's
    if (action === "open") getNav().push({ screen: artistScreen(site, tag), play: null });
    // e621's search keeps its Recent searches entry and the saved search defaults, as on a feed
    else if (site === "e6") openResults(tag);
    else {
      const text = tag.replaceAll("_", " ");
      // as the Inkbunny search screens do (openIbResults): the keyword goes into Recent searches
      getPrefs().addIbHistory(text);
      getNav().push({ screen: resultsScreen(site, text), play: null });
    }
  };
  const hold = useTagHold((t, a) => void act(t, a));
  /** "post #123" in the description: close the sheet and the player or viewer, then its page */
  const openPost = async (n: number) => {
    // "post #0" in a description is no post: the sheet and the player stay
    const id = idFrom(n);
    if (!id || siteOf(id) !== "e6") return;
    await getNav().back();
    await getNav().back();
    getNav().push({ screen: postScreen(id), play: null });
  };
  const credited = artists(post);
  const multi = credited.length > 1;
  const [now] = useState(() => Date.now());
  const f = post.files;
  return (
    <Sheet
      title={`Post ${postRef(post)}${name ? ` by ${name}` : ""}`}
      testId="sheet-info"
      side
      head={
        <div className="sheet-head info-head">
          {by ? (
            <button type="button" className="info-who" onClick={() => void act(by, "open")} data-testid="info-artist">
              <Avatar seed={by} photo={post.ib?.icon} className="post-avatar" />
              <span className="row-text">
                <b>
                  {name}
                  <ChevronRight aria-hidden />
                </b>
                <InfoLine post={post} now={now} />
              </span>
            </button>
          ) : (
            <span className="info-who">
              <Avatar seed={`post:${post.id}`} photo={post.ib?.icon} className="post-avatar" />
              <span className="row-text">
                <b>unknown artist</b>
                <InfoLine post={post} now={now} />
              </span>
            </span>
          )}
          <SheetClose />
        </div>
      }
    >
      <div className="stat-wells">
        {/* Inkbunny has no score (UX §15) */}
        {site === "e6" && (
          <div className="stat-well">
            <b>
              <ArrowUp aria-hidden className="stat-up" />
              {compact(post.stats.score.total)}
            </b>
            <small>score</small>
          </div>
        )}
        <div className="stat-well">
          <b>
            <Heart aria-hidden className="stat-heart" />
            {compact(post.stats.fav_count)}
          </b>
          <small>favs</small>
        </div>
        <div className="stat-well">
          <b data-rating={post.rating}>{RATING[post.rating]}</b>
          <small>rating</small>
        </div>
      </div>
      {(why.kind === "twins" || why.kind === "try") && (
        <p className="info-why" data-testid="info-why">
          <Sparkles aria-hidden />
          <span>{why.kind === "twins" ? "People with your taste favorited this." : "Trying something new."}</span>
        </p>
      )}
      {why.tags.length > 0 && (
        <p className="info-why" data-testid="info-why">
          <Sparkles aria-hidden />
          <span>
            For you because you {why.kind === "looks" ? "keep stopping at" : "fav"} <b>{why.tags[0].replaceAll("_", " ")}</b>
            {why.tags[1] && (
              <>
                {" "}
                and <b>{why.tags[1].replaceAll("_", " ")}</b>
              </>
            )}
            {why.kind === "looks" ? "." : " a lot."}
          </span>
        </p>
      )}
      {forYou && (
        <NotInterested
          post={post}
          queue={shownListOf()}
          close={async () => {
            // the sheet, and the viewer or reader it's over: back in the feed, where the post was. Play goes on with the next one.
            const { view, read } = getNav().current().route;
            await getNav().back();
            if (view || read) await getNav().back();
          }}
        />
      )}
      {forYou && <DevSlot post={post} as="info" list={shownListOf()} />}
      {/* the description, as on the post's page (owner, 2026-11-27: "hitting I on a post doesn't show
          its description") */}
      {post.description?.trim() && (
        <section className="info-kind" aria-label="Description">
          <h3 className="info-label">Description</h3>
          <InfoDesc key={String(post.id)} text={post.description} onPost={(id) => void openPost(id)} />
        </section>
      )}
      {/* an Inkbunny description is BBCode: shown as plain text, no links rendered from it (UX §6) */}
      {plainDescription(post.ib?.description) && (
        <section className="info-kind" aria-label="Description">
          <h3 className="info-label">Description</h3>
          <InfoDesc key={String(post.id)} text={plainDescription(post.ib?.description)} plain />
        </section>
      )}
      {KINDS.map(([c, kind]) => {
        const tags = c === "artist" ? (multi ? credited : []) : (post.tags[c] ?? []);
        if (!tags.length) return null;
        // Inkbunny has no tag categories: its keywords are one group, named as the post page names it
        const label = site === "ib" && c === "general" ? "Keywords" : kind;
        return (
          <section key={c} className="info-kind" aria-label={label}>
            <h3 className="info-label">
              {label}
              <span>{tags.length}</span>
            </h3>
            <div className="info-tags">
              {tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="post-tag"
                  style={{ color: `var(--color-tag-${c}, ${TAG_CATEGORY_COLORS[c]})` }}
                  data-picked={hold.held?.tag === t || undefined}
                  onPointerDown={(e) => hold.onPointerDown(e, t, c)}
                  onClick={(e) => hold.onClick(e, t, c)}
                  onContextMenu={(e) => e.preventDefault()}
                  aria-haspopup="dialog"
                  data-testid="info-tag"
                  data-tag={t}
                >
                  {t.replaceAll("_", " ")}
                </button>
              ))}
            </div>
          </section>
        );
      })}
      <div className="info-foot">
        <small>
          {/* an Inkbunny post's file is the full one, as on its page (`files.original` is the screen file) */}
          {post.ib ? post.ib.full.width : f.original.width} × {post.ib ? post.ib.full.height : f.original.height} · {f.meta.ext.toUpperCase()}
          {/* Inkbunny sends no file size */}
          {site === "e6" && ` · ${fileSize(f.meta.size)}`}
        </small>
        <a className="link-row" href={sitePostUrl(post.id)} target="_blank" rel="noopener">
          Open on {siteName(site)} <ExternalLink aria-hidden />
        </a>
      </div>
      <TagActionsOverlay hold={hold} onAction={(t, a) => void act(t, a)} targets={tagTargets(forYou, true)} />
    </Sheet>
  );
}

/**
 * Post info's description (DESIGN.md "Post info"): at most 4 lines, ending in an ellipsis, so a long
 * one can't push the tags off the sheet; "Show all" opens the rest in place and goes away.
 */
export function InfoDesc({ text, onPost, testId = "info-desc", plain = false }: { text: string; onPost?: (id: number) => void; testId?: string; plain?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || open) return;
    const check = () => setCut(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    // a face that loads late can reflow the text without changing the box's size
    void document.fonts?.ready.then(check);
    return () => ro.disconnect();
  }, [open, text]);
  return (
    <>
      <div
        ref={box}
        className="post-desc"
        data-capped={open ? undefined : ""}
        data-testid={testId}
        // Tab onto a link past the 4th line: open it all, rather than scroll the clipped box
        onFocusCapture={(e) => {
          if (!open && e.target.getBoundingClientRect().bottom > e.currentTarget.getBoundingClientRect().bottom + 1) setOpen(true);
        }}
      >
        {plain || !onPost ? <p className="post-desc-plain">{text}</p> : <DText text={text} onPost={onPost} />}
      </div>
      {cut && !open && (
        <button type="button" className="info-more" onClick={() => setOpen(true)} data-testid={`${testId}-more`}>
          Show all
        </button>
      )}
    </>
  );
}
