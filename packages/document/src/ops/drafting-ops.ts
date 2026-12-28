import { z } from "zod";
import { vectorAssetIssues } from "../integrity.ts";
import { VectorAssetSchema, VectorNodeSchema } from "../schema/assets.ts";
import {
  DraftEntitySchema,
  DraftIdSchema,
  DraftSheetSchema,
  MAX_DRAFT_ENTITIES,
} from "../schema/drafting.ts";
import { AssetIdSchema, VectorNodeIdSchema } from "../schema/primitives.ts";
import { asDoc, defineOp, OpError } from "./core.ts";

/**
 * Only what changed, so that one more line in a large plan costs one line in the history. `art` is
 * the finished artwork of the changed parts, made by @rune/drafting.
 */
export const draftingUpdate = defineOp({
  type: "drafting.update",
  summary: "Change shapes and settings of a technical drawing, with the artwork that shows them.",
  params: z.strictObject({
    assetId: AssetIdSchema,
    sheet: DraftSheetSchema.optional(),
    set: z.array(DraftEntitySchema).max(MAX_DRAFT_ENTITIES),
    remove: z.array(DraftIdSchema).max(MAX_DRAFT_ENTITIES),
    art: z.strictObject({
      set: z.array(VectorNodeSchema).max(20_000),
      remove: z.array(VectorNodeIdSchema).max(20_000),
      rootIds: VectorAssetSchema.shape.rootIds,
      viewBox: VectorAssetSchema.shape.viewBox,
    }),
  }),
  actors: ["user", "system"],
  apply(draft, p) {
    const asset = Object.hasOwn(draft.assets, p.assetId) ? draft.assets[p.assetId] : undefined;
    if (asset?.kind !== "vector" || !asset.drafting) {
      throw new OpError("NOT_FOUND", `Technical drawing ${p.assetId} does not exist`);
    }
    const { drafting } = asset;
    if (p.sheet) Object.assign(drafting, structuredClone(p.sheet));
    if (p.sheet && !p.sheet.rules) delete drafting.rules;
    for (const id of p.remove) delete drafting.entities[id];
    for (const entity of p.set) drafting.entities[entity.id] = structuredClone(entity);
    if (Object.keys(drafting.entities).length > MAX_DRAFT_ENTITIES) {
      throw new OpError("LIMIT", `A drawing holds at most ${MAX_DRAFT_ENTITIES} shapes`);
    }
    for (const id of p.art.remove) delete asset.nodes[id];
    for (const node of p.art.set) asset.nodes[node.id] = structuredClone(node);
    asset.rootIds = [...p.art.rootIds];
    asset.viewBox = [...p.art.viewBox];
    const issue = vectorAssetIssues(asDoc(draft), asset)[0];
    if (issue) throw new OpError("INVALID_RESULT", issue.message, issue.path);
  },
});

export const DRAFTING_OPS = [draftingUpdate];
