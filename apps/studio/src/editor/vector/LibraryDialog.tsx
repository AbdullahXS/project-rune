/** Searchable library of shapes and icons. */
import type { VectorAsset } from "@rune/document";
import { iconAsset, SHAPES, searchIcons, vectorToSvg } from "@rune/graphics";
import { useMemo, useState } from "react";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { useEditor } from "../store-context.tsx";
import { colorOf } from "./Artwork.tsx";
import "./vector.css";

const matches = (query: string, words: readonly string[]) =>
  words.some((w) => w.toLowerCase().includes(query));

export default function LibraryDialog({
  onPick,
  onClose,
}: {
  onPick: (asset: VectorAsset) => void;
  onClose: () => void;
}) {
  const dna = useEditor((s) => s.doc.dna);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const accent =
    Object.entries(dna.color).find(([, c]) => c.role === "accent")?.[0] ??
    Object.keys(dna.color)[0] ??
    "accent";
  const paint = { token: `color.${accent}` };
  const shapes = SHAPES.filter((s) => !q || matches(q, [s.name, s.id, ...s.keywords]));
  const icons = useMemo(() => searchIcons(q, 90), [q]);
  // Previews follow the text colour of the dialog; the placed artwork keeps its brand colour.
  const thumb = (asset: VectorAsset) => (
    <span
      aria-hidden
      className="ve-thumb"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: built-in artwork, escaped by the serialiser
      dangerouslySetInnerHTML={{
        __html: vectorToSvg(asset, {
          resolveColor: () => colorOf(dna, undefined, "currentColor"),
        }),
      }}
    />
  );
  return (
    <Dialog title="Shapes and icons" isOpen onOpenChange={(open) => !open && onClose()} wide>
      <div className="ve-library">
        <input
          className="input"
          type="search"
          aria-label="Search shapes and icons"
          placeholder="Search, e.g. arrow or heart"
          value={query}
          // biome-ignore lint/a11y/noAutofocus: the dialog exists to search
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="ve-library-scroll">
          {shapes.length > 0 ? <h3>Shapes</h3> : null}
          <ul className="ve-library-grid">
            {shapes.map((shape) => (
              <li key={shape.id}>
                <button
                  type="button"
                  aria-label={`${shape.name} shape`}
                  title={shape.name}
                  onClick={() => onPick(shape.create(undefined, { fill: paint, name: shape.name }))}
                >
                  {thumb(shape.create())}
                </button>
              </li>
            ))}
          </ul>
          {icons.length > 0 ? <h3>Icons</h3> : null}
          <ul className="ve-library-grid">
            {icons.map((icon) => (
              <li key={icon.name}>
                <button
                  type="button"
                  aria-label={`${icon.name} icon`}
                  title={icon.name}
                  onClick={() => onPick(iconAsset(icon.name, { stroke: paint }))}
                >
                  {thumb(iconAsset(icon.name))}
                </button>
              </li>
            ))}
          </ul>
          {shapes.length + icons.length === 0 ? <p className="hint">Nothing matches.</p> : null}
        </div>
        <div className="dialog-actions">
          <Button onPress={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  );
}
