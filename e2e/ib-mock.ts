import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test as base, type Page, type Request } from "@playwright/test";

/**
 * A synthetic Inkbunny behind the app's own `/ib/**` routes, and the picture Worker
 * (docs/inkbunny/ENGINEERING.md §9). No real art, made-up names; the dev server runs with `IB_OFF=1`,
 * so a call this misses answers "off" instead of reaching Inkbunny.
 */
export const IB_WORKER = "https://ib-worker.test";
const M = "https://sf.ib.metapix.net";

export interface IbMockSub {
  id: number;
  artist?: string;
  rating?: 0 | 1 | 2;
  pages?: number;
  mime?: string;
  /** in the artist's Scraps rather than their Gallery */
  scraps?: boolean;
  favs?: number;
  /** how long ago it was posted, for Popular's `dayslimit` (default: today) */
  ageDays?: number;
  keywords?: string[];
  /** no picture for a guest, or only for friends */
  blocked?: "guest" | "friends";
  /** hidden by Inkbunny: to a visitor it isn't there (S1h) */
  hidden?: boolean;
  /** Inkbunny types it a Comic (`type_name`) */
  comic?: boolean;
  /** BBCode, shown only when a call asks for descriptions (`show_description=yes`) */
  description?: string;
  /** a title (default `Made-up <id>`) */
  title?: string;
  /** the file hashes of each page (32 hex digits; default: not hashes, so the bridge has nothing to look up) */
  md5?: string[];
  /**
   * In the signed-in inbox (S2b), added `unread` days ago (a fraction is fine), or at exactly this time as
   * Inkbunny writes it (`2026-11-29 22:51:15.37581+00`, 4 to 6 fraction digits). Without it the submission isn't unread.
   */
  unread?: number | string;
  /** its file changed after it was posted: `last_file_update_datetime` is a day later than `create_datetime` (S2b) */
  updated?: boolean;
}

export interface IbMock {
  /** every call to `/ib/api/*`, by script */
  calls: { script: string; fields: Record<string, string> }[];
  /** what the next calls answer instead (a status and body), until cleared */
  override: ((script: string) => { status: number; body: unknown } | null) | null;
  /** milliseconds an API call waits before it answers */
  apiDelay: ((script: string, fields: Record<string, string>) => number) | null;
  /** the users `username_autosuggest` knows (null: every name exists, with the id 77) */
  users: { id: string; value: string; icon?: string }[] | null;
  /** the keywords `search_autosuggest` offers, with their counts */
  keywords: { value: string; count: number }[];
  /** what a user favorited: `favs_user_id` -> submission ids */
  favorites: Record<string, number[]>;
  /** every picture the fake Worker was asked for (its URL), so a test can say which files a screen used (S1h) */
  images: string[];
  /** a picture path (substring) the fake Worker refuses with a 500, until cleared (S1h) */
  failImage: string | null;
  /** the members `login` knows, by name: their (made-up) password (S2a) */
  accounts: Record<string, string>;
  /** what `/ib/web/login` answers: `ok` (a session), a website cause, `busy`, or `off` (S2a) */
  web: "ok" | "robot" | "refused" | "changed" | "busy" | "off";
  /** every call to `/ib/web/*`: its path and fields (S2a) */
  webCalls: { path: string; fields: Record<string, string> }[];
  /** member sids Inkbunny holds: `search` and the rest answer error 2 to a member sid not in it (S2a) */
  live: Set<string>;
  /** milliseconds a login waits before it answers (the sheet's busy state, S2a) */
  loginDelay: number;
  /** the next searches that carry a `rid` answer error 4 (an expired search) and forget it, this many times (S2b) */
  expireRids: number;
  /** what `/ib/web/fav` answers (S2c): `ok` (and the favorite is made), `rotate` (ok, with a resealed session), a website cause, `busy`, or `off` (503) */
  fav: "ok" | "rotate" | "friends-only" | "signed-out" | "robot" | "refused" | "changed" | "busy" | "off";
  /** milliseconds a heart waits before it answers (S2c) */
  favDelay: number;
  /** the submissions the member has favorited through `/ib/web/fav` (S2c): `favorite: "t"` on them */
  faved: Set<number>;
  /** who the member watches, as `api_watchlist` lists them (S2c); a watch or unwatch through `/ib/web/watch` that works changes it */
  watches: { id: string; name: string }[];
  /** what `/ib/web/watch` answers: `ok` (the watch list changes), a website cause, `busy`, or `off` (503) */
  watch: "ok" | "signed-out" | "robot" | "refused" | "changed" | "busy" | "off";
  /** milliseconds a watch waits before it answers */
  watchDelay: number;
  /** Inkbunny's suggested members after a watch that asks for them (made-up names; icons on the picture host) */
  suggested: { name: string; icon: string }[];
  /** change each submission as Inkbunny sends it (drop a field, break one) before the reply goes out: the worst-case runs of Phase 5 */
  mutate: ((sub: Record<string, unknown>) => void) | null;
}

/** The made-up member the mock signs in, and its made-up password (S2a). Never a real one. */
export const IB_TEST_USER = "some_one";
export const IB_TEST_PASSWORD = "test-password-not-real";

/** Inkbunny's time format, `ageDays` ago. */
const when = (ageDays: number) => new Date(Date.now() - ageDays * 86_400_000 - 60_000).toISOString().replace("T", " ").replace("Z", "+00");

/** The inbox time of a mock submission: `unread` as Inkbunny writes it (five fraction digits, a trailing zero dropped by it). */
const unreadAt = new WeakMap<IbMockSub, string>();
export const unreadTime = (s: IbMockSub): string => {
  if (typeof s.unread === "string") return s.unread;
  // made once, so the same submission has the same time on every call (the next submission added is later)
  let t = unreadAt.get(s);
  if (!t) {
    t = `${new Date(Date.now() - (s.unread ?? 0) * 86_400_000).toISOString().replace("T", " ").replace("Z", "")}17+00`;
    unreadAt.set(s, t);
  }
  return t;
};

function submission(s: IbMockSub, describe = false, member = false, faved = false) {
  // as Inkbunny does (3996334, live): the flags describe the submission, and a viewer it won't show it to gets no file URLs
  const unsent = s.blocked === "friends" || (s.blocked === "guest" && !member);
  const files = Array.from({ length: s.pages ?? 1 }, (_, n) => ({
    file_url_screen: unsent ? null : `${M}/files/screen/1/${s.id}_${n}.png`,
    file_url_full: unsent ? null : `${M}/files/full/1/${s.id}_${n}.png`,
    screen_size_x: "800",
    screen_size_y: "600",
    full_size_x: "1600",
    full_size_y: "1200",
    mimetype: s.mime ?? "image/png",
    submission_file_order: String(n),
    full_file_md5: s.md5?.[n] ?? `md5${s.id}${n}`,
    thumbnail_url_huge_noncustom: `${M}/thumbnails/huge/1/${s.id}_${n}.png`,
    thumb_huge_noncustom_x: "300",
    thumb_huge_noncustom_y: "225",
  }));
  return {
    submission_id: String(s.id),
    username: s.artist ?? "Some_Artist",
    title: s.title ?? `Made-up ${s.id}`,
    type_name: s.comic ? "Comic" : "Picture/Pinup",
    ...(describe && s.description ? { description: s.description } : {}),
    create_datetime: when(s.ageDays ?? 0),
    last_file_update_datetime: s.updated ? when((s.ageDays ?? 0) - 1) : when(s.ageDays ?? 0),
    rating_id: String(s.rating ?? 0),
    favorite: faved ? "t" : "f",
    favorites_count: String(s.favs ?? 3),
    hidden: s.hidden ? "t" : "f",
    friends_only: s.blocked === "friends" ? "t" : "f",
    guest_block: s.blocked === "guest" ? "t" : "f",
    pagecount: String(files.length),
    keywords: (s.keywords ?? ["red fox"]).map((keyword_name) => ({ keyword_name })),
    files,
    user_icon_url_large: `${M}/usericons/large/1/someone.png`,
  };
}

export const ibSubs = (n: number, from = 9000): IbMockSub[] => Array.from({ length: n }, (_, i) => ({ id: from - i }));

export async function mockInkbunny(page: Page, subs: IbMockSub[] = ibSubs(30)): Promise<IbMock> {
  const mock: IbMock = {
    calls: [],
    override: null,
    users: null,
    keywords: [],
    favorites: {},
    images: [],
    failImage: null,
    accounts: { [IB_TEST_USER]: IB_TEST_PASSWORD },
    web: "ok",
    webCalls: [],
    live: new Set(),
    loginDelay: 0,
    expireRids: 0,
    fav: "ok",
    favDelay: 0,
    faved: new Set(),
    watches: [],
    watch: "ok",
    watchDelay: 0,
    suggested: [],
    mutate: null,
    apiDelay: null,
  };
  let members = 0;
  /** the searches made with `get_rid=yes`: what each one lists, for the pages asked of it later (S2b) */
  const rids = new Map<string, IbMockSub[]>();
  const png = readFileSync(join(__dirname, "fixtures/img.png"));
  const webm = readFileSync(join(__dirname, "fixtures/clip.webm"));
  const fields = (r: Request) => Object.fromEntries(new URLSearchParams(r.postData() ?? ""));

  await page.route(/\/ib\/api\/(\w+)\.php$/, async (route) => {
    const script = /\/api\/(\w+)\.php$/.exec(route.request().url())![1];
    const f = fields(route.request());
    mock.calls.push({ script, fields: f });
    const o = mock.override?.(script);
    // an undefined body is an empty reply: the app's own server refusing (ENGINEERING §7)
    if (o) return route.fulfill({ status: o.status, contentType: "application/json", body: o.body === undefined ? "" : JSON.stringify(o.body) });
    const reply = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    const wait = mock.apiDelay?.(script, f) ?? 0;
    if (wait) await new Promise((r) => setTimeout(r, wait));
    if (script === "login") {
      if (mock.loginDelay) await new Promise((r) => setTimeout(r, mock.loginDelay));
      if (f.username === "guest") return reply({ sid: "guest-sid", user_id: "0" });
      if (!f.password || mock.accounts[f.username] !== f.password) return reply({ error_code: 0, error_message: "Incorrect username or password" });
      const sid = memberSid(++members);
      mock.live.add(sid);
      return reply({ sid, user_id: "4242", ratingsmask: "11111" });
    }
    if (script === "logout") {
      mock.live.delete(f.sid);
      return reply({ sid: f.sid, logout: "success" });
    }
    // a member sid Inkbunny doesn't hold any more: a session that died
    if (f.sid?.startsWith("member-sid-") && !mock.live.has(f.sid)) return reply({ error_code: 2, error_message: "Invalid Session ID" });
    if (script === "userrating") return reply({ sid: f.sid });
    if (script === "username_autosuggest") {
      const t = (f.username ?? "").toLowerCase();
      const users = mock.users ?? [{ id: "77", value: f.username }];
      return reply({ results: users.filter((u) => u.value.toLowerCase().startsWith(t)).map((u) => ({ id: u.id, value: u.value, icon: u.icon ?? "", info: "", singleword: u.value, searchterm: u.value })) });
    }
    if (script === "search_autosuggest") {
      const t = (f.keyword ?? "").toLowerCase();
      return reply({ results: mock.keywords.filter((k) => k.value.toLowerCase().includes(t)).map((k) => ({ id: "0", value: k.value, info: `${k.count} submissions`, singleword: k.value, searchterm: k.value })) });
    }
    if (script === "search") {
      const page = Number(f.page ?? 1);
      let list = subs;
      if (f.rid) {
        // an expired search (error 4), or one this mock never made, is gone
        const gone = mock.expireRids > 0 || !rids.has(f.rid);
        if (mock.expireRids > 0) mock.expireRids--;
        if (gone) {
          rids.delete(f.rid);
          return reply({ error_code: 4, error_message: "Invalid or expired request ID" });
        }
        list = rids.get(f.rid)!;
      } else {
        if (f.username) list = list.filter((s) => (s.artist ?? "Some_Artist").toLowerCase() === f.username.toLowerCase());
        if (f.scraps === "only") list = list.filter((s) => s.scraps);
        else if (f.scraps === "no") list = list.filter((s) => !s.scraps);
        if (f.favs_user_id) list = (mock.favorites[f.favs_user_id] ?? []).flatMap((id) => list.filter((s) => s.id === id));
        // Both lists favorites by upload date (S4, PLAN P8): newest posted first, whatever the order they were favorited in
        if (f.favs_user_id && f.orderby === "create_datetime") list = [...list].sort((x, y) => (x.ageDays ?? 0) - (y.ageDays ?? 0));
        if (f.dayslimit) list = list.filter((s) => (s.ageDays ?? 0) <= Number(f.dayslimit));
        // a file's MD5, looked for alone (the site switch)
        if (f.md5 === "yes") list = list.filter((s) => s.md5?.includes(f.text));
        else if (f.text) list = list.filter((s) => (s.keywords ?? ["red fox"]).some((k) => k.toLowerCase().includes(f.text.toLowerCase())));
        if (f.orderby === "favs") list = [...list].sort((a, b) => (b.favs ?? 3) - (a.favs ?? 3));
        // the signed-in inbox (S2b): what the account hasn't read, newest added first; a guest has none
        if (f.unread_submissions === "yes") {
          list = f.sid?.startsWith("member-sid-") ? list.filter((s) => s.unread !== undefined).sort((a, b) => (unreadTime(b) < unreadTime(a) ? -1 : 1)) : [];
        }
      }
      const rid = f.get_rid === "yes" ? `rid${rids.size + 1}` : (f.rid ?? null);
      if (f.get_rid === "yes" && rid) rids.set(rid, list);
      const per = Number(f.submissions_per_page ?? 100);
      const slice = list.slice((page - 1) * per, page * per);
      return reply({
        sid: f.sid,
        ...(rid ? { rid } : {}),
        page: String(page),
        pages_count: String(Math.max(1, Math.ceil(list.length / per))),
        results_count_all: String(list.length),
        submissions: slice.map((s) => ({ submission_id: String(s.id), ...(s.unread !== undefined ? { unread_datetime: unreadTime(s) } : {}) })),
      });
    }
    if (script === "submissions") {
      const want = new Set((f.submission_ids ?? "").split(","));
      const made = subs.filter((s) => want.has(String(s.id))).map((s) => submission(s, f.show_description === "yes", !!f.sid?.startsWith("member-sid-"), !!f.sid?.startsWith("member-sid-") && mock.faved.has(s.id)));
      if (mock.mutate) made.forEach((m) => mock.mutate!(m as unknown as Record<string, unknown>));
      return reply({ sid: f.sid, submissions: made });
    }
    if (script === "watchlist") {
      return reply({ sid: f.sid, watches: mock.watches.map((w) => ({ user_id: w.id, username: w.name })) });
    }
    return route.fulfill({ status: 404, body: "" });
  });
  // the website half of a sign-in (S2a): the name and password in, `{ result }` and a sealed session out
  await page.route(/\/ib\/web\/(login|fav|watch|logout)$/, async (route) => {
    const path = /\/web\/(\w+)$/.exec(route.request().url())![1];
    const f = fields(route.request());
    mock.webCalls.push({ path, fields: f });
    const reply = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "fav") {
      if (mock.favDelay) await new Promise((r) => setTimeout(r, mock.favDelay));
      if (mock.fav === "off") return reply({ result: "off" }, 503);
      if (mock.fav === "ok" || mock.fav === "rotate") {
        const id = Number(f.submission_id);
        if (f.action === "add") {
          mock.faved.add(id);
          mock.favorites["4242"] = [id, ...(mock.favorites["4242"] ?? []).filter((x) => x !== id)];
        } else {
          mock.faved.delete(id);
          mock.favorites["4242"] = (mock.favorites["4242"] ?? []).filter((x) => x !== id);
        }
        return reply(mock.fav === "rotate" ? { result: "ok", session: "sealed-session-2" } : { result: "ok" });
      }
      return reply({ result: mock.fav });
    }
    if (path === "watch") {
      if (mock.watchDelay) await new Promise((r) => setTimeout(r, mock.watchDelay));
      if (mock.watch === "off") return reply({ result: "off" }, 503);
      if (mock.watch === "busy") return reply({ result: "busy" }, 429);
      if (mock.watch !== "ok") return reply({ result: mock.watch });
      const rest = mock.watches.filter((w) => w.name.toLowerCase() !== f.name.toLowerCase());
      mock.watches = f.mode === "add" ? [...rest, { id: f.user_id, name: f.name }] : rest;
      return reply({ result: "ok", ...(f.mode === "add" && f.suggest === "yes" ? { members: mock.suggested } : {}) });
    }
    if (path !== "login") return reply({ result: "ok" });
    if (mock.loginDelay) await new Promise((r) => setTimeout(r, mock.loginDelay));
    if (!f.password || mock.accounts[f.username] !== f.password) return reply({ result: "refused" });
    if (mock.web === "ok") return reply({ result: "ok", session: "sealed-session-1" });
    return mock.web === "off" ? reply({ result: "off" }, 503) : reply({ result: mock.web });
  });
  await page.route(`${IB_WORKER}/img/**`, (route) => {
    const url = route.request().url();
    mock.images.push(url);
    // the Worker answers a `fetch()` from this app's origin with its CORS header (ENGINEERING §8)
    const headers = { "access-control-allow-origin": "*" };
    if (mock.failImage && url.includes(mock.failImage)) return route.fulfill({ status: 500, headers, body: "" });
    return url.endsWith(".webm") || url.endsWith(".mp4")
      ? route.fulfill({ status: 200, headers, contentType: "video/webm", body: webm })
      : route.fulfill({ status: 200, headers, contentType: "image/png", body: png });
  });
  return mock;
}

/** Turn Inkbunny on for this profile before the app loads (the Sources switch, ENGINEERING §6). */
/** The mock's nth member sid, as long as Inkbunny's own example (86 letters and digits): longer than a guest's. */
/** Like a real one: 86 characters of PHP's session alphabet, comma included (the owner's live sign-ins, 2026-11-30). */
export const memberSid = (n: number) => `member-sid-${n},`.padEnd(86, "Q");

/** Start this profile on a side of the site switch (S5): "e6" is eLicks21, "ib" stInkBunny. The pick the app keeps (`site`). */
export async function siteIs(page: Page, site: "e6" | "ib" | "both") {
  await page.addInitScript((s) => localStorage.setItem("e6ss:v1:site", JSON.stringify(s)), site);
}

/** Pick a side with the switch, as a finger would: a tap, then the bubble. */
export async function pickSite(page: Page, site: "e6" | "ib" | "both") {
  await page.getByTestId("site-switch").click();
  await page.getByTestId(`site-${site}`).click();
}

/** The switch's once-ever welcome toast was said already on this profile (S5): later turn-ons get "Inkbunny turned on" with Undo. */
export async function switchTold(page: Page) {
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:switch-told", "1"));
}

export async function ibOn(page: Page) {
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:sources", JSON.stringify({ e6: true, ib: true })));
}

/**
 * Start this profile already signed in to Inkbunny as the made-up member (S2b): the kept sign-in (`ib-creds`) and
 * a sid the mock holds, with Inkbunny on. Once per profile, so a reload keeps whatever the page changed.
 */
export async function ibSignedIn(page: Page, mock: IbMock, user = IB_TEST_USER, session: string | null = "sealed-session-1") {
  mock.live.add(memberSid(1));
  await ibOn(page);
  // runs in the page, so the sid goes in as an argument
  await page.addInitScript(
    ({ name, sid, session }) => {
      if (sessionStorage.getItem("ib-seeded")) return;
      sessionStorage.setItem("ib-seeded", "1");
      localStorage.setItem("e6ss:v1:ib-creds", JSON.stringify({ username: name, sid, session, userId: "4242" }));
    },
    { name: user, sid: memberSid(1), session },
  );
}

/** Hosts the mocks own: this app, the fake Worker and e621's (e2e/mock.ts). Anything else is a stray request. */
const PORT = Number(process.env.E6_PORT ?? 3621);
const ANNOUNCE_PORT = Number(process.env.E6_ANNOUNCE_PORT ?? PORT + 100);
const OWNED = new RegExp(`^(localhost:(${PORT}|${ANNOUNCE_PORT})|ib-worker\\.test|(static1\\.)?e621\\.net)$`);
const E621 = /(^|\.)e621\.net$/;

/**
 * Watch every request the page makes (O1.1, P1): the hosts it reaches, so a test can say that nothing
 * left for Inkbunny itself (inkbunny.net, *.metapix.net) or any host the mocks don't own.
 */
export function watchHosts(page: Page): { hosts: Set<string>; strangers: () => string[]; e621: URL[] } {
  const hosts = new Set<string>();
  const e621: URL[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.protocol === "http:" || u.protocol === "https:") hosts.add(u.host);
    if (E621.test(u.hostname) && u.hostname !== "static1.e621.net") e621.push(u);
  });
  return { hosts, strangers: () => [...hosts].filter((h) => !OWNED.test(h)), e621 };
}

/**
 * What the bridge asks e621 for on an Inkbunny screen (S3a): a file-hash lookup of the posts shown, an
 * artist by the link it lists, and whether a same-name tag is an artist. Anything else from e621 on an
 * Inkbunny screen is still a stray.
 */
export const isBridgeRequest = (u: URL): boolean =>
  u.pathname === "/artists.json" || u.pathname === "/tags.json" || (u.pathname === "/posts.json" && (u.searchParams.get("tags") ?? "").startsWith("md5:"));

/**
 * What the host check objects to in a set of requested hosts: each stranger, and e621 on an Inkbunny
 * screen unless the test opened e621's side. Empty means the run is clean.
 */
export function hostProblems(hosts: Iterable<string>, allowE621: boolean): string[] {
  const seen = [...hosts];
  const out = seen.filter((h) => !OWNED.test(h)).map((h) => `stranger: ${h}`);
  if (!allowE621) out.push(...seen.filter((h) => E621.test(h)).map((h) => `e621 on an Inkbunny screen: ${h}`));
  return out;
}

/** `hostProblems` for a watched page, the bridge's own asks to e621 set aside (see `isBridgeRequest`). */
export function watchedProblems(w: ReturnType<typeof watchHosts>, allowE621: boolean): string[] {
  const seen = w.e621.some((u) => !isBridgeRequest(u)) ? w.hosts : new Set([...w.hosts].filter((h) => h !== "e621.net"));
  return hostProblems(seen, allowE621);
}

/**
 * `test` with the host check on for every test (O1.1, P1): after each one, nothing was requested from
 * a host the mocks don't own (inkbunny.net and *.metapix.net included, localhost only on this run's own
 * port), and `hosts.e621` says whether e621 was asked: an Inkbunny screen never does, apart from the
 * bridge's own asks (`isBridgeRequest`: `md5:` lookups, `/artists.json`, `/tags.json`; S3a), so a test that
 * opens e621's side says so with `hosts.allowE621()`.
 */
/**
 * Phase 5 (docs/inkbunny/TESTING.md): with `E6_ERRORS=<file>` set, every console error and page error of every
 * test is appended to that file as a JSON line with the test's title, so a run of the shot specs doubles as a
 * "no console errors on any screen" sweep. Off by default; never fails a test.
 */
function logErrors(page: Page, title: string) {
  const file = process.env.E6_ERRORS;
  if (!file) return;
  const add = (kind: string, text: string, url: string) => appendFileSync(file, `${JSON.stringify({ title, kind, text: text.slice(0, 400), url })}\n`);
  page.on("console", (m) => m.type() === "error" && add("console", m.text(), m.location().url));
  page.on("pageerror", (e) => add("pageerror", String(e), ""));
}

export const test = base.extend<{ hosts: { seen: Set<string>; allowE621: () => void } }>({
  hosts: [
    async ({ page }, use, info) => {
      logErrors(page, info.title);
      const w = watchHosts(page);
      let e621 = false;
      await use({ seen: w.hosts, allowE621: () => void (e621 = true) });
      // the bridge's own asks aren't e621 being read on an Inkbunny screen: only another request is
      expect(watchedProblems(w, e621), "a request left for a host it shouldn't").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };
