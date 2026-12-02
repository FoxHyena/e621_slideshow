import { webFav, webLogout, webWatch, type WebFav, type WebLogout, type WebWatch } from "./web";

/**
 * The website's own queue (docs/inkbunny/ENGINEERING.md §2, §4): every `/ib/web/fav`, `/ib/web/watch` and `/ib/web/logout`
 * goes through this one chain, apart from the API lane, so a heart never waits on paging and two hearts
 * never race one session blob (each call reads the newest blob when it is *sent*, and the reply's rotated
 * blob is the next call's).
 *
 * The account epoch (`bump()`, on every sign-in and sign-out) guards what a late call could undo: a heart
 * queued before the change is refused when its turn comes (nothing is sent), and the reply to one already
 * in flight is dropped (an `AbortError`), so a signed-out session is never put back. A sign-out's own call
 * goes behind whatever is in flight and uses the newest blob that call's reply brought, so Inkbunny is
 * never left with an orphaned website session.
 */
export interface WebQueueDeps {
  /** the newest sealed website session the app holds now (null: none) */
  session: () => string | null;
  /** Inkbunny rotated the cookie: the session store keeps this one from now on (called only in the account that sent the call) */
  rotated: (session: string) => void;
}

export interface WebQueue {
  use(deps: WebQueueDeps): void;
  /** The account changed (sign-in, sign-out, the member's sid died): what was queued is void. */
  bump(): void;
  epoch(): number;
  /** Favorite or un-favorite a submission. Rejects with an `AbortError` if the account changed, an `IbError` if the website was busy or unreachable. */
  fav(submission: number, add: boolean): Promise<WebFav>;
  /** Watch or unwatch a member (`suggest`: and ask for Inkbunny's suggestions after a watch). Rejects as `fav` does. */
  watch(name: string, userId: string, add: boolean, suggest?: boolean): Promise<WebWatch>;
  /** End a website session on Inkbunny, after what is in flight. Never rejects. */
  logout(session: string): Promise<WebLogout>;
}

const abortError = () => new DOMException("The request was cancelled", "AbortError");

export function createWebQueue(
  calls: { fav: typeof webFav; logout: typeof webLogout; watch?: typeof webWatch } = { fav: webFav, logout: webLogout, watch: webWatch },
): WebQueue {
  let deps: WebQueueDeps = { session: () => null, rotated: () => {} };
  let epoch = 0;
  let tail: Promise<unknown> = Promise.resolve();
  /** sign-outs waiting their turn: a rotated blob from a call before them is the one they end */
  const logouts = new Set<{ blob: string }>();

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  };

  /** One website write with the newest blob, in turn; a reply's rotated blob is the next call's (see above). */
  const write = <R extends { result: string; session?: string }>(send: (blob: string) => Promise<R>): Promise<R> => {
    const at = epoch;
    return enqueue(async () => {
      if (at !== epoch) throw abortError();
      const blob = deps.session();
      // no website session to speak for the write: the website would only say so
      if (!blob) return { result: "signed-out" } as R;
      let r: R;
      try {
        r = await send(blob);
      } catch (e) {
        if (at !== epoch) throw abortError();
        throw e;
      }
      // a rotated cookie belongs to the sign-out that holds the same blob, whatever account is current now
      if (r.session) for (const l of logouts) if (l.blob === blob) l.blob = r.session;
      if (at !== epoch) throw abortError();
      if (r.session) deps.rotated(r.session);
      return r;
    });
  };

  return {
    use(d) {
      deps = d;
    },
    bump() {
      epoch++;
    },
    epoch: () => epoch,
    fav(submission, add) {
      return write((blob) => calls.fav(blob, submission, add));
    },
    watch(name, userId, add, suggest = false) {
      return write((blob) => (calls.watch ?? webWatch)(blob, name, userId, add, suggest));
    },
    logout(session) {
      const entry = { blob: session };
      logouts.add(entry);
      return enqueue(async () => {
        try {
          return await calls.logout(entry.blob);
        } finally {
          logouts.delete(entry);
        }
      });
    },
  };
}

export const webQueue = createWebQueue();
