"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ImgHTMLAttributes, type SyntheticEvent } from "react";

/**
 * A picture on its way (DESIGN.md "A waiting picture wears the band"): the empty well it will fill carries
 * `data-pic-wait` until the file has answered, loaded or failed, and `data-pic-view` once it has been on
 * screen. CSS draws the band when it has both (globals.css "A waiting picture"): it starts when the well is
 * seen, after 200 ms (so a cached picture never shows it), and stops after 20 s from then, so a tile
 * scrolled to late still wears it. A picture that fails for good leaves the well as it is, still.
 */

/** One observer for every waiting well: it marks a well seen the first time it is on screen, then lets go of it. */
let io: IntersectionObserver | null = null;
export function watchWell(well: Element): void {
  if (typeof IntersectionObserver !== "function") {
    well.setAttribute("data-pic-view", "");
    return;
  }
  io ??= new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.setAttribute("data-pic-view", "");
      io?.unobserve(e.target);
    }
  });
  io.observe(well);
}
export function unwatchWell(well: Element | null | undefined): void {
  if (well) io?.unobserve(well);
}

/**
 * `wait` and `well` go on the well (the element the picture fills); `img` spreads onto the `<img>` (its
 * `onLoad` / `onError` run the caller's own handlers after). A picture that arrives after the band could
 * have shown fades in over the well; the time is measured from when this `src` was first drawn.
 */
export function usePicWait(src: string | null | undefined, onLoad?: () => void, onError?: () => void) {
  const [settled, setSettled] = useState<string | null>(null);
  const [drawn, setDrawn] = useState<{ src: string | null | undefined; at: number }>(() => ({ src, at: now() }));
  if (drawn.src !== src) setDrawn({ src, at: now() });
  const well = useRef<HTMLElement | null>(null);
  const pic = useRef<HTMLImageElement | null>(null);
  const settle = (s: string | null) => {
    setSettled(s);
    unwatchWell(well.current);
  };
  // a reused element given another picture: the old fade-in is over
  useEffect(() => {
    pic.current?.removeAttribute("data-pic-in");
  }, [src]);
  const wellRef = useCallback((el: HTMLElement | null) => {
    well.current = el;
    if (el) watchWell(el);
    return () => unwatchWell(el);
  }, []);
  const img = {
    ref: (el: HTMLImageElement | null) => {
      pic.current = el;
      // One that finished before React could listen (cached, or failed once) is settled too. A loaded one at once;
      // a complete one with nothing in it is broken, or WebKit still reporting the last address as a new one
      // starts: settled only if a frame on it is still complete, still empty and still for the same address.
      if (!el || !el.complete) return;
      const at = el.getAttribute("src");
      if (!at) return;
      if (el.naturalWidth > 0) settle(at);
      else
        requestAnimationFrame(() => {
          if (pic.current === el && el.complete && el.naturalWidth === 0 && el.getAttribute("src") === at) settle(at);
        });
    },
    onLoad: (e: SyntheticEvent<HTMLImageElement>) => {
      const el = e.currentTarget;
      const fade = now() - drawn.at > 200;
      const reveal = () => {
        // this load's picture is gone (the address changed, as in a retry): its fade and settling aren't the new one's
        if (el.getAttribute("src") !== (src ?? null)) return;
        // after 200 ms the band could have been showing: the picture fades in over it
        if (fade) el.setAttribute("data-pic-in", "");
        settle(src ?? null);
      };
      // `load` is the file in; `decoding="async"` leaves its pixels for later. Fading in (or dropping the band
      // from) a picture that is not decoded yet is what WebKit draws half-way or not at all until a repaint, so
      // the reveal waits for the bitmap (a failed decode reveals anyway).
      // (raced with 2 s, so a decode that hangs can't keep the band on)
      if (fade && typeof el.decode === "function") {
        let once = false;
        const go = () => {
          if (once) return;
          once = true;
          reveal();
        };
        el.decode().then(go, go);
        setTimeout(go, 2000);
      } else reveal();
      onLoad?.();
    },
    onError: () => {
      settle(src ?? null);
      onError?.();
    },
  };
  return { wait: !!src && settled !== src ? ("" as const) : undefined, well: wellRef, img };
}
const now = () => (typeof performance === "undefined" ? 0 : performance.now());

/**
 * One of an artist card's three previews. `pending`: the read that finds their posts has not answered yet (an
 * Inkbunny card waits its turn); with none to show once it has, the well stays quiet for good.
 */
export function PreviewWell({ src, pending = false }: { src: string | null | undefined; pending?: boolean }) {
  const { wait, well, img } = usePicWait(src);
  return (
    <span ref={well} className="sugg-tile" data-pic-wait={src ? wait : pending ? "" : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element -- remote thumbnails, no Next image optimization */}
      {src && <img src={src} alt="" loading="lazy" decoding="async" draggable={false} {...img} />}
    </span>
  );
}

/**
 * A picture whose well is its parent element (a thumbnail in a button or a span the parent owns): the parent
 * carries `data-pic-wait` until the file answers. For the places that keep no state of their own.
 */
export function WaitImg(props: ImgHTMLAttributes<HTMLImageElement>) {
  const el = useRef<HTMLImageElement>(null);
  const { src } = props;
  useLayoutEffect(() => {
    const pic = el.current;
    const well = pic?.parentElement;
    if (!pic || !well || !src) return;
    pic.removeAttribute("data-pic-in");
    if (pic.complete) return;
    const t0 = now();
    well.setAttribute("data-pic-wait", "");
    watchWell(well);
    const done = (e: Event) => {
      unwatchWell(well);
      well.removeAttribute("data-pic-wait");
      if (e.type === "load" && now() - t0 > 200) pic.setAttribute("data-pic-in", "");
    };
    pic.addEventListener("load", done);
    pic.addEventListener("error", done);
    return () => {
      pic.removeEventListener("load", done);
      pic.removeEventListener("error", done);
      unwatchWell(well);
      well.removeAttribute("data-pic-wait");
      well.removeAttribute("data-pic-view");
    };
  }, [src]);
  // eslint-disable-next-line @next/next/no-img-element -- remote thumbnails, no Next image optimization
  return <img ref={el} alt="" loading="lazy" decoding="async" draggable={false} {...props} />;
}
