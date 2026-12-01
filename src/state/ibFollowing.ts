/**
 * Inkbunny Following's marker and threshold (docs/inkbunny/PLAN.md P7, UX §7, ENGINEERING §6), per account,
 * in the Inkbunny chunk.
 *
 * - **M**, the marker: the newest inbox time you've marked seen on this device. Inkbunny's inbox has no API for
 *   "read", so it is ours alone (`ib-seen:<user>`, kept on this device whatever Remember says: without it every
 *   visit would be a first sign-in). It only moves forward.
 * - **T**, the threshold: M as read when the session began, kept 12 hours (`ib-threshold:<user>`) so a reload shows
 *   the same dots. A post is New when it entered the inbox after T. Marking seen moves M, never T: the next session
 *   starts from the new M.
 * - **First sign-in** (decision 5): no M yet, so T is now minus 7 days, and a one-time footnote says older unread
 *   posts are below the divider.
 *
 * Times are the fixed-width microsecond strings of `lib/ib/following.ts`.
 */
import { firstThreshold, laterTime, normTime } from "@/lib/ib/following";
import { createStore, type Store } from "./store";

export const SESSION_MS = 12 * 60 * 60_000;
const PREFIX = "e6ss:v1:";

export interface IbFollowingState {
  /** whose marker this is (lower-cased); null before a screen opens one */
  user: string | null;
  /** New is after this, for the whole session */
  threshold: string | null;
  /** the marker as of now: moves forward when you mark seen */
  marker: string | null;
  /** no marker was there when the session began: a first sign-in (T is 7 days back) */
  first: boolean;
  /** show the one-time "Older unread posts from Inkbunny are below." footnote this session */
  olderNote: boolean;
  /** marked seen this session: the counts clear, the dots and the divider stay on T */
  marked: boolean;
  /** the "anything newer?" check found posts above the loaded ones: the pill, not a mark */
  newer: boolean;
}

const EMPTY: IbFollowingState = { user: null, threshold: null, marker: null, first: false, olderNote: false, marked: false, newer: false };

/** Where it is kept: a plain key-value store (localStorage in the app, a map in tests). Never throws. */
export interface Kv {
  get(key: string): string | null;
  set(key: string, value: string | null): void;
}

const local: Kv = {
  get(key) {
    try {
      return localStorage.getItem(PREFIX + key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value === null) localStorage.removeItem(PREFIX + key);
      else localStorage.setItem(PREFIX + key, value);
    } catch {
      // storage full or off: kept for this visit only
    }
  },
};

/** The session's own record (`ib-threshold:<user>`). */
interface Session {
  t: string;
  at: number;
  first: boolean;
  note: boolean;
  marked: boolean;
}

function readSession(raw: string | null): Session | null {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<Session>) : null;
    const t = normTime(v?.t);
    return v && t && typeof v.at === "number" ? { t, at: v.at, first: v.first === true, note: v.note === true, marked: v.marked === true } : null;
  } catch {
    return null;
  }
}

function readMarker(raw: string | null): string | null {
  try {
    return raw ? normTime(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export interface IbFollowingApi {
  store: Store<IbFollowingState>;
  /**
   * Open this account's session: the stored threshold if it is under 12 hours old, else a new one from the
   * marker (or 7 days back on a first sign-in). Idempotent for the same account; returns the state.
   */
  open(user: string): IbFollowingState;
  /** Move the marker forward to `top` (the newest inbox time sent) and note the session as marked. */
  mark(top: string, user?: string): void;
  /** The "anything newer?" check's answer. */
  setNewer(newer: boolean): void;
}

export function createIbFollowing(kv: Kv = local, now: () => number = Date.now): IbFollowingApi {
  const store = createStore<IbFollowingState>(EMPTY);

  return {
    store,
    open(who) {
      const user = who.toLowerCase();
      const have = store.get();
      if (have.user === user && have.threshold !== null) return have;
      const marker = readMarker(kv.get(`ib-seen:${user}`));
      const kept = readSession(kv.get(`ib-threshold:${user}`));
      let session: Session;
      if (kept && kept.at <= now() && now() - kept.at < SESSION_MS) session = kept;
      else {
        // a new session starts from M, or from 7 days back with no M. The footnote shows once, ever.
        const first = marker === null;
        session = { t: marker ?? firstThreshold(now()), at: now(), first, note: first && kv.get(`ib-older-note:${user}`) === null, marked: false };
        kv.set(`ib-threshold:${user}`, JSON.stringify(session));
        if (session.note) kv.set(`ib-older-note:${user}`, "1");
      }
      const next: IbFollowingState = { user, threshold: session.t, marker, first: session.first, olderNote: session.note, marked: session.marked, newer: false };
      store.set(next);
      return next;
    },
    mark(top, who) {
      const s = store.get();
      // a late answer for an account that has left marks nothing
      if (who !== undefined && s.user !== who.toLowerCase()) return;
      const at = normTime(top);
      if (!s.user || !at) return;
      const marker = laterTime(s.marker, at);
      kv.set(`ib-seen:${s.user}`, JSON.stringify(marker));
      const kept = readSession(kv.get(`ib-threshold:${s.user}`));
      if (kept) kv.set(`ib-threshold:${s.user}`, JSON.stringify({ ...kept, marked: true }));
      store.set((x) => ({ ...x, marker, marked: true, newer: false }));
    },
    setNewer(newer) {
      if (store.get().newer !== newer) store.set((x) => ({ ...x, newer }));
    },
  };
}

let instance: IbFollowingApi | null = null;
export function getIbFollowing(): IbFollowingApi {
  instance ??= createIbFollowing();
  return instance;
}
/** Tests only. */
export function resetIbFollowing(): void {
  instance = null;
}
