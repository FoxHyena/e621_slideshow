"use client";

/**
 * The Artists tab (UX.md "Artists", DESIGN.md "Artists"): who you follow, when each last posted
 * and who has something new; and Suggested, the artists you favorite a lot and don't follow yet,
 * each as an artist card with three of their newest posts.
 */
import { ChevronDown, ChevronRight, EyeOff, Heart, CircleMinus, MoreHorizontal, Search, Share } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "@/shell/toast";
import { ACTION_MS, act } from "@/shell/toastLook";
import Avatar, { AppMark } from "@/components/Avatar";
import { OnE621, SheetContext } from "@/components/SheetParts";
import { Menu, MenuRow } from "@/components/Menu";
import { StateBlock } from "@/components/State";
import { TryAgain } from "@/components/StatePanels";
import { Field, Seg } from "@/components/v6";
import { FollowPill } from "@/feed/FollowPill";
import { PreviewWell } from "@/feed/picWait";
import { artistPageUrl } from "@/lib/e621/client";
import type { Post } from "@/lib/e621/types";
import { ago, compact } from "@/lib/feed/format";
import { LIST_TOP } from "@/lib/recommend/artists";
import { getNav } from "@/nav/history";
import { useScreen } from "@/shell/context";
import { TitleRow } from "@/shell/TitleRow";
import { Sheet } from "@/shell/Sheet";
import { Dropdown } from "@/shell/Dropdown";
import { getArtistList } from "@/state/artistList";
import { getArtists } from "@/state/artists";
import { FOLLOW_LIMIT, getFollows } from "@/state/follows";
import { getFollowing } from "@/state/following";
import { getRec } from "@/state/rec";
import { useIbSeedsWait } from "./ibSeedsWait";
import { useSwitch } from "@/state/site";
import { getIbFlags } from "@/state/ibFlags";
import { IbNag, IbWatchRows } from "@/shell/lazy";
import { getSession } from "@/state/session";
import { createStore, shallow, useStore } from "@/state/store";
import { untilLabel, untilNow } from "@/lib/snooze";
import { getSnoozes } from "@/state/snoozes";
import { openArtist, openIbSignIn, shareArtist } from "./actions";
import { NeedsSignIn } from "./feedParts";
import { Pick, Reading } from "./FirstRun";
import { SnoozeRow, useToday } from "./snooze";

const PullToRefresh = lazy(() => import("@/feed/PullToRefresh").then((m) => ({ default: m.PullToRefresh })));

type Tab = "following" | "suggested";
type Sort = "recent" | "az" | "faved";
const SORTS: { value: Sort; label: string }[] = [
  { value: "recent", label: "Recent" },
  { value: "az", label: "A–Z" },
  { value: "faved", label: "Most faved" },
];

const label = (n: string) => n.replaceAll("_", " ");
const search = () => getNav().push({ screen: { kind: "search" }, play: null }, { from: "artists" });

export function ArtistsScreen() {
  const { sheet } = useScreen();
  const session = useStore(getSession().store, (s) => ({ ready: s.ready, signedIn: !!s.creds && !!s.user && !s.link }), shallow);
  // the switch (S5): eLicks21 lists who you follow on e621, stInkBunny who you watch on Inkbunny, Both the two lists (UX §16)
  const choice = useSwitch().choice;
  const ibSignedIn = useStore(getIbFlags().store, (f) => f.on && f.user !== null);
  const ib = choice !== "e6" && ibSignedIn;
  const follows = useStore(getFollows().store, (s) => ({ user: s.user, status: s.status, n: s.followed.size }), shallow);
  const ask = useStore(suggestAsk, (n) => n);
  const [tab, setTab] = useState<Tab>(() => (ask > suggestSeen ? "suggested" : "following"));
  // "See all" on the Following feed's card opens Suggested, here or on a screen already up
  const [asked, setAsked] = useState(ask);
  if (ask !== asked) {
    setAsked(ask);
    setTab("suggested");
  }
  useEffect(() => {
    suggestSeen = ask;
  }, [ask]);
  const [sort, setSort] = useState<Sort>("recent");

  // again when the account arrives (a sign-in confirmed after mount)
  useEffect(() => {
    if (follows.user && follows.status === "idle") void getFollows().ensure();
  }, [follows.user, follows.status]);

  return (
    <div className="screen-frame" data-testid="artists-screen">
      <TitleRow title="Artists">
        <div className="tools">
          <button type="button" className="toolbar-circle tool-search" aria-label="Search" onClick={search}>
            <Search aria-hidden />
          </button>
        </div>
      </TitleRow>
      {!session.ready ? (
        <div className="feed-list" data-testid="feed-waiting" />
      ) : choice === "ib" ? (
        // stInkBunny: the artists you watch, with no Suggested (Inkbunny has no recommendations to show; UX §18)
        ibSignedIn ? (
          <Suspense fallback={null}>
            <IbWatchRows only />
          </Suspense>
        ) : (
          <StateBlock
            mood="wave"
            screen
            head="Your artists live on Inkbunny"
            text="Sign in to Inkbunny to see who you watch."
            testId="needs-sign-in"
            actions={
              <button type="button" className="btn-gold" onClick={openIbSignIn} data-testid="ib-artists-sign-in">
                Sign in
              </button>
            }
          />
        )
      ) : !session.signedIn && !ib ? (
        <NeedsSignIn head="Your artists live here" text="Sign in to follow artists and see who posted." />
      ) : (
        <>
          {/* Both with one site signed in: that site's artists, with the two-line banner (S5) */}
          {choice === "both" && (session.signedIn !== ibSignedIn) && (
            <Suspense fallback={null}>
              <IbNag text="" both={session.signedIn ? "e6" : "ib"} />
            </Suspense>
          )}
          <Seg
            big
            label="Which artists"
            className="artists-seg"
            value={tab}
            onChange={setTab}
            options={[
              {
                value: "following",
                label: (
                  <>
                    Following{follows.status === "ready" && <> <small className="seg-count">{follows.n}</small></>}
                  </>
                ),
              },
              { value: "suggested", label: "Suggested" },
            ]}
            testId="artists-seg"
          />
          {tab === "following" ? (
            <>
              {session.signedIn && <FollowingList sort={sort} />}
              {ib && (
                <Suspense fallback={null}>
                  <IbWatchRows only={!session.signedIn} />
                </Suspense>
              )}
            </>
          ) : session.signedIn ? (
            <Suggested />
          ) : (
            <NeedsSignIn head="Suggestions come from e621" text="Sign in to e621 to see artists you favorite a lot." />
          )}
        </>
      )}
      {sheet === "artist-sort" && <SortSheet sort={sort} setSort={setSort} />}
      {sheet?.startsWith("artist:") && <ArtistSheet name={sheet.slice(7)} followed />}
      {sheet?.startsWith("sugg:") && <ArtistSheet name={sheet.slice(5)} followed={false} />}
      {sheet === "follow-favs" && <FollowFavsSheet />}
    </div>
  );
}

// ---- Following ----------------------------------------------------------------

interface Row {
  name: string;
  at: number | null;
  fresh: boolean;
  favs: number;
  /** when their snooze ends (UX "Snooze"): Following leaves them out until then */
  until: number | null;
}

/** "posted 2h ago · you faved 48"; asleep: "Snoozed until Mon, Dec 14 · posted 2h ago" */
function rowLine(r: Row, now: number): ReactNode {
  const when = r.at ? `posted ${ago(new Date(r.at).toISOString(), now)} ago` : "posted a while ago";
  const line = r.favs > 0 ? `${when} · you faved ${r.favs}` : when;
  // only "Snoozed until …" is in the link colour: the rest stays muted
  return r.until === null ? line : (
    <>
      <span className="snz">Snoozed until {untilLabel(r.until, Date.now())}</span> · {line}
    </>
  );
}

export function sortRows(rows: Row[], sort: Sort): Row[] {
  const az = (a: Row, b: Row) => a.name.localeCompare(b.name, "en", { numeric: true });
  const out = [...rows];
  if (sort === "az") return out.sort(az);
  if (sort === "faved") return out.sort((a, b) => b.favs - a.favs || az(a, b));
  // Recent: dated ones newest first, then the rest A–Z
  return out.sort((a, b) => (a.at === null ? (b.at === null ? az(a, b) : 1) : b.at === null ? -1 : b.at - a.at || az(a, b)));
}

function FollowingList({ sort }: { sort: Sort }) {
  const { visible, sheet, play } = useScreen();
  const follows = getFollows();
  const f = useStore(follows.store, (s) => ({ status: s.status, followed: s.followed }), shallow);
  const list = getArtistList();
  const l = useStore(list.store, (s) => s);
  const following = getFollowing();
  const fl = useStore(following.store, (s) => ({ user: s.user, status: s.status, threshold: s.threshold, seenTo: s.seenTo }), shallow);
  // New ends where Following marked seen this session, as its dots do
  const threshold = fl.threshold === null ? null : Math.max(fl.threshold, fl.seenTo ?? 0);
  const profile = useStore(getRec().store, (s) => s.profile);
  const snoozes = useStore(getSnoozes().store, (m) => m);
  // (a row that says "today, 3:40 PM" says its date at midnight)
  useToday();
  // the profile this reads counts Inkbunny favorites: they start with the first screen that reads it (not as the chunk loads)
  useIbSeedsWait();
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (visible) void list.ensure();
  }, [visible, list]);
  // New uses Following's threshold, read once a session (opening Artists first reads it too)
  useEffect(() => {
    if (fl.user && fl.status === "idle") void following.load();
  }, [fl.user, fl.status, following]);

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase().replaceAll(" ", "_");
    const out: Row[] = [];
    for (const name of f.followed) {
      if (q && !name.includes(q)) continue;
      const n = l.newest.get(name);
      const until = untilNow(snoozes, "e6", name);
      out.push({
        name,
        at: n?.at || null,
        // asleep: Following leaves their posts out, so no gold dot
        fresh: until === null && !!n && threshold !== null && n.id > threshold && !l.opened.has(name),
        favs: profile?.tags[name]?.n ?? 0,
        until,
      });
    }
    return sortRows(out, sort);
  }, [f.followed, l.newest, l.opened, threshold, profile, filter, sort, snoozes]);

  const pull = () => Promise.all([follows.ensure("user", true), list.ensure(true)]);

  if (f.status === "error")
    return (
      <div className="state-panel" role="alert" data-testid="artists-error">
        <StateBlock mood="oops" size={96} head="Couldn't read who you follow" text="e621 didn't answer." actions={<TryAgain onClick={() => void follows.ensure("user", true)} testId="state-retry" />} />
      </div>
    );
  // (reading the list can queue behind For You's lookups: show its shape meanwhile)
  if (f.status !== "ready")
    return (
      <div className="feed-list" aria-busy="true" data-testid="feed-waiting">
        <span className="sr-only">Loading who you follow</span>
        <ul className="list-group" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className="list-row popular-row">
              <span className="sk-dot" />
              <span className="row-text popular-sk">
                <span className="sk-line" />
                <span className="sk-line" />
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  if (f.followed.size === 0)
    return (
      <StateBlock
        mood="snooze"
        head="You don't follow anyone yet"
        text="Suggested has artists you favorite a lot."
        testId="artists-none"
      />
    );

  // "posted 2h ago" as of the read (stable across renders; the read is at most 10 min old)
  const now = l.readAt;
  return (
    <>
      <Suspense fallback={null}>
        <PullToRefresh enabled={visible && !sheet && !play} onRefresh={pull} />
      </Suspense>
      <div className="artists-tools">
        <Field
          icon={<Search aria-hidden />}
          value={filter}
          onChange={setFilter}
          placeholder="Filter your artists"
          aria-label="Filter your artists"
          enterKeyHint="search"
          data-testid="artists-filter"
        />
        <button type="button" className="chip" data-on={sort !== "recent" || undefined} aria-haspopup="dialog" aria-expanded={sheet === "artist-sort"} data-menu="artist-sort" onClick={() => getNav().openSheet("artist-sort")} data-testid="artists-sort">
          <span>{SORTS.find((s) => s.value === sort)!.label}</span>
          <ChevronDown aria-hidden />
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="list-foot" data-testid="artists-no-match">
          No artist you follow matches &ldquo;{filter.trim()}&rdquo;.
        </p>
      ) : (
        <ul className="list-group" data-testid="artists-list">
          {rows.map((r) => (
            <li key={r.name} className="list-row artist-row" data-testid="artist-row" data-artist={r.name}>
              <button
                type="button"
                className="artist-row-open"
                onClick={() => {
                  list.opened(r.name);
                  openArtist(r.name);
                }}
              >
                <Avatar seed={r.name} className="row-mark" fresh={r.fresh} />
                <span className="row-text">
                  <b>{label(r.name)}</b>
                  <small data-snoozed={r.until !== null || undefined}>{rowLine(r, now)}</small>
                </span>
              </button>
              <button data-pop-end type="button" className="row-more" aria-label={`More for ${label(r.name)}`} aria-haspopup="dialog" onClick={() => getNav().openSheet(`artist:${r.name}`)} data-testid="artist-more">
                <MoreHorizontal aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="list-foot" data-testid="artists-count">
        {filter.trim() ? `${rows.length} of ${f.followed.size}` : `${f.followed.size} of ${FOLLOW_LIMIT} follows`}
      </p>
    </>
  );
}

function SortSheet({ sort, setSort }: { sort: Sort; setSort: (s: Sort) => void }) {
  return (
    <Dropdown anchor="artist-sort" label="Sort" width={220} menu testId="sheet-artist-sort">
      <Menu label="Sort">
        {SORTS.map((s) => (
          <MenuRow
            key={s.value}
            on={s.value === sort}
            onPick={() => {
              setSort(s.value);
              void getNav().back();
            }}
            testId={`sort-${s.value}`}
          >
            {s.label}
          </MenuRow>
        ))}
      </Menu>
    </Dropdown>
  );
}

/**
 * ⋯ on an artist (DESIGN.md "the row menus"): a followed one offers Share artist, Open on e621 and
 * Snooze for 7 days (or Wake) and Unfollow (not Danger: it has Undo); a suggestion offers Not interested and Open on e621.
 */
function ArtistSheet({ name, followed }: { name: string; followed: boolean }) {
  const close = () => getNav().back();
  const onE621 = <OnE621 href={artistPageUrl(name)} close={close} testId="artist-e621" />;
  return (
    <Sheet
      title={label(name)}
      testId="sheet-artist"
      pop
      head={
        <SheetContext seed={name} title={label(name)} line={name} />
      }
    >
      <div className="well-group">
        {followed ? (
          <>
            <button type="button" className="well-row" onClick={() => void shareArtist(name)} data-testid="artist-share">
              <Share aria-hidden />
              <span>Share artist</span>
            </button>
            {onE621}
            <SnoozeRow site="e6" name={name} label={label(name)} close={close} />
            <button
              type="button"
              className="well-row"
              onClick={async () => {
                await close();
                getFollows().setFollowed(name, false);
              }}
              data-testid="artist-unfollow"
            >
              <CircleMinus aria-hidden />
              <span>Unfollow</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="well-row"
              onClick={async () => {
                await close();
                getArtists().hide(name);
                toast("Hidden from suggestions", { id: `hide:${name}`, icon: <Avatar seed={name} />, duration: ACTION_MS, action: act("Undo", () => getArtists().unhide(name)) });
              }}
              data-testid="artist-hide"
            >
              <EyeOff aria-hidden />
              <span>Not interested</span>
            </button>
            {onE621}
          </>
        )}
      </div>
    </Sheet>
  );
}

// ---- Suggested ----------------------------------------------------------------

/** Each "See all" from the Following feed's card; the Artists screen opens Suggested on a new one. */
const suggestAsk = createStore(0);
let suggestSeen = 0;

/** Artists › Suggested (the Following feed's "See all"). */
export function openSuggested() {
  suggestAsk.set((n) => n + 1);
  void getNav().goTab("artists");
}

function Suggested() {
  const artists = getArtists();
  const a = useStore(artists.store, (s) => s);
  const followed = useStore(getFollows().store, (s) => s.followed);
  /** followed from a card here: the card stays, showing ✓ Following, until you leave */
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    artists.ensure();
  }, [artists, a.user]);

  if (a.status === "error")
    return (
      <div className="state-panel" role="alert" data-testid="suggested-error">
        <StateBlock mood="oops" size={96} head="Couldn't read your favorites" text="e621 didn't answer. Nothing was changed." actions={<TryAgain onClick={() => artists.ensure(true)} testId="state-retry" />} />
      </div>
    );
  if (a.status !== "ready") return <Reading a={a} />;
  const shown = a.all.filter((c) => !followed.has(c.name) || kept.has(c.name));
  // (`all` holds only who was looked up, and that leaves out who you follow: `found` counts them too)
  const few = !a.found;
  // every card gone (followed or hidden) with more to look up: the foot asks for them
  if (shown.length === 0 && a.more !== "end") return <SuggestedFoot more={a.more} all={a.all} />;
  if (shown.length === 0)
    return (
      <StateBlock
        mood="look"
        head={few ? "Not enough favorites yet" : "No one new to suggest"}
        text={
          few
            ? "Suggestions come from the artists you favorite. Favorite a few more posts, or look for artists yourself."
            : "You follow every artist you favorite a lot. Favorite more and check back."
        }
        actions={
          <button type="button" className="btn-tonal" onClick={search}>
            <Search aria-hidden className="state-icon" />
            Search
          </button>
        }
        testId="suggested-none"
      />
    );

  return (
    <>
      {a.list.length >= 3 && (
        <div className="list-group artists-banner">
          <button type="button" className="list-row" aria-haspopup="dialog" onClick={() => getNav().openSheet("follow-favs")} data-testid="follow-favs">
            <span className="row-well" data-tone="pink" aria-hidden>
              <Heart />
            </span>
            <span className="row-text">
              <b>Follow from your favorites</b>
              <small>{Math.min(a.list.length, LIST_TOP)} artists you favorite a lot</small>
            </span>
            <ChevronRight aria-hidden className="row-chev" />
          </button>
        </div>
      )}
      <div className="sugg-list" data-testid="suggested-list">
        {shown.map((c) => (
          <SuggestionCard key={c.name} c={c} tiles={a.tiles.get(c.name) ?? []} onFollowed={() => setKept((k) => new Set([...k, c.name]))} />
        ))}
      </div>
      <SuggestedFoot more={a.more} all={a.all} />
    </>
  );
}

/** The end of Suggested: the next ones are looked up as it comes near, or it says that's everyone. */
function SuggestedFoot({ more, all }: { more: "idle" | "loading" | "error" | "end"; all: readonly unknown[] }) {
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || more !== "idle") return;
    if (typeof IntersectionObserver !== "function") return getArtists().more();
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && getArtists().more(), { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
    // a new page, or any re-cut (a More that couldn't start yet), can leave the foot still in view:
    // observing again asks again
  }, [more, all]);
  return (
    <div className="feed-foot sugg-foot" data-testid="suggested-foot" data-more={more}>
      {more === "error" ? (
        <div className="feed-more-row" role="alert" data-testid="suggested-more-failed">
          <span>Couldn&rsquo;t look up more artists</span>
          <button type="button" className="btn-tonal" data-size="compact" onClick={() => getArtists().more()} data-testid="state-retry">
            Try again
          </button>
        </div>
      ) : more === "end" ? (
        <div className="feed-caught feed-end-moment" data-testid="suggested-end">
          <AppMark className="feed-caught-mark" />
          <b>That&rsquo;s everyone</b>
          <small>You&rsquo;ve seen every artist you favorite a lot. Favorite more and check back.</small>
        </div>
      ) : more === "loading" ? (
        <span className="feed-spinner" role="status" aria-label="Looking up more artists" />
      ) : (
        <div ref={sentinel} className="sugg-sentinel" aria-hidden />
      )}
    </div>
  );
}

function SuggestionCard({
  c,
  tiles,
  onFollowed,
  menu = true,
}: {
  c: { name: string; favs: number; posts: number };
  tiles: Post[];
  onFollowed: () => void;
  /** the ⋯ (Hide, Share, Open on e621); the Following feed's card has none (DESIGN.md) */
  menu?: boolean;
}) {
  const open = () => openArtist(c.name);
  // DESIGN.md's artist card line; when they last posted is on their page
  const of = c.posts > 0 ? ` of ${compact(c.posts)}` : "";
  return (
    <article className="sugg-card" data-testid="sugg-card" data-artist={c.name} aria-label={label(c.name)}>
      <button type="button" className="sugg-tiles" onClick={open} aria-label={`Open ${label(c.name)}`} tabIndex={-1}>
        {[0, 1, 2].map((i) => {
          const p = tiles[i];
          // the collage's tall picture is ~185 × 164: a 150 preview would blur, so it takes a real sample
          // (without one, `sample` is the original file: a whole PNG or a moving GIF, so the preview)
          const big = i === 0 && p?.files.meta.has_sample;
          const src = p ? (big ? (p.files.sample.jpg ?? p.files.preview.jpg) : (p.files.preview.jpg ?? p.files.sample.jpg)) : null;
          return (
            <PreviewWell key={i} src={src} />
          );
        })}
      </button>
      <div className="sugg-head">
        <button type="button" className="sugg-who" onClick={open}>
          <Avatar seed={c.name} className="post-avatar" />
          <span className="post-idn">
            <b className="post-name">
              <span>{label(c.name)}</span>
            </b>
            <span className="post-when">
              You faved {c.favs}
              {of}
            </span>
          </span>
        </button>
        <FollowPill name={c.name} onFollowed={onFollowed} />
        {menu && (
          <button data-pop-end type="button" className="row-more" aria-label={`More for ${label(c.name)}`} aria-haspopup="dialog" onClick={() => getNav().openSheet(`sugg:${c.name}`)} data-testid="sugg-more">
            <MoreHorizontal aria-hidden />
          </button>
        )}
      </div>
    </article>
  );
}

// ---- the Following feed's card -------------------------------------------------

/** UX.md, Following: "Swipe through up to 8". */
const FEED_PICKS = 8;
/**
 * Who the Following feed's card shows: picked once a session (per account), so it doesn't reshuffle as
 * you come and go. `kept`: followed from the card, so they stay on it as ✓ Following (the feed lets the
 * card go as it scrolls away; this outlives that).
 */
let feedPicks: { user: string; names: string[]; kept: Set<string> } | null = null;

/**
 * Get the Following feed's suggestions ready: Suggested's list is read (the favorites profile For
 * You reads too) and the best 8 with tiles are kept. `onReady` runs once there's someone to show;
 * a list with no one in it, or one that can't be read, shows nothing.
 */
export function watchFeedSuggestions(onReady: () => void): () => void {
  const artists = getArtists();
  const check = () => {
    const s = artists.store.get();
    if (feedPicks && feedPicks.user === s.user) {
      if (feedPicks.names.length) onReady();
      return true;
    }
    if (s.status === "error") return true;
    if (s.status !== "ready" || !s.user) return false;
    feedPicks = { user: s.user, kept: new Set(), names: s.list.filter((c) => (s.tiles.get(c.name)?.length ?? 0) > 0).slice(0, FEED_PICKS).map((c) => c.name) };
    if (feedPicks.names.length) onReady();
    return true;
  };
  artists.ensure();
  if (check()) return () => {};
  const off = artists.store.subscribe(() => check() && off());
  return off;
}

/** "Artists you might like" in the Following feed (UX.md, DESIGN.md): a row of artist cards to swipe, and See all. */
export function FeedSuggestions() {
  const a = useStore(getArtists().store, (s) => ({ user: s.user, all: s.all, tiles: s.tiles, hidden: s.hidden }), shallow);
  const followed = useStore(getFollows().store, (s) => s.followed);
  const [, setKeptN] = useState(0);
  const picks = feedPicks && feedPicks.user === a.user ? feedPicks : null;
  // another account's picks (a sign-out on its way): nothing, not "You've followed everyone here"
  if (!picks) return null;
  const shown = picks.names
    .map((n) => a.all.find((c) => c.name === n))
    .filter((c): c is NonNullable<typeof c> => !!c && !a.hidden.includes(c.name) && (!followed.has(c.name) || picks.kept.has(c.name)));
  const keep = (name: string) => {
    picks.kept.add(name);
    setKeptN((n) => n + 1);
  };
  return (
    <section className="feed-sugg-in" aria-labelledby="feed-sugg-title">
      <div className="feed-sugg-head">
        <b id="feed-sugg-title">Artists you might like</b>
        <button type="button" className="feed-sugg-all" onClick={openSuggested} aria-label="See all suggested artists" data-testid="feed-suggest-all">
          See all
          <ChevronRight aria-hidden />
        </button>
      </div>
      {shown.length > 0 ? (
        <div className="feed-sugg-row" data-testid="feed-suggest-row">
          {shown.map((c) => (
            <SuggestionCard key={c.name} c={c} tiles={a.tiles.get(c.name) ?? []} menu={false} onFollowed={() => keep(c.name)} />
          ))}
        </div>
      ) : (
        <p className="feed-sugg-done">You&rsquo;ve followed everyone here. Find more in Suggested.</p>
      )}
    </section>
  );
}

/** Follow from favorites as a sheet (DESIGN.md "Not drawn yet": the first run's list, in the app's sheet). */
function FollowFavsSheet() {
  const s = useStore(getArtists().store, (x) => ({ status: x.status, list: x.list }), shallow);
  // the list as it was when the sheet opened: following from it mustn't reshuffle it
  const [snap] = useState(() => s.list.slice(0, LIST_TOP));
  // opened from history before the list is read (a reload): nothing to pick, so close it
  const empty = s.status !== "ready" || snap.length === 0;
  useEffect(() => {
    if (empty) void getNav().back();
  }, [empty]);
  return empty ? null : <Pick list={snap} inSheet />;
}
