/**
 * The website session, sealed (REVIEWS Gate 0 round 1, attacker #1). Inkbunny's session cookie is
 * HttpOnly on inkbunny.net and opens the whole account; the app must keep something in browser
 * storage, so it keeps this instead: the cookie jar AES-GCM-encrypted under a server secret
 * (`IB_JAR_KEY`, 32 random bytes, base64). Stateless, nothing stored. A stolen blob works only through
 * this app's /ib routes, and they only heart with it.
 */
const enc = new TextEncoder();
/** Binds every blob to this one use, so nothing else ever sealed under JAR_KEY opens as a session. */
const AAD = enc.encode("ib-jar-1");
const dec = new TextDecoder();
/** A sealed session older than this is refused (Inkbunny's own session is shorter-lived anyway). */
export const SEAL_MAX_AGE_MS = 400 * 24 * 3600 * 1000;
/** Longest blob accepted back from the app. */
export const SEAL_MAX = 4096;

const keys = new Map<string, Promise<CryptoKey>>();
function keyOf(secret: string): Promise<CryptoKey> {
  let k = keys.get(secret);
  if (!k) {
    const raw = Uint8Array.from(atob(secret), (c) => c.charCodeAt(0));
    if (raw.length !== 32) throw new Error("JAR_KEY must be 32 bytes, base64");
    k = crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
    keys.set(secret, k);
  }
  return k;
}

/** Whether the secret is a usable key: checked before any upstream call, so a bad JAR_KEY fails closed (503) instead of after the password went to Inkbunny. */
export async function keyUsable(secret: string | undefined): Promise<boolean> {
  if (!secret) return false;
  try {
    await keyOf(secret);
    return true;
  } catch {
    return false;
  }
}

const b64url = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const unb64url = (s: string) =>
  Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );

/** `t` is when the session was first sealed; a reseal keeps it, so hearting never extends a stolen blob's life. */
export async function seal(
  jar: string,
  secret: string,
  t = Date.now(),
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: AAD },
      await keyOf(secret),
      enc.encode(JSON.stringify({ j: jar, t })),
    ),
  );
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64url(out);
}

/** The jar inside a blob and when it was first sealed, or null if it was tampered with, made under another key, or too old. */
export async function unseal(
  blob: string,
  secret: string,
  now = Date.now(),
): Promise<{ jar: string; t: number } | null> {
  if (!blob || blob.length > SEAL_MAX || !/^[A-Za-z0-9_-]+$/.test(blob))
    return null;
  try {
    const raw = unb64url(blob);
    if (raw.length < 12 + 16) return null;
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: raw.slice(0, 12), additionalData: AAD },
      await keyOf(secret),
      raw.slice(12),
    );
    const { j, t } = JSON.parse(dec.decode(pt)) as { j?: unknown; t?: unknown };
    if (
      typeof j !== "string" ||
      typeof t !== "number" ||
      now - t > SEAL_MAX_AGE_MS ||
      t > now + 60_000
    )
      return null;
    return { jar: j, t };
  } catch {
    return null;
  }
}
