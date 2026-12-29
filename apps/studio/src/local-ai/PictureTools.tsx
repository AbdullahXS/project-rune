/** The tools for a selected picture that use a model on this computer. */
import { createId, type ImageAsset, type RuneNode, type StyleProps } from "@rune/document";
import type { Pixels } from "@rune/local-ai";
import { useState } from "react";
import { getBridge } from "../editor/bridge.ts";
import { PanelSection } from "../editor/controls/index.tsx";
import { maskOf } from "../editor/picture/develop.ts";
import { useTreatment } from "../editor/picture/use-treatment.ts";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { canCompile } from "../platform/compiled.ts";
import { getPlatform } from "../platform/index.ts";
import { pack } from "../platform/web-canvas.ts";
import { Button } from "../ui/primitives.tsx";
import { useJob } from "./ai.ts";
import { CutoutDialog } from "./CutoutDialog.tsx";
import { fileOf, maskAsset, matteCanvas } from "./cut.ts";
import { EnlargeDialog } from "./EnlargeDialog.tsx";
import { ModelsDialog, useModels } from "./ModelsDialog.tsx";
import { Progress } from "./Progress.tsx";
import "./local-ai.css";

type ImageNode = Extract<RuneNode, { type: "image" }>;

export default function PictureTools({ node }: { node: RuneNode }) {
  const assetId = node.type === "image" ? node.props.assetId : undefined;
  const asset = useEditor((s) => (assetId ? s.doc.assets[assetId] : undefined));
  if (node.type !== "image" || asset?.kind !== "image") return null;
  // Moving pictures would lose all but their first frame.
  if (asset.storage.mime === "image/gif") return null;
  return <Tools key={node.id} node={node} asset={asset} />;
}

/** Lossless files of this size pass the 50 MB a picture may have; at 95 no flaw can be seen. */
async function keepPixels({ width, height, data }: Pixels): Promise<ImageAsset["storage"]> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2d context");
  context.putImageData(new ImageData(data, width, height), 0, 0);
  const blob = await pack(canvas, "image/webp", 0.95);
  const mime = blob.type as "image/webp";
  const info = await getPlatform().blobs.put(new Uint8Array(await blob.arrayBuffer()), mime);
  return {
    key: `local/${info.sha256}`,
    mime,
    bytes: info.size,
    width,
    height,
    sha256: info.sha256,
  };
}

function Tools({ node, asset }: { node: ImageNode; asset: ImageAsset }) {
  const store = useEditorStore();
  const assets = useEditor((s) => s.doc.assets);
  const t = useTreatment(store, node, asset);
  const job = useJob();
  const here = useModels();
  const [open, setOpen] = useState<"cut" | "enlarge" | "models" | null>(null);
  const { filter, adjust } = t.now;
  const cut = Boolean(adjust.mask);
  /** Without a model there is still the brush. */
  const able = canCompile();
  const several = here?.has("anything") && here.has("people");

  const applyMask = async (mask: OffscreenCanvas | null) => {
    const { mask: _, ...rest } = adjust;
    if (!mask) return t.commit({ filter, adjust: rest }, "Keep whole picture");
    const made = await maskAsset(t.source.name, mask);
    await t.commit({ filter, adjust: { ...rest, mask: { asset: made.id } } }, "Cut out", {
      mask: made,
    });
  };

  const removeBackground = async (kind: "anything" | "people") => {
    const file = await job.step("Reading", () => fileOf(t.source.storage));
    if (!file) return;
    const out = await job.run("subject", { picture: file, kind }, "Finding the subject");
    if (out) await job.step("Cutting out", () => applyMask(matteCanvas(out.matte)));
  };

  const enlarged = async (picture: Pixels): Promise<string | null> => {
    const storage = await keepPixels(picture);
    const larger: ImageAsset = { ...t.source, id: createId("a"), storage };
    // On the page it stays as large as it was, only sharper.
    const box = getBridge(store)?.box(node.id);
    const style = node.style.base;
    const keepSize: StyleProps = {
      ...(box && style.width === undefined && { width: Math.round(box.width) }),
      ...(box && style.height === undefined && { height: Math.round(box.height) }),
    };
    await t.commit({ filter, adjust }, "Enlarge picture", {
      source: larger,
      more: [
        { type: "asset.add", params: { asset: larger } },
        ...(Object.keys(keepSize).length
          ? [
              {
                type: "node.updateStyle",
                params: { nodeId: node.id, target: "base", set: keepSize },
              },
            ]
          : []),
      ] as never,
    });
    const now = store.getState().doc.nodes[node.id];
    if (now?.type !== "image" || now.props.assetId === asset.id)
      return "The picture changed meanwhile.";
    setOpen(null);
    return null;
  };

  const busy = job.working !== null || t.busy;
  const first = here?.has("people") && !here.has("anything") ? "people" : "anything";
  return (
    <PanelSection id="local-ai" title={able ? "AI on this PC" : "Cut-out"}>
      <div className="lai-tools">
        {cut || !able ? null : (
          <Button isDisabled={busy} onPress={() => void removeBackground(first)}>
            Remove background
          </Button>
        )}
        {!cut && able && several ? (
          <Button isDisabled={busy} onPress={() => void removeBackground("people")}>
            Keep people only
          </Button>
        ) : null}
        <Button isDisabled={busy} onPress={() => setOpen("cut")}>
          {cut ? "Edit cut-out…" : "Cut out…"}
        </Button>
        {cut ? (
          <Button isDisabled={busy} onPress={() => void applyMask(null)}>
            Keep whole picture
          </Button>
        ) : null}
        {able ? (
          <>
            <Button isDisabled={busy} onPress={() => setOpen("enlarge")}>
              Enlarge…
            </Button>
            <Button variant="ghost" onPress={() => setOpen("models")}>
              Models…
            </Button>
          </>
        ) : null}
      </div>
      {job.working ? <Progress working={job.working} onCancel={job.cancel} /> : null}
      {job.problem || t.problem ? (
        <p role="alert" className="field-error">
          {job.problem ?? t.problem}
        </p>
      ) : null}
      {open === "cut" ? (
        <CutoutDialog
          source={t.source}
          mask={maskOf(assets, adjust)}
          onClose={() => setOpen(null)}
          onDone={async (mask) => {
            await applyMask(mask);
            setOpen(null);
          }}
        />
      ) : null}
      {open === "enlarge" ? (
        <EnlargeDialog source={t.source} onDone={enlarged} onClose={() => setOpen(null)} />
      ) : null}
      {open === "models" || job.needs ? (
        <ModelsDialog
          wanted={job.needs ?? undefined}
          onClose={() => {
            setOpen(null);
            job.settled();
          }}
        />
      ) : null}
    </PanelSection>
  );
}
