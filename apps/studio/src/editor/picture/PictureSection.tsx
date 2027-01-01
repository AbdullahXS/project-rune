/** Editing a placed picture. Guided chooses by eye; Advanced sets every value. */
import { pictureGeometry } from "@rune/compiler";
import type { ImageAsset, RuneNode, StyleProps } from "@rune/document";
import {
  Aperture,
  Crop as CropIcon,
  Ellipsis,
  FlipHorizontal2,
  FlipVertical2,
  RotateCw,
  SplitSquareHorizontal,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { IMAGE_ACCEPT, importImage } from "../../features/assets/import.ts";
import { getPlatform } from "../../platform/index.ts";
import { developRoom } from "../../raw/room.tsx";
import { Button, IconButton, Menu, MenuItem, Segmented } from "../../ui/primitives.tsx";
import { getBridge } from "../bridge.ts";
import { PanelSection } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Amount } from "../vector/Amount.tsx";
import { CropPanel } from "./CropPanel.tsx";
import { CutoutFields, cornerColour } from "./CutoutFields.tsx";
import { DuotoneFields } from "./DuotoneFields.tsx";
import { maskOf } from "./develop.ts";
import { clipCss, clipOf, masks, sameClip } from "./masks.ts";
import { showDocument, showOnPage } from "./on-page.ts";
import {
  type AdjustKey,
  applyLook,
  brandLooks,
  type FilterKey,
  filterCss,
  flipOnScreen,
  focalPoint,
  LOOKS,
  lookStrength,
  pixelSlider,
  sliderOf,
  turnClockwise,
  withFilter,
} from "./picture-model.ts";
import { ReduceDialog } from "./ReduceDialog.tsx";
import { Shown } from "./Shown.tsx";
import { useLookPictures, useTreatment } from "./use-treatment.ts";
import "./picture.css";

type ImageNode = Extract<RuneNode, { type: "image" }>;

export default function PictureSection({ node }: { node: RuneNode }) {
  const assetId = node.type === "image" ? node.props.assetId : undefined;
  const asset = useEditor((s) => (assetId ? s.doc.assets[assetId] : undefined));
  if (node.type !== "image" || asset?.kind !== "image") return null;
  return <Picture key={node.id} node={node} asset={asset} />;
}

const size = (bytes: number) =>
  bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;

function Picture({ node, asset }: { node: ImageNode; asset: ImageAsset }) {
  const store = useEditorStore();
  const mode = useEditor((s) => s.mode);
  const colours = useEditor((s) => s.doc.dna.color);
  const vectors = useEditor((s) => s.doc.assets);
  const t = useTreatment(store, node, asset);
  const shownAssets = useMemo(
    () => ({ [asset.id]: asset, [t.source.id]: t.source }),
    [asset, t.source],
  );
  const urls = useAssetUrls(shownAssets);
  const url = t.liveUrl ?? urls.get(asset.id);
  const [cropping, setCropping] = useState(false);
  const [reducing, setReducing] = useState(false);
  const [held, setHeld] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const style = node.style.base;
  const { filter, adjust } = t.now;
  const focal = style.objectPosition ?? { x: 50, y: 50 };
  const fit = style.objectFit ?? "fill";
  const { crop, flip, turn, straighten } = node.props;
  const picture = pictureGeometry(node.props, asset.storage);
  const natural = picture ?? asset.storage;
  const looks = useMemo(() => [...LOOKS, ...brandLooks(colours)], [colours]);
  const lookUrls = useLookPictures(
    t.source,
    looks,
    { ...(adjust.cutout && { cutout: adjust.cutout }), ...(adjust.mask && { mask: adjust.mask }) },
    maskOf(vectors, adjust),
  );
  const moving = t.source.storage.mime === "image/gif";
  const treated = Boolean(filter || Object.keys(adjust).length > 0);
  const edited = Boolean(crop || flip || turn || straighten || treated || style.objectPosition);

  const coalesceKey = (part: string | undefined) =>
    part ? { coalesceKey: `picture:${node.id}:${part}` } : {};
  const update = (set: StyleProps, unset: (keyof StyleProps)[], label: string, part?: string) =>
    store
      .getState()
      .dispatch(
        [{ type: "node.updateStyle", params: { nodeId: node.id, target: "base", set, unset } }],
        { label, ...coalesceKey(part) },
      );
  const props = (
    set: Record<string, unknown>,
    label: string,
    part?: string,
    look?: StyleProps,
  ): void => {
    store.getState().dispatch(
      [
        {
          type: "node.updateProps",
          params: {
            nodeId: node.id,
            props: Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined)),
            unset: Object.keys(set).filter((k) => set[k] === undefined),
          },
        },
        ...(look
          ? [
              {
                type: "node.updateStyle" as const,
                params: { nodeId: node.id, target: "base" as const, set: look },
              },
            ]
          : []),
      ],
      { label, ...coalesceKey(part) },
    );
  };
  // Moving the focal point only means something while the picture is cropped.
  const setFocal = (x: number, y: number, part?: string) =>
    update(
      { objectPosition: focalPoint(x, y), ...(fit === "fill" && { objectFit: "cover" }) },
      [],
      "Move focal point",
      part,
    );
  const pick = (e: React.PointerEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setFocal(
      ((e.clientX - box.left) / box.width) * 100,
      ((e.clientY - box.top) / box.height) * 100,
      "focal",
    );
  };

  const compare = (on: boolean) => {
    if (on === held) return;
    setHeld(on);
    if (on) showOnPage(node.id, urls.get(t.source.id) ?? null, null);
    else showDocument(node.id);
  };

  const replace = async () => {
    setProblem(null);
    const file = await getPlatform().files.open(IMAGE_ACCEPT);
    if (!file) return;
    const result = await importImage(file);
    if (!result.ok) return setProblem(result.message);
    if (result.note) setProblem(result.note);
    // The new picture takes the place, the crop, the size and the look of the old one.
    const box = getBridge(store)?.box(node.id);
    const keepSize: StyleProps = {
      ...(box && style.width === undefined && { width: Math.round(box.width) }),
      ...(box && style.height === undefined && { height: Math.round(box.height) }),
      ...(fit === "fill" && { objectFit: "cover" }),
    };
    await t.commit(
      { filter, adjust: result.asset.storage.mime === "image/gif" ? {} : adjust },
      "Replace picture",
      {
        source: result.asset,
        more: [
          { type: "asset.add", params: { asset: result.asset } },
          {
            type: "node.updateStyle",
            params: { nodeId: node.id, target: "base", set: keepSize },
          },
        ] as never,
      },
    );
  };

  const filterSlider = (key: FilterKey) => {
    const s = sliderOf(key);
    return (
      <Amount
        key={key}
        label={s.label}
        value={((filter?.[key] ?? s.neutral) - s.neutral) * s.scale}
        min={s.min}
        max={s.max}
        unit={s.unit}
        neutral={0}
        {...(s.track && { track: s.track })}
        onChange={(v) => {
          const next = withFilter(filter, key, Math.round((s.neutral + v / s.scale) * 1e4) / 1e4);
          update(
            next ? { filter: next } : {},
            next ? [] : ["filter"],
            `Change ${s.label.toLowerCase()}`,
            key,
          );
        }}
      />
    );
  };
  const pixel = (key: AdjustKey, words?: { label: string; ends: [string, string] }) => {
    if (moving) return null;
    const s = pixelSlider(key);
    // A typed value arrives and is kept in one go, so what is kept is what was last set.
    let wanted = { filter, adjust };
    return (
      <Amount
        key={key}
        label={words?.label ?? s.label}
        value={adjust[key] ?? 0}
        min={s.min}
        max={100}
        neutral={0}
        {...(s.track && { track: s.track })}
        {...(words && { ends: words.ends })}
        onChange={(v) => {
          wanted = { filter, adjust: { ...adjust, [key]: v } };
          t.preview(wanted);
        }}
        onRelease={() => void t.commit(wanted, `Change ${s.label.toLowerCase()}`, { part: key })}
      />
    );
  };

  const current = looks
    .filter((l) => l.id !== "original")
    .map((look) => ({ look, strength: lookStrength({ filter, adjust }, look) }))
    .find((l) => l.strength !== null);
  let strength = { filter, adjust };
  const lookTiles = (
    <>
      <fieldset className="picture-looks">
        <legend className="sr-only">Looks</legend>
        {looks
          .filter((l) => !moving || !l.adjust)
          .map((look) => (
            <button
              key={look.id}
              type="button"
              aria-pressed={
                look.id === "original"
                  ? !current && lookStrength({ filter, adjust }, look) !== null
                  : current?.look.id === look.id
              }
              onClick={() =>
                void t.commit(applyLook({ filter, adjust }, look, 1), "Change look", {})
              }
            >
              <span style={{ filter: filterCss(look.filter) }}>
                <Shown url={lookUrls.get(look.id) ?? urls.get(t.source.id)} picture={picture} />
              </span>
              {look.label}
            </button>
          ))}
      </fieldset>
      {current ? (
        <Amount
          label="Strength"
          value={(current.strength ?? 1) * 100}
          min={5}
          max={100}
          {...(mode === "guided" ? { ends: ["Subtle", "Strong"] as [string, string] } : {})}
          {...(mode === "guided" ? {} : { unit: "%" })}
          onChange={(v) => {
            strength = applyLook({ filter, adjust }, current.look, v / 100);
            t.preview(strength);
          }}
          onRelease={() => void t.commit(strength, "Look strength", { part: "strength" })}
        />
      ) : null}
    </>
  );

  const own = Object.values(vectors).filter((a) => a.kind === "vector");
  const clip = style.clipShape;
  const setMask = (next: typeof clip | null) =>
    update(next ? { clipShape: next } : {}, next ? [] : ["clipShape"], "Cut picture to shape");
  const maskTiles = (
    <>
      <fieldset className="picture-masks">
        <legend className="sr-only">Cut to shape</legend>
        {masks().map((m) => (
          <button
            key={m.id}
            type="button"
            title={m.label}
            aria-label={m.id === "none" ? "Whole picture" : m.label}
            aria-pressed={sameClip(clip, m.clip)}
            onClick={() => setMask(m.clip)}
          >
            <span style={{ clipPath: clipCss(m.clip) }}>
              <Shown url={lookUrls.get("original") ?? url} picture={picture} />
            </span>
          </button>
        ))}
      </fieldset>
      {own.length > 0 ? (
        <Menu trigger={<Button>Another vector…</Button>}>
          {own.slice(0, 40).map((v) => (
            <MenuItem
              key={v.id}
              id={v.id}
              onAction={() => {
                const shape = clipOf(v);
                if (shape) setMask(shape);
                else setProblem(`${v.name} has no closed outline.`);
              }}
            >
              {v.name}
            </MenuItem>
          ))}
        </Menu>
      ) : null}
    </>
  );

  const cutout = moving ? null : (
    <CutoutFields
      value={adjust.cutout}
      url={urls.get(t.source.id)}
      guided={mode === "guided"}
      onPreview={(next) => t.preview({ filter, adjust: { ...adjust, cutout: next } })}
      onCommit={(next) => {
        const { cutout: _, ...rest } = adjust;
        void t.commit(
          { filter, adjust: next ? { ...rest, cutout: next } : rest },
          next ? "Remove background" : "Keep background",
          { part: "cutout" },
        );
      }}
      onStart={async () => {
        const color = await cornerColour(urls.get(t.source.id));
        return { color, tolerance: 18, soft: 12, edges: true };
      }}
    />
  );

  const reset = () => {
    setCropping(false);
    void t.commit({ filter: undefined, adjust: {} }, "Reset picture", {
      more: [
        {
          type: "node.updateProps",
          params: { nodeId: node.id, unset: ["crop", "flip", "turn", "straighten"] },
        },
        {
          type: "node.updateStyle",
          params: { nodeId: node.id, target: "base", unset: ["objectPosition"] },
        },
      ] as never,
    });
  };

  const tools = (
    <>
      {moving ? null : (
        <Button onPress={() => store.getState().editPhoto(asset.id)}>Edit photo</Button>
      )}
      <div className="picture-tools">
        {t.source.raw ? (
          <IconButton
            icon={Aperture}
            label="Develop"
            onPress={() => developRoom.setState({ assetId: t.source.id })}
          />
        ) : null}
        <IconButton
          icon={CropIcon}
          label="Crop"
          aria-pressed={cropping}
          onPress={() => setCropping(!cropping)}
        />
        <IconButton
          icon={FlipVertical2}
          label="Flip horizontally"
          onPress={() => props({ flip: flipOnScreen(flip, turn, "horizontal") }, "Flip picture")}
        />
        <IconButton
          icon={FlipHorizontal2}
          label="Flip vertically"
          onPress={() => props({ flip: flipOnScreen(flip, turn, "vertical") }, "Flip picture")}
        />
        <IconButton
          icon={RotateCw}
          label="Turn right"
          onPress={() => props({ turn: turnClockwise(turn) }, "Turn picture")}
        />
        <IconButton
          icon={SplitSquareHorizontal}
          label="Hold to see the original"
          isDisabled={!treated}
          onPressStart={() => compare(true)}
          onPressEnd={() => compare(false)}
        />
        <Menu trigger={<IconButton icon={Ellipsis} label="More for this picture" />}>
          <MenuItem id="replace" onAction={() => void replace()}>
            Replace…
          </MenuItem>
          <MenuItem id="reduce" isDisabled={moving} onAction={() => setReducing(true)}>
            Reduce file size…
          </MenuItem>
          <MenuItem id="reset" isDisabled={!edited} onAction={reset}>
            Reset
          </MenuItem>
        </Menu>
      </div>
      {cropping ? (
        <CropPanel
          url={url}
          node={node}
          asset={asset}
          picture={picture}
          onProps={props}
          onDone={() => setCropping(false)}
        />
      ) : (
        <button
          type="button"
          className="picture-focal"
          aria-label={`Focal point, ${focal.x}% across, ${focal.y}% down. Arrow keys move it.`}
          title="Focal point"
          // A tall picture leaves room for the controls under it.
          style={{ width: `min(100%, ${Math.round((280 * natural.width) / natural.height)}px)` }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            pick(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons === 1) pick(e);
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 10 : 2;
            const by: Record<string, [number, number]> = {
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
              ArrowUp: [0, -step],
              ArrowDown: [0, step],
            };
            const move = by[e.key];
            if (!move) return;
            e.preventDefault();
            setFocal(focal.x + move[0], focal.y + move[1], "focal");
          }}
        >
          <span
            className="picture-treated"
            style={{ filter: held ? "none" : filterCss(filter ?? {}) }}
          >
            <Shown url={held ? urls.get(t.source.id) : url} picture={picture} />
          </span>
          <span className="picture-dot" style={{ left: `${focal.x}%`, top: `${focal.y}%` }} />
        </button>
      )}
      <Segmented
        label="Fit"
        value={fit === "none" ? "contain" : fit}
        onChange={(objectFit) => update({ objectFit }, [], "Change picture fit")}
        options={[
          { id: "cover", label: "Fill", title: "Crop to fill" },
          { id: "contain", label: "Fit", title: "Show all" },
          { id: "fill", label: "Stretch" },
        ]}
      />
      {problem || t.problem ? (
        <p className="field-error" role="alert">
          {problem ?? t.problem}
        </p>
      ) : null}
    </>
  );

  return (
    <section className="picture" aria-label="Edit picture" aria-busy={t.busy}>
      <PanelSection
        id="picture"
        title="Picture"
        actions={
          <span className="picture-size" title="File size">
            {t.busy ? "Working…" : size(asset.storage.bytes)}
          </span>
        }
      >
        {tools}
      </PanelSection>
      {mode === "guided" ? (
        <>
          <PanelSection id="picture-looks" title="Mood">
            {lookTiles}
          </PanelSection>
          {moving ? null : (
            <PanelSection id="picture-feel" title="Light and colour">
              {pixel("exposure", { label: "Light", ends: ["Darker", "Brighter"] })}
              {pixel("temperature", { label: "Warmth", ends: ["Cool", "Warm"] })}
              {pixel("vibrance", { label: "Colour", ends: ["Muted", "Rich"] })}
              {pixel("vignette", { label: "Edges", ends: ["Lighter", "Darker"] })}
            </PanelSection>
          )}
          <PanelSection id="picture-shape" title="Shape">
            {maskTiles}
          </PanelSection>
          {cutout ? (
            <PanelSection id="picture-cutout" title="Background">
              {cutout}
            </PanelSection>
          ) : null}
        </>
      ) : (
        <>
          <PanelSection id="picture-light" title="Light">
            {pixel("exposure")}
            {(["brightness", "contrast"] as const).map(filterSlider)}
            {pixel("highlights")}
            {pixel("shadows")}
          </PanelSection>
          <PanelSection id="picture-colour" title="Colour">
            {pixel("temperature")}
            {pixel("tint")}
            {pixel("vibrance")}
            {(["saturate", "hueRotate", "grayscale"] as const).map(filterSlider)}
            {moving ? null : (
              <DuotoneFields
                value={adjust.duotone}
                colours={colours}
                onPreview={(duotone) => t.preview({ filter, adjust: { ...adjust, duotone } })}
                onCommit={(duotone) => {
                  const { duotone: _, ...rest } = adjust;
                  void t.commit(
                    { filter, adjust: duotone ? { ...rest, duotone } : rest },
                    "Two colours",
                    { part: "duotone" },
                  );
                }}
              />
            )}
          </PanelSection>
          <PanelSection id="picture-detail" title="Detail">
            {pixel("sharpness")}
            {filterSlider("blur")}
            {pixel("grain")}
            {pixel("vignette")}
          </PanelSection>
          <PanelSection id="picture-looks-exact" title="Looks" startOpen={false}>
            {lookTiles}
          </PanelSection>
          <PanelSection id="picture-shape-exact" title="Cut to shape" startOpen={Boolean(clip)}>
            {maskTiles}
          </PanelSection>
          {cutout ? (
            <PanelSection
              id="picture-cutout-exact"
              title="Remove a colour"
              startOpen={Boolean(adjust.cutout)}
            >
              {cutout}
            </PanelSection>
          ) : null}
        </>
      )}
      {reducing ? (
        <ReduceDialog
          source={t.source}
          adjust={adjust}
          shown={asset}
          width={getBridge(store)?.box(node.id)?.width ?? null}
          onClose={() => setReducing(false)}
        />
      ) : null}
    </section>
  );
}
