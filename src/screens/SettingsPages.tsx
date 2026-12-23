"use client";

/**
 * Settings' sub-pages (UX.md "Settings", DESIGN.md "Settings" and "Settings: Account, Content, For
 * You, App"): each a pushed screen with Back, the large title, then groups. Their own chunk.
 */
import { PredKept, PredNote, PredSwitch } from "./PredMode";
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, Download, ExternalLink, Heart, Keyboard, KeyRound, Link2, Minus, Plus, RefreshCw, Send, Share, SlidersHorizontal, SquarePlus, Smartphone } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ibCore } from "@/shell/lazy";
import { toast } from "@/shell/toast";
import Avatar from "@/components/Avatar";
import { SiteMark } from "@/components/SiteMark";
import { Menu, MenuRow } from "@/components/Menu";
import { StateBlock } from "@/components/State";
import { Seg, Stepper, SwitchRow } from "@/components/v6";
import TagInput from "@/components/TagInput";
import { StyleRow } from "@/player/styles";
import { DEFAULT_BLACKLIST, mergeBlacklists } from "@/lib/query/blacklist";
import { DEFAULT_PLAYBACK, type PlaybackSettings } from "@/lib/settings";
import type { SettingsSection } from "@/nav/routes";
import { getNav } from "@/nav/history";
import { useScreen } from "@/shell/context";
import { SECTION_LABEL } from "@/shell/screens";
import { TitleRow } from "@/shell/TitleRow";
import { Dropdown } from "@/shell/Dropdown";
import { underRow } from "@/shell/rowMenu";
import { Sheet } from "@/shell/Sheet";
import { getArtists } from "@/state/artists";
import { getFollows } from "@/state/follows";
import { bothFavLine, ibFavCount } from "@/state/favTotals";
import { getIbFlags } from "@/state/ibFlags";
import { getPrefs } from "@/state/prefs";
import { getSession } from "@/state/session";
import { promptInstall, pwa, reloadToUpdate, type InstallWay } from "@/shell/pwa";
import { devTap } from "@/state/dev";
import { shallow, useStore } from "@/state/store";
import { copyText, openArtist, openIbSignIn, openSignIn } from "./actions";
import { GooRow } from "./GooRow";
import { Sources } from "./Sources";
import { IB_WORKER } from "@/lib/ib/worker";

export { FeaturesScreen } from "./Features";

const SOURCE = "https://github.com/FoxHyena/e621_slideshow";
/** Who made it (owner, 2026-11-27): the owner's Telegram, for bug reports and feature requests. */
const MADE_BY = "https://t.me/hyenafox";
const label = (n: string) => n.replaceAll("_", " ");

export function SettingsPage({ section }: { section: SettingsSection }) {
  return (
    <div className="screen-frame settings-page" data-testid={`settings-page-${section}`}>
      <div className="screen-toolbar">
        <button type="button" className="toolbar-circle" aria-label="Back" onClick={() => void getNav().back()}>
          <ChevronLeft aria-hidden />
        </button>
      </div>
      <h1 tabIndex={-1} className="screen-title">
        {SECTION_LABEL[section]}
      </h1>
      {section === "account" ? <Account /> : section === "content" ? <Content /> : section === "sources" ? <Sources /> : section === "slideshow" ? <Slideshow /> : section === "for-you" ? <ForYouPage /> : <AppPage />}
    </div>
  );
}

const ONE_PAGE: SettingsSection[] = ["account", "content", ...(IB_WORKER !== null ? (["sources"] as const) : []), "slideshow", "for-you", "app"];

/** Settings on a computer (DESIGN.md "On a computer", proposed): every sub-page's groups on one page. */
export function SettingsAll() {
  return (
    <div className="screen-frame settings-page settings-all" data-testid="settings-all">
      <TitleRow title="Settings" />
      {ONE_PAGE.map((s) => (
        <section key={s} className="settings-section" aria-labelledby={`settings-h-${s}`} data-testid={`settings-page-${s}`}>
          <h2 id={`settings-h-${s}`} className="settings-section-title">
            {SECTION_LABEL[s]}
          </h2>
          {s === "account" ? <Account /> : s === "content" ? <Content /> : s === "sources" ? <Sources /> : s === "slideshow" ? <Slideshow /> : s === "for-you" ? <ForYouPage /> : <AppPage />}
        </section>
      ))}
      {/* the last group, under App, with no heading (owner: "Approve"); a plain row: the sidebar's pool is the jar */}
      <section className="settings-section" aria-label="Goo">
        <GooRow jar={false} />
      </section>
    </div>
  );
}

/** A note under a group: Muted footnote, lined up with the rows' text. */
const Note = ({ children, warn, testId }: { children: ReactNode; warn?: boolean; testId?: string }) => (
  <p className="group-note" data-warn={warn || undefined} data-testid={testId}>
    {warn && <AlertTriangle aria-hidden />}
    <span>{children}</span>
  </p>
);

// ---- Account ------------------------------------------------------------------

function Account() {
  const s = useStore(getSession().store, (x) => ({ user: x.user, creds: x.creds, remember: x.remember, link: x.link, shareSignIn: x.shareSignIn, ready: x.ready }), shallow);
  const ib = useStore(getIbFlags().store, (f) => f);
  const ibFavs = useStore(ibFavCount, (c) => (c.user !== null && c.user === ib.user ? c.n : null));
  const follows = useStore(getFollows().store, (f) => (f.status === "ready" ? f.followed.size : null));
  const followsUser = useStore(getFollows().store, (f) => f.user);
  const { sheet } = useScreen();
  useEffect(() => {
    void getFollows().ensure();
  }, [followsUser]);
  // known once your favorites have been read (Artists › Suggested, the first run); not read for this
  const favCount = useStore(getArtists().store, (a) => (a.user === s.user?.name ? a.favorites : 0));
  // e621's parts wait for its key to be read; Inkbunny's row does not
  const e6In = s.ready && !!s.user && !!s.creds;
  // Inkbunny has a row while it is on, or while a sign-in is still held (so it can be signed out); off and signed out: none
  const ibRow = IB_WORKER !== null && (ib.on || ib.user !== null);
  const ibIn = ibRow && ib.user !== null;
  // a sign-out sheet open when its sign-in goes away (another tab, a dead session) would be a history entry with nothing in it
  const goneSheet = (sheet === "sign-out-e6" && !e6In) || (sheet === "sign-out-ib" && !ibIn);
  useEffect(() => {
    if (goneSheet && s.ready) void getNav().back();
  }, [goneSheet, s.ready]);
  if (!s.ready && !ibRow) return null;
  if (s.ready && !e6In && !ibRow)
    return (
      <StateBlock
        mood="wave"
        size={96}
        head="Not signed in"
        text="Sign in to follow artists, favorite posts and use your blacklist."
        actions={
          <button type="button" className="btn-gold" onClick={openSignIn} data-testid="account-sign-in">
            Sign in with e621
          </button>
        }
        testId="account-signed-out"
      />
    );
  const session = getSession();
  const e6Line = s.link ? "On a shared link, for this tab" : `e621${follows !== null ? ` · ${follows.toLocaleString("en-US")} follow${follows === 1 ? "" : "s"}` : ""}`;
  const ibLine = !ib.on ? "Inkbunny is off · still signed in" : ib.hearts === "open" ? "Inkbunny · Reading only" : "Inkbunny";
  // the favorites line: both counts, or that site's (Inkbunny's when it cannot be had: just the names)
  const favLine =
    e6In && ibIn
      ? ibFavs !== null
        ? bothFavLine(favCount, ibFavs)
        : "On e621 and Inkbunny"
      : e6In
        ? favCount
          ? `${favCount.toLocaleString("en-US")} post${favCount === 1 ? "" : "s"}`
          : "On e621"
        : ibFavs !== null
          ? `${ibFavs.toLocaleString("en-US")} on Inkbunny`
          : "On Inkbunny";
  const askOut = (site: "e6" | "ib") => getNav().openSheet(`sign-out-${site}`);
  return (
    <>
      <div className="list-group" data-flat role="group" aria-label="Signed in">
        {!s.ready ? null : e6In ? (
          <div className="list-row" data-site-row="" data-testid="account-e6">
            <span className="row-well" aria-hidden>
              <SiteMark site="e6" />
            </span>
            <span className="row-text">
              <b data-testid="account-name">{label(s.user!.name)}</b>
              <small>{e6Line}</small>
            </span>
            <button type="button" className="btn-tonal" data-size="compact" aria-label="Sign out of e621" onClick={() => askOut("e6")} data-testid="sign-out">
              Sign out
            </button>
          </div>
        ) : (
          <div className="list-row" data-site-row="" data-testid="account-e6-out">
            <span className="row-well" aria-hidden>
              <SiteMark site="e6" />
            </span>
            <span className="row-text">
              <b>Sign in to e621</b>
              <small>Favorites, Following and For You</small>
            </span>
            <button type="button" className="btn-tonal" data-size="compact" aria-label="Sign in to e621" onClick={openSignIn} data-testid="account-sign-in">
              Sign in
            </button>
          </div>
        )}
        {ibRow &&
          (ib.user !== null ? (
            <div className="list-row" data-site-row="" data-testid="account-ib">
              <span className="row-well" aria-hidden>
                <SiteMark site="ib" />
              </span>
              <span className="row-text">
                <b data-testid="account-ib-name">{ib.user}</b>
                <small data-testid="account-ib-line">{ibLine}</small>
              </span>
              <button type="button" className="btn-tonal" data-size="compact" aria-label="Sign out of Inkbunny" onClick={() => askOut("ib")} data-testid="account-ib-signout">
                Sign out
              </button>
            </div>
          ) : (
            <div className="list-row" data-site-row="" data-testid="account-ib-out">
              <span className="row-well" aria-hidden>
                <SiteMark site="ib" />
              </span>
              <span className="row-text">
                <b>Sign in to Inkbunny</b>
                <small>Inbox, favorites and hearts</small>
              </span>
              <button type="button" className="btn-tonal" data-size="compact" aria-label="Sign in to Inkbunny" onClick={openIbSignIn} data-testid="account-ib-signin">
                Sign in
              </button>
            </div>
          ))}
      </div>
      {ibIn && ib.hearts === "open" && (
        <ul className="list-group" data-flat>
          <li>
            <button type="button" className="list-row" onClick={openIbSignIn} data-testid="account-ib-reading">
              <span className="row-well" aria-hidden>
                <KeyRound />
              </span>
              <span className="row-text">
                <b>Sign in to Inkbunny again</b>
                <small>Until then, hearts open Inkbunny</small>
              </span>
              <ChevronRight aria-hidden className="row-chev" />
            </button>
          </li>
        </ul>
      )}
      {(e6In || (ibIn && ib.on)) && (
        <ul className="list-group">
          <li>
            <button type="button" className="list-row" onClick={() => getNav().push({ screen: { kind: "favorites", params: "" }, play: null })} data-testid="account-favorites">
              <span className="row-well" data-tone="pink" aria-hidden>
                <Heart />
              </span>
              <span className="row-text">
                <b>Your favorites</b>
                <small data-testid="account-favorites-line">{favLine}</small>
              </span>
              <ChevronRight aria-hidden className="row-chev" />
            </button>
          </li>
        </ul>
      )}
      {e6In && !s.link && (
        <>
          <div className="list-group">
            <SwitchRow
              icon={
                <span className="row-well" aria-hidden>
                  <Link2 />
                </span>
              }
              title="Sign-in links"
              line="Links can sign in to e621 as you"
              on={s.shareSignIn}
              set={(on) => session.setShareSignIn(on)}
              testId="share-sign-in"
            />
          </div>
          <Note warn testId="share-sign-in-warning">
            Anyone with such a link can use your e621 account until you make a new API key. Leave this off unless the link is for you.
          </Note>
          <ul className="list-group">
            <li>
              <button type="button" className="list-row" onClick={openSignIn} data-testid="account-key">
                <span className="row-well" aria-hidden>
                  <KeyRound />
                </span>
                <span className="row-text">
                  <b>e621 API key</b>
                  <small>{s.remember ? "Saved on this device" : "Kept for this tab only"}</small>
                </span>
                <span className="row-value">Change</span>
                <ChevronRight aria-hidden className="row-chev" />
              </button>
            </li>
          </ul>
        </>
      )}
      {sheet === "sign-out-e6" && e6In && <SignOutSheet site="e6" other={ibIn} />}
      {sheet === "sign-out-ib" && ibIn && <SignOutSheet site="ib" other={e6In} />}
    </>
  );
}

/** "Sign out of Inkbunny?" in the app's titled sheet, for either site: the other's sign-in stays, and Close keeps this one. */
function SignOutSheet({ site, other }: { site: "e6" | "ib"; other: boolean }) {
  const name = site === "e6" ? "e621" : "Inkbunny";
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      if (site === "e6") getSession().signOut();
      else await (await ibCore()).getIbSession().signOut();
    } catch {
      toast("Couldn't sign out of Inkbunny. Check your connection and try again.", { id: "ib-sign-out" });
    } finally {
      setBusy(false);
      if (getNav().current().sheet === `sign-out-${site}`) await getNav().back();
    }
  };
  return (
    <Sheet
      title={`Sign out of ${name}?`}
      testId={`sheet-sign-out-${site}`}
      footer={
        <button type="button" className="btn-tonal sheet-wide" disabled={busy} aria-busy={busy || undefined} onClick={() => void go()} data-testid={`sign-out-confirm-${site}`}>
          Sign out
        </button>
      }
    >
      <p className="sheet-note">{other ? `Your ${site === "e6" ? "Inkbunny" : "e621"} sign-in stays.` : "You can sign in again at any time."}</p>
    </Sheet>
  );
}

// ---- Content ------------------------------------------------------------------

const RATINGS = [
  { key: "s", title: "Safe" },
  { key: "q", title: "Questionable" },
  { key: "e", title: "Explicit" },
] as const;

/** One blacklist line: its tags, a minus tag Muted ("but not with"). */
function LineText({ line }: { line: string }) {
  const parts = line.split(/\s+/).filter(Boolean);
  return (
    <span className="bl-line">
      {parts.map((t, i) => (
        <span key={i}>
          {i > 0 && <span className="bl-sep"> · </span>}
          <span className={t.startsWith("-") ? "bl-neg" : undefined}>{label(t)}</span>
        </span>
      ))}
    </span>
  );
}

function Content() {
  const prefs = getPrefs();
  const search = useStore(prefs.store, (p) => p.search);
  const signedIn = useStore(getSession().store, (x) => !!x.user && !x.link);
  const creds = useStore(getSession().store, (x) => x.creds);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  // (a line twice, from e621 or by hand, shows once; Remove takes every copy)
  const lines = [
    ...new Set(
      search.blacklist
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
    ),
  ];

  const setRating = (k: "s" | "q" | "e", v: boolean) => {
    const now = prefs.store.get().search; // (two quick taps: the second builds on the first)
    if (!v && RATINGS.filter((r) => now.ratings[r.key]).length <= 1) {
      toast("Keep at least one rating on", { id: "ratings" });
      return;
    }
    prefs.setSearch({ ...now, ratings: { ...now.ratings, [k]: v } });
  };
  const add = () => {
    const line = draft.trim().toLowerCase().replace(/\s+/g, " ");
    if (!line) return;
    prefs.editBlacklist((all) => (all.split("\n").some((l) => l.trim() === line) ? all : `${all.trim() ? `${all.trimEnd()}\n` : ""}${line}`));
    setDraft("");
  };
  const remove = (line: string) =>
    prefs.editBlacklist((all) =>
      all
        .split("\n")
        .filter((l) => l.trim() !== line)
        .join("\n"),
    );
  const count = (t: string) => t.split("\n").filter((l) => l.trim()).length;
  const importDefaults = () => {
    const added = count(mergeBlacklists(search.blacklist, DEFAULT_BLACKLIST)) - count(search.blacklist);
    prefs.editBlacklist((b) => mergeBlacklists(b, DEFAULT_BLACKLIST));
    toast(added > 0 ? `Added ${added} line${added === 1 ? "" : "s"} from e621's default list` : "You already have e621's default list", { id: "bl-import" });
  };
  const sync = async () => {
    setBusy(true);
    try {
      const n = await getSession().importBlacklist();
      if (n === null) return; // signed out or switched meanwhile: nothing was synced
      toast(`Synced ${n} line${n === 1 ? "" : "s"} from your account`, { id: "bl-sync" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "e621 didn't answer", { id: "bl-sync" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="list-label">
        <span>Ratings</span>
      </div>
      <div className="list-group">
        {RATINGS.map((r) => (
          <SwitchRow
            key={r.key}
            icon={
              <span className="row-well rating-letter" data-rating={r.key} aria-hidden>
                {r.key.toUpperCase()}
              </span>
            }
            title={r.title}
            on={search.ratings[r.key]}
            set={(v) => setRating(r.key, v)}
            testId={`rating-${r.key}`}
          />
        ))}
      </div>
      <div className="list-label">
        <span>Blacklist</span>
        <span data-testid="blacklist-count">
          {lines.length} line{lines.length === 1 ? "" : "s"}
        </span>
      </div>
      <form
        className="bl-add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        {/* e621's tags suggested as you type, as in Search (owner, 2026-11-27); Enter with none open adds the line */}
        <TagInput
              kind="text"
          icon={null}
          value={draft}
          onChange={setDraft}
          creds={creds}
          placeholder="Tags to hide"
          label="Tags to hide"
          clearLabel="Clear Tags to hide"
          enterKeyHint="done"
          testId="blacklist-field"
        />
        <button type="submit" className="btn-tonal" disabled={!draft.trim()} data-testid="blacklist-add">
          <Plus aria-hidden className="state-icon" />
          Add
        </button>
      </form>
      {lines.length > 0 && (
        <ul className="list-group" data-flat data-testid="blacklist-lines">
          {lines.map((l) => (
            <li key={l} className="list-row bl-row" data-testid="blacklist-line">
              <span className="row-text">
                <LineText line={l} />
              </span>
              <button type="button" className="bl-remove" aria-label={`Remove ${l}`} onClick={() => remove(l)} data-testid="blacklist-remove">
                <Minus aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Note>A post is hidden when it has every tag on a line. A minus means &ldquo;but not with&rdquo;.</Note>
      <ul className="list-group">
        {signedIn && (
          <li className="list-row">
            <span className="row-text">
              <b>Your e621 blacklist</b>
              <small>Synced when you sign in</small>
            </span>
            <button type="button" className="btn-tonal" data-size="compact" disabled={busy} onClick={() => void sync()} data-testid="blacklist-sync">
              Sync
            </button>
          </li>
        )}
        <li className="list-row">
          <span className="row-text">
            <b>e621&rsquo;s default list</b>
            <small>For new e621 accounts</small>
          </span>
          <button type="button" className="btn-tonal" data-size="compact" onClick={importDefaults} data-testid="blacklist-import">
            <Download aria-hidden className="state-icon" />
            Import
          </button>
        </li>
      </ul>
    </>
  );
}

// ---- Slideshow ----------------------------------------------------------------

const FITS = [
  { value: "contain", label: "Fit" },
  { value: "cover", label: "Fill" },
  { value: "original", label: "1:1" },
] as const;
type Choice<K extends keyof PlaybackSettings> = { value: PlaybackSettings[K]; label: string };
const CHOICES = {
  transition: [
    { value: "fade", label: "Fade" },
    { value: "none", label: "None" },
  ] as Choice<"transition">[],
  quality: [
    { value: "sample", label: "Sample" },
    { value: "original", label: "Original" },
  ] as Choice<"quality">[],
  videoMaxSec: [
    { value: 15, label: "15 s" },
    { value: 30, label: "30 s" },
    { value: 60, label: "60 s" },
    { value: 120, label: "2 min" },
    { value: 0, label: "Whole video" },
  ] as Choice<"videoMaxSec">[],
  preloadCount: [1, 2, 3, 4, 6, 8].map((n) => ({ value: n, label: `${n} post${n === 1 ? "" : "s"}` })) as Choice<"preloadCount">[],
  // DESIGN.md "Comics, part two", Its time (the reader's, not the slideshow's)
  comicPageSec: [10, 20, 30, 45].map((n) => ({ value: n, label: `${n} s` })) as Choice<"comicPageSec">[],
};
type ChoiceKey = keyof typeof CHOICES;
const TITLES: Record<ChoiceKey, string> = { transition: "Transition", quality: "Quality", videoMaxSec: "Longest video", preloadCount: "Load ahead", comicPageSec: "Comic page time" };
const SHEET = "choose:";

function Slideshow() {
  const prefs = getPrefs();
  const p = useStore(prefs.store, (x) => x.playback);
  const ibOn = useStore(getIbFlags().store, (f) => f.on);
  const { sheet } = useScreen();
  const set = (patch: Partial<PlaybackSettings>) => prefs.setPlayback({ ...prefs.store.get().playback, ...patch });
  const open = (k: ChoiceKey) => getNav().openSheet(`${SHEET}${k}`);
  const valueOf = (k: ChoiceKey) => (CHOICES[k] as { value: unknown; label: string }[]).find((c) => c.value === p[k])?.label ?? String(p[k]);
  const name = sheet?.startsWith(SHEET) ? sheet.slice(SHEET.length) : null;
  const picking = name && Object.hasOwn(CHOICES, name) ? (name as ChoiceKey) : null;
  // a row's value drops the chip's menu at the row's right end (designer, 2026-11-27)
  const choiceRow = (k: ChoiceKey) => (
    <button
      type="button"
      className="list-row"
      onClick={() => open(k)}
      aria-haspopup="dialog"
      aria-expanded={picking === k}
      data-menu={`${SHEET}${k}`}
      data-testid={`slideshow-${k}`}
    >
      <span className="row-text">
        <b>{TITLES[k]}</b>
      </span>
      <span className="row-value">{valueOf(k)}</span>
      <ChevronDown aria-hidden className="row-chev row-drop" />
    </button>
  );

  return (
    <>
      <div className="list-label">
        <span>Style</span>
      </div>
      <StyleRow value={p.style} onChange={(style) => set({ style })} testId="slideshow-style" />
      <div className="list-group" data-flat>
        <div className="list-row">
          <span className="row-text">
            <b>Seconds per slide</b>
          </span>
          <Stepper label="seconds per slide" value={p.intervalSec} min={1} max={60} format={(v) => `${v} s`} onChange={(intervalSec) => set({ intervalSec })} testId="slideshow-seconds" />
        </div>
        {choiceRow("comicPageSec")}
        {p.style === "classic" && (
          <div className="list-row">
            <span className="row-text">
              <b>Fit</b>
            </span>
            <Seg label="Fit" className="quick-fit" options={FITS} value={p.fit} onChange={(fit) => set({ fit })} testId="slideshow-fit" />
          </div>
        )}
        {p.style === "classic" && choiceRow("transition")}
        {choiceRow("quality")}
      </div>
      <div className="list-label">
        <span>Videos</span>
      </div>
      <div className="list-group" data-flat>
        <SwitchRow title="Mute videos" on={p.videoMuted} set={(videoMuted) => set({ videoMuted })} testId="slideshow-mute" />
        {choiceRow("videoMaxSec")}
      </div>
      <div className="list-label">
        <span>Playback</span>
      </div>
      <div className="list-group" data-flat>
        <SwitchRow title="Loop at the end" line="Off stops on the last post" on={p.loop} set={(loop) => set({ loop })} testId="slideshow-loop" />
        {ibOn && <SwitchRow title="Every page in favorites" line="Inkbunny posts. Off plays the first page" on={p.everyPage} set={(everyPage) => set({ everyPage })} testId="slideshow-every-page" />}
        {choiceRow("preloadCount")}
      </div>
      <button type="button" className="text-btn settings-reset" onClick={() => set({ ...DEFAULT_PLAYBACK })} data-testid="slideshow-reset">
        Reset to defaults
      </button>
      {picking && (
        <Dropdown anchor={`${SHEET}${picking}`} label={TITLES[picking]} width={220} menu at={underRow} testId={`sheet-${picking}`}>
          <Menu label={TITLES[picking]}>
            {(CHOICES[picking] as { value: PlaybackSettings[ChoiceKey]; label: string }[]).map((c) => (
              <MenuRow
                key={String(c.value)}
                on={p[picking] === c.value}
                onPick={() => {
                  set({ [picking]: c.value } as Partial<PlaybackSettings>);
                  void getNav().back();
                }}
                testId={`choose-${String(c.value)}`}
              >
                {c.label}
              </MenuRow>
            ))}
          </Menu>
        </Dropdown>
      )}
    </>
  );
}

// ---- For You ------------------------------------------------------------------

/** "today", "yesterday", "2 days ago", "3 weeks ago", "5 months ago", "over a year ago". */
function when(at: number, now: number): string {
  const days = Math.floor((now - at) / 86_400_000);
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  return "over a year ago";
}

function ForYouPage() {
  const artists = getArtists();
  const hidden = useStore(artists.store, (s) => s.hidden);
  const hiddenAt = useStore(artists.store, (s) => s.hiddenAt);
  const [now] = useState(() => Date.now());
  const signedIn = useStore(getSession().store, (x) => !!x.user && !x.link);
  return (
    <>
      <ul className="list-group">
        <li>
          <button type="button" className="list-row" onClick={() => getNav().push({ screen: { kind: "tune" }, play: null }, { from: "for-you" })} data-testid="for-you-tune">
            <span className="row-well" aria-hidden>
              <SlidersHorizontal />
            </span>
            <span className="row-text">
              <b>Tune</b>
              <small>Breadth, pinned and muted tags</small>
            </span>
            <ChevronRight aria-hidden className="row-chev" />
          </button>
        </li>
        {signedIn && (
          <li>
            <PredSwitch />
          </li>
        )}
      </ul>
      {signedIn && <PredNote />}
      <PredKept />
      {signedIn && (
        <>
          <div className="list-label">
            <span>Hidden artists</span>
            <span data-testid="hidden-count">{hidden.length}</span>
          </div>
          {hidden.length === 0 ? (
            <Note testId="hidden-none">None</Note>
          ) : (
            <>
              <ul className="list-group" data-testid="hidden-artists">
                {hidden.map((name) => (
                  <li key={name} className="list-row hidden-row" data-testid="hidden-artist" data-artist={name}>
                    <button type="button" className="hidden-who" onClick={() => openArtist(name)}>
                      <Avatar seed={name} className="row-mark" />
                      <span className="row-text">
                        <b>{label(name)}</b>
                        <small>{hiddenAt[name] ? `Hidden ${when(hiddenAt[name], now)}` : "Hidden from suggestions"}</small>
                      </span>
                    </button>
                    <button type="button" className="btn-tonal" data-size="compact" onClick={() => artists.unhide(name)} data-testid="hidden-show">
                      Show
                    </button>
                  </li>
                ))}
              </ul>
              <Note>They don&rsquo;t show in suggestions. Their posts still show if you follow them or search.</Note>
            </>
          )}
        </>
      )}
    </>
  );
}

// ---- App ----------------------------------------------------------------------

/** The app's keys (DESIGN.md "Keyboard shortcuts"; drift audit A14: this listed the player's). */
const KEYS: [string[], string][] = [
  [["J", "K"], "Next post, previous post"],
  [["L"], "Favorite"],
  [["Enter"], "Play from this post"],
  [["G"], "Grid or feed"],
  [["/"], "Search"],
  [["Esc"], "Back"],
];

/** The site switch's, while Inkbunny is on (a computer's sidebar; DESIGN.md "One switch for both sites"). */
const SWITCH_KEYS: [string[], string] = [["S", "Shift S"], "Next side, the side before"];

/** Install the app (DESIGN.md "Install, update and the app icon"): what this browser can do, or nothing. */
function InstallRow({ way }: { way: InstallWay }) {
  if (!way) return null;
  const well = (
    <span className="row-well" data-tone={way === "installed" ? "green" : undefined} aria-hidden>
      {way === "installed" ? <Check /> : <Smartphone />}
    </span>
  );
  if (way === "installed")
    return (
      <li className="list-row" data-testid="install-row" data-way={way}>
        {well}
        <span className="row-text">
          <b>Installed</b>
          <small>You&rsquo;re in the app</small>
        </span>
      </li>
    );
  if (way === "prompt")
    return (
      <li className="list-row" data-testid="install-row" data-way={way}>
        {well}
        <span className="row-text">
          <b>Install the app</b>
          <small>Add it to your home screen</small>
        </span>
        <button type="button" className="btn-tonal" data-size="compact" onClick={() => void promptInstall()} data-testid="install-prompt">
          Install
        </button>
      </li>
    );
  return (
    <li>
      <button type="button" className="list-row" onClick={() => getNav().openSheet("install")} aria-haspopup="dialog" data-testid="install-row" data-way={way}>
        {well}
        <span className="row-text">
          <b>Install the app</b>
          <small>Full screen, on your home screen</small>
        </span>
        <ChevronRight aria-hidden className="row-chev" />
      </button>
    </li>
  );
}

const STEPS: Record<"ios" | "mac", { text: ReactNode; sub?: string; glyph?: ReactNode }[]> = {
  ios: [
    {
      text: (
        <>
          Tap <b>Share</b>
        </>
      ),
      sub: "In Safari it can be under •••",
      glyph: <Share />,
    },
    {
      text: (
        <>
          Choose <b>Add to Home Screen</b>
        </>
      ),
      glyph: <SquarePlus />,
    },
    {
      text: (
        <>
          Tap <b>Add</b>
        </>
      ),
    },
  ],
  mac: [
    {
      text: (
        <>
          Open the <b>File</b> menu
        </>
      ),
    },
    {
      text: (
        <>
          Choose <b>Add to Dock</b>
        </>
      ),
    },
  ],
};

function InstallSheet({ way }: { way: InstallWay }) {
  return (
    <Sheet title="Install the app" testId="sheet-install">
      {way === "installed" || way === "prompt" || way === null ? (
        // (the way changed while the sheet was open: installed meanwhile, or the browser now offers)
        <p className="install-lead">{way === "installed" ? "The app is installed." : "Close this and use Install in Settings › App."}</p>
      ) : way === "in-app" ? (
        <div className="install">
          <p className="install-lead">This browser cannot install apps. Open the page in Safari, then come back to Settings.</p>
          <button type="button" className="btn-tonal install-copy" onClick={() => void copyText(location.href, "Link copied")} data-testid="install-copy">
            <Link2 aria-hidden className="state-icon" />
            Copy link
          </button>
        </div>
      ) : (
        <div className="install">
          <p className="install-lead">eLicks21 on your home screen, full screen, without the browser&rsquo;s bars.</p>
          <ol className="signin-steps install-steps">
            {STEPS[way === "mac" ? "mac" : "ios"].map((s, i) => (
              <li key={i}>
                <span className="signin-n" aria-hidden>
                  {i + 1}
                </span>
                <span className="install-step">
                  {s.text}
                  {s.sub && <small>{s.sub}</small>}
                </span>
                {s.glyph && (
                  <span className="install-glyph" aria-hidden>
                    {s.glyph}
                  </span>
                )}
              </li>
            ))}
          </ol>
          <p className="install-note">The installed app keeps its own sign-in, so you sign in once more there.</p>
        </div>
      )}
    </Sheet>
  );
}

/** An app added from Safari (iPhone, iPad, a Mac's Dock), where a link you open goes to Safari, not to it (UX.md Settings › App). */
function safariApp(way: InstallWay): boolean {
  return way === "ios" || way === "mac" || way === "in-app" || (way === "installed" && typeof navigator !== "undefined" && "standalone" in navigator);
}

function AppPage() {
  // the site switch has its key (S) only while Inkbunny is on
  const ibOn = useStore(getIbFlags().store, (f) => f.on);
  const { sheet } = useScreen();
  const { install, updateReady } = useStore(pwa, (s) => s, shallow);
  return (
    <>
      <ul className="list-group">
        <InstallRow way={install} />
        <li>
          <a className="list-row" href="/e621-slideshow.user.js" target="_blank" rel="noopener" data-testid="userscript-install">
            <span className="row-well" aria-hidden>
              <Download />
            </span>
            <span className="row-text">
              <b>e621 button</b>
              <small>Adds an eLicks21 button to e621</small>
            </span>
            <ExternalLink aria-hidden className="row-chev row-ext" />
          </a>
        </li>
        <li>
          <button type="button" className="list-row" onClick={() => getNav().openSheet("keys")} aria-haspopup="dialog" data-testid="app-keys">
            <span className="row-well" aria-hidden>
              <Keyboard />
            </span>
            <span className="row-text">
              <b>Keyboard shortcuts</b>
              <small>On a computer</small>
            </span>
            <ChevronRight aria-hidden className="row-chev" />
          </button>
        </li>
      </ul>
      {safariApp(install) && (
        <Note testId="install-note">Links you open will still go to Safari, not the installed app, and the two keep separate sign-ins.</Note>
      )}
      <Note>The e621 button needs a userscript manager (Tampermonkey or Violentmonkey); opening the link offers to install it.</Note>
      <div className="list-label">
        <span>About</span>
      </div>
      <ul className="list-group" data-flat>
        <li>
          <button type="button" className="list-row" onClick={() => getNav().push({ screen: { kind: "features" }, play: null })} data-testid="app-features">
            <span className="row-text">
              <b>What&rsquo;s inside</b>
            </span>
            <ChevronRight aria-hidden className="row-chev" />
          </button>
        </li>
        <li className="list-row">
          <span className="row-text">
            <b>Version</b>
            {/* (announced by the toast that offered it; the line keeps the version you're on in view) */}
            {updateReady && <small data-testid="update-ready">You have {process.env.APP_VERSION_LONG}; a new version is ready</small>}
          </span>
          {updateReady ? (
            <button type="button" className="btn-tonal" data-size="compact" onClick={reloadToUpdate} aria-label="Reload to update" data-testid="update-reload">
              <RefreshCw aria-hidden className="state-icon" />
              Reload
            </button>
          ) : (
            <span className="row-value" onClick={() => devTap()} data-testid="app-version">
              {process.env.APP_VERSION_LONG}
            </span>
          )}
        </li>
        <li>
          <a className="list-row" href={SOURCE} target="_blank" rel="noopener noreferrer">
            <span className="row-text">
              <b>Source code</b>
            </span>
            <ExternalLink aria-hidden className="row-chev row-ext" />
          </a>
        </li>
      </ul>
      <Note>Not run by e621. It reads e621 with your own account and key.</Note>
      <div className="list-label">
        <span>Made by</span>
      </div>
      <ul className="list-group">
        <li>
          <a className="list-row" href={MADE_BY} target="_blank" rel="noopener" data-testid="made-by">
            <span className="row-well" aria-hidden>
              <Send />
            </span>
            <span className="row-text">
              <b>Oreo</b>
              <small>@hyenafox on Telegram</small>
            </span>
            <ExternalLink aria-hidden className="row-chev row-ext" />
          </a>
        </li>
      </ul>
      <Note>Found a bug or want a feature? Send a message.</Note>
      {sheet === "install" && <InstallSheet way={install} />}
      {sheet === "keys" && (
        <Sheet title="Keyboard shortcuts" testId="sheet-keys">
          <dl className="keys">
            {(ibOn ? [...KEYS.slice(0, 5), SWITCH_KEYS, ...KEYS.slice(5)] : KEYS).map(([keys, what]) => (
              <div key={what} className="keys-row">
                <dt>{what}</dt>
                <dd>
                  {keys.map((k) => (
                    <kbd key={k}>{k}</kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </Sheet>
      )}
    </>
  );
}
