"use client";

/**
 * The sidebar on a computer (DESIGN.md "On a computer", proposed): the tab bar stood on its side.
 * A floating panel with the app mark, the four tabs on the tab bar's sliding capsule, Following's
 * count, Search with the "/" key, and the account at the bottom. 232 wide with names from 1100 px,
 * 68 and icons only from 900. Its own chunk: a phone never loads it.
 *
 * The goo pools in its foot (owner-picked, "Pool"), over the account row, which shows through in Goo
 * Ink; none with icons only. A heart's drop falls off the bottom of the window and the pool rises
 * (`Pool`).
 *
 * The secret tab (owner-picked, "Scroll"): the four tabs ride a rail clipped to their own height. A
 * wheel turn down over them, or focus past Settings, slides it up one row and "Goo" comes in under
 * Settings; it throws ten drops into the pool. Not with icons only. Not designed yet, so not here:
 * the wipe's control on a computer.
 */
import { CircleUser, Droplets, Flame, Rss, Search, Settings, Sparkle, Users, type LucideIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Avatar, { AppMark } from "@/components/Avatar";
import { Pool } from "@/components/Pool";
import { Wordmark } from "@/components/Wordmark";
import type { Tab } from "@/nav/routes";
import { livePool } from "@/shell/gooLive";
import { getFollows } from "@/state/follows";
import { newOnFollowing } from "@/state/following";
import { getGoo } from "@/state/goo";
import { getIbFlags } from "@/state/ibFlags";
import { useSiteChoice, useSourcesMode } from "@/state/site";
import { ibShown } from "@/state/sources";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";

const TABS: { tab: Tab; label: string; Icon: LucideIcon }[] = [
  { tab: "following", label: "Following", Icon: Rss },
  { tab: "for-you", label: "For You", Icon: Sparkle },
  { tab: "artists", label: "Artists", Icon: Users },
  { tab: "settings", label: "Settings", Icon: Settings },
];

/** The site switch (S5): the sidebar's answer to the tab bar's right end. Its own chunk, shared with the tab bar's. */
const SiteSwitch = lazy(() => import("./SiteSwitch"));
/** Popular is the second tab on stInkBunny */
const POPULAR = { tab: "for-you" as Tab, label: "Popular", Icon: Flame };

const NARROW = "(max-width: 1099px)";
function useNarrow(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(NARROW);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia(NARROW).matches,
    () => false,
  );
}

const plain = (e: React.MouseEvent) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0);
/** What Enter belongs to when it has focus: a control, not the feed (a focused title, tabindex -1, is not one). */
const ENTER_OWNERS =
  "button,a,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=menuitemradio],[role=option],[role=switch],[role=checkbox],[role=radio],[role=combobox],[tabindex]:not([tabindex='-1'])";
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
const name = (n: string) => n.replaceAll("_", " ");
const hrefOf = (t: Tab) => (t === "settings" ? "/settings" : `/${t}`);

export interface SidebarProps {
  current: Tab;
  onTab: (t: Tab) => void;
  onSearch: () => void;
  hidden: boolean;
}

export default function Sidebar({ current, onTab, onSearch, hidden }: SidebarProps) {
  const narrow = useNarrow();
  const fresh = useStore(newOnFollowing, (n) => n);
  // a link's borrowed sign-in isn't this browser's account
  const user = useStore(getSession().store, (s) => (s.link ? null : (s.user?.name ?? null)));
  // Following's count is of one site's feed: Inkbunny's is named for the Inkbunny account (UX §7)
  const ibUser = useStore(getIbFlags().store, (f) => f.user);
  // with Inkbunny on, the footer names which account it means (owner, 2026-11-30)
  const ibOn = useStore(getIbFlags().store, (f) => f.on);
  const follows = useStore(getFollows().store, (f) => (f.status === "ready" ? f.followed.size : null));
  const followsUser = useStore(getFollows().store, (f) => f.user);
  const sw = ibShown(useSourcesMode());
  const tabs = useSiteChoice() === "ib" ? TABS.map((t) => (t.tab === "for-you" ? POPULAR : t)) : TABS;
  const idx = Math.max(0, tabs.findIndex((t) => t.tab === current));
  // the rail scrolled one row past Settings, showing the secret "Goo" row
  const [open, setOpen] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);
  const secret = !narrow;
  useEffect(() => {
    const el = tabsRef.current;
    if (!el || !secret) return;
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      setOpen(e.deltaY > 0);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [secret]);
  // the account's follow count (one read of e621's list, shared with Artists and Settings)
  useEffect(() => {
    if (user && followsUser) void getFollows().ensure();
  }, [user, followsUser]);

  // "/" opens Search from anywhere but a field (DESIGN.md: the key well on the Search field); J K, L,
  // Enter and G are a feed's (src/shell/feedKeys.ts, loaded on the first one).
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const feed = /^([jklg]|enter)$/.test(k);
      if ((k !== "/" && !feed) || e.repeat || e.isComposing || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      // a feed's keys are bare letters (Shift-J is not J)
      if (feed && e.shiftKey) return;
      // Enter on a control (a button, a link, a tab, a switch…) is that control's
      if (k === "enter" && (e.target as Element).closest?.(ENTER_OWNERS)) return;
      // (an open dialog or panel keeps its keys; closed ones stay in the DOM, inert or hidden)
      const open = [...document.querySelectorAll<HTMLElement>(feed ? "[role=dialog]" : "[role=dialog][aria-modal=true]")].some(
        (d) => !d.closest("[inert],[aria-hidden=true],[hidden]") && d.getClientRects().length > 0,
      );
      if (open) return;
      if (feed) return void import("./feedKeys").then((m) => m.feedKey(k));
      e.preventDefault();
      onSearch();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hidden, onSearch]);

  const tip = (label: string) => (narrow ? label : undefined);
  // (signed out, Following has no count of its own; the store may still hold the last account's)
  const who = user ? name(user) : ibOn ? "e621: Not signed in" : "Not signed in";
  const line = user ? (follows !== null ? `${follows.toLocaleString("en-US")} follow${follows === 1 ? "" : "s"}` : "Signed in") : "Sign in";
  const badge = (fresh.site === "ib" ? ibUser : user) && fresh.user === (fresh.site === "ib" ? ibUser : user) && fresh.count > 0 && current !== "following" ? (fresh.count > 99 ? "99+" : `${fresh.count}${fresh.more ? "+" : ""}`) : null;

  return (
    <nav className="side" aria-label="Tabs" data-hidden={hidden || undefined} inert={hidden} data-testid="sidebar">
      {!narrow && (
        <Pool
          kind="side"
          className="side-pool"
          ink={
            <span className="side-account side-pool-ink">
              <i className="side-avatar pool-ring" />
              <span className="side-who">
                <b data-wrap={!user && ibOn ? "" : undefined}>{who}</b>
                <small>{line}</small>
              </span>
            </span>
          }
        />
      )}
      <div className="side-brand">
        <AppMark className="side-mark" />
        <Wordmark className="side-name" />
      </div>
      {sw && (
        <Suspense fallback={null}>
          <SiteSwitch variant="side" />
        </Suspense>
      )}
      <div
        ref={tabsRef}
        className="side-tabs"
        data-secret={secret || undefined}
        data-open={(secret && open) || undefined}
        // reaching "Goo" with the keyboard brings it in; Following, back out
        onFocus={(e) => {
          const t = e.target as HTMLElement;
          if (t.dataset.secret !== undefined) setOpen(true);
          else if (t.dataset.testid === "tab-following") setOpen(false);
        }}
      >
        <div className="side-rail">
          <span className="side-ind" aria-hidden style={{ transform: `translateY(${idx * 48}px)` }} />
          {tabs.map(({ tab, label, Icon }) => (
            <a
              key={tab}
              href={hrefOf(tab)}
              className="side-tab"
              aria-current={tab === current ? "page" : undefined}
              aria-label={tab === "following" && badge ? `${label}, ${badge} new` : undefined}
              title={tip(label)}
              data-testid={`tab-${tab}`}
              onClick={(e) => {
                if (!plain(e)) return;
                e.preventDefault();
                onTab(tab);
              }}
            >
              <Icon aria-hidden className="side-icon" />
              <span className="side-label">{label}</span>
              {tab === "following" && badge && (
                <span className="side-badge" aria-hidden data-testid="side-badge">
                  {badge}
                </span>
              )}
            </a>
          ))}
          {secret && (
            <button
              type="button"
              className="side-tab side-secret"
              aria-label="Goo: ten more favorites of goo in the sidebar"
              data-secret=""
              data-testid="tab-goo"
              onClick={(e) => {
                const pool = livePool();
                if (pool) pool.spurt(e.currentTarget.querySelector("svg"));
                else getGoo().add(10);
              }}
            >
              <Droplets aria-hidden className="side-icon" />
              <span className="side-label">Goo</span>
            </button>
          )}
        </div>
      </div>
      <a
        href="/search"
        className="side-search"
        title={tip("Search")}
        aria-keyshortcuts="/"
        onClick={(e) => {
          if (!plain(e)) return;
          e.preventDefault();
          onSearch();
        }}
        data-testid="side-search"
      >
        <Search aria-hidden className="side-search-icon" />
        <span className="side-label">Search</span>
        <kbd className="side-key" aria-hidden>
          /
        </kbd>
      </a>
      <a
        href={hrefOf("settings")}
        className="side-account"
        title={tip(user ? who : "Sign in")}
        onClick={(e) => {
          if (!plain(e)) return;
          e.preventDefault();
          onTab("settings");
        }}
        data-testid="side-account"
      >
        {user ? <Avatar seed={user} className="side-avatar" /> : <CircleUser aria-hidden className="side-avatar side-nobody" />}
        <span className="side-who">
          <b data-wrap={!user && ibOn ? "" : undefined}>{who}</b>
          <small>{line}</small>
        </span>
      </a>
    </nav>
  );
}
