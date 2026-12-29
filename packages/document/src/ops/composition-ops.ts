import { z } from "zod";
import { releaseSources } from "../composition.ts";
import { compositionIssues } from "../integrity.ts";
import { sceneCompositions } from "../scene.ts";
import {
  type Composition,
  CompositionIdSchema,
  CompositionSchema,
  CompositionSettingsShape,
  type Layer,
  LayerIdSchema,
  LayerSchema,
} from "../schema/composition.ts";
import type { Scene } from "../schema/scene.ts";
import { asDoc, type DocDraft, defineOp, formatZodError, OpError, plainCopy } from "./core.ts";
import { PropertyPathSchema, setAtPath } from "./set-path.ts";

const ACTORS = ["user", "system"] as const;
/** As many as the schema of a composition allows. */
const MAX_LAYERS = 5000;

function getComposition(draft: DocDraft, id: string): Composition {
  const all = draft.compositions;
  const comp = all && Object.hasOwn(all, id) ? all[id] : undefined;
  if (!comp) throw new OpError("NOT_FOUND", `Composition ${id} does not exist`);
  return comp as Composition;
}

function getLayer(comp: Composition, id: string): Layer {
  const layer = Object.hasOwn(comp.layers, id) ? comp.layers[id] : undefined;
  if (!layer) throw new OpError("NOT_FOUND", `Layer ${id} does not exist`);
  return layer;
}

function assertSound(draft: DocDraft, comp: Composition) {
  const issue = compositionIssues(asDoc(draft), comp)[0];
  if (issue) throw new OpError("INVALID_RESULT", issue.message, issue.path);
}

/** The whole layer is checked again, so no path can write something the schema does not allow. */
function putLayer(draft: DocDraft, comp: Composition, next: unknown) {
  const parsed = LayerSchema.safeParse(next);
  if (!parsed.success) throw new OpError("INVALID_RESULT", formatZodError(parsed.error));
  comp.layers[parsed.data.id] = parsed.data;
  assertSound(draft, comp);
}

export const compositionAdd = defineOp({
  type: "composition.add",
  summary: "Add a composition: animated layers on a timeline.",
  params: z.strictObject({ composition: CompositionSchema }),
  actors: ACTORS,
  apply(draft, p) {
    draft.compositions ??= {};
    const all = draft.compositions;
    if (Object.hasOwn(all, p.composition.id)) {
      throw new OpError("CONFLICT", `Composition ${p.composition.id} already exists`);
    }
    if (Object.keys(all).length >= 500) throw new OpError("LIMIT", "At most 500 compositions");
    all[p.composition.id] = structuredClone(p.composition);
    assertSound(draft, getComposition(draft, p.composition.id));
  },
});

const settings = z.strictObject(CompositionSettingsShape).partial();
export const compositionUpdate = defineOp({
  type: "composition.update",
  summary: "Change a composition's name, size, frame rate, duration, background or motion blur.",
  params: z.strictObject({ compositionId: CompositionIdSchema, set: settings }),
  actors: ACTORS,
  apply(draft, p) {
    const comp = getComposition(draft, p.compositionId);
    Object.assign(comp, structuredClone(p.set));
    assertSound(draft, comp);
  },
});

export const compositionRemove = defineOp({
  type: "composition.remove",
  summary: "Delete a composition that no other composition uses.",
  params: z.strictObject({ compositionId: CompositionIdSchema }),
  actors: ACTORS,
  apply(draft, p) {
    getComposition(draft, p.compositionId);
    const all = draft.compositions as Record<string, Composition>;
    for (const comp of Object.values(all)) {
      for (const l of Object.values(comp.layers)) {
        if (l.type === "comp" && l.props.compId === p.compositionId) {
          throw new OpError("IN_USE", `It is used in "${comp.name}"`);
        }
      }
    }
    for (const scene of Object.values(draft.scenes ?? {})) {
      if (sceneCompositions(scene as Scene).includes(p.compositionId)) {
        throw new OpError("IN_USE", `It is used in "${scene.name}"`);
      }
    }
    delete all[p.compositionId];
    if (Object.keys(all).length === 0) delete draft.compositions;
  },
});

const target = { compositionId: CompositionIdSchema, layerId: LayerIdSchema };

export const layerAdd = defineOp({
  type: "layer.add",
  summary: "Add layers to a composition, at the top unless an index (from the bottom) is given.",
  params: z.strictObject({
    compositionId: CompositionIdSchema,
    layers: z.array(LayerSchema).min(1).max(1000),
    index: z.number().int().min(0).optional(),
  }),
  actors: ACTORS,
  apply(draft, p) {
    const comp = getComposition(draft, p.compositionId);
    if (comp.layerOrder.length + p.layers.length > MAX_LAYERS) {
      throw new OpError("LIMIT", `A composition can have ${MAX_LAYERS} layers`);
    }
    let at = Math.min(p.index ?? comp.layerOrder.length, comp.layerOrder.length);
    for (const layer of p.layers) {
      if (Object.hasOwn(comp.layers, layer.id)) {
        throw new OpError("CONFLICT", `Layer ${layer.id} already exists`);
      }
      comp.layers[layer.id] = structuredClone(layer);
      comp.layerOrder.splice(at++, 0, layer.id);
    }
    assertSound(draft, comp);
  },
});

export const layerRemove = defineOp({
  type: "layer.remove",
  summary:
    "Delete layers. Layers that followed them, used them as a matte or got particles or smoke from them are released.",
  params: z.strictObject({
    compositionId: CompositionIdSchema,
    layerIds: z.array(LayerIdSchema).min(1).max(5000),
  }),
  actors: ACTORS,
  apply(draft, p) {
    const comp = getComposition(draft, p.compositionId);
    const gone = new Set(p.layerIds);
    for (const id of gone) {
      getLayer(comp, id);
      delete comp.layers[id];
    }
    comp.layerOrder = comp.layerOrder.filter((id) => !gone.has(id));
    for (const l of Object.values(comp.layers)) {
      if (l.parentId && gone.has(l.parentId)) delete l.parentId;
      if (l.matte && gone.has(l.matte.layerId)) delete l.matte;
      if (l.transitionIn?.from && gone.has(l.transitionIn.from)) delete l.transitionIn;
      releaseSources(l, gone);
    }
  },
});

export const layerMove = defineOp({
  type: "layer.move",
  summary: "Move layers in the stack. The index counts from the bottom, without the moved layers.",
  params: z.strictObject({
    compositionId: CompositionIdSchema,
    layerIds: z.array(LayerIdSchema).min(1).max(5000),
    index: z.number().int().min(0),
  }),
  actors: ACTORS,
  apply(draft, p) {
    const comp = getComposition(draft, p.compositionId);
    const moving = new Set(p.layerIds);
    for (const id of moving) getLayer(comp, id);
    const rest = comp.layerOrder.filter((id) => !moving.has(id));
    const block = comp.layerOrder.filter((id) => moving.has(id));
    rest.splice(Math.min(p.index, rest.length), 0, ...block);
    if (rest.some((id, i) => id !== comp.layerOrder[i])) comp.layerOrder = rest;
  },
});

/** Everything of a layer except what identifies it. */
const ROOTS = [
  "name",
  "start",
  "end",
  "hidden",
  "solo",
  "locked",
  "parentId",
  "blend",
  "matte",
  "motionBlur",
  "transitionIn",
  "transitionOut",
  "transform",
  "props",
  "masks",
  "effects",
];

export const layerSet = defineOp({
  type: "layer.set",
  summary:
    'Set one property of a layer by path, such as "transform.position" or "effects.e_abc123.params.radius". Without a value, an optional property is cleared.',
  params: z.strictObject({
    ...target,
    /** Dot-separated. Masks and effects are addressed by their id. */
    path: PropertyPathSchema,
    value: z.json().optional(),
  }),
  actors: ACTORS,
  apply(draft, p) {
    const comp = getComposition(draft, p.compositionId);
    const next = plainCopy(getLayer(comp, p.layerId)) as unknown as Record<string, unknown>;
    if (!ROOTS.includes(p.path.split(".")[0] as string)) {
      throw new OpError("INVALID_TARGET", `A layer has no property "${p.path}" that can be set`);
    }
    setAtPath(next, p.path, p.value);
    putLayer(draft, comp, next);
  },
});

export const COMPOSITION_OPS = [
  compositionAdd,
  compositionUpdate,
  compositionRemove,
  layerAdd,
  layerRemove,
  layerMove,
  layerSet,
] as const;
