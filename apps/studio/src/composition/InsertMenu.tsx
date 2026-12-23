import { toHtml } from "@rune/compiler";
import { compositionReaches, createLayer, type Layer, type RuneDocument } from "@rune/document";
import { vectorToElement } from "@rune/graphics";
import { resolveColor } from "@rune/motion";
import {
  AudioLines,
  Box,
  Circle,
  Crosshair,
  Film,
  Flame,
  Frame,
  Hexagon,
  Image,
  PenTool,
  Plus,
  Rotate3d,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Type,
} from "lucide-react";
import { useRef, useState } from "react";
import {
  Popover,
  Button as RacButton,
  Menu as RacMenu,
  SubmenuTrigger,
} from "react-aria-components";
import { reportError } from "../engine/errors.ts";
import { useAssetUrls } from "../features/assets/asset-urls.ts";
import { IMAGE_ACCEPT, importImage } from "../features/assets/import.ts";
import { Button, Dialog, Menu, MenuItem } from "../ui/primitives.tsx";
import * as act from "./actions.ts";
import { useEditor, useSession } from "./context.tsx";
import { MediaPicker } from "./MediaPicker.tsx";
import { SHAPE_NAMES, SHAPES } from "./scene/build.ts";
import { insert3d, SceneFileDialog } from "./scene/SceneInsert.tsx";
import { FLUID_LOOKS, fluidLayer } from "./simulation/fluid-looks.ts";
import { PARTICLE_LOOKS, particleLayer } from "./simulation/particle-looks.ts";

type Picking = "image" | "vector" | "comp" | "page" | null;

/** White, or black on a light background, so a new layer can be seen. */
function ink(doc: RuneDocument, background: unknown): string {
  const [r, g, b, a] = resolveColor(doc, background);
  return a > 0.5 && 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? "#000000" : "#ffffff";
}

export function InsertMenu() {
  const session = useSession();
  const [picking, setPicking] = useState<Picking>(null);
  const [media, setMedia] = useState<"video" | "audio" | null>(null);
  const [solid, setSolid] = useState<"logo" | "model" | null>(null);
  const fill = () => ({
    v: ink(session.editor.getState().doc, session.comp().background),
  });
  const shape = (kind: "rect" | "ellipse" | "polygon" | "star", name: string) =>
    act.addLayer(session, { type: "shape", name, props: { shape: kind, fill: fill() } as never });

  return (
    <>
      <Menu
        trigger={
          <RacButton className="btn" aria-label="Add layer">
            <Plus size={16} aria-hidden />
            <span className="comp-wide">Add</span>
          </RacButton>
        }
      >
        <MenuItem
          id="text"
          icon={Type}
          onAction={() => act.addLayer(session, { type: "text", props: { fill: fill() } as never })}
        >
          Text
        </MenuItem>
        <MenuItem id="rect" icon={Square} onAction={() => shape("rect", "Rectangle")}>
          Rectangle
        </MenuItem>
        <MenuItem id="ellipse" icon={Circle} onAction={() => shape("ellipse", "Ellipse")}>
          Ellipse
        </MenuItem>
        <MenuItem id="polygon" icon={Hexagon} onAction={() => shape("polygon", "Polygon")}>
          Polygon
        </MenuItem>
        <MenuItem id="star" icon={Star} onAction={() => shape("star", "Star")}>
          Star
        </MenuItem>
        <MenuItem id="image" icon={Image} onAction={() => setPicking("image")}>
          Picture…
        </MenuItem>
        <MenuItem id="vector" icon={PenTool} onAction={() => setPicking("vector")}>
          Drawing…
        </MenuItem>
        <MenuItem id="video" icon={Film} onAction={() => setMedia("video")}>
          Footage…
        </MenuItem>
        <MenuItem id="audio" icon={AudioLines} onAction={() => setMedia("audio")}>
          Sound…
        </MenuItem>
        <SubmenuTrigger>
          <MenuItem id="particles" icon={Sparkles}>
            Particles
          </MenuItem>
          <Popover offset={4}>
            <RacMenu className="menu">
              <MenuItem
                id="plain"
                onAction={() =>
                  act.addLayer(session, {
                    type: "particles",
                    props: { colorOverLife: [{ t: 0, v: fill().v }] },
                  })
                }
              >
                Plain
              </MenuItem>
              {PARTICLE_LOOKS.map((look) => (
                <MenuItem
                  key={look.id}
                  id={look.id}
                  onAction={() => act.addLayer(session, particleLayer(look, session.comp()))}
                >
                  {look.name}
                </MenuItem>
              ))}
            </RacMenu>
          </Popover>
        </SubmenuTrigger>
        <SubmenuTrigger>
          <MenuItem id="fluid" icon={Flame}>
            Smoke and fire
          </MenuItem>
          <Popover offset={4}>
            <RacMenu className="menu">
              {FLUID_LOOKS.map((look) => (
                <MenuItem
                  key={look.id}
                  id={look.id}
                  onAction={() =>
                    act.addLayer(
                      session,
                      fluidLayer(look, session.comp(), session.view.getState().time),
                    )
                  }
                >
                  {look.name}
                </MenuItem>
              ))}
            </RacMenu>
          </Popover>
        </SubmenuTrigger>
        <MenuItem id="text3d" icon={Type} onAction={() => insert3d(session, { type: "text" })}>
          3D text
        </MenuItem>
        <SubmenuTrigger>
          <MenuItem id="shape3d" icon={Shapes}>
            3D shape
          </MenuItem>
          <Popover offset={4}>
            <RacMenu className="menu">
              {SHAPES.map((s) => (
                <MenuItem
                  key={s}
                  id={s}
                  onAction={() => insert3d(session, { type: "shape", shape: s })}
                >
                  {SHAPE_NAMES[s]}
                </MenuItem>
              ))}
            </RacMenu>
          </Popover>
        </SubmenuTrigger>
        <MenuItem id="logo3d" icon={PenTool} onAction={() => setSolid("logo")}>
          3D logo…
        </MenuItem>
        <MenuItem id="model3d" icon={Rotate3d} onAction={() => setSolid("model")}>
          3D model…
        </MenuItem>
        <MenuItem id="comp" icon={Box} onAction={() => setPicking("comp")}>
          Composition…
        </MenuItem>
        <MenuItem id="page" icon={Frame} onAction={() => setPicking("page")}>
          Page as layers…
        </MenuItem>
        <MenuItem
          id="adjustment"
          icon={SlidersHorizontal}
          onAction={() => act.addLayer(session, { type: "adjustment" })}
        >
          Adjustment
        </MenuItem>
        <MenuItem
          id="null"
          icon={Crosshair}
          onAction={() => act.addLayer(session, { type: "null" })}
        >
          Controller
        </MenuItem>
      </Menu>
      {picking ? <Picker kind={picking} onClose={() => setPicking(null)} /> : null}
      {media ? <MediaPicker kind={media} onClose={() => setMedia(null)} /> : null}
      {solid ? <SceneFileDialog kind={solid} onClose={() => setSolid(null)} /> : null}
    </>
  );
}

const TITLES = { image: "Picture", vector: "Drawing", comp: "Composition", page: "Page" };

function Picker({ kind, onClose }: { kind: Exclude<Picking, null>; onClose: () => void }) {
  const session = useSession();
  const doc = useEditor((s) => s.doc);
  const urls = useAssetUrls(doc.assets);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const comp = session.comp();

  const add = (layer: Layer, ops: Parameters<typeof session.run>[0] = []) => {
    const view = session.view.getState();
    const above = view.layers.at(-1);
    const index = above ? comp.layerOrder.indexOf(above) + 1 : comp.layerOrder.length;
    const error = session.run(
      [...ops, { type: "layer.add", params: { compositionId: comp.id, layers: [layer], index } }],
      `Add ${layer.name}`,
    );
    if (error) return setProblem(error);
    view.selectLayers([layer.id]);
    onClose();
  };

  /** Larger than the frame: brought down to fit it. */
  const fitted = (width: number, height: number) => {
    const k = Math.min(1, comp.width / width, comp.height / height);
    return { v: [k, k] as [number, number] };
  };

  const addAsset = (assetId: string, more: Parameters<typeof session.run>[0] = []) => {
    const asset = session.editor.getState().doc.assets[assetId];
    const pending =
      more[0]?.type === "asset.add" ? (more[0].params as { asset: typeof asset }).asset : null;
    const a = asset ?? pending;
    if (a?.kind !== "image" && a?.kind !== "vector") return;
    const [w, h] =
      a.kind === "image" ? [a.storage.width, a.storage.height] : [a.viewBox[2], a.viewBox[3]];
    add(
      createLayer(comp, a.kind, {
        name: a.name,
        props: { assetId },
        transform: { scale: fitted(w || 1, h || 1) },
      }) as Layer,
      more,
    );
  };

  const onFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    setBusy(true);
    setProblem(null);
    const result = await importImage(chosen).catch((error: unknown) => ({
      ok: false as const,
      message: reportError(error, "import picture").message,
    }));
    setBusy(false);
    if (!result.ok) return setProblem(result.message);
    // Adding the picture and its layer is one step.
    addAsset(result.asset.id, [{ type: "asset.add", params: { asset: result.asset } }]);
  };

  const addPage = async (pageId: string) => {
    setBusy(true);
    setProblem(null);
    try {
      const [{ measurePage }, { pageLayers }] = await Promise.all([
        import("./measure-page.ts"),
        import("./page-layers.ts"),
      ]);
      const current = session.editor.getState().doc;
      const measured = await measurePage(current, pageId);
      const now = session.comp();
      const { layers, dropped } = pageLayers(current, now, measured, measured.elements);
      if (!layers.length) throw new Error("This page has nothing to show.");
      const error = session.run(
        [{ type: "layer.add", params: { compositionId: now.id, layers } }],
        "Add page as layers",
      );
      if (error) return setProblem(error);
      session.view.getState().selectLayers([]);
      const left = [
        ...measured.warnings,
        ...(dropped.length ? [`Not carried over: ${dropped.join(", ")}.`] : []),
      ];
      if (left.length) session.view.getState().set({ notice: left.join(" ") });
      onClose();
    } catch (error) {
      setProblem(reportError(error, "page as layers").message);
    } finally {
      setBusy(false);
    }
  };

  const onDrawing = async (chosen: File | undefined) => {
    if (!chosen) return;
    setProblem(null);
    if (chosen.size > 1024 * 1024) return setProblem(`${chosen.name}: is larger than 1 MB.`);
    const { importSvg } = await import("../editor/vector/import-svg.ts");
    const result = importSvg(await chosen.text(), {
      name: chosen.name.replace(/\.svg$/i, "").slice(0, 120) || "Drawing",
    });
    if (!result.ok) return setProblem(`${chosen.name}: ${result.reason}`);
    addAsset(result.asset.id, [{ type: "asset.add", params: { asset: result.asset } }]);
  };

  const assets = Object.values(doc.assets);
  const tiles =
    kind === "image"
      ? assets.flatMap((a) =>
          a.kind === "image" ? [{ id: a.id, name: a.name, src: urls.get(a.id) }] : [],
        )
      : kind === "vector"
        ? assets.flatMap((a) =>
            a.kind === "vector"
              ? [
                  {
                    id: a.id,
                    name: a.name,
                    src: `data:image/svg+xml,${encodeURIComponent(toHtml(vectorToElement(a, { standalone: true })))}`,
                  },
                ]
              : [],
          )
        : [];
  const rows =
    kind === "comp"
      ? Object.values(doc.compositions ?? {})
          .filter((c) => !compositionReaches(doc, c.id, comp.id))
          .map((c) => ({
            id: c.id,
            name: c.name,
            pick: () =>
              add(createLayer(comp, "comp", { name: c.name, props: { compId: c.id } }) as Layer),
          }))
      : kind === "page"
        ? doc.pageOrder.flatMap((id) => {
            const page = doc.pages[id];
            return page ? [{ id, name: page.name, pick: () => void addPage(id) }] : [];
          })
        : [];

  return (
    <Dialog
      title={TITLES[kind]}
      isOpen
      onOpenChange={(o) => !o && onClose()}
      wide={kind === "image" || kind === "vector"}
    >
      {tiles.length ? (
        <ul className="comp-tiles">
          {tiles.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => addAsset(t.id)}>
                <img src={t.src} alt="" />
                <span>{t.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {rows.length ? (
        <ul className="page-list">
          {rows.map((row) => (
            <li key={row.id}>
              <button type="button" className="list-item" disabled={busy} onClick={row.pick}>
                {row.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {!tiles.length && !rows.length ? <p>None yet</p> : null}
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="dialog-actions">
        <Button onPress={onClose}>Cancel</Button>
        {kind === "image" || kind === "vector" ? (
          <>
            <input
              ref={file}
              type="file"
              hidden
              aria-label={`${TITLES[kind]} file`}
              accept={kind === "image" ? IMAGE_ACCEPT.join(",") : ".svg,image/svg+xml"}
              onChange={(e) => void (kind === "image" ? onFile : onDrawing)(e.target.files?.[0])}
            />
            <Button variant="primary" isDisabled={busy} onPress={() => file.current?.click()}>
              Import
            </Button>
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
