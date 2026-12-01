/**
 * How a toast looks (DESIGN.md "Toast", proposed): Sonner unstyled, dressed in the app's own classes.
 * Every toast has a 28 mark: a typed toast's icon from here, a call's own icon (an artist's mark, a
 * glyph), or, for a plain one, a well with an info glyph (CSS). The action is a glyph in a round
 * button (since 2026-11-30: Undo, Reload, Open), its word kept as its label, with a ring that empties
 * over the toast's 6 s.
 */
import { CircleAlert, Check, ExternalLink, Info, RotateCw, TriangleAlert, Undo2, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export const TOAST_ICONS = {
  success: <Check data-tone="ok" />,
  error: <CircleAlert data-tone="danger" />,
  info: <Info />,
  warning: <TriangleAlert data-tone="danger" />,
};

export const TOAST_CLASSES = {
  toast: "toast6",
  icon: "toast6-mark",
  content: "toast6-text",
  title: "toast6-title",
  description: "toast6-sub",
  actionButton: "toast6-undo",
  cancelButton: "toast6-undo",
};

/** A toast with an action stays 6 s (UX.md), one without 4 s. */
export const ACTION_MS = 6000;

let ring = 0;
/** For a toast with an action: its ring restarts even when the toast is updated in place. */
export const actionLook = () => ({ duration: ACTION_MS, classNames: { actionButton: `toast6-undo${++ring % 2 ? "" : " ring-b"}` } });

/** DESIGN.md "Toast": the action's glyph; the word stays its name for a screen reader and on hover. */
const GLYPHS = { Undo: Undo2, Reload: RotateCw, Open: ExternalLink } as const;

/** A toast's action: its glyph in the round button, `word` as its label. Another word brings its own glyph (the Inkbunny chunk's "Sign in again"). */
export function act(word: keyof typeof GLYPHS, onClick: () => void): ActionOf;
export function act(word: string, onClick: () => void, glyph: LucideIcon): ActionOf;
export function act(word: string, onClick: () => void, Glyph: LucideIcon = GLYPHS[word as keyof typeof GLYPHS]) {
  return {
    label: (
      <span className="toast6-act" title={word}>
        <Glyph aria-hidden />
        <span className="sr-only">{word}</span>
      </span>
    ),
    onClick,
  };
}
type ActionOf = { label: ReactNode; onClick: () => void };

/** A message with a name (an artist, a tag) that never breaks across lines: one too long for a line ends in "…". */
export function named(message: string, name: string): ReactNode {
  const at = message.indexOf(name);
  if (at < 0 || !name) return message;
  return (
    <>
      {message.slice(0, at)}
      <span className="toast6-nm">{name}</span>
      {message.slice(at + name.length)}
    </>
  );
}
