"use client";

import { CircleAlert, Clock, Info, KeyRound } from "lucide-react";
import { createElement, useEffect, useLayoutEffect, useRef } from "react";
import { scrollY } from "@/nav/scroll";
import { useScreen } from "@/shell/context";
import { capMore, ibStateWords, useNow } from "@/components/StatePanels";
import type { SiteFailure } from "@/lib/ib/merge";
import { openIbSignIn } from "@/screens/actions";
import { toast } from "@/shell/toast";
import { getIbFlags } from "@/state/ibFlags";
import { useStore } from "@/state/store";
import { capToastDue, isToastCause, offToastDue, scheduleBusyRetry } from "./bothNotices";

const NAME = { e6: "e621", ib: "Inkbunny" } as const;

/**
 * The words of the one row a failing site gets in Both (INKBUNNY-SWITCH §10.2), and its action: only a notice that stays true and
 * has a button is a row. The hour's limit and "isn't available right now" are toasts (null here; `useBothToasts`).
 */
export function bothRowWords(f: SiteFailure, left: number | null = null): { head: string; sub: string | null; action: "retry" | "sign-in" } | null {
  if (isToastCause(f.site, f.cause)) return null;
  if (f.site === "ib") {
    if (f.cause === "signed-out") return { head: "Inkbunny signed you out", sub: null, action: "sign-in" };
    if (f.cause === "busy") return { head: ibStateWords("busy").head, sub: left === null ? null : `Trying again in ${left} s.`, action: "retry" };
  }
  return { head: `${NAME[f.site]} posts are missing`, sub: null, action: "retry" };
}

/** What each toast says (DESIGN.md "Notices on Both": the limit's two lines with a clock; the other with an info mark, not Danger). */
export function capToast(resumeAt: number | null | undefined, now: number = Date.now()) {
  return { head: ibStateWords("cap").head, sub: capMore(resumeAt, now) };
}

/**
 * "Inkbunny isn't available right now" is told once per visit to the app: the page's life, across every Both screen. A new
 * Inkbunny account (a sign-in, a sign-out) or the side turned off and on is a new telling (`offFor` is what it was told for).
 */
let offTold = false;
let offFor: string | null = null;
/** Tests: a new visit. */
export function resetOffTold() {
  offTold = false;
  offFor = null;
}

/** The two toasts Both says with nothing to press. The screen's own ref keeps the limit's once; the visit's flag keeps "off" once. */
function useBothToasts(failures: SiteFailure[], visible: boolean) {
  const cap = failures.find((f) => f.site === "ib" && f.cause === "cap");
  const off = failures.some((f) => f.site === "ib" && f.cause === "off");
  const capTold = useRef(false);
  const capAt = cap?.resumeAt ?? null;
  const capOn = !!cap;
  const account = useStore(getIbFlags().store, (f) => `${f.on}:${f.user ?? ""}`);
  useEffect(() => {
    const due = capToastDue(capTold.current, capOn, visible);
    capTold.current = due.told;
    if (!due.fire) return;
    const w = capToast(capAt);
    toast(w.head, { description: w.sub, icon: createElement(Clock) });
    // the minutes are a snapshot of the moment it was said
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the minutes are said once, as they stood; a later end of the wait is not a new toast
  }, [capOn, visible]);
  useEffect(() => {
    if (offFor !== account) {
      offFor = account;
      offTold = false;
    }
    const due = offToastDue(offTold, off, visible);
    offTold = due.told;
    if (due.fire) toast(ibStateWords("off").head, { icon: createElement(Info) });
  }, [off, visible, account]);
}

/**
 * Both when one site can't give posts (UX §10, P8): the other's posts show, with this one row above them, as the app's two-line
 * banner with its button. Retry starts the Both feed over; it never slots posts in under what is being read (principle 2). A
 * notice with nothing to press (the hour's limit, "isn't available") is a toast instead.
 */
export function BothRow({ failures, retry, lift }: { failures: SiteFailure[]; retry: () => void; lift?: () => void }) {
  const { visible } = useScreen();
  // the screen's render hands a new closure each time: the timer must not restart with it
  const go = useRef(retry);
  const goLift = useRef(lift ?? retry);
  useLayoutEffect(() => {
    go.current = retry;
    goLift.current = lift ?? retry;
  });
  // Inkbunny's back-off: "Trying again in N s." counts to its real end, and the row retries once then (at the top of a showing
  // tab; further down it waits for a tap: nothing slots into what you read)
  const busyAt = failures.find((f) => f.cause === "busy")?.resumeAt ?? null;
  const now = useNow(busyAt && visible ? 1000 : 0);
  useEffect(() => {
    if (!busyAt || !visible) return;
    return scheduleBusyRetry(busyAt, {
      hidden: () => document.hidden,
      atTop: () => scrollY() < 80,
      onShow: (show) => {
        const h = () => document.hidden || show();
        document.addEventListener("visibilitychange", h);
        return () => document.removeEventListener("visibilitychange", h);
      },
      fire: () => go.current(),
    });
  }, [busyAt, visible]);
  // only claim it is trying while it will: at the top and with time left
  const left = busyAt && (typeof window === "undefined" || scrollY() < 80) && busyAt > now ? Math.ceil((busyAt - now) / 1000) : null;
  // the hour's limit lifts by itself: Inkbunny's side goes on in place, nothing under the reader moves (principle 2); when
  // the screen wasn't showing at the time, it does as it comes back
  const capAt = failures.find((f) => f.cause === "cap")?.resumeAt ?? null;
  useEffect(() => {
    if (!capAt || !visible) return;
    const t = setTimeout(() => goLift.current(), Math.max(0, capAt - Date.now()));
    return () => clearTimeout(t);
  }, [capAt, visible]);
  useBothToasts(failures, visible);
  const rows = failures.flatMap((f) => {
    const w = bothRowWords(f, left);
    return w ? [{ f, w }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <div className="both-rows" role="status" data-testid="both-row">
      {rows.map(({ f, w }) => {
        const Icon = w.action === "sign-in" ? KeyRound : CircleAlert;
        return (
          <div key={f.site} className="nobody-banner" data-failed={f.site} data-testid={`both-row-${f.site}`}>
            <Icon aria-hidden />
            <span>
              <b>{w.head}</b>
              {w.sub && <small aria-live="off">{w.sub}</small>}
            </span>
            <button type="button" className="nobody-sign-in" onClick={w.action === "retry" ? retry : openIbSignIn} data-testid={w.action === "retry" ? "both-retry" : "both-sign-in"}>
              {w.action === "retry" ? "Retry" : "Sign in"}
            </button>
          </div>
        );
      })}
    </div>
  );
}
