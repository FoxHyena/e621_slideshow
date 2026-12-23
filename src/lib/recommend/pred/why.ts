/** Why a post is in Pred mode's list, for its card's marks and Post info: only what isn't "the tags you favorite". */
import type { Post } from "../../e621/types";
import { features } from "../learn";
import { firstShown, notTaste } from "../weights";
import type { LooksFit } from "./model";

/** `twins`: people with your taste have it. `try`: the model can't tell, so it asks. `looks`: what you stop at. */
export type Kind = "twins" | "try" | "looks";
export interface Why {
  kind: Kind;
  /** the tags to name (`looks`), else none */
  tags: string[];
}

/** What each part of a post's value (blend.ts) adds above the usual: the one that adds most, or null for your favorites' tags. */
export function kindOf(p: { taste: number; twins: number; looks: number }): Kind | null {
  const taste = p.taste - 0.5;
  if (p.twins > Math.max(0, taste, p.looks)) return "twins";
  return p.looks > Math.max(0, taste) ? "looks" : null;
}

/** Tells why, by post. The same answer each time, so a card isn't drawn again for it. */
export function whyOf(kinds: ReadonlyMap<number, Kind>, looks: LooksFit | null, idOf: (p: Pick<Post, "id">) => number): (p: Post) => Why | null {
  const said = new Map<number, Why>();
  const long = new Map(looks?.long);
  return (p) => {
    const id = idOf(p);
    const kind = kinds.get(id);
    if (!kind) return null;
    let w = said.get(id);
    if (w?.kind !== kind) {
      const tags =
        kind === "looks"
          ? firstShown(
              p,
              features(p)
              .filter((t) => (long.get(t) ?? 0) > 0 && !notTaste(t) && !t.startsWith("rating:"))
              .sort((a, b) => long.get(b)! - long.get(a)!),
              2,
            )
              // (a second that counts far less is likely on every post you see)
              .filter((t, _, [first]) => long.get(t)! >= long.get(first)! / 2)
          : [];
      if (kind === "looks" && !tags.length) return null;
      w = { kind, tags };
      said.set(id, w);
    }
    return w;
  };
}
