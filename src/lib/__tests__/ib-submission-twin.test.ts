import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "@/lib/e621/client";
import { resetBridgeMemo } from "@/lib/ib/bridgeFeed";
import { e6Post, hex } from "./ib-bridge-fixtures";
import { file, submission } from "./ib-fixtures";

/**
 * A submission asked cold (a post page, a reload, a viewer opened from a link) joins its e621 post (S3a): every
 * page in one request, e621 failing or slow never failing the ask. The lane and e621's client are fakes.
 */
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_IB_WORKER = "https://ib-worker.test";
});
vi.mock("@/state/session", () => ({ getSession: () => ({ store: { get: () => ({ creds: null }) } }) }));

let sub: typeof import("@/lib/ib/submission");
const call = vi.fn();

beforeAll(async () => {
  vi.doMock("@/lib/ib/client", () => ({
    ibCall: (...a: unknown[]) => call(...a),
    ibEpoch: () => 0,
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
});
beforeEach(() => {
  sub.resetSubmissions();
  resetBridgeMemo();
  call.mockReset();
  call.mockImplementation(async (_s: string, f: Record<string, string>) => ({
    submissions: [submission(Number(f.submission_ids), { files: [file(0, { full_file_md5: hex(1) }), file(1, { full_file_md5: hex(2) })], pagecount: "2" })],
  }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const md5Of = (tags: string) => tags.replace(/^md5:/, "").split(",");

describe("a cold submission joins its e621 post", () => {
  it("both pages in one request; each page carries its own e621 post; kept that way (O-S3a.7)", async () => {
    const seen: string[][] = [];
    vi.spyOn(client, "searchPosts").mockImplementation(async (q) => {
      seen.push(md5Of(q));
      return md5Of(q).map((h, i) => e6Post(7000 + i, h, { general: ["fox"] }));
    });
    const post = (await sub.ibSubmission(500))!;
    expect(seen).toEqual([[hex(1), hex(2)]]);
    expect(post.ib!.e6Id).toBe(7000);
    expect(post.ib!.pages!.map((p) => p.ib!.e6Id)).toEqual([7000, 7001]);
    // the next opener (the viewer, the comic page) finds the joined post and asks nobody
    expect((await sub.ibSubmission(500))!.ib!.e6Id).toBe(7000);
    expect(seen).toHaveLength(1);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("e621 failing doesn't fail the ask: the post comes as it is", async () => {
    vi.spyOn(client, "searchPosts").mockRejectedValue(new Error("e621 down"));
    const post = (await sub.ibSubmission(501))!;
    expect(post.ib!.e6Id).toBeUndefined();
    expect(post.ib!.sub).toBe(501);
  });

  it("a slow e621 is left behind; its match replaces what is kept when it comes", async () => {
    vi.useFakeTimers();
    vi.spyOn(client, "searchPosts").mockImplementation(
      (q) => new Promise((resolve) => setTimeout(() => resolve(md5Of(q).map((h, i) => e6Post(7100 + i, h))), sub.TWIN_WAIT_MS + 1000)),
    );
    const asked = sub.ibSubmission(502);
    await vi.advanceTimersByTimeAsync(sub.TWIN_WAIT_MS + 1);
    expect((await asked)!.ib!.e6Id).toBeUndefined();
    expect(sub.cachedSubmission(502)!.post!.ib!.e6Id).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1500);
    expect(sub.cachedSubmission(502)!.post!.ib!.e6Id).toBe(7100);
  });

  it("a late twin never writes over a newer kept answer (a described ask kept meanwhile)", async () => {
    vi.useFakeTimers();
    // the first ask's twin comes after the second ask has kept its answer
    vi.spyOn(client, "searchPosts").mockImplementationOnce(
      (q) => new Promise((resolve) => setTimeout(() => resolve(md5Of(q).map((h, i) => e6Post(7200 + i, h))), sub.TWIN_WAIT_MS * 2 + 1000)),
    );
    vi.spyOn(client, "searchPosts").mockImplementation(async () => []);
    const first = sub.ibSubmission(504);
    await vi.advanceTimersByTimeAsync(sub.TWIN_WAIT_MS + 1);
    await first;
    // a screen that shows the description asks again and keeps its answer
    call.mockImplementation(async (_s: string, f: Record<string, string>) => ({
      submissions: [submission(Number(f.submission_ids), { description: "described", files: [file(0, { full_file_md5: hex(1) }), file(1, { full_file_md5: hex(2) })], pagecount: "2" })],
    }));
    const second = sub.ibSubmission(504, { describe: true });
    await vi.advanceTimersByTimeAsync(sub.TWIN_WAIT_MS + 1);
    await second;
    await vi.advanceTimersByTimeAsync(sub.TWIN_WAIT_MS * 2);
    expect(sub.cachedSubmission(504)!.post!.ib!.description).toBe("described");
  });

  it("a submission Inkbunny doesn't have asks e621 nothing", async () => {
    const spy = vi.spyOn(client, "searchPosts");
    call.mockResolvedValue({ submissions: [] });
    expect(await sub.ibSubmission(503)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});
