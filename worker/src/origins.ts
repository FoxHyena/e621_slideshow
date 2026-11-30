import type { Env } from "./env";

/** Config regexes, compiled once each and anchored; one that doesn't compile matches nothing. */
const compiled = new Map<string, RegExp | null>();
function anchored(src: string | undefined): RegExp | null {
  if (!src) return null;
  if (!compiled.has(src)) {
    let re: RegExp | null = null;
    try {
      re = new RegExp(`^(?:${src})$`);
    } catch {
      re = null;
    }
    compiled.set(src, re);
  }
  return compiled.get(src) ?? null;
}

/**
 * Which pages may use the Worker (PLAN §3 "Who gets in"). Hygiene, not security: a non-browser client
 * can send any Origin it likes.
 */
export function originAllowed(origin: string | null, env: Env): boolean {
  if (!origin || origin === "null") return false;
  const exact = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (exact.includes(origin)) return true;
  return [env.PREVIEW_ORIGIN_RE, env.LAN_ORIGIN_RE].some((src) => anchored(src)?.test(origin) ?? false);
}

/** The origin of a Referer, or null when there is none or it doesn't parse. */
export function refererOrigin(referer: string | null): string | null {
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

/**
 * The rate-limit key for a client: its IPv4 address, or its IPv6 /64 (one home or phone holds a whole
 * /64, so keying on the full address would let one client rotate past the limit).
 */
export function clientKey(ip: string | null): string {
  if (!ip) return "ip:unknown";
  if (!ip.includes(":")) return `ip:${ip}`;
  // an IPv4-mapped IPv6 address is that IPv4 client
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) return `ip:${mapped[1]}`;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return `ip6:${full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":")}`;
}
