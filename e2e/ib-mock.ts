import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page, Request } from "@playwright/test";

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
}

export interface IbMock {
  /** every call to `/ib/api/*`, by script */
  calls: { script: string; fields: Record<string, string> }[];
  /** what the next calls answer instead (a status and body), until cleared */
  override: ((script: string) => { status: number; body: unknown } | null) | null;
}

function submission(s: IbMockSub) {
  const files = Array.from({ length: s.pages ?? 1 }, (_, n) => ({
    file_url_screen: `${M}/files/screen/1/${s.id}_${n}.png`,
    file_url_full: `${M}/files/full/1/${s.id}_${n}.png`,
    screen_size_x: "800",
    screen_size_y: "600",
    full_size_x: "1600",
    full_size_y: "1200",
    mimetype: s.mime ?? "image/png",
    submission_file_order: String(n),
    full_file_md5: `md5${s.id}${n}`,
    thumbnail_url_huge_noncustom: `${M}/thumbnails/huge/1/${s.id}_${n}.png`,
    thumb_huge_noncustom_x: "300",
    thumb_huge_noncustom_y: "225",
  }));
  return {
    submission_id: String(s.id),
    username: s.artist ?? "Some_Artist",
    title: `Made-up ${s.id}`,
    create_datetime: "2026-11-29 22:51:15.375861+00",
    last_file_update_datetime: "2026-11-29 22:51:15.375861+00",
    rating_id: String(s.rating ?? 0),
    favorite: "f",
    favorites_count: "3",
    hidden: "f",
    friends_only: "f",
    guest_block: "f",
    pagecount: String(files.length),
    keywords: [{ keyword_name: "red fox" }],
    files,
    user_icon_url_large: `${M}/usericons/large/1/someone.png`,
  };
}

export const ibSubs = (n: number, from = 9000): IbMockSub[] => Array.from({ length: n }, (_, i) => ({ id: from - i }));

export async function mockInkbunny(page: Page, subs: IbMockSub[] = ibSubs(30)): Promise<IbMock> {
  const mock: IbMock = { calls: [], override: null };
  const png = readFileSync(join(__dirname, "fixtures/img.png"));
  const webm = readFileSync(join(__dirname, "fixtures/clip.webm"));
  const fields = (r: Request) => Object.fromEntries(new URLSearchParams(r.postData() ?? ""));

  await page.route(/\/ib\/api\/(\w+)\.php$/, async (route) => {
    const script = /\/api\/(\w+)\.php$/.exec(route.request().url())![1];
    const f = fields(route.request());
    mock.calls.push({ script, fields: f });
    const o = mock.override?.(script);
    if (o) return route.fulfill({ status: o.status, contentType: "application/json", body: JSON.stringify(o.body) });
    const reply = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (script === "login") return reply({ sid: "guest-sid", user_id: "0" });
    if (script === "userrating") return reply({ sid: f.sid });
    if (script === "username_autosuggest") return reply({ results: [{ id: "77", value: f.username }] });
    if (script === "search") {
      const page = Number(f.page ?? 1);
      const list = f.username ? subs.filter((s) => (s.artist ?? "Some_Artist").toLowerCase() === f.username.toLowerCase()) : subs;
      const slice = list.slice((page - 1) * 100, page * 100);
      return reply({ sid: f.sid, rid: "rid1", page: String(page), pages_count: String(Math.max(1, Math.ceil(list.length / 100))), submissions: slice.map((s) => ({ submission_id: String(s.id) })) });
    }
    if (script === "submissions") {
      const want = new Set((f.submission_ids ?? "").split(","));
      return reply({ sid: f.sid, submissions: subs.filter((s) => want.has(String(s.id))).map(submission) });
    }
    return route.fulfill({ status: 404, body: "" });
  });
  await page.route(`${IB_WORKER}/img/**`, (route) =>
    route.request().url().endsWith(".webm") || route.request().url().endsWith(".mp4")
      ? route.fulfill({ status: 200, contentType: "video/webm", body: webm })
      : route.fulfill({ status: 200, contentType: "image/png", body: png }),
  );
  return mock;
}

/** Turn Inkbunny on for this profile before the app loads (the Sources switch, ENGINEERING §6). */
export async function ibOn(page: Page) {
  await page.addInitScript(() => localStorage.setItem("e6ss:v1:sources", JSON.stringify({ e6: true, ib: true })));
}
