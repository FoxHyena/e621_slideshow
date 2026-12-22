import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import type { NextConfig } from "next";
import { workerOrigin } from "./src/lib/ib/worker";

const isDev = process.env.NODE_ENV === "development";
// this project's own git only: a copy of the source with no .git inside another repo doesn't take that repo's date
const git = (args: string) =>
  execSync(`git ${args}`, {
    cwd: import.meta.dirname,
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, TZ: "UTC", GIT_CEILING_DIRECTORIES: dirname(import.meta.dirname) },
  })
    .toString()
    .trim();

/**
 * The version Settings shows (owner, 2026-11-28: "Date, automatic"): the day of the deploy's commit,
 * in UTC, as 2026.11.28, so nothing is ever bumped by hand. With no git, the day of the build.
 */
function appVersion(): string {
  try {
    const day = git("log -1 --format=%cd --date=format-local:%Y.%m.%d");
    if (day) return day;
  } catch {
    // no git here (an export of the source): the build's own day
  }
  return new Date().toISOString().slice(0, 10).replaceAll("-", ".");
}
/** The commit's short id, shown beside the version: two deploys on one day differ by it. */
function commitId(): string {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7);
  try {
    return git("rev-parse --short=7 HEAD");
  } catch {
    return "";
  }
}
const version = appVersion();
const commit = commitId();

/** One id per deploy, the same in every build worker: the commit (Vercel's, else git's), else the version. */
function buildId(): string {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 12);
  try {
    const sha = execSync("git rev-parse --short=12 HEAD", { cwd: import.meta.dirname, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    // uncommitted work: the diff itself names the build, so two local builds of different edits differ
    const diff = execSync("git diff HEAD", { cwd: import.meta.dirname, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 << 20 }).toString();
    return diff ? `${sha}-${createHash("sha1").update(diff).digest("hex").slice(0, 8)}` : sha;
  } catch {
    return version;
  }
}

/**
 * The CSP (ENGINEERING.md §9): the page may talk to itself, e621 and (when set) the Inkbunny picture
 * Worker and nothing else, so an injected script can't send the API key anywhere but e621 (the Worker
 * only passes `/img/<file path>` on to Inkbunny's file host, which an <img> could reach anyway). Scripts keep 'unsafe-inline' for Next's inline
 * bootstrap and the link-fragment script (nonces would make every page dynamic; DECISIONS slice 8).
 */
/** The Inkbunny picture Worker (docs/inkbunny/PLAN.md §3): its origin for pictures only, and only when set. */
const ibWorker = workerOrigin(process.env.NEXT_PUBLIC_IB_WORKER);
const ib = ibWorker ? ` ${ibWorker}` : "";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  // the Worker serves pictures only, but Save and the picture probe fetch() them (ENGINEERING §8);
  // the API and website calls are same-origin (/ib)
  `connect-src 'self' https://e621.net${ib}${isDev ? " ws: wss:" : ""}`,
  `img-src 'self' data: blob: https://static1.e621.net${ib}`,
  `media-src 'self' blob: https://static1.e621.net${ib}`,
  "font-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * A post link's preview (DESIGN.md "The link's preview"): these crawlers get the tags in the page's
 * head. Next's own list (`html-bots.js`), copied because setting `htmlLimitedBots` replaces it, plus the
 * chat apps it lacks: Telegram, Bluesky (Cardyb), Mastodon and its kin, Matrix (synapse), Signal, and
 * the embed services.
 */
const PREVIEW_BOTS =
  /[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight|TelegramBot|Bluesky|Cardyb|Mastodon|Pleroma|Akkoma|Misskey|synapse|Signal|Iframely|Embedly/i;

/** The same names for a rewrite's `missing`, whose pattern takes no flags: each letter in both cases. */
const previewBots = PREVIEW_BOTS.source.replace(/\\w|[a-z]/gi, (c) => (c.length > 1 ? c : `[${c.toLowerCase()}${c.toUpperCase()}]`));

const nextConfig: NextConfig = {
  // the e2e server with the announcement's gate on builds beside the ordinary one (playwright.config.ts); unset, the default
  ...(process.env.E6_DIST_DIR ? { distDir: process.env.E6_DIST_DIR } : {}),
  // ... and keeps its own tsconfig, so Next's habit of adding the build folder's types to the file never touches the tracked one
  ...(process.env.E6_TSCONFIG ? { typescript: { tsconfigPath: process.env.E6_TSCONFIG } } : {}),
  // the link preview card reads its font from disk (src/lib/e621/previewCard.tsx)
  outputFileTracingIncludes: { "/post/[id]/card": ["./assets/fonts/Fredoka-SemiBold.ttf"] },
  // A pnpm-workspace.yaml further up the tree would otherwise be picked as the root.
  turbopack: { root: import.meta.dirname },
  // Nothing uses next/image, so its resizer (`/_next/image`, a function that would fetch and resize this site's own paths, `/media/` too) is off.
  images: { unoptimized: true },
  // The dev badge sits on top of the slideshow corner.
  devIndicators: false,
  htmlLimitedBots: PREVIEW_BOTS,
  env: {
    // Settings shows it under the app mark, and with the commit in About; inlined at build time.
    APP_VERSION: version,
    APP_VERSION_LONG: commit ? `${version} · ${commit}` : version,
    // The service worker's cache names and the update check carry it: one per deploy.
    NEXT_PUBLIC_BUILD_ID: buildId(),
    // The "Inkbunny is here" release gate (docs/inkbunny/DECISIONS.md, 2026-12-01): "1" or "0", always defined. An unset
    // NEXT_PUBLIC_ variable is not inlined at all (the bundler would keep a runtime lookup and the sheet's chunk), so it is
    // fixed here: only the exact value 1 is on, and with "0" the bundler folds the gate away and drops the chunk.
    NEXT_PUBLIC_IB_ANNOUNCE: process.env.NEXT_PUBLIC_IB_ANNOUNCE === "1" ? "1" : "0",
  },
  /**
   * e621's own paths, so swapping e621.net for this site in a link opens the same thing here: a post,
   * a pool as a comic, and a search as a launch link (`/?tags=…`; the query comes along by itself).
   */
  async redirects() {
    return [
      { source: "/posts/:id(\\d{1,10})", destination: "/post/:id", permanent: false },
      { source: "/pools/:id(\\d{1,10})", destination: "/comic/:id", permanent: false },
      { source: "/posts", destination: "/", permanent: false },
    ];
  },
  /**
   * The picture viewer's Save (DESIGN.md "A post on its own"): e621's file host lets only e621.net
   * read its files (CORS), so Save asks for the file here, same-origin, and this passes it through.
   * Only e621's own file shape (`/data/ab/cd/<md5>.<ext>`): it proxies nothing else. Owner
   * chose this knowing Vercel's use policy names proxying media (DECISIONS 2026-11-27), and chose
   * "Save video" too, so a video's file (webm, mp4) comes through as well (DECISIONS 2026-11-30).
   * Only this site's own pages may ask (`Sec-Fetch-Site`, which a page can't set): another site's
   * picture or a plain crawler gets the 404, not a file sent through Vercel.
   */
  async rewrites() {
    const beforeFiles = [
      {
        // A post's page runs a function that asks e621, for the preview's tags alone. A browser opening the link (they all say
        // `Sec-Fetch-Dest: document`; chat apps don't) draws the post itself, so it gets a page made at build time: no function, no ask.
        source: "/post/:id",
        has: [{ type: "header" as const, key: "sec-fetch-dest", value: "document" }],
        missing: [{ type: "header" as const, key: "user-agent", value: `.*(?:${previewBots}).*` }],
        destination: "/following",
      },
    ];
    const afterFiles = [
      {
        source: "/media/:a([0-9a-f]{2})/:b([0-9a-f]{2})/:file([0-9a-f]{32}\\.(?:png|jpg|jpeg|gif|webp|webm|mp4))",
        has: [{ type: "header" as const, key: "sec-fetch-site", value: "same-origin" }],
        destination: "https://static1.e621.net/data/:a/:b/:file",
      },
    ];
    return { beforeFiles, afterFiles, fallback: [] };
  },
  async headers() {
    return [
      { source: "/(.*)", headers: [{ key: "Content-Security-Policy", value: csp }] },
      {
        // The Inkbunny pass-through's replies (PLAN §3b) are never a page: sandboxed, nothing loads.
        // Later rules win, so this replaces the page CSP above for /ib.
        source: "/ib/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "sandbox; default-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        // Always asked fresh, so a deploy reaches installed apps on their next check.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
