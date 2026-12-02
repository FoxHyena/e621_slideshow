import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IbError } from "@/lib/ib/client";
import { membersOf, webWatch, type WebWatch } from "@/lib/ib/web";
import { createWebQueue } from "@/lib/ib/webQueue";
import { createIbWatches } from "@/state/ibWatches";

/** Watch from the app (owner-locked: DESIGN.md "Watch on an Inkbunny artist's page"): the client's half of `/ib/web/watch`. */
let calls: { url: string; init: RequestInit }[];
let reply: () => Response;
const j = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const sent = (i = 0) => Object.fromEntries(new URLSearchParams(calls[i].init.body as URLSearchParams));
const ICON = "https://sf.ib.metapix.net/usericons/large/1/a.png";

beforeEach(() => {
  calls = [];
  reply = () => j({ result: "ok" });
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(reply());
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("webWatch", () => {
  it("POSTs the session, name, id and mode to the app's own route; suggest only with a watch", async () => {
    expect(await webWatch("sealed_blob-1", "fox", "12", true, true)).toEqual({ result: "ok", members: [] });
    expect(calls[0].url).toBe("/ib/web/watch");
    expect(calls[0].init.method).toBe("POST");
    expect(sent()).toEqual({ session: "sealed_blob-1", name: "fox", user_id: "12", mode: "add", suggest: "yes" });
    await webWatch("sealed_blob-1", "fox", "12", false, true);
    expect(sent(1)).toEqual({ session: "sealed_blob-1", name: "fox", user_id: "12", mode: "remove" });
  });

  it("keeps the resealed session and the members the server picked, checked again", async () => {
    reply = () => j({ result: "ok", session: "sealed_blob-2", members: [{ name: "otter", icon: ICON }, { name: "bad name", icon: ICON }, { name: "x", icon: "https://evil.example/usericons/a.png" }, "junk"] });
    expect(await webWatch("sealed_blob-1", "fox", "12", true, true)).toEqual({ result: "ok", session: "sealed_blob-2", members: [{ name: "otter", icon: ICON }] });
  });

  it("the website's answers pass through; busy and a refused request reject; off is off", async () => {
    for (const r of ["signed-out", "robot", "refused", "changed"]) {
      reply = () => j({ result: r });
      expect((await webWatch("sealed_blob-1", "fox", "12", true, false)).result).toBe(r);
    }
    reply = () => j({ result: "busy" }, 429);
    expect(((await webWatch("sealed_blob-1", "fox", "12", true, false).catch((e) => e)) as IbError).kind).toBe("busy");
    reply = () => j({ result: "bad-request" }, 400);
    expect(((await webWatch("sealed_blob-1", "fox", "12", true, false).catch((e) => e)) as IbError).kind).toBe("bug");
    reply = () => j({ result: "off" }, 503);
    expect(await webWatch("sealed_blob-1", "fox", "12", true, false)).toEqual({ result: "off" });
  });

  it("membersOf keeps at most 12 and only names the app can open with icons on Inkbunny's picture hosts", () => {
    expect(membersOf(null)).toEqual([]);
    expect(membersOf(Array.from({ length: 20 }, (_, i) => ({ name: `m${i}`, icon: ICON })))).toHaveLength(12);
    expect(membersOf([{ name: "a", icon: "http://sf.ib.metapix.net/usericons/a.png" }, { name: "a", icon: "https://sf.ib.metapix.net/files/a.png" }])).toEqual([]);
  });
});

describe("webQueue.watch", () => {
  it("sends with the newest session, keeps a rotated one, and goes one write at a time with the hearts", async () => {
    let blob = "s1";
    const order: string[] = [];
    let release!: () => void;
    const q = createWebQueue({
      fav: async () => {
        order.push("fav");
        await new Promise<void>((r) => (release = r));
        return { result: "ok" };
      },
      logout: async () => "ok",
      watch: async (session, name, id, add, suggest) => {
        order.push(`watch ${session} ${name} ${id} ${add} ${suggest}`);
        return { result: "ok", session: "s2" } as WebWatch;
      },
    });
    q.use({ session: () => blob, rotated: (s) => (blob = s) });
    const heart = q.fav(1, true);
    const watch = q.watch("fox", "12", true, true);
    await Promise.resolve();
    expect(order).toEqual(["fav"]);
    release();
    await heart;
    expect((await watch).result).toBe("ok");
    expect(order).toEqual(["fav", "watch s1 fox 12 true true"]);
    expect(blob).toBe("s2");
  });

  it("with no website session it says signed-out and sends nothing; after an account change it aborts", async () => {
    const watch = vi.fn();
    const q = createWebQueue({ fav: vi.fn(), logout: vi.fn(), watch });
    expect((await q.watch("fox", "12", true)).result).toBe("signed-out");
    q.use({ session: () => "s1", rotated: () => {} });
    const p = q.watch("fox", "12", true);
    q.bump();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
    expect(watch).not.toHaveBeenCalled();
  });
});

describe("ibWatches.set", () => {
  const ready = async () => {
    const w = createIbWatches(() => "Me", (async () => ({ watches: [{ username: "Bee", user_id: "2" }, { username: "Dog", user_id: "4" }] })) as never);
    await w.ensure();
    return w;
  };

  it("adds A to Z and drops at once; idOf reads the list's id", async () => {
    const w = await ready();
    w.set({ name: "Cat", id: "3" }, true);
    expect(w.store.get().watches.map((x) => x.name)).toEqual(["Bee", "Cat", "Dog"]);
    expect(w.idOf("cat")).toBe("3");
    expect(w.watching("CAT")).toBe(true);
    w.set({ name: "bee", id: null }, false);
    expect(w.store.get().watches.map((x) => x.name)).toEqual(["Cat", "Dog"]);
    expect(w.idOf("Bee")).toBeNull();
  });

  it("a write makes the list read again a minute on, and a read without the write yet keeps it", async () => {
    let t = 0;
    const read = vi.fn(async () => ({ watches: [{ username: "Bee", user_id: "2" }] }));
    const w = createIbWatches(() => "Me", read as never, () => t);
    await w.ensure();
    w.set({ name: "Cat", id: "3" }, true);
    w.set({ name: "Bee", id: "2" }, false);
    // screens ask on every mount: not at once
    t = 30_000;
    await w.ensure();
    expect(read).toHaveBeenCalledTimes(1);
    // a minute on the list is read; Inkbunny hasn't caught up, and the writes stand
    t = 61_000;
    await w.ensure();
    expect(read).toHaveBeenCalledTimes(2);
    expect(w.store.get().watches.map((x) => x.name)).toEqual(["Cat"]);
    // later reads are Inkbunny's word
    t = 61_000 + 10 * 60_000 + 1;
    await w.ensure();
    expect(w.store.get().watches.map((x) => x.name)).toEqual(["Bee"]);
  });

  it("a list not read yet is left alone", () => {
    const w = createIbWatches(() => "Me", (async () => ({ watches: [] })) as never);
    w.set({ name: "Cat", id: "3" }, true);
    expect(w.store.get().watches).toEqual([]);
  });
});
