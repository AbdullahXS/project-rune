/** Searchable library of shapes and icons, shown in the colour and line they will arrive in. */
import type { VectorAsset } from "@rune/document";
import {
  ICONS,
  type IconInfo,
  iconAsset,
  SHAPES,
  type ShapeDefinition,
  type SolidIcon,
  solidIconAsset,
} from "@rune/graphics";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, Segmented } from "../../ui/primitives.tsx";
import { ColourPanel } from "../colour/ColourPanel.tsx";
import { PopoverButton } from "../controls/index.tsx";
import { StyleContext, type StyleCtx } from "../inspector/style-context.tsx";
import "../inspector/inspector.css";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Amount } from "./Amount.tsx";
import { colorOf } from "./Artwork.tsx";
import { dropOnPage, useDragOntoPage } from "./drag-place.ts";
import {
  CATEGORIES,
  type Category,
  findIcons,
  findShapes,
  findSolid,
  iconGroup,
  recentPicks,
  rememberPick,
  SHAPE_GROUPS,
  solidGroup,
} from "./library-index.ts";
import type { Paint } from "./model.ts";
import { ArtPreview } from "./Preview.tsx";
import "./vector.css";

type Look = "outline" | "solid" | "two-tone";
const LOOKS: { id: Look; label: string }[] = [
  { id: "outline", label: "Outline" },
  { id: "solid", label: "Solid" },
  { id: "two-tone", label: "Two-tone" },
];
type Entry = { shape: ShapeDefinition } | { icon: IconInfo } | { solid: SolidIcon; look: Look };
const idOf = (e: Entry) =>
  "shape" in e
    ? `shape:${e.shape.id}`
    : "icon" in e
      ? `icon:${e.icon.name}`
      : `${e.look}:${e.solid[0]}`;
const nameOf = (e: Entry) => ("shape" in e ? e.shape.name : "icon" in e ? e.icon.name : e.solid[0]);

/** Shapes stretch with their box and stay adjustable; icons keep their proportions. */
function build(entry: Entry, paint: Paint, width: number): VectorAsset {
  if ("icon" in entry) return iconAsset(entry.icon.name, { stroke: paint, strokeWidth: width });
  if ("solid" in entry)
    return solidIconAsset(entry.solid, { fill: paint, twoTone: entry.look === "two-tone" });
  const { shape } = entry;
  const filled = shape.create(undefined, { fill: paint, name: shape.name });
  // Only what is a line by nature takes the colour as its line.
  const open = Object.values(filled.nodes).some((n) => n.type !== "group" && n.fill === "none");
  const asset = open ? shape.create(undefined, { stroke: paint, name: shape.name }) : filled;
  return { ...asset, origin: "drawn" };
}

const Tile = memo(function Tile({
  entry,
  paint,
  width,
  onPick,
  onGrab,
}: {
  entry: Entry;
  paint: Paint;
  width: number;
  onPick: (entry: Entry) => void;
  onGrab: (e: React.PointerEvent<HTMLElement>, entry: Entry) => void;
}) {
  const asset = useMemo(() => build(entry, paint, width), [entry, paint, width]);
  const name = nameOf(entry);
  return (
    <button
      type="button"
      data-tile=""
      aria-label={"shape" in entry ? `${name} shape` : `${name} icon`}
      title={name}
      onClick={() => onPick(entry)}
      onPointerDown={(e) => onGrab(e, entry)}
      onDragStart={(e) => e.preventDefault()}
    >
      <ArtPreview asset={asset} />
      <span>{name.replaceAll("-", " ")}</span>
    </button>
  );
});

const byId = new Map<string, Entry>([
  ...SHAPES.map((shape) => [`shape:${shape.id}`, { shape }] as const),
  ...ICONS.map((icon) => [`icon:${icon.name}`, { icon }] as const),
]);
const entryOf = (id: string) => byId.get(id) as Entry;
const PAGE = 120;

export default function LibraryDialog({
  onPick,
  onClose,
}: {
  onPick: (asset: VectorAsset) => void;
  onClose: () => void;
}) {
  const store = useEditorStore();
  const dna = useEditor((s) => s.doc.dna);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category>("All");
  const [limit, setLimit] = useState(PAGE);
  const [recent] = useState(recentPicks);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [paint, setPaint] = useState<Paint>(() => ({
    token: `color.${
      Object.entries(dna.color).find(([, c]) => c.role === "accent")?.[0] ??
      Object.keys(dna.color)[0] ??
      "accent"
    }`,
  }));
  const [width, setWidth] = useState(2);
  const [look, setLook] = useState<Look>("outline");
  const [solids, setSolids] = useState<readonly SolidIcon[] | null>(null);
  useEffect(() => {
    // Half a megabyte of drawings is only fetched by who wants them.
    if (solids || (look === "outline" && !recent.some((id) => /^(solid|two-tone):/.test(id))))
      return;
    let wanted = true;
    import("@rune/graphics/icons-solid-data").then(
      (m) => wanted && setSolids(m.SOLID_ICON_DATA),
      () => wanted && setError("These icons could not be loaded"),
    );
    return () => {
      wanted = false;
    };
  }, [look, solids, recent]);
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useDragOntoPage(setDragging);

  const q = query.trim();
  const groups = useMemo(() => {
    const out: [string, Entry[]][] = [];
    if (q) {
      const shapes = findShapes(q);
      const icons: Entry[] =
        look === "outline"
          ? findIcons(q).map((i) => entryOf(`icon:${i.name}`))
          : findSolid(solids ?? [], q).map((solid) => ({ solid, look }));
      if (shapes.length > 0) out.push(["Shapes", shapes.map((s) => entryOf(`shape:${s.id}`))]);
      if (icons.length > 0) out.push(["Icons", icons]);
      return out;
    }
    if (category === "All") {
      const known = recent.flatMap((id): Entry[] => {
        const [kind, name] = id.split(":");
        if (kind !== "solid" && kind !== "two-tone") return [byId.get(id) ?? []].flat();
        const solid = solids?.find((s) => s[0] === name);
        return solid ? [{ solid, look: kind }] : [];
      });
      if (known.length > 0) out.push(["Recent", known]);
    }
    if (category === "All" || category === "Shapes") {
      for (const [name, ids] of SHAPE_GROUPS) {
        out.push([name, ids.flatMap((id) => byId.get(`shape:${id}`) ?? [])]);
      }
    }
    if (category !== "Shapes") {
      const all = category === "All";
      const icons: Entry[] =
        look === "outline"
          ? ICONS.filter((i) => all || iconGroup(i) === category).map((i) =>
              entryOf(`icon:${i.name}`),
            )
          : (solids ?? [])
              .filter((s) => all || solidGroup(s) === category)
              .map((solid) => ({ solid, look }));
      out.push([all ? "Icons" : category, icons]);
    }
    return out;
  }, [q, category, recent, look, solids]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new list starts at its top
  useEffect(() => {
    setLimit(PAGE);
    scroller.current?.scrollTo(0, 0);
  }, [q, category, look]);

  const latest = useRef({ paint, width, onPick, onClose, drag });
  latest.current = { paint, width, onPick, onClose, drag };
  const pick = useCallback((entry: Entry) => {
    const now = latest.current;
    if (now.drag.wasDrag()) return;
    rememberPick(idOf(entry));
    now.onPick(build(entry, now.paint, now.width));
  }, []);
  const grab = useCallback(
    (e: React.PointerEvent<HTMLElement>, entry: Entry) =>
      latest.current.drag.begin(e, (at) => {
        const now = latest.current;
        if (!dropOnPage(store, at, build(entry, now.paint, now.width))) return;
        rememberPick(idOf(entry));
        now.onClose();
      }),
    [store],
  );

  let left = limit;
  const total = groups.reduce((n, [, list]) => n + list.length, 0);

  /** Arrow keys walk through the grid the way it looks. */
  const walk = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const tiles = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-tile]")];
    const at = tiles.indexOf(document.activeElement as HTMLElement);
    const here = tiles[at]?.getBoundingClientRect();
    if (!here) return;
    let next: HTMLElement | undefined;
    if (e.key === "ArrowRight") next = tiles[at + 1];
    else if (e.key === "ArrowLeft") next = tiles[at - 1];
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const down = e.key === "ArrowDown";
      const list = down ? tiles.slice(at + 1) : tiles.slice(0, at).reverse();
      next = list.find((t) => {
        const r = t.getBoundingClientRect();
        return Math.abs(r.x - here.x) < 4 && (down ? r.y > here.y + 4 : r.y < here.y - 4);
      });
    } else return;
    e.preventDefault();
    next?.focus();
  };

  return (
    <StyleContext.Provider value={{ dna } as StyleCtx}>
      <Dialog title="Shapes and icons" isOpen onOpenChange={(open) => !open && onClose()} wide>
        <div className="lib" data-dragging={dragging || undefined}>
          <div className="lib-side">
            <input
              className="input"
              type="search"
              aria-label="Search shapes and icons"
              placeholder="Search"
              value={query}
              // biome-ignore lint/a11y/noAutofocus: the dialog exists to search
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
            />
            <fieldset className="lib-cats">
              <legend className="sr-only">Category</legend>
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={!q && category === c}
                  onClick={() => {
                    setQuery("");
                    setCategory(c);
                  }}
                >
                  {c}
                </button>
              ))}
            </fieldset>
            <div className="lib-look">
              <PopoverButton
                label={`Colour, ${typeof paint === "string" ? paint : paint.token.slice(6)}`}
                button={
                  <>
                    <span
                      className="ve-swatch"
                      style={{ background: colorOf(dna, paint, "transparent") }}
                    />
                    <span className="sf-paint-name">
                      {typeof paint === "string" ? paint : paint.token.slice(6)}
                    </span>
                  </>
                }
              >
                <ColourPanel
                  none={false}
                  label="Colour"
                  value={paint as never}
                  onPick={(v) => setPaint(v as Paint)}
                  onError={setError}
                />
              </PopoverButton>
              <Segmented label="Icons" value={look} options={LOOKS} onChange={setLook} />
              {look === "outline" ? (
                <Amount
                  label="Icon line"
                  value={width}
                  min={0.5}
                  max={4}
                  step={0.25}
                  neutral={2}
                  onChange={setWidth}
                />
              ) : null}
              {error ? (
                <p className="field-error" role="alert">
                  {error}
                </p>
              ) : null}
            </div>
          </div>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys between the tiles */}
          <div
            ref={scroller}
            className="lib-list"
            onKeyDown={walk}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (limit < total && el.scrollTop + el.clientHeight > el.scrollHeight - 600) {
                setLimit(limit + PAGE);
              }
            }}
          >
            {groups.map(([name, list]) => {
              const shown = list.slice(0, Math.max(0, left));
              left -= shown.length;
              return shown.length > 0 ? (
                <section key={name} aria-label={name}>
                  <h3>{name}</h3>
                  <div className="lib-grid">
                    {shown.map((entry) => (
                      <Tile
                        key={idOf(entry)}
                        entry={entry}
                        paint={paint}
                        width={width}
                        onPick={pick}
                        onGrab={grab}
                      />
                    ))}
                  </div>
                </section>
              ) : null;
            })}
            {total === 0 ? <p className="lib-none">No matches</p> : null}
          </div>
        </div>
      </Dialog>
    </StyleContext.Provider>
  );
}
