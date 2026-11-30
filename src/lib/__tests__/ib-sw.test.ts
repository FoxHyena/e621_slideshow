import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

/** The service worker leaves the Worker origin, and the app's own Inkbunny routes, alone (O4.4). */
function load() {
  const listeners: Record<string, (e: unknown) => void> = {};
  const self = { location: { href: "https://app.test/sw.js?v=t", origin: "https://app.test" }, addEventListener: (t: string, fn: (e: unknown) => void) => (listeners[t] = fn) };
  new Function("self", "caches", readFileSync(join(__dirname, "../../../public/sw.js"), "utf8"))(self, { open: () => new Promise(() => {}), match: () => new Promise(() => {}) });
  return (url: string, init: { method?: string; mode?: string; accept?: string } = {}) => {
    const respondWith = vi.fn();
    const request = { url, method: init.method ?? "GET", mode: init.mode ?? "no-cors", headers: new Headers(init.accept ? { accept: init.accept } : {}) };
    listeners.fetch({ request, respondWith });
    return respondWith.mock.calls.length > 0;
  };
}

describe("the service worker and Inkbunny (O4.4)", () => {
  it("never answers for the Worker's pictures or the app's /ib routes; still serves its own build files", () => {
    const handled = load();
    expect(handled("https://ib-worker.test/img/files/screen/1/0_x.jpg")).toBe(false);
    expect(handled("https://ib-worker.test/img/files/screen/1/0_x.jpg", { mode: "navigate", accept: "text/html" })).toBe(false);
    expect(handled("https://app.test/ib/api/search.php", { method: "POST" })).toBe(false);
    expect(handled("https://app.test/ib/api/search.php")).toBe(false);
    expect(handled("https://app.test/_next/static/chunks/x.js")).toBe(true);
    // a reload of an Inkbunny screen is a page of the app like any other: the shell answers offline
    expect(handled("https://app.test/ib-post/3812345", { mode: "navigate", accept: "text/html" })).toBe(true);
    expect(handled("https://app.test/ib-artist/some_artist", { mode: "navigate", accept: "text/html" })).toBe(true);
  });
});
