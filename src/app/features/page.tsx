/* eslint-disable @next/next/no-html-link-for-pages -- plain links for a visitor without scripts; <Link> is a client component and would add to the first load */
import type { Metadata } from "next";
import { Wordmark } from "@/components/Wordmark";
import { SITE_NAME } from "@/lib/site";
import { FEATURE_GROUPS, featureHref } from "@/screens/featuresData";

// The share title and line are the owner-locked ones (DESIGN.md "The features page", "The link's
// preview"); the tab's title adds what the app is, for search (DECISIONS.md "Built: search engines may index").
const SHARE_TITLE = "What’s inside eLicks21";
const LEDE = "An unofficial browser for e621. This is what it does.";
const DESCRIPTION =
  "What eLicks21, an unofficial e621 client, does: a feed of the artists you follow, For You, artist suggestions, a slideshow in five styles, comics, ratings and blacklist, and an installable app.";

export const metadata: Metadata = {
  title: { absolute: `${SHARE_TITLE}: an unofficial e621 client` },
  description: DESCRIPTION,
  robots: { index: true, follow: true },
  alternates: { canonical: "/features" },
  openGraph: { siteName: SITE_NAME, title: SHARE_TITLE, description: LEDE, type: "website", url: "/features" },
  twitter: { card: "summary", title: SHARE_TITLE, description: LEDE },
};

/**
 * The shell draws the features page (src/screens/Features.tsx) and this HTML stays hidden. Without
 * scripts it is the page: the same head and rows from the same list, each row a plain link.
 */
export default function Page() {
  return (
    <main className="crawl-page">
      <p>
        <a href="/">
          <Wordmark />
        </a>
      </p>
      <h1>What’s inside</h1>
      <p>{LEDE}</p>
      {FEATURE_GROUPS.map(([label, rows]) => (
        <section key={label}>
          <h2>{label}</h2>
          <ul>
            {rows.map(({ title, line, go }) => (
              <li key={title}>
                {go ? <a href={featureHref(go)}>{title}</a> : <b>{title}</b>}: {line}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
