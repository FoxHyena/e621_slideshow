import type { PostId } from "@/lib/ib/ids";

/** Rows taken out of a list by "Not interested", each remembering what was before it, so Undo puts it back in its place. */
export class Hidden<T> {
  private out = new Map<PostId, { row: T; before: PostId[] }>();

  constructor(private idOf: (row: T) => PostId) {}

  take(rows: readonly T[], id: PostId): T[] {
    const at = rows.findIndex((r) => this.idOf(r) === id);
    if (at < 0) return [...rows];
    this.out.set(id, { row: rows[at], before: rows.slice(0, at).map(this.idOf).reverse() });
    return rows.filter((_, i) => i !== at);
  }

  /** After the nearest post before it that is still there; the front, when none is. Not when `ok` says no: the blacklist may have changed since. */
  back(rows: readonly T[], id: PostId, ok: (row: T) => boolean = () => true): T[] {
    const h = this.out.get(id);
    if (!h || rows.some((r) => this.idOf(r) === id)) return [...rows];
    this.out.delete(id);
    if (!ok(h.row)) return [...rows];
    const place = new Map(rows.map((r, i) => [this.idOf(r), i]));
    const after = h.before.find((b) => place.has(b));
    const at = after === undefined ? 0 : place.get(after)! + 1;
    return [...rows.slice(0, at), h.row, ...rows.slice(at)];
  }
}
