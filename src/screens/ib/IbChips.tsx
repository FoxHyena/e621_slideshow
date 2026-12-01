"use client";

/**
 * The Inkbunny chips (UX §3, §5): Media (e621's own menu), the order, Newest or Popular, and on Popular
 * the span, Today · Week · Month. The same chip and menu parts as e621's; each menu is a sheet, so Back
 * and Esc close it as they do there. A handler closes its sheet itself (a screen's `replaceScreen`, or
 * the pane's own).
 */
import { ChevronDown } from "lucide-react";
import { Menu, MenuRow } from "@/components/Menu";
import { FilterSheet, SHEET_PREFIX } from "@/feed/Chips";
import { DEFAULT_FILTERS, mediaLabel } from "@/lib/feed/filters";
import type { IbOrder } from "@/lib/ib/feeds";
import { POPULAR_DAYS } from "@/lib/ib/feeds";
import { getNav } from "@/nav/history";
import { useScreen } from "@/shell/context";
import { Dropdown } from "@/shell/Dropdown";
import { DAYS_LABEL, ORDER_LABEL, type Media } from "./params";

const MEDIA = SHEET_PREFIX + "media";
const ORDER = SHEET_PREFIX + "ib-order";
const DAYS = SHEET_PREFIX + "ib-days";

function Chip({ label, on, name, open, onClick, testId }: { label: string; on: boolean; name: string; open: boolean; onClick: () => void; testId: string }) {
  return (
    <button type="button" className="chip" data-on={on || undefined} aria-haspopup="dialog" aria-expanded={open} data-menu={name} onClick={onClick} data-testid={testId}>
      <span>{label}</span>
      <ChevronDown aria-hidden />
    </button>
  );
}

export function IbChips({
  media,
  onMedia,
  order,
  onOrder,
  days,
  onDays,
  hideFaved,
  onHideFaved,
  fixedOrder,
  orderLabels = ORDER_LABEL,
}: {
  media?: Media;
  onMedia?: (m: Media) => void;
  order?: IbOrder;
  onOrder?: (o: IbOrder) => void;
  days?: number;
  onDays?: (d: number) => void;
  /** Hide favorited (S2c): a toggle chip, on the signed-in screens (Following) */
  hideFaved?: boolean;
  onHideFaved?: (on: boolean) => void;
  /** An order that can't be changed (Both's favorites: "Newest uploads", UX §8): shown as a chip so the screen says how it is ordered */
  fixedOrder?: string;
  /** the order chip's words: Both says "Most favorited" where Inkbunny says "Popular" (S6) */
  orderLabels?: Record<IbOrder, string>;
}) {
  const { sheet } = useScreen();
  const open = (name: string) => getNav().openSheet(name);
  return (
    <>
      <div className="chips" role="toolbar" aria-label="Filters" data-testid="chips">
        {media && onMedia && <Chip label={mediaLabel(media) ?? "Media"} on={mediaLabel(media) !== null} name={MEDIA} open={sheet === MEDIA} onClick={() => open(MEDIA)} testId="chip-media" />}
        {hideFaved !== undefined && onHideFaved && (
          <button type="button" className="chip" data-on={hideFaved || undefined} aria-pressed={hideFaved} onClick={() => onHideFaved(!hideFaved)} data-testid="chip-hide-faved">
            <span>Hide favorited</span>
          </button>
        )}
        {fixedOrder && (
          <span className="chip" aria-disabled="true" data-testid="chip-order-fixed">
            <span>{fixedOrder}</span>
          </span>
        )}
        {order && onOrder && <Chip label={orderLabels[order]} on={order !== "new"} name={ORDER} open={sheet === ORDER} onClick={() => open(ORDER)} testId="chip-ib-order" />}
        {days !== undefined && onDays && <Chip label={DAYS_LABEL[days] ?? "Week"} on={days !== 7} name={DAYS} open={sheet === DAYS} onClick={() => open(DAYS)} testId="chip-ib-days" />}
      </div>
      {media && onMedia && <FilterSheet sheet={sheet} filters={{ ...DEFAULT_FILTERS, media }} apply={(f) => onMedia(f.media)} />}
      {order && onOrder && sheet === ORDER && (
        <Dropdown anchor={ORDER} label="Order" width={200} menu testId="sheet-ib-order">
          <Menu label="Order">
            {(["new", "pop"] as const).map((o) => (
              <MenuRow key={o} on={order === o} onPick={() => onOrder(o)} testId={`order-${o}`}>
                {orderLabels[o]}
              </MenuRow>
            ))}
          </Menu>
        </Dropdown>
      )}
      {days !== undefined && onDays && sheet === DAYS && (
        <Dropdown anchor={DAYS} label="Span" width={200} menu testId="sheet-ib-days">
          <Menu label="Span">
            {POPULAR_DAYS.map((d) => (
              <MenuRow key={d} on={days === d} onPick={() => onDays(d)} testId={`days-${d}`}>
                {DAYS_LABEL[d]}
              </MenuRow>
            ))}
          </Menu>
        </Dropdown>
      )}
    </>
  );
}
