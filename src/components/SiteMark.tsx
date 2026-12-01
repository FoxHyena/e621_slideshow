"use client";

/**
 * The marks of the site switch (DESIGN.md "One switch for both sites", S5): the app's hexagon as it is for eLicks21; in
 * Inkbunny's grey with a green Play and two ears standing behind it for stInkBunny; half and half for Both (navy on the
 * left, grey on the right, the Play half gold and half green, no ears). The colours are the marks' own, not the screen's
 * tokens, so a mark is the same on either site's ground. Not Inkbunny's logo: the ears are on the app's own hexagon.
 */
import { useId } from "react";
import type { Site } from "@/lib/ib/ids";
import { HEX, TRI } from "./Avatar";

export type MarkSite = Site | "both";

const NAVY: [string, string] = ["#2B4D80", "#1F3C67"];
const GREY: [string, string] = ["#5C6365", "#474D4E"];
/** The Play's shift to the right of centre, as the app mark's (Avatar.tsx) */
const TX = 0.034;

/** The three hand names of the switch, in the order the owner set (eLicks21, stInkBunny, Both). */
export function SiteName({ site }: { site: MarkSite }) {
  if (site === "both") return <span className="wm" aria-hidden>Both</span>;
  return (
    <span className="wm" aria-hidden>
      {site === "ib" ? (
        <>
          <i>st</i>InkBunny
        </>
      ) : (
        <>
          <i>e</i>Licks<i>21</i>
        </>
      )}
    </span>
  );
}

/** What a screen reader hears for each site. */
export const SITE_LABEL: Record<MarkSite, string> = { e6: "eLicks21", ib: "stInkBunny", both: "Both" };

export function SiteMark({ site, className, live }: { site: MarkSite; className?: string; /** the ears grow in (a new side arriving) */ live?: boolean }) {
  const id = useId().replace(/[^\w-]/g, "");
  const [n, g, h, t, r, R] = ["n", "g", "h", "t", "r", "R"].map((k) => `${id}${k}`);
  const grad = (key: string, c: [string, string]) => (
    <linearGradient id={key} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor={c[0]} />
      <stop offset="1" stopColor={c[1]} />
    </linearGradient>
  );
  const ear = (d: -1 | 1) => (
    <g transform={`translate(${d * 0.44} -.6)`}>
      <g className="sitemark-ear">
        <g transform={`rotate(${d * 10})`}>
          <rect x="-.21" y="-1.08" width=".42" height="1.25" rx=".21" fill={`url(#${g})`} />
          <rect x="-.21" y="-1.08" width=".42" height=".5" rx=".21" fill="rgba(255,255,255,.1)" />
          <rect x="-.085" y="-.9" width=".17" height=".6" rx=".085" fill="rgba(115,210,22,.55)" />
        </g>
      </g>
    </g>
  );
  const body = (key: string) => (
    <>
      <path d={HEX} fill={`url(#${key})`} />
      <g clipPath={`url(#${h})`}>
        <path d={HEX} fill="rgba(255,255,255,.22)" />
        <path d={HEX} transform="translate(0 .04)" fill={`url(#${key})`} />
      </g>
    </>
  );
  const tri = (lip: string, main: string) => (
    <>
      <path d={TRI} fill={lip} />
      <g clipPath={`url(#${t})`}>
        <path d={TRI} transform="translate(0 .06)" fill={main} />
      </g>
    </>
  );
  const gold = tri("#A8871F", "#E8C446");
  const green = tri("#4E9A06", "#73D216");
  const play = (k: "e6" | "ib" | "split") => (
    <g transform={`translate(${TX} 0)`}>
      <path d={TRI} transform="translate(0 .04)" fill="rgba(255,255,255,.12)" />
      {k === "ib" ? green : gold}
      {k === "split" && <g clipPath={`url(#${r})`}>{green}</g>}
    </g>
  );
  return (
    <span className={`sitemark ${className ?? ""}`} data-site-mark={site} data-live={live || undefined} aria-hidden>
      <svg viewBox="-1 -1 2 2">
        <defs>
          {grad(n, NAVY)}
          {grad(g, GREY)}
          <clipPath id={h}>
            <path d={HEX} />
          </clipPath>
          <clipPath id={t}>
            <path d={TRI} />
          </clipPath>
          <clipPath id={r}>
            <rect x=".11" y="-1" width="1" height="2" />
          </clipPath>
          <clipPath id={R}>
            <rect x="0" y="-1" width="1" height="2" />
          </clipPath>
        </defs>
        {/* a faint rim, so the navy half holds on the bar and the bubbles (the same navy) */}
        {site === "ib" ? (
          <>
            {ear(-1)}
            {ear(1)}
            {body(g)}
            {play("ib")}
          </>
        ) : site === "e6" ? (
          <>
            {body(n)}
            {play("e6")}
          </>
        ) : (
          <>
            {body(n)}
            <g clipPath={`url(#${R})`}>{body(g)}</g>
            {play("split")}
          </>
        )}
        <path d={HEX} fill="none" stroke="rgba(255,255,255,.22)" strokeWidth=".05" />
      </svg>
    </span>
  );
}
