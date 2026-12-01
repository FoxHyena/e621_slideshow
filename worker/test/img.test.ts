import { describe, expect, it } from "vitest";
import { APP, W, env, fakeUpstream } from "./helpers";

const img = (path: string, headers: Record<string, string> = {}, method = "GET") => new Request(`${W}/img/${path}`, { method, headers });

describe("image route", () => {
  it("fetches sf.ib.metapix.net with Inkbunny's Referer, manual redirects, and no browser headers", async () => {
    const { calls, handle } = fakeUpstream(() => new Response("bytes", { headers: { "Content-Type": "image/jpeg" } }));
    const r = await handle(img("files/screen/1234/1234_a_b.jpg", { Origin: APP, Cookie: "c=1", Authorization: "x", "X-Forwarded-For": "1.1.1.1" }), env());
    expect(r.status).toBe(200);
    expect(calls[0].url).toBe("https://sf.ib.metapix.net/files/screen/1234/1234_a_b.jpg");
    expect(calls[0].headers.get("Referer")).toBe("https://inkbunny.net/");
    expect(calls[0].init.redirect).toBe("manual");
    expect(calls[0].headers.get("Cookie")).toBeNull();
    expect(calls[0].headers.get("Authorization")).toBeNull();
    expect(calls[0].headers.get("X-Forwarded-For")).toBeNull();
  });

  it("accepts files, thumbnails and usericons paths only, with no '..' or '//'", async () => {
    const ok = ["files/full/1/a.png", "thumbnails/large/1/a_noncustom.jpg", "usericons/large/1/a.gif", "files/screen/12/x-y.z_w.webm", "usericons/a b.jpg"];
    // A literal `..` is folded away by the URL parser before the Worker sees it; the %-escaped forms
    // below are the ones that reach filePath's decode-and-check.
    const bad = [
      "files/../secret",
      "files/./../x",
      "other/a.jpg",
      "files",
      "files/",
      "files//a.jpg",
      "files/a%2e%2e/b",
      "Files/a.jpg",
      "files/a%2F%2Fb.jpg",
      "files/a%5C..%5Cb.jpg",
      "files/a%zz.jpg",
    ];
    for (const p of ok) {
      const { calls, handle } = fakeUpstream();
      expect((await handle(img(p, { Origin: APP }), env())).status, p).toBe(200);
      expect(calls).toHaveLength(1);
    }
    for (const p of bad) {
      const { calls, handle } = fakeUpstream();
      expect((await handle(img(p, { Origin: APP }), env())).status, p).toBe(404);
      expect(calls).toHaveLength(0);
    }
  });

  it("lets in an allowed Origin, else an allowed Referer origin, else refuses (hotlinks)", async () => {
    const { handle } = fakeUpstream();
    expect((await handle(img("files/screen/1/a.jpg", { Origin: APP }), env())).status).toBe(200);
    const viaReferer = await handle(img("files/screen/1/a.jpg", { Referer: `${APP}/following?play=1` }), env());
    expect(viaReferer.status).toBe(200);
    // <img> needs no CORS header; only a fetch (Origin) gets one
    expect(viaReferer.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect((await handle(img("files/screen/1/a.jpg", { Referer: "https://evil.example/page" }), env())).status).toBe(403);
    expect((await handle(img("files/screen/1/a.jpg"), env())).status).toBe(403);
    expect((await handle(img("files/screen/1/a.jpg", { Referer: "not a url" }), env())).status).toBe(403);
    expect((await handle(img("files/screen/1/a.jpg", { Origin: "https://evil.example", Referer: `${APP}/` }), env())).status).toBe(200);
  });

  it("forwards Range and validators, and passes 206 / 304 back with their headers", async () => {
    const { calls, handle } = fakeUpstream(
      () =>
        new Response("part", {
          status: 206,
          headers: {
            "Content-Type": "video/mp4",
            "Content-Length": "4",
            "Content-Range": "bytes 0-3/1000",
            "Accept-Ranges": "bytes",
            ETag: '"abc"',
            "Last-Modified": "Wed, 01 Jan 2025 00:00:00 GMT",
            "Cache-Control": "max-age=31536000",
            "Set-Cookie": "x=1",
            Server: "nginx",
          },
        }),
    );
    const r = await handle(img("files/full/1/a.mp4", { Origin: APP, Range: "bytes=0-3", "If-None-Match": '"abc"', "If-Modified-Since": "Wed, 01 Jan 2025 00:00:00 GMT" }), env());
    expect(calls[0].headers.get("Range")).toBe("bytes=0-3");
    expect(calls[0].headers.get("If-None-Match")).toBe('"abc"');
    expect(calls[0].headers.get("If-Modified-Since")).toBe("Wed, 01 Jan 2025 00:00:00 GMT");
    expect(r.status).toBe(206);
    expect(r.headers.get("Content-Range")).toBe("bytes 0-3/1000");
    expect(r.headers.get("Accept-Ranges")).toBe("bytes");
    expect(r.headers.get("ETag")).toBe('"abc"');
    expect(r.headers.get("Cache-Control")).toBe("max-age=31536000");
    expect(r.headers.get("Set-Cookie")).toBeNull();
    expect(r.headers.get("Server")).toBeNull();
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe(APP);
    expect(await r.text()).toBe("part");

    const { handle: h304 } = fakeUpstream(() => new Response(null, { status: 304, headers: { ETag: '"abc"' } }));
    const n = await h304(img("files/full/1/a.jpg", { Origin: APP, "If-None-Match": '"abc"' }), env());
    expect(n.status).toBe(304);
  });

  it("streams the upstream body (the same stream object, never buffered)", async () => {
    let upstream: ReadableStream | null = null;
    const { handle } = fakeUpstream(() => {
      const res = new Response(new ReadableStream({ start: (c) => (c.enqueue(new Uint8Array([1, 2, 3])), c.close()) }));
      upstream = res.body;
      return res;
    });
    const r = await handle(img("files/full/1/a.png", { Origin: APP }), env());
    expect(r.body).toBe(upstream);
  });

  it("HEAD goes up as HEAD; other methods are 405", async () => {
    const { calls, handle } = fakeUpstream(() => new Response(null, { headers: { "Content-Length": "9" } }));
    const h = await handle(img("files/full/1/a.png", { Origin: APP }, "HEAD"), env());
    expect(h.status).toBe(200);
    expect(calls[0].init.method).toBe("HEAD");
    const p = await handle(new Request(`${W}/img/files/full/1/a.png`, { method: "POST", body: "x", headers: { Origin: APP } }), env());
    expect(p.status).toBe(405);
    expect(p.headers.get("Allow")).toBe("GET, HEAD");
  });

  it("answers 304 and 204 with a null body even when upstream hands back an empty stream", async () => {
    for (const status of [304, 204]) {
      const { handle } = fakeUpstream(() => {
        const r = new Response(null, { status, headers: { ETag: '"abc"' } });
        // a runtime may give a null-body status an empty stream: the Worker must not pass it on
        Object.defineProperty(r, "body", { value: new ReadableStream({ start: (c) => c.close() }) });
        return r;
      });
      const r = await handle(img("files/full/1/a.jpg", { Origin: APP, "If-None-Match": '"abc"' }), env());
      expect(r.status, String(status)).toBe(status);
      expect(r.body).toBeNull();
      expect(r.headers.get("ETag")).toBe('"abc"');
    }
  });

  it("drops Content-Length when upstream was compressed (the body arrives decoded)", async () => {
    const { handle } = fakeUpstream(() => new Response("decoded bytes", { headers: { "Content-Type": "image/svg+xml", "Content-Length": "5", "Content-Encoding": "gzip" } }));
    const r = await handle(img("files/full/1/a.svg", { Origin: APP }), env());
    expect(r.headers.get("Content-Length")).toBeNull();
    expect(r.headers.get("Content-Encoding")).toBeNull();
  });

  it("serves pictures inert: nosniff and a sandbox CSP, so an uploaded SVG or HTML can't run on the Worker's origin", async () => {
    const { handle } = fakeUpstream(() => new Response("<svg/>", { headers: { "Content-Type": "image/svg+xml" } }));
    const r = await handle(img("files/full/1/a.svg", { Referer: `${APP}/` }), env());
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(r.headers.get("Content-Security-Policy")).toBe("sandbox; default-src 'none'");
  });

  it("refuses an upstream redirect", async () => {
    const { calls, handle } = fakeUpstream(() => new Response(null, { status: 301, headers: { Location: "https://evil.example/x.jpg" } }));
    const r = await handle(img("files/full/1/a.png", { Origin: APP }), env());
    expect(r.status).toBe(502);
    expect(calls).toHaveLength(1);
  });
});
