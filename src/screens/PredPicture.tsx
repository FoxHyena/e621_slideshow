"use client";

/**
 * Tune's picture of how Pred mode picks (DESIGN.md "Tune", "How Pred mode picks (the card)"): the other card's path, for what Pred
 * mode does its own way. Its numbers are the ranking's own constants, so the picture can't say something the ranking doesn't do.
 */
import { ArrowDownWideNarrow, Eye, Shuffle, Sparkle, UsersRound } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { dateMetatag, type DateFilter } from "@/lib/query/date";
import { recommendedWindow } from "@/lib/query/build";
import { AGREE_FULL, agreed, BLEND, POPULAR } from "@/lib/recommend/pred/blend";
import { ARTIST_MAX, OLD_SHARE, STRETCH, TRY_EVERY, weave } from "@/lib/recommend/pred/mix";
import { firstDay } from "@/lib/recommend/pred/twins";
import { predStore, useKept } from "@/state/pred";
import { getSession } from "@/state/session";
import { useStore } from "@/state/store";
import { PictureCard, Stop } from "./pictureParts";

/** What a post's tags get for what you did, against a favorite's 1. A picture: tonight's mood (mood.ts) has these steps, the rest is near them. */
const DID: { what: string; by: number; of: "taste" | "looks"; says: string }[] = [
  { what: "Favorite, save, share", by: 1, of: "taste", says: "counts most" },
  { what: "Long look", by: 0.5, of: "looks", says: "counts for" },
  { what: "Quick scroll past", by: -0.15, of: "looks", says: "counts a little against" },
  { what: "Not interested", by: -1, of: "looks", says: "counts most against" },
];

/** How many people have a post, and how far that lifts it. */
const PEOPLE = [1, 3, AGREE_FULL];

export type Slot = "new" | "old" | "try";
/** The first two stretches of a list, as mix.ts lays them out: the older ones woven in, and a try at the end of the second. */
export function slots(older: boolean): Slot[] {
  const n = 2 * STRETCH;
  const all = weave<Slot>(Array<Slot>(n).fill("new"), older ? Array<Slot>(n).fill("old") : [], OLD_SHARE).slice(0, n);
  return all.map((s, i) => (i >= STRETCH && (i + 1) % TRY_EVERY === 0 ? "try" : s));
}

/** Popularity's share of Tune's slider for the posts of this Date (blend.ts `popularShare`, which goes by the posts found); older ones mixed in have their own. */
export function popularFor(date: DateFilter, now: number): number {
  const window = dateMetatag(recommendedWindow(date)) ?? "";
  const days = Math.floor(now / 86_400_000) - firstDay(window, now);
  return days <= 8 || /^date:(today|yesterday)$/.test(window) ? POPULAR.week : POPULAR.older;
}
const share = (x: number) => (x === 0.25 ? "a quarter" : x === 0.5 ? "half" : `${Math.round(x * 100)}%`);

export function PredPicture({ on, date, qw }: { on: boolean; date: DateFilter; /** Taste or popular: popular's parts against taste's one */ qw: number }) {
  const remember = useStore(getSession().store, (s) => s.remember);
  const pred = useStore(predStore, (s) => s.pred);
  const looks = useKept(pred?.log, (k) => k?.looks);
  const seen = looks ? new Set(looks.map((l) => l.id)).size : 0;
  // people are looked for only where what is found can be kept (src/pred/index.ts)
  const people = pred ? pred.log.durable : remember;
  // a Date set by hand is kept to
  const older = !dateMetatag(date);
  const [now] = useState(() => Date.now());
  const pop = popularFor(date, now);
  const parts = [
    { name: "Taste", of: "taste", grow: 1 },
    { name: "People", of: "people", grow: people ? BLEND.twins : 0 },
    { name: "Looks", of: "looks", grow: BLEND.long },
    { name: "Popular", of: "popular", grow: qw * pop },
  ];
  return (
    <PictureCard title="How Pred mode picks" testId="pred-picture" hiddenKey="tunePredPictureHidden" folded={!on}>
      <Stop
        k={0}
        Icon={Eye}
        title="What you do"
        note={seen > 0 ? `${seen.toLocaleString("en")} ${seen === 1 ? "post" : "posts"} seen` : "As you browse"}
        text="Each counts for a post&rsquo;s tags, or against them. What counts as long depends on your own looks."
      >
        <div className="pp-did">
          {DID.map((d) => (
            <div key={d.what} data-testid="pp-did">
              <span>{d.what}</span>
              <span className="sr-only">{d.says}</span>
              <span className="b" aria-hidden data-against={d.by < 0 || undefined}>
                <i data-of={d.of} style={{ width: `${Math.abs(d.by) * 50}%` }} />
              </span>
            </div>
          ))}
        </div>
      </Stop>
      <Stop
        k={1}
        Icon={UsersRound}
        title="Similar taste"
        note={people ? "Found on e621" : "Off for now"}
        text={
          people
            ? "People who favorited the same lesser-known posts as you. What several of them have joins the search, even without your tags."
            : remember
              ? "This browser can\u2019t keep who it finds, so Pred mode goes without them."
              : "Finding them needs \u201cRemember on this device\u201d, so Pred mode goes without them."
        }
      >
        {people && (
          <div className="pp-people">
            {PEOPLE.map((n) => (
              <div key={n} data-testid="pp-people">
                <span>{n === 1 ? "1 has it" : `${n} have it`}</span>
                <span className="who" aria-hidden>
                  {Array.from({ length: AGREE_FULL }, (_, i) => (
                    <i key={i} data-on={i < n || undefined} />
                  ))}
                </span>
                <span className="b" aria-hidden>
                  <i style={{ width: `${agreed(n) * 100}%` }} />
                </span>
                <span className="sr-only">{agreed(n) === 0 ? "no lift" : agreed(n) === 1 ? "the most lift" : "some lift"}</span>
              </div>
            ))}
          </div>
        )}
      </Stop>
      <Stop
        k={2}
        Icon={ArrowDownWideNarrow}
        title="The order"
        note="Taste or popular"
        text={
          <span data-testid="pp-order-text">
            {people ? "People and looks each count" : "Looks count"} up to {share(BLEND.long)} as much as taste, once they&rsquo;ve proven right about you. Not interested counts at once.
            {qw > 0 && ` Popular counts ${share(pop)} of what it does in plain For You${older ? `, ${share(POPULAR.older)} for older posts` : ""}.`}
          </span>
        }
      >
        <div className="pp-order" data-testid="pp-order">
          <div className="mx" aria-hidden>
            {parts.map((p) => p.grow > 0 && <i key={p.of} data-of={p.of} style={{ flexGrow: p.grow }} />)}
          </div>
          <div className="pp-key">
            {parts.map((p) => (
              <span key={p.of} data-none={p.grow === 0 || undefined}>
                <i data-of={p.of} aria-hidden />
                {p.name}
              </span>
            ))}
          </div>
        </div>
      </Stop>
      <Stop
        k={3}
        Icon={Shuffle}
        title="The mix"
        note={`${ARTIST_MAX} per artist in ${STRETCH}`}
        text={
          <span data-testid="pp-mix-text">
            {older ? `Up to ${OLD_SHARE * 10} in 10 are from before the last week.` : "You set a Date, so nothing older is mixed in."} Past the first {STRETCH}, 1 in {TRY_EVERY} is something new to try. An artist you pin can come up more.
          </span>
        }
      >
        <div className="pp-slots" aria-hidden style={{ "--n": STRETCH } as CSSProperties} data-testid="pp-slots">
          {slots(older).map((s, i) => (
            <i key={i} data-slot={s} />
          ))}
        </div>
        <div className="pp-key">
          <span>
            <i data-slot="new" aria-hidden />
            {older ? "Last 7 days" : "Your dates"}
          </span>
          {older && (
            <span>
              <i data-slot="old" aria-hidden />
              Older
            </span>
          )}
          <span>
            <i data-slot="try" aria-hidden />
            To try
          </span>
        </div>
      </Stop>
      <Stop
        k={4}
        Icon={Sparkle}
        title="For You"
        note="New every visit"
        text="Posts you&rsquo;ve seen stay out of the next ranking. What you stop at tonight nudges what&rsquo;s further down."
        last
      />
    </PictureCard>
  );
}
