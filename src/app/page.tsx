/* eslint-disable @next/next/no-html-link-for-pages -- plain links for a visitor without scripts; <Link> is a client component and would add to the first load */
import type { Metadata } from "next";
import { Wordmark } from "@/components/Wordmark";
import { SITE_NAME } from "@/lib/site";

const TITLE = "eLicks21: an unofficial e621 slideshow and following feed";
const DESCRIPTION =
  "An unofficial e621 client: new posts from the artists you follow, For You picks from your favorites, and any feed as a slideshow. Runs in your browser and installs as an app.";

/**
 * `/` is one of the two pages search engines may index (DECISIONS.md "Built: search engines may index"); the rest of
 * the app stays `noindex`. The title stays in the tab until you move to another screen (Shell.tsx).
 */
export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  robots: { index: true, follow: true },
  alternates: { canonical: "/" },
  openGraph: { siteName: SITE_NAME, title: TITLE, description: DESCRIPTION, type: "website", url: "/" },
  twitter: { card: "summary", title: TITLE, description: DESCRIPTION },
};

/**
 * With scripts, the shell's boot sends `/` to /following (keeping a share or launch link's params)
 * and this HTML stays hidden. Without them (a crawler that reads HTML only, a browser with scripts
 * off), it is the page: the signed-out landing's words and plain links.
 */
export default function Page() {
  return (
    <main className="crawl-page">
      <h1>
        <Wordmark />
      </h1>
      <p>An unofficial browser for e621.</p>
      <h2>Follow the artists you love</h2>
      <p>See their new posts first, all in one feed.</p>
      <p>
        <a href="/settings/account">Sign in with e621</a>
        {" · "}
        <a href="/features">See what it does</a>
      </p>
      <p className="crawl-note">Not run by e621. It reads e621 with your own account and key.</p>
    </main>
  );
}
