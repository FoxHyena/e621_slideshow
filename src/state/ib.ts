/**
 * The Inkbunny sign-in (docs/inkbunny/ENGINEERING.md §2, UX §1–§2, decision 3): the API sid that reads
 * and the website session that hearts, both from one username and password that pass through this app's
 * own server once and are not kept. In the Inkbunny chunk; the first load knows only `ibFlags`.
 *
 * Where it lives: this tab's memory, and on this device only with Remember (`ib-creds`: the name, the
 * sid and the session the server sealed; never the password). A website session that couldn't be had is
 * Reading only: the account reads, and every heart opens Inkbunny instead.
 *
 * Sign-out forgets everything at once (the feeds, the lane, the storage) and then asks Inkbunny to end
 * both sessions, each whatever the other says; it can't be left half done by a slow answer.
 */
import { IbError, ibLogin, ibLogout, onIbSignedOut, setIbAccount } from "@/lib/ib/client";
import { clearInboxMemory } from "@/lib/ib/inboxMemory";
import { webLogin, type WebLogin } from "@/lib/ib/web";
import { webQueue } from "@/lib/ib/webQueue";
import { toast } from "@/shell/toast";
import { actionLook } from "@/shell/toastLook";
import { signInAgain } from "@/lib/ib/toastAct";
import { IB_NAME, dropAnchors, storage } from "@/lib/storage";
import { getFeeds } from "./feeds";
import { getIbFlags } from "./ibFlags";
import { createStore, type Store } from "./store";

/** Why there is no website session, when the account is signed in for reading only (UX §2). */
export type ReadingOnly = "robot" | "refused" | "changed" | "off";

export interface IbSession {
  /** the API session id; null: signed out (a guest reads) */
  sid: string | null;
  user: string | null;
  userId: string | null;
  /** the website session as the server sealed it; null with a `user`: Reading only */
  session: string | null;
  /** kept on this device */
  remember: boolean;
  /** why Reading only began, as far as this visit knows (a reload forgets: it can't know) */
  reading: ReadingOnly | null;
}

const SIGNED_OUT: IbSession = { sid: null, user: null, userId: null, session: null, remember: false, reading: null };

export type SignInFailure = "check" | "error" | "denied" | "busy" | "off" | "unreachable" | "cancelled";
/** `code`: Inkbunny's own error code, when an "error" came with one (said on the sheet, so a live failure can be told apart). */
export type SignInResult = { ok: true; user: string; reading: ReadingOnly | null } | { ok: false; reason: SignInFailure; code?: number };

export interface IbSessionApi {
  store: Store<IbSession>;
  /**
   * Sign in: the API session, then the website session. Resolves with how it went; never rejects and
   * never says the password. A refused or half-done sign-in leaves nothing behind (what was made is
   * ended). A sign-in over a sign-in ends the first on Inkbunny too.
   */
  signIn(username: string, password: string, remember: boolean): Promise<SignInResult>;
  /** Forget both sessions now, then end them on Inkbunny. Resolves when Inkbunny has answered (or not). */
  signOut(): Promise<void>;
  /**
   * The website session is no good (a heart met a robot check, a changed site, or `off`; or it expired,
   * `null`): the account stays signed in for reading with no website session, so every heart opens Inkbunny
   * (S2c, UX §9). The dead session is dropped from this device too.
   */
  readingOnly(cause: ReadingOnly | null): void;
}

/** "guest" is no member: the website sign-in refuses it, and the guest has no password. */
const isGuest = (name: string) => name.normalize("NFKC").toLowerCase() === "guest";

function failureOf(e: unknown): SignInFailure {
  if (e instanceof IbError) {
    if (e.kind === "busy") return "busy";
    if (e.kind === "off") return "off";
    // the server refused the form, or answered with something that isn't a sign-in: not the password's fault
    if (e.kind === "bug") return "error";
    return "unreachable";
  }
  if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
  return "unreachable";
}

export function createIbSession(): IbSessionApi {
  const flags = getIbFlags();
  const kept = storage.loadIbCreds();
  const store = createStore<IbSession>(
    kept ? { sid: kept.sid, user: kept.username, userId: kept.userId, session: kept.session, remember: true, reading: null } : SIGNED_OUT,
  );
  // a sign-in held from an earlier visit: the lane reads as them from its first call
  if (kept) setIbAccount(kept.sid);
  /** bumps when a sign-in is started or the account is left: the one in flight is over */
  let attempts = 0;
  // hearts and sign-outs on the website go through its own queue; it reads the newest session from here
  webQueue.use({
    session: () => store.get().session,
    rotated: (session) => {
      const s = store.get();
      if (!s.sid || !s.session) return;
      const next = { ...s, session };
      store.set(next);
      persist(next, s.sid);
    },
  });

  const persist = (s: IbSession, leaving: string | null = null) => {
    if (s.remember && s.sid && s.user) storage.saveIbCreds({ username: s.user, sid: s.sid, session: s.session, userId: s.userId });
    // not remembering: only the sign-in this tab held (or none) is taken off the device, never another tab's newer one
    else {
      const there = storage.loadIbCreds()?.sid;
      if (!there || there === leaving) storage.saveIbCreds(null);
    }
  };
  /** Leave the account: the lane, the feeds read as the guest again, nothing is kept. */
  const forget = (endsSignIn = true) => {
    if (endsSignIn) attempts++;
    // a heart still in flight for this account is void: its reply never puts a session back
    webQueue.bump();
    const was = store.get();
    // which posts were in the inbox is the account's own: it doesn't outlive a deliberate sign-out. An expired session
    // (`endsSignIn` false) keeps it: the member signs in again and Following is as they left it.
    if (endsSignIn) clearInboxMemory(was.user);
    store.set(SIGNED_OUT);
    // another tab may have signed in again since: only the sign-in being left is removed from the device
    persist(SIGNED_OUT, was.sid);
    // where a feed was scrolled to names the account's queries (as e621's sign-out drops them)
    dropAnchors();
    flags.setUser(null);
    flags.setHearts("ok");
    // no `await` between the account change and the drops: a queue the change leaves behind is replaced in the same turn
    setIbAccount(null);
    getFeeds().dropWhere("ib:");
    getFeeds().dropWhere("both:");
  };
  /** End sessions on Inkbunny, best effort: the app has forgotten them already. */
  const end = async (sid: string | null, session: string | null) => {
    // together, so a website that never answers can't hold the API sid's logout (the lane and the web calls don't contend)
    await Promise.allSettled([session ? webQueue.logout(session) : null, sid ? ibLogout(sid) : null]);
  };

  onIbSignedOut((sid) => {
    const s = store.get();
    // only the sign-in the lane called as, once: many calls meet the same dead sid together
    if (s.sid !== sid) return;
    // (a sign-in under way is a new one: it goes on and takes the account over)
    forget(false);
    // the website session may well live on: end it too
    void end(null, s.session);
    toast("Inkbunny signed you out", {
      ...actionLook(),
      action: signInAgain(),
    });
  });

  return {
    store,
    async signIn(usernameIn, password, remember) {
      const username = usernameIn.trim();
      // what the server would only refuse: say so without sending the password anywhere
      if (!IB_NAME.test(username) || isGuest(username) || !password || password.length > 256) return { ok: false, reason: "check" };
      const attempt = ++attempts;
      const live = () => attempt === attempts;

      let api;
      try {
        api = await ibLogin(username, password);
      } catch (e) {
        const reason = failureOf(e);
        const code = e instanceof IbError && reason === "error" ? e.code : undefined;
        return code === undefined ? { ok: false, reason } : { ok: false, reason, code };
      }
      // left (a sign-out) while Inkbunny answered: what it made is ended
      if (!live()) {
        if (api) void end(api.sid, null);
        return { ok: false, reason: "cancelled" };
      }
      if (!api) return { ok: false, reason: "denied" };

      let web: WebLogin;
      try {
        web = await webLogin(username, password);
      } catch (e) {
        // nothing is known of the website: no half sign-in, the API session goes
        void end(api.sid, null);
        return { ok: false, reason: failureOf(e) };
      }
      if (!live()) {
        void end(api.sid, web.result === "ok" ? web.session : null);
        return { ok: false, reason: "cancelled" };
      }

      const before = store.get();
      // one account replacing another without a sign-out: the first one's memory goes
      if (before.user && before.user.toLowerCase() !== username.toLowerCase()) clearInboxMemory(before.user);
      const next: IbSession = {
        sid: api.sid,
        user: username,
        userId: api.userId,
        session: web.result === "ok" ? web.session : null,
        remember,
        reading: web.result === "ok" ? null : web.result,
      };
      webQueue.bump();
      store.set(next);
      persist(next, before.sid);
      flags.signedIn(username, next.session ? "ok" : "open");
      // feeds and the lane now read as this account; what the guest or the last account saw isn't served on
      // (no `await` between the account change and the drops, as in `forget`)
      setIbAccount(api.sid);
      getFeeds().dropWhere("ib:");
      getFeeds().dropWhere("both:");
      // a sign-in this one replaces ends on Inkbunny too
      void end(before.sid && before.sid !== api.sid ? before.sid : null, before.session && before.session !== next.session ? before.session : null);
      return { ok: true, user: username, reading: next.reading };
    },
    async signOut() {
      const { sid, session } = store.get();
      if (!sid && !session) return;
      forget();
      await end(sid, session);
    },
    readingOnly(cause) {
      const s = store.get();
      if (!s.sid || !s.session) return;
      const next: IbSession = { ...s, session: null, reading: cause };
      // hearts still queued were for the session that is gone
      webQueue.bump();
      store.set(next);
      persist(next, s.sid);
      // an expired session (no cause) leaves hearts as they are: the next one asks for the sign-in again (UX §9)
      if (cause) flags.setHearts("open");
    },
  };
}

let instance: IbSessionApi | null = null;
/** The session store, made on first ask: when the Inkbunny chunk loads (`@/lib/ib`), so a kept sign-in reaches the lane before any call. */
export function getIbSession(): IbSessionApi {
  instance ??= createIbSession();
  return instance;
}
/** Tests only. */
export function resetIbSession(): void {
  onIbSignedOut(null);
  instance = null;
}
