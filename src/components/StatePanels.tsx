"use client";

/**
 * The states that only show when something went wrong (DESIGN.md "States"): the error panel and
 * e621's slow down. Their own chunk (src/components/State.tsx loads it), so a cold
 * load doesn't carry them; it is fetched when the page is idle.
 */
import { Clock, RotateCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { QueueCause } from "@/lib/slideshow/queue";
import type { GooMood } from "./Goo";
import { StateBlock } from "./State";

/** A tonal Try again with its 18 refresh icon. */
export function TryAgain({ onClick, label = "Try again", testId }: { onClick: () => void; label?: string; testId?: string }) {
  return (
    <button type="button" className="btn-tonal" onClick={onClick} data-testid={testId}>
      {label === "Try again" && <RotateCw aria-hidden className="state-icon" />}
      {label}
    </button>
  );
}

/**
 * A load that failed, in a panel where the first post would be: Goo says oops, what e621 said sits
 * in a capsule, and Try again. A wrong sign-in is the one failure that isn't the site's.
 */
export function ErrorPanel({ error, onRetry, testId }: { error: string; onRetry: () => void; testId?: string }) {
  const auth = /invalid username|api key/i.test(error);
  return (
    <div className="state-panel" role="alert" data-testid={testId}>
      <StateBlock
        mood="oops"
        size={96}
        head={auth ? "e621 didn't accept your sign-in" : "e621 didn't answer"}
        text={auth ? "Check your username and API key in Settings › Account." : "Your feed is fine. The site is having a moment."}
        extra={<code className="state-said">{error}</code>}
        actions={<TryAgain onClick={onRetry} testId="state-retry" />}
      />
    </div>
  );
}

/**
 * e621 asked us to slow down: Goo snoozes, the sentence counts down, Try now skips the wait. It is
 * mounted when the wait starts, so the wait starts with it. The headline is announced once; the
 * ticking seconds are not.
 */
export function SlowDownPanel({ waitMs, onNow }: { waitMs: number; onNow: () => void }) {
  const left = useWait(waitMs);
  return (
    <div className="state-panel" role="status" data-testid="state-slow">
      <StateBlock
        mood="snooze"
        size={96}
        head="e621 asked us to slow down"
        text={<span aria-live="off">{`Trying again in ${left} s.`}</span>}
        actions={<TryAgain label="Try now" onClick={onNow} testId="state-retry" />}
      />
    </div>
  );
}

/** Loading more hit e621's limit: the same wait, as the feed's last row. */
export function SlowDownRow({ waitMs, onNow }: { waitMs: number; onNow: () => void }) {
  const left = useWait(waitMs);
  return (
    <div className="feed-more-row" role="status" data-testid="feed-more-failed">
      <span>
        e621 asked us to slow down. <span aria-live="off">Trying again in {left} s.</span>
      </span>
      <button type="button" className="btn-tonal" data-size="compact" onClick={onNow} data-testid="state-retry">
        Try now
      </button>
    </div>
  );
}

/** Whole seconds left of a wait that started when the caller mounted (or ends at `until`), ticking once a second. */
function useWait(waitMs: number, until?: number | null): number {
  const [end] = useState(() => until ?? Date.now() + waitMs);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return Math.max(1, Math.ceil((end - now) / 1000));
}

// ---- Inkbunny (UX §12) --------------------------------------------------------------

interface SiteWords {
  head: string;
  /** the sentence; null for busy's, which counts down; empty for none (off says nothing more, UX §12) */
  text: string | null;
  mood: GooMood;
  /** the one button, if any: Try now (busy) or Try again */
  action: "now" | "again" | null;
}

/** What an Inkbunny feed says for each cause (UX §12's table; ENGINEERING §7). Pure, so a test reads them. */
export function ibStateWords(cause: QueueCause, until?: number | null, now: number = Date.now()): SiteWords {
  switch (cause) {
    case "busy":
      return { head: "Inkbunny asked us to slow down", text: null, mood: "snooze", action: "now" };
    case "unreachable":
      return { head: "Couldn't reach Inkbunny", text: "Inkbunny didn't answer.", mood: "oops", action: "again" };
    case "off":
      return { head: "Inkbunny isn't available right now", text: "", mood: "snooze", action: null };
    case "cap":
      return { head: "You've seen a lot from Inkbunny this hour", text: capMore(until, now), mood: "look", action: null };
    case "signed-out":
    case "bug":
      return { head: "Something went wrong", text: "Try again in a moment.", mood: "oops", action: "again" };
  }
}

/**
 * "More in N min." for the hour's limit: whole minutes, rounded up; the last minute says "under a minute" (DESIGN.md "The hour's
 * limit on stInkBunny": 42 min., then under a minute). It comes back by itself, so there is never a 0.
 */
export function capMore(until: number | null | undefined, now: number = Date.now()): string {
  if (until == null) return "More soon.";
  // the time has come and the screen has yet to ask again
  if (until <= now) return "More in a moment.";
  const left = until - now;
  if (left <= 60_000) return "More in under a minute.";
  return `More in ${Math.ceil(left / 60_000)} min.`;
}

/** When the minutes `capMore` shows next change: the end of the minute shown now, or the end of the wait (null: not waiting). */
export function nextCapRedraw(until: number | null | undefined, now: number = Date.now()): number | null {
  if (until == null || until <= now) return null;
  const left = until - now;
  if (left <= 60_000) return left;
  return left - 60_000 * (Math.ceil(left / 60_000) - 1);
}

/** The time now, redrawn when the hour's minutes change (once a minute, not by the second) and at the end of the wait. */
export function useCapNow(until: number | null | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // a new end of the wait: the time is read again, not the one the last wait left
    let t: ReturnType<typeof setTimeout>;
    const next = (first = false) => {
      if (first) {
        t = setTimeout(() => {
          setNow(Date.now());
          next();
        }, 0);
        return;
      }
      const wait = nextCapRedraw(until, Date.now());
      // a hair past the edge, so the redraw lands in the new minute
      if (wait !== null)
        t = setTimeout(() => {
          setNow(Date.now());
          next();
        }, wait + 20);
    };
    next(true);
    return () => clearTimeout(t);
  }, [until]);
  return now;
}

/** The time now, ticking every `everyMs` (0: not at all). */
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!everyMs) return;
    // the time is read again as it starts (a screen coming back has missed the ticks), then every `everyMs`
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [everyMs]);
  return now;
}

/** The busy sentence: counts down to the lane's own end of pause (`until`), else 30 s from mount. The one cause that ticks. */
function Countdown({ waitMs, until }: { waitMs: number; until?: number | null }) {
  const left = useWait(waitMs, until);
  return <span aria-live="off">{`Trying again in ${left} s.`}</span>;
}

/**
 * An Inkbunny feed's state: a panel where the first post would be, or (`row`) a line under the posts
 * shown. e621's panels above are untouched; this one picks words by cause. `extra` is a lesser way out in the panel's own
 * actions, 4 under the main one (Open on Inkbunny, UX §0.5), or the only one where the cause has none (off).
 */
export function SitePanel({ cause, waitMs, until, onNow, onRetry, row, extra }: { cause: QueueCause; waitMs: number; until?: number | null; onNow: () => void; onRetry: () => void; row: boolean; extra?: ReactNode | ((lone: boolean) => ReactNode) }) {
  // the hour's limit counts down in minutes, redrawn once a minute
  const now = useCapNow(cause === "cap" ? until : null);
  const words = ibStateWords(cause, until, now);
  // a function gets whether the panel has no main action, so a lone way out can be tonal (a quiet button never stands alone)
  const out = typeof extra === "function" ? extra(!words.action) : extra;
  const text = words.text === null ? <Countdown waitMs={waitMs} until={until} /> : words.text;
  const label = words.action === "now" ? "Try now" : "Try again";
  const act = words.action === "now" ? onNow : onRetry;
  // the hour's limit at the foot of the posts shown: the end-of-feed moment with a clock, nothing to press (DESIGN.md "The hour's limit on stInkBunny")
  if (row && cause === "cap")
    return (
      <div className="feed-caught feed-limit" role="status" data-testid="ib-state-cap">
        <span className="feed-limit-mark">
          <Clock aria-hidden />
        </span>
        <b>{words.head}</b>
        <small aria-live="off">{words.text}</small>
      </div>
    );
  if (row)
    return (
      <div className="feed-more-row" role={cause === "cap" ? "status" : "alert"} data-testid={`ib-state-${cause}`}>
        <span>
          {words.head}.{text !== "" && <> {text}</>}
        </span>
        {words.action && (
          <button type="button" className="btn-tonal" data-size="compact" onClick={act} data-testid="state-retry">
            {label}
          </button>
        )}
      </div>
    );
  return (
    <div className="state-panel" role={cause === "cap" ? "status" : "alert"} data-testid={`ib-state-${cause}`}>
      <StateBlock mood={words.mood} size={96} head={words.head} text={text} actions={
          (words.action || out) && (
            <>
              {words.action && <TryAgain label={label} onClick={act} testId="state-retry" />}
              {out}
            </>
          )
        }
      />
    </div>
  );
}
