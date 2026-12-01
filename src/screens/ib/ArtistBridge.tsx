"use client";

/**
 * An Inkbunny artist's e621 side (docs/inkbunny/UX.md §17, PLAN P11): "Also on e621 as x" when e621
 * links the artist (or you said yes), a question for a guess by name, and nothing when there is no such
 * artist on e621 or you said no. One request, cached a week (`bridgeArtist`), asked in e621's
 * background lane; it never holds the page.
 */
import { ChevronRight, User } from "lucide-react";
import { useEffect, useState } from "react";
import { isAbort } from "@/lib/e621/client";
import { artistLabel } from "@/lib/feed/format";
import { artistScreen } from "@/nav/postLinks";
import { getNav } from "@/nav/history";
import { artistLinkFor, confirmArtist, declineArtist, type ArtistLink } from "@/lib/ib/artistLink";

const label = (tag: string) => artistLabel({ ib: undefined, uploader_name: undefined }, tag);

export function IbArtistBridge({ name }: { name: string }) {
  const [got, setGot] = useState<{ name: string; link: ArtistLink } | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    artistLinkFor(name, undefined, { signal: ctl.signal }).then(
      (link) => setGot({ name, link }),
      (e: unknown) => {
        if (!isAbort(e)) setGot({ name, link: { kind: "none" } });
      },
    );
    return () => ctl.abort();
  }, [name]);
  const link = got?.name === name ? got.link : null;
  if (!link || link.kind === "none") return null;
  const open = (e6: string) => getNav().push({ screen: artistScreen("e6", e6), play: null });

  if (link.kind === "match")
    return (
      <div className="list-group ib-bridge" data-testid="ib-artist-bridge">
        <button type="button" className="list-row" onClick={() => open(link.name)} data-testid="ib-artist-e621">
          <span className="row-well" aria-hidden>
            <User />
          </span>
          <span className="row-text">
            <b>Also on e621 as {label(link.name)}</b>
            <small>Open their e621 page</small>
          </span>
          <ChevronRight aria-hidden className="row-chev" />
        </button>
      </div>
    );

  // a guess by name, or the e621 artists that link this name: asked first, never believed (UX §17)
  const one = link.names.length === 1;
  const answer = (e6: string | null) => {
    if (e6) {
      confirmArtist(name, e6);
      setGot({ name, link: { kind: "match", name: e6 } });
    } else {
      declineArtist(name);
      setGot({ name, link: { kind: "none" } });
    }
  };
  return (
    <div className="list-group ib-bridge" data-testid="ib-artist-ask" role="group" aria-label="Is this artist on e621?">
      <div className="list-row ib-bridge-ask">
        <span className="row-well" aria-hidden>
          <User />
        </span>
        <span className="row-text">
          <b>{one ? `Same artist as ${label(link.names[0])} on e621?` : "Which artist is this on e621?"}</b>
          <small>
            {!one
              ? "These e621 artists link to this Inkbunny page."
              : link.names[0].toLowerCase() === name.toLowerCase()
                ? "Inkbunny and e621 both use this name."
                : `On e621 this name leads to ${label(link.names[0])}.`}
          </small>
        </span>
        <span className="ib-bridge-btns">
          {link.names.map((n) => (
            <button key={n} type="button" className="btn-tonal" data-size="compact" onClick={() => answer(n)} data-testid="ib-artist-yes">
              {one ? "Yes" : label(n)}
            </button>
          ))}
          <button type="button" className="btn-tonal" data-size="compact" onClick={() => answer(null)} data-testid="ib-artist-no">
            {one ? "No" : "None"}
          </button>
        </span>
      </div>
    </div>
  );
}
