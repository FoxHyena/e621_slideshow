"use client";

/**
 * The features page, "What's inside" (UX.md "Features `/features`", DESIGN.md "The features page"):
 * a pushed screen, signed out or in, that is only the grouped list as it stands. It lists what is
 * built, and nothing else: a feature gets its row when it ships and loses it when it goes. It rides
 * in Settings' chunk (a chunk of its own costs the first load its name).
 */
import { postParam } from "@/nav/routes";
import { Ban, ChevronLeft, ChevronRight, Download, ExternalLink, Maximize, Play, Rss, Search, ShieldCheck, Sparkle, Users, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { toast } from "@/shell/toast";
import { getNav } from "@/nav/history";
import type { Route, SettingsSection, Tab } from "@/nav/routes";
import { openPaused } from "@/player/intent";
import { getFeeds } from "@/state/feeds";
import type { PostId } from "@/lib/ib/ids";

/** The comic glyph (the mock's "frames", as on a card's comic well): a page with one behind it. */
function Pages() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="7" width="14" height="14" rx="3" />
      <path d="M7 3h11a3 3 0 0 1 3 3v11" />
    </svg>
  );
}

type Go = { tab: Exclude<Tab, "settings"> } | { settings: SettingsSection } | { search: true } | { play: true };
interface Row {
  icon: LucideIcon | ComponentType;
  title: string;
  line: string;
  /** where the row leads; none: the feature has no screen of its own, so the row is not a button */
  go?: Go;
  testId: string;
}

const GROUPS: [string, Row[]][] = [
  [
    "Feeds",
    [
      { icon: Rss, title: "Following", line: "New posts from the artists you follow", go: { tab: "following" }, testId: "feature-following" },
      { icon: Sparkle, title: "For You", line: "Picked from your favorites, in your browser", go: { tab: "for-you" }, testId: "feature-for-you" },
      { icon: Users, title: "Artists", line: "Finds artists you favorite but do not follow", go: { tab: "artists" }, testId: "feature-artists" },
      { icon: Search, title: "Search", line: "Tags, saved searches and filters", go: { search: true }, testId: "feature-search" },
    ],
  ],
  [
    "Watch",
    [
      { icon: Play, title: "Play", line: "Any feed as a slideshow, in five styles", go: { play: true }, testId: "feature-play" },
      { icon: Maximize, title: "Pictures", line: "Full screen, with zoom and save", testId: "feature-pictures" },
      { icon: Pages, title: "Comics", line: "e621 pools, read page by page", testId: "feature-comics" },
    ],
  ],
  [
    "Yours",
    [
      { icon: ShieldCheck, title: "Private", line: "Your key and data stay in this browser", go: { settings: "account" }, testId: "feature-private" },
      { icon: Ban, title: "Ratings and blacklist", line: "You decide what shows", go: { settings: "content" }, testId: "feature-content" },
      { icon: Download, title: "Install", line: "Add it to your home screen", go: { settings: "app" }, testId: "feature-install" },
      { icon: ExternalLink, title: "e621 button", line: "Adds an eLicks21 button to e621", go: { settings: "app" }, testId: "feature-e621-button" },
    ],
  ],
];

const FOLLOWING: Route = { screen: { kind: "tab", tab: "following" }, play: null };
const WAIT_MS = 5000;

/** The first post of the feed a screen shows, once it has bound and loaded (null if none comes). */
async function firstPostOn(key: string): Promise<PostId | null> {
  const reg = getFeeds();
  for (const end = Date.now() + WAIT_MS; Date.now() < end; ) {
    const post = reg.bound(key)?.queue.posts[0];
    if (post) return post.id;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

async function open(go: Go) {
  const nav = getNav();
  if ("tab" in go) return void (await nav.goTab(go.tab));
  if ("search" in go) return nav.push({ screen: { kind: "search" }, play: null });
  if ("settings" in go) return nav.push({ screen: { kind: "settings", section: go.settings }, play: null }, { from: "settings" });
  // Play: the slideshow, playing, on Following's feed (signed out, Popular today); closing it leaves you
  // there. It starts on the feed's first post, as ▶ does, once the feed is on screen; with nothing to
  // play you are left on Following.
  await nav.goTab("following");
  const key = nav.current().key;
  const first = await firstPostOn(key);
  if (nav.current().key !== key) return;
  if (first === null) return void toast("Nothing to play yet");
  openPaused(false);
  nav.push({ ...FOLLOWING, play: postParam(first) });
}

export function FeaturesScreen() {
  return (
    <div className="screen-frame features" data-testid="features">
      <div className="head-row">
        <button type="button" className="toolbar-circle" aria-label="Back" onClick={() => void getNav().back()}>
          <ChevronLeft aria-hidden />
        </button>
      </div>
      <h1 tabIndex={-1} className="screen-title">
        What&rsquo;s inside
      </h1>
      <p className="screen-lede">An unofficial browser for e621. This is what it does.</p>
      {GROUPS.map(([label, rows]) => (
        <section key={label} aria-labelledby={`features-${label}`}>
          <h2 id={`features-${label}`} className="list-label">
            <span>{label}</span>
          </h2>
          <ul className="list-group">
            {rows.map(({ icon: Icon, title, line, go, testId }) => {
              const inner = (
                <>
                  <span className="row-well" aria-hidden>
                    <Icon />
                  </span>
                  <span className="row-text">
                    <b>{title}</b>
                    <small>{line}</small>
                  </span>
                </>
              );
              return (
                <li key={title} className={go ? undefined : "list-row"} data-testid={go ? undefined : testId}>
                  {go ? (
                    <button type="button" className="list-row" onClick={() => void open(go).catch(() => {})} data-testid={testId}>
                      {inner}
                      <ChevronRight aria-hidden className="row-chev" />
                    </button>
                  ) : (
                    inner
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
