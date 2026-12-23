"use client";

/**
 * What Tune's two pictures are made of (DESIGN.md "Tune"): a card that folds to its title, and the stops of its path, joined by goo.
 * `TunePicture.tsx` draws how For You picks, `PredPicture.tsx` how Pred mode does.
 */
import type { LucideIcon } from "lucide-react";
import { useId, useState, type CSSProperties, type ReactNode } from "react";

/**
 * "Hide" is kept per device (DESIGN.md "Tune"), under storage.ts's prefix. Kept here rather than in
 * storage.ts, which is in the first load; this screen loads later. Null: never asked.
 */
const PREFIX = "e6ss:v1:";
function loadHidden(key: string): boolean | null {
  try {
    const v = localStorage.getItem(PREFIX + key);
    return v === null ? null : v === "true";
  } catch {
    return null;
  }
}
function saveHidden(key: string, hidden: boolean): void {
  try {
    localStorage.setItem(PREFIX + key, String(hidden));
  } catch {
    // full or off: just not kept
  }
}

export function PictureCard({
  title,
  testId,
  hiddenKey,
  folded = false,
  children,
}: {
  title: string;
  testId: string;
  /** where Hide and Show are kept */
  hiddenKey: string;
  /** how it is until Hide or Show is tapped */
  folded?: boolean;
  /** `Stop`s */
  children: ReactNode;
}) {
  const id = useId();
  const [asked, setAsked] = useState(() => loadHidden(hiddenKey));
  const hidden = asked ?? folded;
  const toggle = () => {
    setAsked(!hidden);
    saveHidden(hiddenKey, !hidden);
  };
  return (
    <section className="panel-card tg-card" aria-labelledby={`${id}t`} data-fold={hidden || undefined} data-testid={testId}>
      <div className="tg-top">
        <h2 id={`${id}t`}>{title}</h2>
        <button type="button" aria-expanded={!hidden} aria-controls={hidden ? undefined : `${id}p`} aria-describedby={`${id}t`} onClick={toggle} data-testid={`${testId}-fold`}>
          {hidden ? "Show" : "Hide"}
        </button>
      </div>
      {!hidden && (
        <ol className="tg-path" id={`${id}p`}>
          {children}
        </ol>
      )}
    </section>
  );
}

/** The goo's filter, which `.tg-goo` names: once on a screen, however many cards it has. */
export function GooFilter() {
  return (
    <svg width="0" height="0" className="tg-filter" aria-hidden focusable="false">
      <defs>
        <filter id="tg-goo" x="-20%" y="-20%" width="140%" height="150%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation={2.4} />
          <feColorMatrix mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" />
        </filter>
      </defs>
    </svg>
  );
}

export function Stop({
  k,
  Icon,
  title,
  note,
  last,
  children,
  text,
}: {
  k: number;
  Icon: LucideIcon;
  title: string;
  note: string;
  last?: boolean;
  children?: ReactNode;
  text?: ReactNode;
}) {
  return (
    <li data-testid="tg-stop">
      <span className="tg-goo" aria-hidden style={{ "--i": k } as CSSProperties} data-last={last || undefined}>
        <i className="n" />
        {!last && (
          <>
            <i className="t" />
            <i className="d" data-testid="tg-drop" />
            <i className="n2" />
          </>
        )}
      </span>
      <span className="tg-glyph" aria-hidden>
        <Icon strokeWidth={2.4} />
      </span>
      <div className="tg-head">
        <h3>{title}</h3>
        <span>{note}</span>
      </div>
      {children && <div className="tg-mini">{children}</div>}
      {text && <p>{text}</p>}
    </li>
  );
}
