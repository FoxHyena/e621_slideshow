"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ImgHTMLAttributes, type SyntheticEvent } from "react";

/**
 * A picture on its way (DESIGN.md "A waiting picture wears the band"): the empty well it will fill carries
 * `data-wait` until the file has answered, loaded or failed. CSS draws the band on `[data-wait]` (globals.css
 * "A waiting picture"); it starts after 200 ms, so a cached picture never shows it, and stops after 20 s.
 * A picture that fails for good leaves the well as it is, still.
 *
 * `wait` goes on the well; `img` spreads onto the `<img>` (`img.onLoad` / `img.onError` take the caller's own
 * handlers, which run after). A picture that arrives after the band could have shown fades in over the well.
 */
export function usePicWait(src: string | null | undefined, onLoad?: () => void, onError?: () => void) {
  const [settled, setSettled] = useState<string | null>(null);
  const [mounted] = useState(() => (typeof performance === "undefined" ? 0 : performance.now()));
  const ref = useCallback((el: HTMLImageElement | null) => {
    // one that finished before React could listen (cached, or failed once) is settled too
    if (el?.complete && el.getAttribute("src")) setSettled(el.getAttribute("src"));
  }, []);
  const img = {
    ref,
    onLoad: (e: SyntheticEvent<HTMLImageElement>) => {
      // after 200 ms the band was showing: the picture fades in over it
      if (typeof performance !== "undefined" && performance.now() - mounted > 200) e.currentTarget.setAttribute("data-in", "");
      setSettled(src ?? null);
      onLoad?.();
    },
    onError: () => {
      setSettled(src ?? null);
      onError?.();
    },
  };
  return { wait: !!src && settled !== src ? ("" as const) : undefined, img };
}

/**
 * One of an artist card's three previews. `pending`: the read that finds their posts has not answered yet (an
 * Inkbunny card waits its turn); with none to show once it has, the well stays quiet for good.
 */
export function PreviewWell({ src, pending = false }: { src: string | null | undefined; pending?: boolean }) {
  const { wait, img } = usePicWait(src);
  return (
    <span className="sugg-tile" data-wait={src ? wait : pending ? "" : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element -- remote thumbnails, no Next image optimization */}
      {src && <img src={src} alt="" loading="lazy" decoding="async" draggable={false} {...img} />}
    </span>
  );
}

/**
 * A picture whose well is its parent element (a thumbnail in a button or a span the parent owns): the parent
 * carries `data-wait` until the file answers. For the places that keep no state of their own.
 */
export function WaitImg(props: ImgHTMLAttributes<HTMLImageElement>) {
  const el = useRef<HTMLImageElement>(null);
  const { src } = props;
  useLayoutEffect(() => {
    const pic = el.current;
    const well = pic?.parentElement;
    if (!pic || !well || !src || pic.complete) return;
    const t0 = performance.now();
    well.setAttribute("data-wait", "");
    const done = (e: Event) => {
      well.removeAttribute("data-wait");
      if (e.type === "load" && performance.now() - t0 > 200) pic.setAttribute("data-in", "");
    };
    pic.addEventListener("load", done);
    pic.addEventListener("error", done);
    return () => {
      pic.removeEventListener("load", done);
      pic.removeEventListener("error", done);
      well.removeAttribute("data-wait");
    };
  }, [src]);
  // eslint-disable-next-line @next/next/no-img-element -- remote thumbnails, no Next image optimization
  return <img ref={el} alt="" loading="lazy" decoding="async" draggable={false} {...props} />;
}
