/** Several selected pictures lose their backgrounds together, as one step. */
import type { ImageAsset, Operation, RuneNode } from "@rune/document";
import { LocalAiError } from "@rune/local-ai";
import { PanelSection } from "../editor/controls/index.tsx";
import { develop, keep, showOps, sourceOf } from "../editor/picture/develop.ts";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { canCompile } from "../platform/compiled.ts";
import { Button } from "../ui/primitives.tsx";
import { localAi, useJob } from "./ai.ts";
import { fileOf, maskAsset, matteCanvas } from "./cut.ts";
import { ModelsDialog, useModels } from "./ModelsDialog.tsx";
import { Progress } from "./Progress.tsx";
import "./local-ai.css";

type ImageNode = Extract<RuneNode, { type: "image" }>;

export default function SeveralPictures() {
  const store = useEditorStore();
  const selected = useEditor((s) => s.selected);
  const doc = useEditor((s) => s.doc);
  const here = useModels();
  const job = useJob();
  const pictures = selected.flatMap((id): { node: ImageNode; asset: ImageAsset }[] => {
    const node = doc.nodes[id];
    const asset = node?.type === "image" && node.props.assetId && doc.assets[node.props.assetId];
    if (node?.type !== "image" || !asset || asset.kind !== "image") return [];
    return asset.storage.mime === "image/gif" ? [] : [{ node, asset }];
  });
  if (pictures.length < 2 || !canCompile()) return null;
  const kind = here?.has("people") && !here.has("anything") ? "people" : "anything";

  const remove = async () => {
    if (!here?.has(kind)) return job.ask(kind);
    const ops: Operation[] = [];
    let without = 0;
    for (const [i, { node, asset }] of pictures.entries()) {
      const label = `Picture ${i + 1} of ${pictures.length}`;
      const { source, adjust } = sourceOf(doc.assets, asset);
      const file = await job.step(label, () => fileOf(source.storage));
      if (!file) return;
      const out = await job.step(label, (signal, tell) =>
        localAi
          .run("subject", { picture: file, kind }, { signal, onProgress: (_, n) => tell(n) })
          .catch((error: unknown) => {
            // One without a subject does not hold up the others.
            if (error instanceof LocalAiError && error.reason === "nothing")
              return "nothing" as const;
            throw error;
          }),
      );
      if (!out) return;
      if (out === "nothing") {
        without++;
        continue;
      }
      const made = await job.step(label, async () => {
        const mask = await maskAsset(source.name, matteCanvas(out.matte));
        const next = { ...adjust, mask: { asset: mask.id } };
        const storage = await keep(await develop(source.storage, next, { mask: mask.storage }));
        return [
          { type: "asset.add", params: { asset: mask } } as Operation,
          ...showOps(doc, node, source, next, storage),
        ];
      });
      if (!made) return;
      ops.push(...made);
    }
    // Made for pictures as they were when this began.
    const now = store.getState();
    if (pictures.some(({ node }) => now.doc.nodes[node.id] !== node)) {
      job.setProblem("The pictures changed meanwhile.");
      return;
    }
    const r = ops.length ? now.dispatch(ops, { label: "Remove backgrounds" }) : null;
    if (r && !r.ok) job.setProblem(r.error.message);
    else if (without) job.setProblem(`No subject was found in ${without} of them.`);
  };

  return (
    <PanelSection id="local-ai-several" title="AI on this PC">
      <Button isDisabled={job.working !== null} onPress={() => void remove()}>
        Remove {pictures.length} backgrounds
      </Button>
      {job.working ? <Progress working={job.working} onCancel={job.cancel} /> : null}
      {job.problem ? (
        <p role="alert" className="field-error">
          {job.problem}
        </p>
      ) : null}
      {job.needs ? <ModelsDialog wanted={job.needs} onClose={job.settled} /> : null}
    </PanelSection>
  );
}
