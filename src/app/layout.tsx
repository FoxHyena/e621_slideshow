import type { Metadata, Viewport } from "next";
import { Fredoka } from "next/font/google";
import { preconnect } from "react-dom";
import ClientShell from "@/shell/ClientShell";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { INSTALL_PROMPT_SCRIPT, LINK_FRAGMENT_SCRIPT } from "./link-fragment";
import "./globals.css";

// The rounded voice (DESIGN.md Typography): Fredoka 600 for titles and names, 500 for small labels.
// Downloaded at build time and served from our own origin, so pages make no Google request.
const fredoka = Fredoka({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-fredoka", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_NAME,
  description: "Follow artists on e621 and play their new posts. An unofficial browser for e621.",
  // Every page is hidden from search by default: the app's screens show e621's posts, not ours.
  // `/` and `/features` opt in (DECISIONS.md "Built: search engines may index"); a page's `robots` replaces this one.
  robots: { index: false, follow: false },
  applicationName: "eLicks21",
  icons: {
    icon: [
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/favicon-16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-icon-180.png", sizes: "180x180" }],
  },
  // iPhone's Add to Home Screen: full screen, the short name under the icon.
  appleWebApp: { capable: true, title: "eLicks21", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  // Ground (DESIGN.md "Names and colours"): the browser bar and the launch screen.
  themeColor: "#020F23",
  viewportFit: "cover",
  // No interactiveWidget: iOS ignores it, and Android's default (the keyboard covers, the layout stays)
  // is what we want, since the bottom stack steps aside while a field is focused (globals.css) and
  // "resizes-content" would lay out every 100dvh screen again as the keyboard moves.
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // e621's API (a CORS fetch, so its own connection) and its file host: the connections are open by the
  // time the shell asks for the first page and its pictures.
  preconnect("https://e621.net", { crossOrigin: "anonymous" });
  preconnect("https://static1.e621.net");
  return (
    <html lang="en" className={`h-full ${fredoka.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: LINK_FRAGMENT_SCRIPT + INSTALL_PROMPT_SCRIPT }} />
        {/* the pages' plain HTML (`crawl-page`) shows only without scripts; with them, the app draws the page */}
        <noscript>
          <style>{".crawl-page{display:block}"}</style>
        </noscript>
      </head>
      <body className="min-h-full bg-ground text-neutral-100 antialiased">
        <ClientShell />
        {children}
      </body>
    </html>
  );
}
