/** Trying results in the design: the arrows move between them, Escape takes it all back. */
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import type { Target } from "../fit/frame.ts";
import type { Previews } from "../online/previews.ts";
import type { Result } from "../online/types.ts";
import { tryIn } from "./preview.ts";

const ARROWS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];

/** The button an arrow leads to, in a grid of any number of columns. */
function neighbour(buttons: HTMLElement[], from: number, key: string): HTMLElement | undefined {
  if (key === "ArrowLeft") return buttons[from - 1];
  if (key === "ArrowRight") return buttons[from + 1];
  const at = buttons[from]!.getBoundingClientRect();
  const down = key === "ArrowDown";
  const rows = buttons
    .map((b) => [b, b.getBoundingClientRect()] as const)
    .filter(([, r]) => (down ? r.top > at.top + 1 : r.top < at.top - 1));
  const row = (down ? Math.min : Math.max)(...rows.map(([, r]) => r.top));
  return rows
    .filter(([, r]) => Math.abs(r.top - row) <= 1)
    .sort(([, a], [, b]) => Math.abs(a.left - at.left) - Math.abs(b.left - at.left))[0]?.[0];
}

export function useTry(
  target: Target | null,
  previews: Previews | null,
  onTrying: (trying: boolean) => void,
) {
  const [trying, setTrying] = useState(false);
  const shown = useRef<{ undo: () => void; url: string } | null>(null);
  const asked = useRef(0);

  const clear = useCallback(() => {
    shown.current?.undo();
    if (shown.current) URL.revokeObjectURL(shown.current.url);
    shown.current = null;
  }, []);

  const stop = useCallback(() => {
    asked.current++;
    clear();
    setTrying(false);
    onTrying(false);
  }, [clear, onTrying]);

  useEffect(() => stop, [stop]);

  const show = useCallback(
    (result: Result) => {
      if (!target || !previews) return;
      const turn = ++asked.current;
      void (async () => {
        const url = URL.createObjectURL(await previews(result));
        const image = new Image();
        image.src = url;
        await image.decode();
        if (turn !== asked.current) return URL.revokeObjectURL(url);
        clear();
        const undo = tryIn(target, url, {
          width: image.naturalWidth,
          height: image.naturalHeight,
        });
        if (!undo) return URL.revokeObjectURL(url);
        shown.current = { undo, url };
        setTrying(true);
        onTrying(true);
      })().catch(() => {});
    },
    [target, previews, clear, onTrying],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const button = e.target as HTMLElement;
    if (e.key === "Escape" && trying) {
      // The first Escape only takes the picture back; the panel stays.
      e.preventDefault();
      e.stopPropagation();
      stop();
      return;
    }
    if (!button.matches("[data-try]") || !ARROWS.includes(e.key)) return;
    e.preventDefault();
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-try]")];
    const next = neighbour(all, all.indexOf(button), e.key);
    next?.focus();
    next?.scrollIntoView({ block: "nearest" });
  };

  /**
   * Leaving the results takes the picture back. Not on the way to a tile's own buttons: the panel
   * would grow again under the pointer before the press arrived.
   */
  const onBlur = (e: React.FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) stop();
  };

  return { trying, show, stop, onKeyDown, onBlur };
}
