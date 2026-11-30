/**
 * A feed's keys on a computer (UX.md: "J/K card to card, L favorite, Enter plays from the card, G grid
 * toggle"; DESIGN.md "Keyboard shortcuts"): the sidebar's key handler loads this on the first such key,
 * since the first load is at its budget. `/` and Esc are the sidebar's and the shell's own.
 */
import { idFrom } from "@/lib/ib/ids";
import { getNav } from "@/nav/history";
import { postParam } from "@/nav/routes";
import { openPaused } from "@/player/intent";

/** What a visible thing is: on screen and not in a screen that is hidden, inert or behind another. */
const shown = (el: Element) => el.getClientRects().length > 0 && !el.closest("[inert],[hidden],[aria-hidden=true]");

/**
 * Where a card's top comes to rest: 12 under the floating top bar's 84 (it shows once the title has
 * scrolled away, so it counts before it is there), else 16 from the top.
 */
function restLine(): number {
  const titled = [...document.querySelectorAll(".topbar .screen-title")].some(shown);
  const artist = [...document.querySelectorAll(".compact-bar")].some((b) => b.parentElement && shown(b.parentElement));
  return titled || artist ? 96 : 16;
}

export function feedKey(key: string): void {
  if (key === "g") {
    [...document.querySelectorAll<HTMLElement>("[data-testid=grid-toggle]")].find(shown)?.click();
    return;
  }
  const cards = [...document.querySelectorAll<HTMLElement>("[data-testid=post-card]")].filter(shown);
  if (!cards.length) return;
  const line = restLine();
  // the card you are on: the first whose bottom is still well below the line
  const at = Math.max(
    0,
    cards.findIndex((c) => c.getBoundingClientRect().bottom > line + 48),
  );
  const card = cards[at];
  if (key === "j" || key === "k") {
    // J goes to the next card; K back to the top of this one if it has gone up past the line, else the one before
    const to = key === "j" ? cards[at + 1] : card.getBoundingClientRect().top < line - 1 ? card : cards[at - 1];
    if (!to) return;
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    // back at the feed's first card, the page goes back to its top, so the screen's head shows again
    if (to.dataset.index === "0") window.scrollTo({ top: 0, behavior });
    else window.scrollBy({ top: to.getBoundingClientRect().top - line, behavior });
    return;
  }
  if (key === "l") {
    card.querySelector<HTMLElement>("[data-testid=card-fav]")?.click();
    return;
  }
  if (key === "enter") {
    // data-post-id is the raw id (an Inkbunny key is negative); play= takes its own form
    const id = idFrom(Number(card.dataset.postId));
    if (id === null) return;
    openPaused(false);
    getNav().push({ screen: getNav().current().route.screen, play: postParam(id) });
  }
}
