/** The look, answered in pictures of the person's own element and in words. */
import { resolveToken } from "@rune/document";
import { BookOpenCheck } from "lucide-react";
import { useMemo } from "react";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { getBridge } from "../bridge.ts";
import { PopoverButton } from "../controls/index.tsx";
import { ElementPreview } from "../inspector/ElementPreview.tsx";
import { RadioGrid } from "../inspector/guided/RadioGrid.tsx";
import { useStyleCtx } from "../inspector/style-context.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { alike } from "./alike.ts";
import { DepthEditor, useEffects } from "./EffectsPanel.tsx";
import { type Depth, type Effect, FIRST_DEPTH, type Layer, shadowCss } from "./effects.ts";
import { FillEditor, FillFace, PictureFill, useFills } from "./FillPanel.tsx";
import { type Fill, fillImage, fillName, moodsOf, solidOf } from "./fills.ts";
import { parseAny, type Rgba } from "./maths.ts";
import { groundsOf } from "./palettes.ts";
import { SliderAmount } from "./parts.tsx";
import { CORNER_KEYS } from "./stroke.ts";

const LETTERED = new Set(["button", "link", "text", "heading"]);
const HOLDERS = new Set(["root", "section", "frame"]);

const GROUND: Record<string, string> = { bg: "Page", surface: "Surface", text: "Ink" };
const groundName = (key: string) =>
  GROUND[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replace(/[-_]+/g, " ");

/** Colours of the words inside that stand directly on this element's ground. */
export function useLetters(): Rgba[] | null {
  const store = useEditorStore();
  const { node } = useStyleCtx();
  const doc = useEditor((s) => s.doc);
  return useMemo(() => {
    if (!HOLDERS.has(node.type)) return null;
    const bridge = getBridge(store);
    const found: Rgba[] = [];
    const walk = (id: string) => {
      for (const child of doc.nodes[id]?.children ?? []) {
        const css = bridge?.style(child);
        const ground = css ? parseAny(css.backgroundColor) : null;
        if (!css || (ground && ground.a > 0.5)) continue;
        const letters = LETTERED.has(doc.nodes[child]?.type ?? "") ? parseAny(css.color) : null;
        if (letters) found.push(letters);
        walk(child);
      }
    };
    walk(node.id);
    return found;
  }, [store, node, doc]);
}

export function FillGuided() {
  const { ctx, fills, mixed, write, setError, error } = useFills();
  const letters = useLetters();
  const assets = useEditor((s) => s.doc.assets);
  const urls = useAssetUrls(assets);
  const { node, nodes, dna } = ctx;
  if (!nodes.every((n) => LETTERED.has(n.type) || HOLDERS.has(n.type))) return null;
  const holder = HOLDERS.has(node.type);
  const palettes = groundsOf(dna, letters).slice(0, 12);
  const bottom = fills.at(-1);
  const ground = bottom?.type === "solid" ? bottom.color : undefined;
  const above = ground === undefined ? fills : fills.slice(0, -1);
  const top = fills[0];
  return (
    <>
      {palettes.some((p) => p.readable) ? (
        <p className="gd-key">
          <BookOpenCheck size={12} aria-hidden /> Easy to read
        </p>
      ) : null}
      {palettes.length > 1 ? (
        <RadioGrid className="gd-moods" label="Colours">
          {palettes.map((p) => (
            // biome-ignore lint/a11y/useSemanticElements: a picture of the element in a single choice
            <button
              key={p.key}
              type="button"
              role="radio"
              className="st-cell"
              aria-checked={!mixed && alike(ground, p.look.backgroundColor)}
              aria-label={groundName(p.key)}
              aria-description={p.readable ? "Easy to read" : undefined}
              title={p.readable ? "Easy to read" : undefined}
              onClick={() => setError(ctx.apply({ set: p.look }, "Colours", "palette"))}
            >
              {node.type === "root" ? (
                <Tile background={solidOf(dna, p.look.backgroundColor as { token: string })} />
              ) : (
                <ElementPreview nodeId={node.id} look={p.look} height={52} />
              )}
              <span>
                {p.readable ? <BookOpenCheck size={12} aria-hidden /> : null} {groundName(p.key)}
              </span>
            </button>
          ))}
        </RadioGrid>
      ) : null}
      {holder ? (
        <RadioGrid className="gd-moods" label="Background mood">
          {moodsOf(dna).map((m) => (
            // biome-ignore lint/a11y/useSemanticElements: a picture of the element in a single choice
            <button
              key={m.id}
              type="button"
              role="radio"
              className="st-cell"
              aria-checked={!mixed && alike(above, m.layers)}
              onClick={() =>
                write(
                  [...m.layers, ...(bottom && ground !== undefined ? [bottom] : [])],
                  "Background mood",
                )
              }
            >
              {node.type === "root" ? (
                <Tile
                  background={[
                    ...m.layers.map((l) => fillImage(dna, l)),
                    ground ? solidOf(dna, ground) : "#ffffff",
                  ].join(", ")}
                />
              ) : (
                <ElementPreview
                  nodeId={node.id}
                  look={{ backgroundLayers: m.layers }}
                  height={52}
                />
              )}
              <span>{m.label}</span>
            </button>
          ))}
        </RadioGrid>
      ) : null}
      {holder ? (
        <details className="gd-more">
          <summary>Picture behind</summary>
          <PictureFill
            fill={top?.type === "image" ? top : { type: "solid", color: "transparent" }}
            urls={urls}
            onChange={(next) =>
              write([next, ...(top?.type === "image" ? fills.slice(1) : fills)], "Picture behind")
            }
            onError={setError}
          />
          {top?.type === "image" ? (
            <button
              type="button"
              className="gd-chip"
              onClick={() => write(fills.slice(1), "No picture behind")}
            >
              Remove picture
            </button>
          ) : null}
        </details>
      ) : null}
      {top && !mixed ? (
        <Exact label="Exact fill" fill={top} name={nameOf(top, assets)} url={urlOf(top, urls)}>
          <FillEditor
            fill={top}
            only={fills.length === 1}
            urls={urls}
            onChange={(next) => write([next, ...fills.slice(1)])}
            onError={setError}
          />
        </Exact>
      ) : null}
      {error ? (
        <p className="ct-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}

/** A whole page is too much for a small picture; its ground says enough. */
const Tile = ({ background }: { background: string }) => (
  <span className="ep gd-tile" aria-hidden data-look-skip style={{ background }} />
);

const nameOf = (f: Fill, assets: Record<string, { name: string }>) =>
  fillName(f, f.type === "image" ? assets[f.assetId]?.name : undefined);
const urlOf = (f: Fill, urls: ReadonlyMap<string, string>) =>
  f.type === "image" ? urls.get(f.assetId) : undefined;

function Exact({
  label,
  fill,
  name,
  url,
  children,
}: {
  label: string;
  fill: Fill;
  name: string;
  url: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div className="cf" data-set="">
      <PopoverButton
        label={label}
        shows={name}
        className="ct-open cf-open"
        width={280}
        floating
        button={<FillFace fill={fill} name={name} url={url} />}
      >
        {children}
      </PopoverButton>
    </div>
  );
}

/** From square to round: half the shorter side is as round as it gets. */
export function BorderGuided() {
  const store = useEditorStore();
  const ctx = useStyleCtx();
  const box = getBridge(store)?.rect(ctx.node.id);
  const most = Math.max(8, Math.min(80, Math.round(Math.min(box?.w ?? 96, box?.h ?? 96) / 2)));
  const seen = ctx.effective("borderTopLeftRadius");
  const value = Math.round(Number.parseFloat(seen ?? "") || 0);
  return (
    <SliderAmount
      label="Corners"
      ends={["Square", "Round"]}
      unit="px"
      value={value}
      min={0}
      max={most}
      most={9999}
      onChange={(v) =>
        ctx.apply({ set: { borderRadius: Math.round(v) }, unset: CORNER_KEYS }, "Corners", "radius")
      }
    />
  );
}

const SHADOW_KINDS = new Set<Effect["kind"]>(["drop", "inner", "glow", "brand", "depth"]);

/** From lying flat to floating, as one soft shadow. */
export function EffectsGuided() {
  const { ctx, effects, mixed, write, setError } = useEffects();
  const brand = effects.find((e) => e.kind === "brand");
  const made = effects.find((e) => e.kind === "depth");
  const value = brand?.kind === "brand" ? resolveToken(ctx.dna, brand.token) : null;
  // Another shadow counts for as high as it reaches, so the slider starts where the eye is.
  const reach = (layers: readonly Layer[]) =>
    Math.max(0, ...layers.map((l) => Math.round(Math.hypot(l.x, l.y))));
  const other = effects.flatMap((e) => (e.kind === "drop" ? [e.layer] : []));
  const height =
    made?.kind === "depth"
      ? made.depth.height
      : reach(Array.isArray(value) ? (value as Layer[]) : other);
  const depth: Depth = made?.kind === "depth" ? made.depth : { ...FIRST_DEPTH, height };
  const raise = (next: Depth) => {
    const rest = effects.filter((e) => !SHADOW_KINDS.has(e.kind));
    write(
      next.height > 0 ? [{ kind: "depth", depth: next, hidden: false }, ...rest] : rest,
      "Depth",
    );
  };
  const boxless = ctx.nodes.some(
    (n) => !["button", "link"].includes(n.type) && !HOLDERS.has(n.type),
  );
  if (boxless && ctx.node.type !== "image") return null;
  return (
    <>
      <SliderAmount
        label="Depth"
        ends={["Flat", "Raised"]}
        unit="px"
        value={mixed ? 0 : height}
        min={0}
        max={60}
        most={200}
        onChange={(v) => raise({ ...depth, height: Math.round(v) })}
      />
      {height > 0 && made ? (
        <div className="cf" data-set="">
          <PopoverButton
            label="Light and strength"
            className="ct-open cf-open"
            button={
              <>
                <span
                  className="fx-dot"
                  style={{
                    boxShadow: shadowCss([{ x: 0, y: 2, blur: 4, spread: 0, color: "#00000066" }]),
                  }}
                />
                <span className="cf-name">Light and strength</span>
              </>
            }
          >
            <DepthEditor depth={depth} onChange={raise} onError={setError} />
          </PopoverButton>
        </div>
      ) : null}
    </>
  );
}
