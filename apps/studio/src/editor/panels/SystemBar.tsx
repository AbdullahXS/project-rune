/** The project's design system as it is: its own colours and its own typeface. */
import { ChevronRight } from "lucide-react";
import { cssFamily, fontsHref, useFontLink } from "../dna/fonts-loader.ts";
import { useEditor } from "../store-context.tsx";

const MOST = 7;

export function SystemBar({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const colours = useEditor((s) => s.doc.dna.color);
  const fonts = useEditor((s) => s.doc.dna.font);
  const text = useEditor((s) => s.doc.dna.text);
  // The largest text style is the one the design is recognised by.
  const display = Object.values(text).sort((a, b) => b.size - a.size)[0];
  const font = display && fonts[display.font];
  useFontLink(
    font?.source === "google"
      ? fontsHref([{ family: font.family, weights: [display?.weight ?? 600] }])
      : null,
  );
  return (
    <button type="button" className="sys" aria-expanded={open} onClick={onToggle}>
      <span
        className="sys-type"
        aria-hidden
        style={
          font && { fontFamily: cssFamily(font.family, font.fallback), fontWeight: display?.weight }
        }
      />
      <span className="sys-main">
        <span className="sys-name">Design system</span>
        <span className="sys-colours" aria-hidden>
          {Object.entries(colours)
            .slice(0, MOST)
            .map(([key, c]) => (
              <i key={key} style={{ background: c.value }} />
            ))}
        </span>
      </span>
      <ChevronRight size={14} strokeWidth={1.5} aria-hidden />
    </button>
  );
}
