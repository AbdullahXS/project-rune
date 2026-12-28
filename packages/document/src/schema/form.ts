import { z } from "zod";

/**
 * What a visitor may be asked for. There is deliberately no password, file, hidden or payment
 * kind: a published form collects a message and nothing that opens an account or moves money.
 */
export const FORM_FIELD_KINDS = ["text", "email", "long", "check"] as const;
export type FormFieldKind = (typeof FORM_FIELD_KINDS)[number];
export const MAX_FORM_FIELDS = 12;

export const FormFieldSchema = z.strictObject({
  /** The name the value is sent under. Unique within the form. */
  id: z.string().regex(/^f[a-z0-9]{1,11}$/),
  label: z.string().min(1).max(100),
  kind: z.enum(FORM_FIELD_KINDS),
  required: z.boolean().optional(),
});
export type FormField = z.infer<typeof FormFieldSchema>;

/** A contact form, held by a frame (`props.form`). Visitors can send it on a published page. */
export const FormSchema = z.strictObject({
  fields: z
    .array(FormFieldSchema)
    .min(1)
    .max(MAX_FORM_FIELDS)
    .refine((fields) => new Set(fields.map((f) => f.id)).size === fields.length, {
      message: "Two fields have the same id",
    }),
  /** The words on the button that sends it. */
  button: z.string().min(1).max(40),
  /** What the visitor reads after sending. */
  thanks: z.string().min(1).max(300),
});
export type Form = z.infer<typeof FormSchema>;

export const DEFAULT_FORM: Form = {
  fields: [
    { id: "fname", label: "Name", kind: "text", required: true },
    { id: "femail", label: "Email", kind: "email", required: true },
    { id: "fmessage", label: "Message", kind: "long", required: true },
  ],
  button: "Send",
  thanks: "Thank you. Your message was sent.",
};
