/** Artwork drawn outside the page, with the project's colours. */
import { tokenVar } from "@rune/compiler";
import type { VectorAsset } from "@rune/document";
import { type ButtonHTMLAttributes, type CSSProperties, useMemo } from "react";
import { VectorSvg } from "../canvas/VectorSvg.tsx";
import { useEditor } from "../store-context.tsx";
import "./vector.css";

export function useTokenColours(): CSSProperties {
  const color = useEditor((s) => s.doc.dna.color);
  return useMemo(
    () =>
      Object.fromEntries(
        Object.entries(color).map(([key, c]) => [
          tokenVar(`color.${key}`)?.slice(4, -1) ?? "",
          c.value,
        ]),
      ) as CSSProperties,
    [color],
  );
}

export function ArtPreview({ asset, className = "" }: { asset: VectorAsset; className?: string }) {
  const colours = useTokenColours();
  // Drawn artwork stretches with its element; a preview keeps its proportions.
  const shown = useMemo<VectorAsset>(() => ({ ...asset, origin: "generated" }), [asset]);
  return (
    <span className={`ve-art ${className}`} style={colours} aria-hidden>
      <VectorSvg asset={shown} />
    </span>
  );
}

/** One of several, chosen by its picture or colour. Arrow keys move between them. */
export function Choice({
  isOn,
  ...props
}: { isOn: boolean } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "role" | "type">) {
  return (
    <button
      type="button"
      {...{ role: "radio", "aria-checked": isOn }}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        const all = [
          ...(e.currentTarget
            .closest('[role="radiogroup"]')
            ?.querySelectorAll<HTMLElement>('[role="radio"]') ?? []),
        ];
        if (!by || all.length === 0) return;
        e.preventDefault();
        all[(all.indexOf(e.currentTarget) + by + all.length) % all.length]?.focus();
      }}
      {...props}
    />
  );
}
