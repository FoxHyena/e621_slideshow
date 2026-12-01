import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { file, submission } from "./ib-fixtures";

/**
 * A submission by number (S1g review round 1; docs/inkbunny/ENGINEERING.md §5): asked again when the
 * account changes under it, `fresh`, what is kept for which account, and one shared ask that no caller's
 * signal can cancel. The lane is a fake: its epoch and its answers are the test's.
 */
let epoch = 0;
let answer: (fields: Record<string, string>) => Promise<unknown>;
const call = vi.fn((_script: string, fields: Record<string, string>) => answer(fields));
let sub: typeof import("@/lib/ib/submission");
let pages: typeof import("@/lib/slideshow/pages");

const reply = (id: number, description?: string) => ({ submissions: [submission(id, { files: [file(0), file(1)], description })] });
const abort = () => new DOMException("The request was cancelled", "AbortError");

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", "https://ib-worker.test");
  vi.resetModules();
  vi.doMock("@/lib/ib/client", () => ({
    ibCall: call,
    ibEpoch: () => epoch,
    isIbAbort: (e: unknown) => e instanceof DOMException && e.name === "AbortError",
    IbError: class IbError extends Error {
      constructor(
        message: string,
        readonly kind: string,
      ) {
        super(message);
      }
    },
  }));
  sub = await import("@/lib/ib/submission");
  pages = await import("@/lib/slideshow/pages");
});
afterAll(() => {
  vi.doUnmock("@/lib/ib/client");
  vi.unstubAllEnvs();
});
beforeEach(() => {
  sub.resetSubmissions();
  pages.clearOwners();
  call.mockClear();
  answer = async (f) => reply(Number(f.submission_ids));
});

describe("an ask the account changed under (O3.1's neighbour: a screen is never left waiting)", () => {
  it("is asked again in the new account, and answers", async () => {
    let n = 0;
    answer = async (f) => {
      if (n++ === 0) {
        epoch++;
        throw abort();
      }
      return reply(Number(f.submission_ids));
    };
    const post = await sub.ibSubmission(500);
    expect(post?.ib?.sub).toBe(500);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("gives up after three asks again with 'unreachable' (never an abort the screens swallow), and a caller's own abort is not asked again", async () => {
    answer = async () => {
      epoch++;
      throw abort();
    };
    const gaveUp = await sub.ibSubmission(501).catch((e: unknown) => e);
    expect(gaveUp).toMatchObject({ message: "Couldn't reach Inkbunny", kind: "unreachable" });
    expect((gaveUp as Error).name).not.toBe("AbortError");
    expect(call).toHaveBeenCalledTimes(4);
    call.mockClear();
    const ac = new AbortController();
    ac.abort();
    await expect(sub.ibSubmission(502, { signal: ac.signal })).rejects.toThrow("cancelled");
    expect(call).not.toHaveBeenCalled();
  });
});

describe("what is kept", () => {
  it("fresh asks again; an empty description is kept as asked and isn't asked for on every open", async () => {
    await sub.ibSubmission(510, { describe: true });
    await sub.ibSubmission(510, { describe: true });
    expect(call).toHaveBeenCalledTimes(1);
    await sub.ibSubmission(510, { describe: true, fresh: true });
    expect(call).toHaveBeenCalledTimes(2);
    // a feed's post (no description) is asked again once, with it
    sub.rememberSubmission((await sub.ibSubmission(511))!);
    call.mockClear();
    await sub.ibSubmission(511, { describe: true });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("a fetch that finishes after a sign-in is not kept or served as the new account's", async () => {
    let release!: () => void;
    answer = (f) => new Promise((r) => (release = () => r(reply(Number(f.submission_ids)))));
    const p = sub.ibSubmission(520);
    epoch++;
    pages.clearOwners();
    release();
    // dropped by the lane in real life; here it answers, and the old account's post is not kept
    await p.catch(() => {});
    expect(pages.ownerOf(520)).toBeUndefined();
    expect(sub.cachedSubmission(520)).toBeUndefined();
    // and a feed of the account that has gone isn't remembered
    const stale = (await (async () => {
      answer = async (f) => reply(Number(f.submission_ids));
      return sub.ibSubmission(521);
    })())!;
    pages.clearOwners();
    sub.rememberSubmission(stale, epoch - 1);
    expect(pages.ownerOf(521)).toBeUndefined();
  });
});

describe("one shared ask", () => {
  it("a caller's signal stops its own wait, not the ask the others share", async () => {
    let release!: () => void;
    answer = (f) => new Promise((r) => (release = () => r(reply(Number(f.submission_ids)))));
    const ac = new AbortController();
    const first = sub.ibSubmission(530, { signal: ac.signal });
    const second = sub.ibSubmission(530);
    ac.abort();
    await expect(first).rejects.toThrow("cancelled");
    release();
    expect((await second)?.ib?.sub).toBe(530);
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe("a reply that can't be adapted (S1h round 1, #7)", () => {
  it("rejects as an error and isn't kept as 'not there'; a bad id is simply none", async () => {
    answer = async () => ({ submissions: [{ ...submission(60), files: 5 }] });
    await expect(sub.ibSubmission(60)).rejects.toMatchObject({ kind: "bug" });
    // asked again, since nothing was kept
    answer = async (f) => reply(Number(f.submission_ids));
    expect((await sub.ibSubmission(60))?.ib?.sub).toBe(60);
    answer = async () => ({ submissions: [{ ...submission(61), username: "" }] });
    expect(await sub.ibSubmission(61)).toBeNull();
  });
});

