import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { file, submission } from "./ib-fixtures";

/**
 * One Inkbunny post by its submission (S1h; docs/inkbunny/UX.md §6, §11; PLAN P6 "Fetch by id", P12): the
 * post page's and the viewer's ask, through the Inkbunny lane's `submissions` call. The lane itself is
 * mocked here (ib-client.test.ts covers it); what's checked is what is asked, kept and answered.
 */
const W = "https://ib-worker.test";
const ibCall = vi.fn();
let epoch = 0;
vi.mock("@/lib/ib/client", () => ({
  ibCall: (...a: unknown[]) => ibCall(...a),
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

type Post = typeof import("@/lib/ib/post");
let post: Post;

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_IB_WORKER", W);
  vi.resetModules();
  post = await import("@/lib/ib/post");
});
afterAll(() => vi.unstubAllEnvs());
beforeEach(() => {
  ibCall.mockReset();
  post.resetIbPosts();
  epoch = 0;
});

const reply = (...subs: ReturnType<typeof submission>[]) => ibCall.mockResolvedValue({ submissions: subs });

describe("loadIbPost", () => {
  it("asks for the submission with its description, in the user's lane, and answers its page", async () => {
    reply(submission(3812345, { description: "[b]hi[/b]", files: [file(0), file(1), file(2)] }));
    const r = await post.loadIbPost(3812345, 2);
    expect(ibCall).toHaveBeenCalledTimes(1);
    expect(ibCall.mock.calls[0][0]).toBe("submissions");
    expect(ibCall.mock.calls[0][1]).toEqual({ submission_ids: "3812345", show_description: "yes", show_writing: "no", show_pools: "no" });
    expect(ibCall.mock.calls[0][2]).toMatchObject({ lane: "user" });
    if (r.status !== "ready") throw new Error("not ready");
    expect(r.post.ib?.page).toBe(2);
    expect(r.post.ib?.sub).toBe(3812345);
    expect(r.post.ib?.description).toBe("[b]hi[/b]");
  });

  it("a page the submission doesn't have is its first", async () => {
    reply(submission(77, { files: [file(0), file(1)] }));
    const r = await post.loadIbPost(77, 9);
    expect(r.status === "ready" && r.post.ib?.page).toBe(0);
  });

  it("keeps the answer for the visit: a page turn, the viewer and Back ask for nothing more", async () => {
    reply(submission(5, { files: [file(0), file(1)] }));
    expect(post.knownIbPost(5, 0)).toBeNull();
    await post.loadIbPost(5, 0);
    expect(post.knownIbPost(5, 1)).toMatchObject({ status: "ready" });
    await post.loadIbPost(5, 1);
    await post.loadIbPost(5, 0);
    expect(ibCall).toHaveBeenCalledTimes(1);
  });

  it("shares one ask between two askers at once (the page and the viewer opened from it)", async () => {
    reply(submission(6));
    const [a, b] = await Promise.all([post.loadIbPost(6, 0), post.loadIbPost(6, 0)]);
    expect(ibCall).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
  });

  it("a submission Inkbunny doesn't have is missing: an empty list, or only other ids", async () => {
    ibCall.mockResolvedValue({ submissions: [] });
    expect(await post.loadIbPost(404, 0)).toEqual({ status: "missing" });
    post.resetIbPosts();
    reply(submission(1));
    expect(await post.loadIbPost(404, 0)).toEqual({ status: "missing" });
    // and says so again without asking
    ibCall.mockClear();
    expect(await post.loadIbPost(404, 0)).toEqual({ status: "missing" });
    expect(ibCall).not.toHaveBeenCalled();
  });

  it("a hidden submission is missing too; a guest-blocked or friends-only one is a post that says why", async () => {
    reply(submission(10, { hidden: "t" }));
    expect(await post.loadIbPost(10, 0)).toEqual({ status: "missing" });
    reply(submission(11, { guest_block: "t" }));
    const g = await post.loadIbPost(11, 0);
    expect(g.status === "ready" && g.post.ib?.blocked).toBe("guest");
    expect(g.status === "ready" && g.post.files.original.url).toBeNull();
    reply(submission(12, { friends_only: "t" }));
    const f = await post.loadIbPost(12, 0);
    expect(f.status === "ready" && f.post.ib?.blocked).toBe("friends");
  });

  it("a failed ask rejects and isn't kept: Try again asks anew", async () => {
    ibCall.mockRejectedValueOnce(new Error("Couldn't reach Inkbunny"));
    await expect(post.loadIbPost(20, 0)).rejects.toThrow("Couldn't reach Inkbunny");
    expect(post.knownIbPost(20, 0)).toBeNull();
    reply(submission(20));
    expect((await post.loadIbPost(20, 0)).status).toBe("ready");
    expect(ibCall).toHaveBeenCalledTimes(2);
  });

  it("an answer from before a sign-in or sign-out isn't believed afterwards (the epoch)", async () => {
    reply(submission(30));
    await post.loadIbPost(30, 0);
    expect(post.knownIbPost(30, 0)).not.toBeNull();
    epoch++;
    expect(post.knownIbPost(30, 0)).toBeNull();
    await post.loadIbPost(30, 0);
    expect(ibCall).toHaveBeenCalledTimes(2);
  });

  it("the picture is the screen file; the full file is its own field (O12.2)", async () => {
    reply(submission(40));
    const r = await post.loadIbPost(40, 0);
    if (r.status !== "ready") throw new Error("not ready");
    expect(r.post.files.original.url).toBe(`${W}/img/files/screen/1/0_x_page0.jpg`);
    expect(r.post.files.sample.jpg).toBe(`${W}/img/files/screen/1/0_x_page0.jpg`);
    expect(r.post.ib?.full.url).toBe(`${W}/img/files/full/1/0_x_page0.png`);
  });

  it("a caller in a new epoch never joins an ask from an older one; the older caller asks again as the new one (round 1, #4)", async () => {
    const abort = () => new DOMException("The request was cancelled", "AbortError");
    let rejectFirst: (e: unknown) => void = () => {};
    ibCall.mockImplementationOnce(() => new Promise((_, rej) => (rejectFirst = rej)));
    const first = post.loadIbPost(50, 0);
    epoch++;
    reply(submission(50));
    // the new epoch's caller asks for itself, though an ask is out
    const second = post.loadIbPost(50, 0);
    expect(ibCall).toHaveBeenCalledTimes(2);
    // the old ask dies of the change; its caller asks once more as the new one and gets its answer
    rejectFirst(abort());
    expect((await first).status).toBe("ready");
    expect((await second).status).toBe("ready");
    expect(ibCall).toHaveBeenCalledTimes(2);
  });

  it("an abort the caller caused is its own: no second ask", async () => {
    const ac = new AbortController();
    ac.abort();
    ibCall.mockRejectedValue(new DOMException("The request was cancelled", "AbortError"));
    await expect(post.loadIbPost(51, 0, { signal: ac.signal })).rejects.toThrow("cancelled");
    expect(ibCall).toHaveBeenCalledTimes(1);
  });

  it("a reply that can't be adapted is an error, not a post that isn't there; a bad id isn't an error (round 1, #7)", async () => {
    reply({ ...submission(60), files: 5 as never });
    await expect(post.loadIbPost(60, 0)).rejects.toThrow();
    expect(post.knownIbPost(60, 0)).toBeNull();
    reply({ ...submission(61), username: "" });
    expect(await post.loadIbPost(61, 0)).toEqual({ status: "missing" });
  });

  it("keeps at most KEPT_MAX submissions, the oldest asked go first, and old epochs' answers are dropped", async () => {
    for (let i = 1; i <= post.KEPT_MAX + 3; i++) {
      reply(submission(1000 + i));
      await post.loadIbPost(1000 + i, 0);
    }
    expect(post.knownIbPost(1001, 0)).toBeNull();
    expect(post.knownIbPost(1000 + post.KEPT_MAX + 3, 0)).not.toBeNull();
    epoch++;
    reply(submission(7));
    await post.loadIbPost(7, 0);
    expect(post.knownIbPost(1000 + post.KEPT_MAX + 3, 0)).toBeNull();
  });
});
