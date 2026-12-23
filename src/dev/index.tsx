"use client";

/** Dev mode's notes on For You (docs/pred-mode/DEV.md): each post's score taken apart, and what the model believes. Fetched only once it's on. */
import { ChevronDown, Copy, EyeOff, RotateCw } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import type { Post } from "@/lib/e621/types";
import { e6Number } from "@/lib/ib/ids";
import type { SlideQueue } from "@/lib/slideshow/queue";
import { features } from "@/lib/recommend/learn";
import { ARTIST } from "@/lib/recommend/pred/blend";
import type { Did } from "@/lib/recommend/pred/looks";
import { copyText } from "@/screens/actions";
import { setDev } from "@/state/dev";
import { predStore, useKept, useNoted } from "@/state/pred";
import { getRec, learnedOf, type RecState } from "@/state/rec";
import { useStore } from "@/state/store";
import type { Taste } from "@/pred/taste";
import { badge, explain, overview, seen, sharesOf, tagsSay, type Explained, type Seen, type TagsSay, type Weighed } from "./explain";

const num = (n: number) => n.toLocaleString("en");
const pct = (x: number) => `${Math.round(x * 100)}%`;
const two = (x: number) => x.toFixed(2).replace("-", "\u2212");
const signed = (x: number) => (Number(x.toFixed(2)) < 0 ? two(x) : `+${two(Math.abs(x))}`);
const words = (t: string) => (t.startsWith("rating:") ? `rating ${t.slice(7)}` : t.replaceAll("_", " "));

const FROM: Record<string, string> = { candidates: "your tags", popular: "popular posts", twins: "similar people", "old 1": "the best of any age with your tags", "old 2": "older posts by artists you favorite" };
const KIND = { twins: "Here because similar people favorited it", looks: "Here because of what you stop at", try: "A try: the model can\u2019t tell, so it asks" };
const TEAM = { pred: "Pred mode\u2019s pick", today: "Plain For You\u2019s pick", looks: "Picked with looking time", blind: "Picked without looking time" };
const WHERE = { feed: "in the feed", grid: "in the grid", viewer: "full screen", play: "in Play", page: "on its page" };

/** The model as it is now, for a list that kept no working. One map for as long as nothing in it changes. */
let current: { rec: RecState; taste: Taste | null; weights: Map<string, number> } | null = null;
function weightsNow(): Map<string, number> {
  const rec = getRec().store.get();
  const taste = predStore.get().pred?.taste.store.get() ?? null;
  if (current?.rec.fit !== rec.fit || current.rec.overrides !== rec.overrides || current.taste !== taste)
    current = { rec, taste, weights: learnedOf(taste ? { ...rec, profile: taste.profile, fit: taste.fit } : rec) ?? new Map() };
  return current!.weights;
}

function Tags({ of, n = 99 }: { of: readonly Weighed[]; n?: number }) {
  return of.slice(0, n).map(([t, w]) => (
    <span key={t} className="dev-tag" data-down={w < 0 || undefined}>
      {words(t)} <b>{signed(w)}</b>
    </span>
  ));
}

/** The things a score is made of, as lengths. What takes from it is drawn hollow. */
function Bar({ x }: { x: Explained }) {
  const parts = [["taste", x.taste], ["popular", x.popular], ["similar", x.similar], ["looks", x.looks], ["artist", x.artist]] as const;
  // (the most a post could have: 1 for taste, the slider's weight, and half each for the rest)
  const most = 1 + x.weight + (x.pred ? 1 + ARTIST.follow : 0);
  return (
    <span className="dev-bar" aria-hidden>
      {parts.map(([k, v]) => v !== 0 && <span key={k} data-part={k} data-down={v < 0 || undefined} style={{ width: `${(100 * Math.abs(v)) / most}%` }} />)}
    </span>
  );
}

const Row = ({ part, name, v, children }: { part?: string; name: string; v?: number; children: ReactNode }) => (
  <div className="dev-row">
    <dt data-part={part}>{name}</dt>
    {v !== undefined && <dd className="dev-num">{signed(v)}</dd>}
    <dd>{children}</dd>
  </div>
);

function TagRows({ tags, learned }: { tags: TagsSay; learned: boolean }) {
  return (
    <>
      {tags.up.length > 0 && (
        <Row name="Raised by">
          <Tags of={tags.up} n={12} />
        </Row>
      )}
      {tags.down.length > 0 && (
        <Row name="Lowered by">
          <Tags of={tags.down} n={12} />
        </Row>
      )}
      {tags.without.length > 0 && (
        <Row name="Without">
          <Tags of={tags.without} n={6} />
        </Row>
      )}
      <Row name="Unknown">
        {num(tags.unknown)} of {num(tags.of)} tags mean nothing to the model yet{!learned && ". It hasn\u2019t learned from your favorites, so only matching tags count"}
      </Row>
    </>
  );
}

/** What looking time says of its tags. This post's own look is another row. */
const looksWords = (p: NonNullable<Explained["pred"]>) =>
  p.long || p.pass
    ? `How its tags do with what you stop at and scroll past, from ${num(p.looked)} posts. Trusted ${pct(p.longTrust)} for likes, ${pct(p.passTrust)} for passes`
    : p.looked
      ? `No say yet. From ${num(p.looked)} posts you looked at, it can\u2019t tell yet which tags make you stop`
      : "No say yet. It learns which tags make you stop, and has no looks to go by";

const DID: Record<Did, string> = { open: "opened it", zoom: "zoomed in", pause: "paused on it", back: "went back to it", skip: "skipped it", fav: "favorited it", artist: "went to the artist", save: "saved it", share: "shared it", no: "said not interested", unfav: "took the favorite back" };

function lookWords({ look, said, half, limit, times }: Seen): string {
  const part = look.m === "video" && look.part !== undefined;
  const long = part ? pct(look.part!) : look.ms === undefined ? null : `${(look.ms / 1000).toFixed(1)} s`;
  const from = part ? pct(limit) : `${(limit / 1000).toFixed(1)} s`;
  const took = half ? "Counts as liking it, by half: you opened it and stayed a while" : said === "long" ? "Counts as liking it" : said === "pass" ? "Counts as passing on it" : "Says nothing either way";
  const left = look.away ? ". You left the page open on it, and that time isn\u2019t counted" : "";
  return `${long ? `${long} ` : "Seen "}${WHERE[look.s]}${times > 1 ? `, ${num(times)} looks` : ""}. ${took}${long ? ` (a long look is ${from} here)` : ""}${look.did?.length ? `. You ${look.did.map((d) => DID[d]).join(", ")}` : ""}${left}`;
}

/** All of it. `x` null: a list played back after a reload, which kept its order and nothing else. */
function Breakdown({ post, x, tags, look }: { post: Post; x: Explained | null; tags: TagsSay; look: Seen | null }) {
  return (
    <>
      <dl className="dev-rows">
        {x ? (
          <>
            <Row name="Place">
              {num(x.place)} of {num(x.of)}
              {x.older && " older posts"}. By score alone {num(x.byValue)}{x.mixed && " of the older ones mixed in"}{x.byPlain === null ? ". Plain For You wouldn\u2019t have it: it\u2019s from before the week" : <>; in plain For You {num(x.byPlain)}</>}
            </Row>
            {(x.kind || x.team) && <Row name="Why">{[x.kind && KIND[x.kind], x.team && TEAM[x.team]].filter(Boolean).join(". ")}</Row>}
            <Row part="taste" name="Taste" v={x.taste}>
              Fits you better than {pct(x.taste)} of the {x.mixed && "older "}posts found (its tags&rsquo; weights add up to {signed(x.tags.sum)})
            </Row>
            <Row part="popular" name="Popular" v={x.popular}>
              {num(post.stats.fav_count)} favorites, ahead of {pct(x.quality)} of posts its age{x.weight !== 1 && `, times ${two(x.weight)}`}
            </Row>
            {x.pred && (
              <>
                <Row part="similar" name="Similar people" v={x.similar}>
                  {x.pred.trust > 0 ? `${num(x.pred.similar)} of them have it. Trusted ${pct(x.pred.trust)}` : "Not trusted yet, so they don\u2019t count"}
                </Row>
                <Row part="looks" name="Looking time" v={x.looks}>
                  {looksWords(x.pred)}
                </Row>
                {x.artist !== 0 && (
                  <Row part="artist" name="Artist" v={x.artist}>
                    {x.artist > 0 ? "You follow them" : "You snoozed them"}
                  </Row>
                )}
              </>
            )}
          </>
        ) : (
          <Row name="Score">Not kept: it was ranked in an earlier list</Row>
        )}
        <TagRows tags={tags} learned={x?.learned ?? true} />
        {x?.pred?.long && x.pred.long.up.length > 0 && (
          <Row name="You stop at">
            <Tags of={x.pred.long.up} n={6} />
          </Row>
        )}
        {x?.pred?.pass && x.pred.pass.up.length > 0 && (
          <Row name="You pass on">
            <Tags of={x.pred.pass.up.map(([t, w]) => [t, -w])} n={6} />
          </Row>
        )}
        {x?.from && <Row name="Found by">{FROM[x.from] ?? x.from}</Row>}
        <Row name="This post">{look ? lookWords(look) : "You haven\u2019t looked at it, or not long enough to keep"}</Row>
      </dl>
      <button type="button" className="btn-tonal" data-size="compact" onClick={() => void copyText(JSON.stringify(bare(post, x, tags, look), null, 1), "Copied the breakdown")} data-testid="dev-copy">
        <Copy aria-hidden className="state-icon" />
        Copy
      </button>
    </>
  );
}

/** What Copy takes: the numbers, to paste somewhere and think about. */
const bare = (post: Post, x: Explained | null, tags: TagsSay, look: Seen | null) => ({
  post: e6Number(post.id),
  favorites: post.stats.fav_count,
  uploaded: post.created_at,
  ...x,
  tags: { ...tags, sum: round(tags.sum), up: tags.up.map(short), down: tags.down.map(short), without: tags.without.map(short) },
  look: look && { ...look.look, said: look.said },
});
const round = (x: number) => Math.round(x * 1000) / 1000;
const short = ([t, w]: Weighed) => `${t} ${signed(w)}`;

export function DevNote({ post, as, q }: { post: Post; as: "card" | "tile" | "info"; q: SlideQueue }) {
  return as === "tile" ? <Badge post={post} q={q} /> : <Note post={post} as={as} q={q} />;
}

function Badge({ post, q }: { post: Post; q: SlideQueue }) {
  const x = badge(q, post);
  return x ? (
    <span className="dev-badge" aria-hidden data-testid="dev-badge">
      <b>{num(x.place)}</b> {two(x.value)}
    </span>
  ) : null;
}

function Note({ post, as, q }: { post: Post; as: "card" | "info"; q: SlideQueue }) {
  const pred = useStore(predStore, (s) => s.pred);
  const looks = useKept(pred?.log, (k) => k?.looks);
  const [open, setOpen] = useState(false);
  useNoted(post.id, open);
  const x = explain(q, post);
  const tags = x?.tags ?? tagsSay(features(post), weightsNow(), q.shares ?? sharesOf(q.posts));
  const all = () => <Breakdown post={post} x={x} tags={tags} look={looks ? seen(looks, e6Number(post.id)) : null} />;
  if (as === "info")
    return (
      <section className="info-kind dev-info" aria-label="Dev mode" data-testid="dev-info">
        <h3 className="info-label">Dev mode{x && `: score ${two(x.value)}`}</h3>
        {all()}
      </section>
    );
  return (
    // (the picture's own taps, a like or the viewer, are not meant here)
    <div className="dev-note" data-open={open || undefined} onClick={(e) => e.stopPropagation()} data-testid="dev-note">
      <button type="button" className="dev-head" aria-expanded={open} aria-label={`${open ? "Close" : "Open"} the score breakdown`} onClick={() => setOpen((o) => !o)}>
        <span className="dev-line">
          {x ? (
            <>
              <b>#{num(x.place)}</b> {two(x.value)}
              <span className="dev-sum">{pct(x.taste)} fit</span>
              <Bar x={x} />
            </>
          ) : (
            noScore(q)
          )}
          <ChevronDown aria-hidden />
        </span>
        {!open && (
          <span className="dev-line dev-tags">
            <Tags of={tags.up} n={3} />
            <Tags of={tags.down} n={1} />
          </span>
        )}
      </button>
      {open && <div className="dev-body">{all()}</div>}
    </div>
  );
}

/** Kept from before this ranking: on its own after a reload, or above what this one adds. */
const noScore = (q: SlideQueue) => ("inside" in q || predStore.get().pred ? "From an earlier list, no score" : "No score after a reload");

const COPY_POSTS = 50;

/** `here`: the list on show, new each time it changes. */
export function DevPanel({ here, onRank }: { here: { q: SlideQueue }; onRank: () => void }) {
  const { q } = here;
  const [open, setOpen] = useState(false);
  const o = useMemo(() => overview(here.q), [here]);
  const pred = useStore(predStore, (s) => s.pred);
  const yes = Object.keys(useKept(pred?.log, (k) => k?.yes) ?? {}).length;
  const copy = () =>
    copyText(
      JSON.stringify({ overview: o && { ...o, up: o.up.map(short), down: o.down.map(short), pred: o.pred && { ...o.pred, looks: o.pred.looks && { n: o.pred.looks.n, nos: o.pred.looks.nos, sure: o.pred.looks.sure } } }, posts: q.posts.slice(0, COPY_POSTS).map((p) => { const x = explain(q, p); return bare(p, x, x?.tags ?? tagsSay(features(p), weightsNow(), q.shares ?? sharesOf(q.posts)), null); }) }),
      `Copied the first ${Math.min(COPY_POSTS, q.posts.length)} posts`,
    );
  return (
    <section className="dev-top" aria-label="Dev mode" data-testid="dev-top">
      <button type="button" className="dev-head" aria-expanded={open} onClick={() => setOpen((v) => !v)} data-testid="dev-top-open">
        <span className="dev-line">
          <b>Dev mode</b>
          <span className="dev-sum">{o ? `${num(o.found)} posts ranked` : "No scores after a reload"}</span>
          <ChevronDown aria-hidden />
        </span>
      </button>
      {open && (
        <div className="dev-body">
          {o ? (
            <dl className="dev-rows">
              <Row name="Found by">
                {Object.entries(o.from)
                  .map(([k, n]) => `${FROM[k] ?? k} ${num(n)}`)
                  .join(", ")}
              </Row>
              <Row name={`First ${num(o.first)}`}>
                {o.kinds.tags} for your tags{o.pred && `, ${o.kinds.twins} for similar people, ${o.kinds.looks} for looking time, ${o.kinds.try} tries`}
              </Row>
              <Row part="taste" name="Likes">
                <Tags of={o.up} />
              </Row>
              <Row name="Dislikes">{o.down.length ? <Tags of={o.down} /> : "Nothing yet"}</Row>
              <Row part="popular" name="Popular">
                Counts {two(o.weight)} times as much as taste{o.pred ? ". Tune sets it, and Pred mode takes a quarter of that this week, half for older posts" : " (Taste or popular, in Tune)"}
              </Row>
              {o.pred && (
                <>
                  <Row part="similar" name="Similar people">
                    {o.pred.trust > 0 ? `Trusted ${pct(o.pred.trust)}. ${num(o.pred.agreed)} posts from them` : "Not trusted yet: too little of what they agree on was a favorite of yours"}
                  </Row>
                  <Row part="looks" name="Looking time">
                    {o.pred.looks?.n ? `Learned from ${num(o.pred.looks.n)} posts, ${num(o.pred.looks.nos)} not interested. ` : "Nothing learned yet. "}
                    Trusted {pct(o.pred.longTrust)} for likes, {pct(o.pred.passTrust)} for passes
                  </Row>
                  <Row name="Saved, shared">{yes ? `${num(yes)} ${yes === 1 ? "post" : "posts"}, each as good as a favorite` : "None since Pred mode was on"}</Row>
                  <Row part="artist" name="Artists">
                    One you follow adds {two(ARTIST.follow)}, one you snoozed takes {two(-ARTIST.snooze)}
                  </Row>
                </>
              )}
            </dl>
          ) : (
            <p className="dev-say">This list came back after a reload, in its order but without its scores.</p>
          )}
          <div className="dev-acts">
            <button type="button" className="btn-tonal" data-size="compact" onClick={onRank} data-testid="dev-rank">
              <RotateCw aria-hidden className="state-icon" />
              Rank again
            </button>
            <button type="button" className="btn-tonal" data-size="compact" onClick={() => void copy()} data-testid="dev-copy-all">
              <Copy aria-hidden className="state-icon" />
              Copy the top {COPY_POSTS}
            </button>
            <button type="button" className="btn-tonal" data-size="compact" onClick={() => setDev(false)} data-testid="dev-hide">
              <EyeOff aria-hidden className="state-icon" />
              Hide notes
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
