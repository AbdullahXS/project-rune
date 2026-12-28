import type { Form, FormField } from "@rune/document";
import { type ElementNode, element } from "@rune/graphics";

/** Class of every form; its rules are in the stylesheet when a page has one. */
export const FORM_CLASS = "rfm";

export const FORM_PRELUDE = [
  ".rfm{display:flex;flex-direction:column;align-items:stretch;gap:16px}",
  ".rfm label{display:flex;flex-direction:column;gap:6px}",
  ".rfm label.rfc{flex-direction:row;align-items:center;gap:8px}",
  ".rfm input,.rfm textarea,.rfm button{font:inherit;color:inherit;background:transparent;border:1px solid color-mix(in srgb,currentColor 50%,transparent);border-radius:8px;padding:10px 12px;box-sizing:border-box}",
  ".rfm textarea{min-height:96px;resize:vertical}",
  ".rfm button{align-self:flex-start;padding:10px 20px;font-weight:600;background:color-mix(in srgb,currentColor 10%,transparent);cursor:pointer}",
];

const INPUT = { text: "text", email: "email", check: "checkbox" } as const;

function field({ label, kind }: FormField): ElementNode {
  const control =
    kind === "long"
      ? element("textarea", { disabled: "" })
      : element("input", { type: INPUT[kind], disabled: "" });
  const name = element("span", {}, [label]);
  return kind === "check"
    ? element("label", { class: "rfc" }, [control, name])
    : element("label", {}, [name, control]);
}

/**
 * How a form looks where it cannot be sent: on the canvas and in a downloaded website. The
 * publishing server throws this away and writes the working form itself (ADR-0035).
 */
export const formPreview = (form: Form): ElementNode[] => [
  ...form.fields.map(field),
  element("button", { type: "button", disabled: "" }, [form.button]),
];

/** What the publishing server is given to write the form from. */
export const formData = (nodeId: string, form: Form): string =>
  JSON.stringify({ id: nodeId, ...form });
