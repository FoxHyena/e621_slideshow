"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { scrollY } from "@/nav/scroll";
import { useScreen } from "@/shell/context";
import { ibStateWords, useNow } from "@/components/StatePanels";
import type { SiteFailure } from "@/lib/ib/merge";
import { openIbSignIn } from "@/screens/actions";

/** Busy retries by itself after this long (UX §10) while the list is still at the top; further down it waits for a tap (nothing slots into what you read). */
const BUSY_MS = 30_000;

const NAME = { e6: "e621", ib: "Inkbunny" } as const;

/** The words of the one row a failing site gets in Both (UX §10 and §12's table), and its action. */
export function bothRowWords(f: SiteFailure, now: number = Date.now()): { text: string; action: "retry" | "sign-in" | null } {
  if (f.site === "ib") {
    if (f.cause === "signed-out") return { text: "Inkbunny signed you out", action: "sign-in" };
    if (f.cause === "off") return { text: `${ibStateWords(f.cause).head}`, action: null };
    if (f.cause === "cap") {
      const w = ibStateWords("cap", f.resumeAt, now);
      return { text: `${w.head}. ${w.text}`, action: null };
    }
    if (f.cause === "busy") return { text: ibStateWords("busy").head, action: "retry" };
  }
  return { text: `${NAME[f.site]} posts are missing`, action: "retry" };
}

/**
 * Both when one site can't give posts (UX §10, P8): the other's posts show, with this one row above them. Retry
 * starts the Both feed over; it never slots posts in under what is being read (principle 2).
 */
export function BothRow({ failures, retry, lift }: { failures: SiteFailure[]; retry: () => void; lift?: () => void }) {
  const { visible } = useScreen();
  const busy = failures.some((f) => f.cause === "busy");
  // the screen's render hands a new closure each time: the timer must not restart with it
  const go = useRef(retry);
  const goLift = useRef(lift ?? retry);
  useLayoutEffect(() => {
    go.current = retry;
    goLift.current = lift ?? retry;
  });
  useEffect(() => {
    if (!busy || !visible) return;
    // every 30 s while it is busy and this screen is in front and at the top (a hidden screen or a scrolled list is left alone)
    const t = setInterval(() => {
      if (scrollY() < 80) go.current();
    }, BUSY_MS);
    return () => clearInterval(t);
  }, [busy, visible]);
  // the hour's limit lifts by itself: Inkbunny's side goes on in place, nothing under the reader moves (principle 2); when
  // the screen wasn't showing at the time, it does as it comes back
  const capAt = failures.find((f) => f.cause === "cap")?.resumeAt ?? null;
  const now = useNow(capAt ? 15_000 : 0);
  useEffect(() => {
    if (!capAt || !visible) return;
    const t = setTimeout(() => goLift.current(), Math.max(0, capAt - Date.now()));
    return () => clearTimeout(t);
  }, [capAt, visible]);
  if (failures.length === 0) return null;
  return (
    <div className="feed-more-row both-row" role="status" data-testid="both-row">
      {failures.map((f) => {
        const w = bothRowWords(f, now);
        return (
          <div key={f.site} data-failed={f.site} data-testid={`both-row-${f.site}`}>
            <span>{w.text}</span>
            {w.action && (
              <button type="button" className="btn-tonal" data-size="compact" onClick={w.action === "retry" ? retry : openIbSignIn} data-testid={w.action === "retry" ? "both-retry" : "both-sign-in"}>
                {w.action === "retry" ? "Retry" : "Sign in"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
