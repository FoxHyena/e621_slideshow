/*
 * The service worker (ENGINEERING.md §7). Hand-rolled on purpose: a small surface, no build plugin.
 *
 * Caches only this origin's own files: `/_next/static/*` (immutable, cache-first) and the app shell
 * for page navigations (the kept shell first, refreshed from the network behind it, with this version's
 * copy only: every route serves the same shell; DECISIONS 2026-12-07).
 * It never touches a cross-origin request: e621's API and media go straight to the network, so no
 * API key and no signed-in answer is ever stored here.
 *
 * Registered as /sw.js?v=<build>; the cache names carry it and `activate` drops older ones. A new
 * worker waits until the page asks it to take over (the "Reload" on the update toast). Install
 * takes the shell and every chunk it names, or fails (and the old worker stays): a new version is
 * never half there offline.
 */
const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const STATIC = `e6ss-static-${VERSION}`;
const SHELL = `e6ss-shell-${VERSION}`;
const SHELL_KEY = "/following";

/** Same-origin build files only: never an API answer, never another site's file. */
const isStatic = (url) => url.origin === self.location.origin && url.pathname.startsWith("/_next/static/");
const isHtml = (res) => (res.headers.get("content-type") || "").startsWith("text/html");
/** Files that are not the app's pages, even when opened as a page (the userscript, icons, the manifest). */
const NOT_A_PAGE = /\.(js|json|webmanifest|png|ico|svg|txt|xml)$|^\/(_next|icons)\//;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const res = await fetch(new Request(SHELL_KEY, { cache: "reload", credentials: "same-origin" }));
      if (!res.ok || !isHtml(res)) throw new Error(`shell: ${res.status}`);
      const html = await res.clone().text();
      const statics = await caches.open(STATIC);
      await statics.addAll(filesOf(html));
      await (await caches.open(SHELL)).put(SHELL_KEY, res);
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith("e6ss-") && n !== STATIC && n !== SHELL).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "skip-waiting") self.skipWaiting();
  // The page's already-loaded chunks (lazy screens included), so an offline launch has them.
  if (data.type === "cache-loaded" && Array.isArray(data.urls)) {
    const urls = data.urls.map((u) => new URL(u, self.location.origin)).filter(isStatic);
    event.waitUntil(
      caches.open(STATIC).then((c) => Promise.all(urls.map((u) => c.match(u.href).then((hit) => hit || c.add(u.href).catch(() => {}))))),
    );
  }
});

async function cacheFirst(event) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res.ok && res.type === "basic") event.waitUntil(cache.put(event.request, res.clone()).catch(() => {}));
  return res;
}

/** The build files a shell names (its first-load chunks and styles). */
const filesOf = (html) => [...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&")))];

/**
 * Pages: the kept shell at once (every route serves the same one), and the network's copy behind it. The
 * copy is kept only when it is this version's (every file it names is in this version's cache): a newer
 * build's shell belongs to its own worker, which the page registers when /version.json names it, and the
 * "New version ready" toast offers. Nothing kept yet (the first visit): the network.
 */
async function shellFirst(event) {
  const cache = await caches.open(SHELL);
  const fromNet = fetch(event.request);
  const keep = fromNet
    .then(async (res) => {
      if (!res.ok || res.type !== "basic" || !isHtml(res)) return;
      // (both copies now, before the page starts reading the body when it is the answer)
      const copy = res.clone();
      const text = res.clone().text();
      const statics = await caches.open(STATIC);
      const found = await Promise.all(filesOf(await text).map((u) => statics.match(u)));
      if (found.length > 0 && found.every(Boolean)) await cache.put(SHELL_KEY, copy);
    })
    .catch(() => {}); // offline, or a deploy blip: the kept shell stays
  event.waitUntil(keep);
  const cached = await cache.match(SHELL_KEY);
  return cached ?? fromNet;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Cross-origin (e621's API and media): not ours to touch.
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/sw.js") return;
  if (request.mode === "navigate") {
    if (NOT_A_PAGE.test(url.pathname) || !(request.headers.get("accept") || "").includes("text/html")) return;
    event.respondWith(shellFirst(event));
    return;
  }
  if (isStatic(url)) event.respondWith(cacheFirst(event));
});
