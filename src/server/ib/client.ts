import { isIP } from "node:net";

/**
 * The client's address as Vercel reports it: `x-real-ip`, else the first `x-forwarded-for`. Vercel
 * sets both and overwrites what a client sends (e621.cumdump.dog points straight at Vercel, no other
 * proxy). On a self-hosted server (the LAN phone test) they are whatever the client says, which only
 * matters for the rate limits; anything that isn't an IP address counts as no address.
 */
export function clientIp(h: Headers): string | null {
  const ip = h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
  return isIP(ip) ? ip : null;
}

/**
 * The rate-limit key for a client: its IPv4 address, or its IPv6 /64 (one home or phone holds a whole
 * /64, so keying on the full address would let one client rotate past the limit).
 */
export function clientKey(ip: string | null): string {
  if (!ip) return "ip:unknown";
  if (!ip.includes(":")) return `ip:${ip}`;
  // a dotted IPv4 tail (`::ffff:1.2.3.4`) becomes its two hex groups, then the address is expanded
  const v6 = ip
    .toLowerCase()
    .replace(
      /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/,
      (_, a, b, c, d) =>
        `${((+a << 8) | +b).toString(16)}:${((+c << 8) | +d).toString(16)}`,
    );
  const [head, tail = ""] = v6.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const full = (
    v6.includes("::")
      ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t]
      : h
  ).map((x) => x.replace(/^0+(?=.)/, ""));
  // an IPv4-mapped address (in any spelling) is that IPv4 client
  if (
    full.length === 8 &&
    full.slice(0, 5).every((x) => x === "0") &&
    full[5] === "ffff"
  ) {
    const [hi, lo] = [parseInt(full[6], 16), parseInt(full[7], 16)];
    return `ip:${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return `ip6:${full.slice(0, 4).join(":")}`;
}
