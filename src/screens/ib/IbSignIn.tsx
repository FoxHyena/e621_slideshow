"use client";

/**
 * Inkbunny's sign-in sheet (docs/inkbunny/UX.md §2, decision 3): a titled sheet in Inkbunny's colours,
 * wherever it opens, with the site in its title (credentials are where which site you're on matters most).
 * It is a `fetch`, never a form post. The password goes to Inkbunny through this app's own server, once,
 * and is not kept: it lives in this component's state until the answer comes back, then is dropped.
 */
import { ExternalLink, ShieldCheck } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { SwitchRow } from "@/components/v6";
import { getNav } from "@/nav/history";
import { IB_SIGN_IN_SHEET } from "@/nav/routes";
import { Sheet } from "@/shell/Sheet";
import { toast } from "@/shell/toast";
import { getIbSession, type ReadingOnly, type SignInFailure } from "@/state/ib";
import { getSession } from "@/state/session";

/** The failure line, with Inkbunny's error code when "error" came with one (a live failure can be told apart). */
export const failureLine = (reason: SignInFailure, code?: number) =>
  reason === "error" && code !== undefined ? `Something went wrong (Inkbunny error ${code}). Try again.` : FAILURE[reason];

/** Inkbunny's account settings, where "Enable API Access" is (the API sign-in fails until it's on). */
export const ACCOUNT_SETTINGS = "https://inkbunny.net/account.php";

/** After this long a sign-in says Inkbunny is slow, not stuck (Inkbunny slows repeated sign-ins; ~18 s seen live). */
export const SLOW_MS = 5000;

/** What a failed sign-in says under the fields (UX §2); null says nothing (a sign-out cancelled it). */
export const FAILURE: Record<SignInFailure, string | null> = {
  check: "Check the username and password.",
  error: "Something went wrong. Try again.",
  denied: "Inkbunny didn't accept that. Check the password, that Enable API Access is on, and that Allowed IP Range is off (this app's server can't use one).",
  busy: "Inkbunny asked us to slow down. Try again in a minute.",
  off: "Inkbunny isn't available right now.",
  unreachable: "Can't reach Inkbunny right now.",
  cancelled: null,
};

/** The one toast of a sign-in that ended in Reading only (UX §2): hearts open Inkbunny until a sign-in gets a website session. */
export const READING_ONLY_TOAST: Record<ReadingOnly, string> = {
  refused: "Signed in. Inkbunny's website didn't accept the sign-in, so hearts open Inkbunny until you sign in again.",
  robot: "Signed in. Inkbunny asked for a robot check, which this app doesn't get past, so hearts open Inkbunny until you sign in again.",
  changed: "Signed in. Inkbunny's website changed, so hearts open Inkbunny for now.",
  off: "Signed in. Favoriting from this app is off for now, so hearts open Inkbunny.",
};

export function IbSignInSheet() {
  const ib = getIbSession();
  // Signing in again starts from who you are; a new one starts with e621's Remember when e621 is signed in
  const [username, setUsername] = useState(() => ib.store.get().user ?? "");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(() => {
    const mine = ib.store.get();
    if (mine.user) return mine.remember;
    const e6 = getSession().store.get();
    return e6.creds ? e6.remember : true;
  });
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(false);
  const ids = { user: useId(), pass: useId(), err: useId() };
  const ready = username.trim() !== "" && password !== "" && !busy;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, [busy]);

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setSlow(false);
    setError(null);
    const r = await ib.signIn(username, password, remember);
    if (r.ok) {
      // the password is gone from here at once; the sheet closes if it is still the one on top
      setPassword("");
      if (getNav().current().sheet === IB_SIGN_IN_SHEET) await getNav().back();
      // a sentence, not a name: it wraps (`toast6-long`) and stays a little longer
      if (r.reading) toast(READING_ONLY_TOAST[r.reading], { classNames: { toast: "toast6-long" }, duration: 9000 });
      else toast(`Signed in to Inkbunny as ${r.user}`);
      return;
    }
    // the sheet was closed (Back) while Inkbunny answered: the answer still reaches you
    if (!mounted.current) {
      const why = failureLine(r.reason, r.code);
      if (why) toast(why, { classNames: { toast: "toast6-long" } });
      return;
    }
    // a refused password is typed again; a busy or unreachable Inkbunny is tried again as it was
    if (r.reason === "denied" || r.reason === "off") setPassword("");
    setShow(false);
    setRetry(r.reason === "unreachable" || r.reason === "busy");
    setError(failureLine(r.reason, r.code));
    setBusy(false);
  };

  return (
    <Sheet title="Sign in to Inkbunny" testId="sheet-ib-sign-in" site="ib" locked={busy}>
      <form
        className="signin"
        method="post"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <ol className="signin-steps">
          <li>
            <a className="signin-link" href={ACCOUNT_SETTINGS} target="_blank" rel="noopener noreferrer" data-testid="ib-sign-in-settings">
              First turn on &ldquo;Enable API Access&rdquo; in your Inkbunny account settings
              <ExternalLink aria-hidden />
            </a>
          </li>
        </ol>
        <label className="signin-label" htmlFor={ids.user}>
          Username
        </label>
        <div className="field6" data-has={username ? "" : undefined}>
          <input
            id={ids.user}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            maxLength={64}
            data-autofocus={username ? undefined : ""}
            data-testid="ib-sign-in-username"
          />
        </div>
        <label className="signin-label" htmlFor={ids.pass}>
          Password
        </label>
        <div className="field6 signin-key" data-has={password ? "" : undefined}>
          <input
            id={ids.pass}
            type={show ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            maxLength={256}
            data-autofocus={username ? "" : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? ids.err : undefined}
            data-testid="ib-sign-in-password"
          />
          <button type="button" className="btn-tonal signin-paste" aria-pressed={show} onClick={() => setShow((v) => !v)} data-testid="ib-sign-in-show">
            {show ? "Hide" : "Show"}
          </button>
        </div>
        {error && (
          <p id={ids.err} className="signin-error" role="alert" data-testid="ib-sign-in-error">
            {error}
          </p>
        )}
        <p className="signin-note">
          <ShieldCheck aria-hidden />
          <span>Your password goes to Inkbunny through this app&rsquo;s server, once, and isn&rsquo;t kept.</span>
        </p>
        <SwitchRow className="signin-remember" title="Remember on this device" on={remember} set={setRemember} testId="ib-sign-in-remember" />
        <button type="submit" className="btn-gold signin-go" disabled={!ready} aria-busy={busy || undefined} data-testid="ib-sign-in-submit">
          {busy ? "Signing in…" : retry ? "Try again" : "Sign in"}
        </button>
        <p className="signin-hint" role="status" hidden={!busy || !slow} data-testid="ib-sign-in-slow">
          {busy && slow ? "Inkbunny can take a little while to sign in." : ""}
        </p>
      </form>
    </Sheet>
  );
}
