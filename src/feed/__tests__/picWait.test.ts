// @vitest-environment jsdom
import { createElement as h, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePicWait, WaitImg } from "../picWait";

/** The waiting picture's state (DESIGN.md "A waiting picture wears the band"): per src, cleared by load or error, never for a cached one. */
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let complete = false;
let width = 0;
let root: Root;
let host: HTMLDivElement;
let clock = 1000;

beforeEach(() => {
  complete = false;
  width = 0;
  clock = 1000;
  Object.defineProperty(HTMLImageElement.prototype, "complete", { configurable: true, get: () => complete });
  Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", { configurable: true, get: () => width });
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

function Probe({ src }: { src: string }) {
  const { wait, well, img } = usePicWait(src);
  return h("span", { ref: well, "data-pic-wait": wait }, h("img", { src, alt: "", ...img }));
}
const render = (el: ReturnType<typeof h>) => act(() => root.render(el));
const well = () => host.querySelector("span")!;
const pic = () => host.querySelector("img")!;
const fire = (type: "load" | "error") => act(() => void pic().dispatchEvent(new Event(type)));

describe("usePicWait", () => {
  it("waits until the picture loads, and fades in only when the band could have shown", () => {
    render(h(Probe, { src: "a.png" }));
    expect(well().hasAttribute("data-pic-wait")).toBe(true);
    expect(well().hasAttribute("data-pic-view")).toBe(true); // no observer in jsdom: seen at once
    clock += 500;
    fire("load");
    expect(well().hasAttribute("data-pic-wait")).toBe(false);
    expect(pic().hasAttribute("data-pic-in")).toBe(true);
  });

  it("a fast picture does not fade in", () => {
    render(h(Probe, { src: "a.png" }));
    clock += 50;
    fire("load");
    expect(well().hasAttribute("data-pic-wait")).toBe(false);
    expect(pic().hasAttribute("data-pic-in")).toBe(false);
  });

  it("an error clears the wait too (the well stays, still)", () => {
    render(h(Probe, { src: "a.png" }));
    expect(well().hasAttribute("data-pic-wait")).toBe(true);
    fire("error");
    expect(well().hasAttribute("data-pic-wait")).toBe(false);
  });

  it("a picture already complete at mount never keeps waiting", () => {
    complete = true;
    width = 64;
    render(h(Probe, { src: "a.png" }));
    expect(well().hasAttribute("data-pic-wait")).toBe(false);
  });

  it("a complete but empty one (failed before React listened) settles a frame on; one that starts again meanwhile does not", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((f) => frames.push(f));
    complete = true;
    render(h(Probe, { src: "a.png" }));
    expect(well().hasAttribute("data-pic-wait")).toBe(true);
    act(() => frames.splice(0).forEach((f) => f(0)));
    expect(well().hasAttribute("data-pic-wait")).toBe(false);

    // a retry: WebKit still says complete for a moment after the address changes; the frame finds a load under way
    render(h(Probe, { src: "b.png" }));
    expect(well().hasAttribute("data-pic-wait")).toBe(true);
    complete = false;
    act(() => frames.splice(0).forEach((f) => f(0)));
    expect(well().hasAttribute("data-pic-wait")).toBe(true);
  });

  it("a reused element given another src waits again, and the old fade-in is gone", () => {
    render(h(Probe, { src: "a.png" }));
    clock += 500;
    fire("load");
    expect(pic().hasAttribute("data-pic-in")).toBe(true);
    clock += 10;
    render(h(Probe, { src: "b.png" }));
    expect(well().hasAttribute("data-pic-wait")).toBe(true);
    expect(pic().hasAttribute("data-pic-in")).toBe(false);
    // the 200 ms is counted from the new src
    clock += 50;
    fire("load");
    expect(well().hasAttribute("data-pic-wait")).toBe(false);
    expect(pic().hasAttribute("data-pic-in")).toBe(false);
  });
});

describe("WaitImg", () => {
  const thumb = (src: string) => h("span", null, h(WaitImg, { src }));
  it("puts the wait on its parent until the file answers", () => {
    render(thumb("a.png"));
    expect(well().hasAttribute("data-pic-wait")).toBe(true);
    clock += 500;
    fire("load");
    expect(well().hasAttribute("data-pic-wait")).toBe(false);
    expect(pic().hasAttribute("data-pic-in")).toBe(true);
  });
  it("an error clears it, and a cached picture never has it", () => {
    render(thumb("a.png"));
    fire("error");
    expect(well().hasAttribute("data-pic-wait")).toBe(false);
    complete = true;
    render(thumb("b.png"));
    expect(well().hasAttribute("data-pic-wait")).toBe(false);
  });
  it("another src waits again", () => {
    render(thumb("a.png"));
    clock += 500;
    fire("load");
    render(thumb("b.png"));
    expect(well().hasAttribute("data-pic-wait")).toBe(true);
    expect(pic().hasAttribute("data-pic-in")).toBe(false);
  });
});
