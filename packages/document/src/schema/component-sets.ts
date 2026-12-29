import { z } from "zod";
import { ComponentIdSchema, NodeIdSchema } from "./primitives.ts";

export const ComponentSetIdSchema = z.string().regex(/^t_[A-Za-z0-9]{6,32}$/);
export const ComponentPropertyIdSchema = z.string().regex(/^q_[A-Za-z0-9]{6,32}$/);

const Name = z.string().min(1).max(60);
/** The elements a property controls, in any variant. Ones deleted since are ignored. */
const Parts = z.array(NodeIdSchema).max(1000);

/**
 * What a person can set on an instance. A choice picks the variant. A slot is a frame that an
 * instance may fill with elements of its own: they are children of the instance and name the part
 * they fill (`fills`). The others change the parts they are bound to, so their values are ordinary
 * overrides of the instance.
 */
export const ComponentPropertySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("choice"),
    id: ComponentPropertyIdSchema,
    name: Name,
    options: z.array(Name).min(1).max(50),
  }),
  z.strictObject({
    kind: z.enum(["switch", "text", "swap", "slot"]),
    id: ComponentPropertyIdSchema,
    name: Name,
    parts: Parts,
  }),
]);
export type ComponentProperty = z.infer<typeof ComponentPropertySchema>;
export type PartProperty = Exclude<ComponentProperty, { kind: "choice" }>;

export const ComponentVariantSchema = z.strictObject({
  componentId: ComponentIdSchema,
  /** The option of every choice property, by property id. */
  values: z.record(ComponentPropertyIdSchema, Name),
  /** For a variant made from another: which element each of its elements was copied from. */
  lineage: z.record(NodeIdSchema, NodeIdSchema).optional(),
});
export type ComponentVariant = z.infer<typeof ComponentVariantSchema>;

/** Components that are versions of one thing. The first variant is the default one. */
export const ComponentSetSchema = z.strictObject({
  id: ComponentSetIdSchema,
  name: z.string().min(1).max(120),
  properties: z.array(ComponentPropertySchema).max(30),
  variants: z.array(ComponentVariantSchema).min(1).max(200),
});
export type ComponentSet = z.infer<typeof ComponentSetSchema>;
