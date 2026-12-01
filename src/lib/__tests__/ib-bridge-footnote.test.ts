import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PostIdWords } from "@/components/PostFoot";
import { e6Post, hex, ibPost } from "./ib-bridge-fixtures";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_IB_WORKER = "https://ib-worker.test";
});

describe("the footnote says a matched post is also on e621 (UX §0.3)", () => {
  it("'Also on e621' after the id on a bridged Inkbunny post; nowhere else (O-S3a.8)", () => {
    const plain = ibPost(41);
    const twin = { ...plain, ib: { ...plain.ib!, e6Id: 9000 as never } };
    expect(renderToStaticMarkup(createElement(PostIdWords, { post: twin }))).toContain("Also on e621");
    expect(renderToStaticMarkup(createElement(PostIdWords, { post: plain }))).not.toContain("Also on e621");
    // the bars that leave the page words to a pill leave this too
    expect(renderToStaticMarkup(createElement(PostIdWords, { post: twin, pageWords: false }))).not.toContain("Also on e621");
    expect(renderToStaticMarkup(createElement(PostIdWords, { post: e6Post(5, hex(5)) }))).not.toContain("Also on e621");
  });
});
