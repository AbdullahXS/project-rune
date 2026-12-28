import { toHtml } from "@rune/compiler";
import type { ModelAsset, VectorAsset } from "@rune/document";
import { vectorToElement } from "@rune/graphics";
import { useRef, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { importSceneFile, MODEL_ACCEPT } from "../../features/assets/scene-import.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { useEditor, useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import type { Session } from "../session.ts";
import { activeScene } from "./active.ts";
import { sceneOf } from "./bind.ts";
import { addObject, assetOps, type Content, makeObject, newSceneLayer } from "./build.ts";
import { showNew } from "./look.ts";
import { placed } from "./place.ts";

/**
 * Puts something into 3D: into the scene of the given or picked layer, or else into a new scene
 * layer above it. Either is one undo step. Returns why it was refused, or null.
 */
export function insert3d(session: Session, content: Content, into?: string): string | null {
  const comp = session.comp();
  const view = session.view.getState();
  const doc = session.editor.getState().doc;
  const picked = into ?? view.layers.at(-1) ?? "";
  const layer = into ? comp.layers[into] : (activeScene(comp, view) ?? comp.layers[picked]);
  const scene = sceneOf(layer);
  if (layer?.type === "scene" && scene) {
    if (layer.locked) {
      const refused = `"${layer.name}" is locked.`;
      view.set({ notice: refused });
      return refused;
    }
    const made = makeObject(scene, content, comp);
    made.object = placed(session, layer, scene, made);
    const ops = [
      ...assetOps(doc, made.asset),
      ...addObject(layer, scene, made.object, made.materials),
      // The first camera of a layer is the one it looks through.
      ...(made.object.type === "camera" && !layer.props.cameraId
        ? [setOp(comp, layer.id, "props.cameraId", made.object.id)]
        : []),
    ];
    const error = session.run(ops, `Add ${made.object.name}`);
    if (error) return error;
    if (view.layers.at(-1) !== layer.id) view.selectLayers([layer.id]);
    session.view.getState().set({ objects: [made.object.id], material: null });
    showNew(session, [made.object.id]);
    return null;
  }
  const index = layer ? comp.layerOrder.indexOf(picked) + 1 : comp.layerOrder.length;
  const made = newSceneLayer(doc, comp, content, { index });
  const error = session.run(made.ops, "Add 3D layer");
  if (error) return error;
  view.selectLayers([made.layerId]);
  session.view.getState().set({ objects: [made.objectId], material: null });
  return null;
}

const TITLES = { logo: "3D logo", model: "3D model" };

/** A drawing or model of the project, or a new file, put into 3D. */
export function SceneFileDialog({
  kind,
  into,
  onClose,
}: {
  kind: "logo" | "model";
  into?: string | undefined;
  onClose: () => void;
}) {
  const session = useSession();
  const assets = useEditor((s) => s.doc.assets);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const add = (content: Content, warnings: string[] = []) => {
    const error = insert3d(session, content, into);
    if (error) return setProblem(error);
    if (warnings.length) session.view.getState().set({ notice: warnings.join(" ") });
    onClose();
  };

  const onFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    setBusy(true);
    setProblem(null);
    try {
      if (kind === "logo") {
        if (chosen.size > 1024 * 1024) return setProblem(`${chosen.name}: is larger than 1 MB.`);
        const { importSvg } = await import("../../editor/vector/import-svg.ts");
        const result = importSvg(await chosen.text(), {
          name: chosen.name.replace(/\.svg$/i, "").slice(0, 120) || "Drawing",
        });
        if (!result.ok) return setProblem(`${chosen.name}: ${result.reason}`);
        add({ type: "logo", asset: result.asset });
      } else {
        const result = await importSceneFile(chosen);
        if (!result.ok) return setProblem(result.message);
        if ("materials" in result) {
          const { asset, materials, size, warnings } = result;
          return add({ type: "mesh", asset, materials, size }, warnings);
        }
        if (result.asset.kind !== "model") return setProblem(`${chosen.name}: is not a model.`);
        add({ type: "model", asset: result.asset }, result.warnings);
      }
    } catch (error) {
      setProblem(reportError(error, `import ${kind}`).message);
    } finally {
      setBusy(false);
    }
  };

  const drawings = Object.values(assets).filter((a): a is VectorAsset => a.kind === "vector");
  const models = Object.values(assets).filter((a): a is ModelAsset => a.kind === "model");
  return (
    <Dialog
      title={TITLES[kind]}
      isOpen
      onOpenChange={(o) => !o && onClose()}
      wide={kind === "logo"}
    >
      {kind === "logo" && drawings.length ? (
        <ul className="comp-tiles">
          {drawings.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => add({ type: "logo", asset: a })}>
                <img
                  src={`data:image/svg+xml,${encodeURIComponent(toHtml(vectorToElement(a, { standalone: true })))}`}
                  alt=""
                />
                <span>{a.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {kind === "model" && models.length ? (
        <ul className="page-list">
          {models.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                className="list-item"
                onClick={() => add({ type: "model", asset: a })}
              >
                {a.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {(kind === "logo" ? drawings : models).length ? null : <p>None yet</p>}
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="dialog-actions">
        <Button onPress={onClose}>Cancel</Button>
        <input
          ref={file}
          type="file"
          hidden
          aria-label={`${TITLES[kind]} file`}
          accept={kind === "logo" ? ".svg,image/svg+xml" : MODEL_ACCEPT.join(",")}
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        <Button variant="primary" isDisabled={busy} onPress={() => file.current?.click()}>
          Import
        </Button>
      </div>
    </Dialog>
  );
}
