import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePost } from "@/lib/__tests__/fixtures";
import type { Post } from "@/lib/e621/types";
import { e6Id } from "@/lib/ib/ids";
import type { SlideQueue } from "@/lib/slideshow/queue";

let locked = false;
let unlock: () => void = () => {};
vi.mock("@/nav/scroll", async (orig) => ({
  ...(await orig<typeof import("@/nav/scroll")>()),
  isLocked: () => locked,
  whenUnlocked: () =>
    new Promise<void>((go) => {
      unlock = () => {
        locked = false;
        go();
      };
    }),
}));

const { createRegistry } = await import("../feeds");

beforeEach(() => {
  locked = false;
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

type Page = number[] | "end" | string;
/** A queue whose pages are handed out one by one: ids, "end", or a failure's words. */
class Fake implements Partial<SlideQueue> {
  posts: Post[] = [];
  exhausted = false;
  loading = false;
  error: string | null = null;
  failures: NonNullable<SlideQueue["failures"]>[number][] = [];
  stats = {} as SlideQueue["stats"];
  disposed = false;
  rules = 0;
  rehidden = 0;
  asks = 0;
  private wake: (() => void)[] = [];
  constructor(
    private pages: Page[],
    private onChange: () => void = () => {},
  ) {}
  private under: Promise<void> | null = null;
  ensure(i: number): Promise<void> {
    return (this.under ??= this.fill(i).finally(() => (this.under = null)));
  }
  private async fill(i: number): Promise<void> {
    if (this.exhausted || this.error || this.posts.length > i + 1) return;
    this.asks++;
    this.loading = true;
    while (!this.pages.length && !this.disposed) await new Promise<void>((go) => this.wake.push(go));
    this.loading = false;
    if (this.disposed) return;
    const p = this.pages.shift()!;
    if (p === "end") this.exhausted = true;
    else if (typeof p === "string") this.error = p;
    else this.posts = [...this.posts, ...p.map((id) => makePost({ id: e6Id(id) }))];
    this.onChange();
  }
  answer(p: Page) {
    this.pages.push(p);
    this.wake.splice(0).forEach((go) => go());
  }
  dispose() {
    this.disposed = true;
    this.wake.splice(0).forEach((go) => go());
  }
  setRules() {
    this.rules++;
  }
  rehide() {
    this.rehidden++;
  }
  restore(): Post[] {
    return [];
  }
}

function setup(first: Page[] = [[10, 9, 8]]) {
  const made: Fake[] = [];
  const reg = createRegistry();
  const get = (key = "k") =>
    reg.custom(key, (onChange) => {
      const q = new Fake(made.length ? [] : [...first], onChange);
      made.push(q);
      return q as unknown as SlideQueue;
    });
  return { reg, get, made };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const idsOf = (f: { queue: SlideQueue }) => f.queue.posts.map((p) => Number(p.id));

describe("registry.renew", () => {
  it("keeps the list on show until the new one has its first page, then says so once", async () => {
    const { reg, get, made } = setup();
    const old = get();
    await old.queue.ensure(0);
    const g = reg.generation.get();
    const r = reg.renew(old);
    await tick();
    expect(get()).toBe(old);
    expect(reg.generation.get()).toBe(g);
    made[1].answer([11, 10, 9]);
    expect(await r).toEqual({ ok: true });
    expect(reg.generation.get()).toBe(g + 1);
    expect(get()).not.toBe(old);
    expect(idsOf(get())).toEqual([11, 10, 9]);
  });

  it("keeps the old list when the new one fails, and can be asked again", async () => {
    const { reg, get, made } = setup();
    const old = get();
    await old.queue.ensure(0);
    const r = reg.renew(old);
    made[1].answer("e621 is down");
    expect(await r).toEqual({ ok: false, error: "e621 is down" });
    expect(get()).toBe(old);
    const again = reg.renew(old);
    made[2].answer([12]);
    expect(await again).toEqual({ ok: true });
    expect(idsOf(get())).toEqual([12]);
  });

  it("keeps the old list when one side of Both fails that answered for it", async () => {
    const { reg, get, made } = setup();
    const old = get();
    await old.queue.ensure(0);
    const r = reg.renew(old);
    made[1].failures = [{ site: "ib", cause: "unreachable", message: "Inkbunny didn't answer" }];
    made[1].answer([11]);
    expect(await r).toEqual({ ok: false, error: "Inkbunny didn't answer" });
    expect(get()).toBe(old);
  });

  it("a side that had failed already doesn't hold the new list back", async () => {
    const { reg, get, made } = setup();
    const old = get();
    await old.queue.ensure(0);
    made[0].failures = made[0].failures.concat({ site: "ib", cause: "unreachable", message: "x" });
    const r = reg.renew(old);
    made[1].failures = [{ site: "ib", cause: "unreachable", message: "x" }];
    made[1].answer([11]);
    expect(await r).toEqual({ ok: true });
  });

  it("asked twice, it reads once", async () => {
    const { reg, get, made } = setup();
    const old = get();
    await old.queue.ensure(0);
    const a = reg.renew(old);
    const b = reg.renew(old);
    expect(made).toHaveLength(2);
    made[1].answer([11]);
    expect(await a).toEqual({ ok: true });
    expect(await b).toEqual({ ok: true });
    expect(made).toHaveLength(2);
  });

  it("asked while its first page is still loading, it joins that read, which a heart since may not be in", async () => {
    const { reg, get, made } = setup([]);
    const old = get();
    void old.queue.ensure(0);
    let swapped = 0;
    const r = reg.renew(old, { swapped: () => void swapped++ });
    expect(made).toHaveLength(1);
    made[0].answer([3]);
    expect(await r).toEqual({ ok: true });
    expect(get()).toBe(old);
    expect(swapped).toBe(0);
  });

  it("reads on to the reader's place before it takes over", async () => {
    const { reg, get, made } = setup([[10, 9, 8, 7, 6, 5]]);
    const old = get();
    await old.queue.ensure(0);
    old.here = { id: old.queue.posts[4].id, index: 5, span: 1, mid: e6Id(1) };
    const r = reg.renew(old);
    made[1].answer([11, 10, 9]);
    await tick();
    expect(get()).toBe(old);
    made[1].answer([8, 7, 6, 5]);
    expect(await r).toEqual({ ok: true });
    expect(idsOf(get())).toEqual([11, 10, 9, 8, 7, 6, 5]);
    expect(get().here).toEqual(old.here);
  });

  it("waits for the player or a sheet over the list to close", async () => {
    const { reg, get, made } = setup();
    const old = get();
    await old.queue.ensure(0);
    locked = true;
    const r = reg.renew(old);
    made[1].answer([11]);
    await tick();
    expect(get()).toBe(old);
    unlock();
    expect(await r).toEqual({ ok: true });
    expect(idsOf(get())).toEqual([11]);
  });

  it("an empty answer is a list too", async () => {
    const { reg, get, made } = setup();
    const old = get();
    await old.queue.ensure(0);
    const r = reg.renew(old);
    made[1].answer("end");
    expect(await r).toEqual({ ok: true });
    expect(get().queue.posts).toEqual([]);
  });

  it("dropped meanwhile (another account): the read under way is let go, and says nothing", async () => {
    const { reg, get, made } = setup();
    for (const stop of [() => reg.drop("k"), () => reg.dropWhere("k"), () => reg.stopRenewals()]) {
      const old = get();
      old.queue.posts.push(makePost({ id: e6Id(1) }));
      const n = made.length;
      const r = reg.renew(old);
      stop();
      expect(await r).toEqual({ ok: false });
      expect(made[n].disposed).toBe(true);
      reg.drop("k");
    }
  });

  it("what is hidden meanwhile (a snooze, a blacklist line) reaches the list being read too", async () => {
    const { reg, get, made } = setup();
    const old = get();
    await old.queue.ensure(0);
    void reg.renew(old);
    reg.rehide();
    reg.setBlacklist("gore");
    expect(made.map((q) => [q.rehidden, q.rules])).toEqual([
      [1, 1],
      [1, 1],
    ]);
    reg.stopRenewals();
  });

  it("with nothing on show, the new list takes over at once and shows itself loading", async () => {
    const { reg, get, made } = setup(["e621 is down"]);
    const old = get();
    await old.queue.ensure(0);
    const r = reg.renew(old);
    await tick();
    expect(get()).not.toBe(old);
    expect(get().queue.loading).toBe(true);
    made[1].answer([5]);
    expect(await r).toEqual({ ok: true });
  });

  it("a list of another name takes over with `swapped` run before the screens hear of it", async () => {
    const { reg, get, made } = setup();
    const old = get();
    await old.queue.ensure(0);
    const g = reg.generation.get();
    let at = -1;
    const r = reg.renew(old, { build: (b) => b.custom("k2", () => (made.push(new Fake([])), made[1] as unknown as SlideQueue)), swapped: () => void (at = reg.generation.get()) });
    made[1].answer([11]);
    expect(await r).toEqual({ ok: true });
    expect(at).toBe(g);
    expect(reg.peek("k2")!.queue).toBe(made[1]);
    // the old one is still there for a screen that hasn't moved on yet
    expect(reg.peek("k")).toBe(old);
  });
});
