/** The fields of a contact form. Only these kinds exist: none can ask for a password. */
import {
  type Form,
  type FormField,
  type FormFieldKind,
  MAX_FORM_FIELDS,
  type RuneNode,
} from "@rune/document";
import { X } from "lucide-react";
import { run } from "../editor/commands.ts";
import { AddAction, IconAction, PanelSection } from "../editor/controls/index.tsx";
import { Check, Choice } from "../editor/editorial/parts.tsx";
import { WordField } from "../editor/inspector/words.tsx";
import { useEditorStore } from "../editor/store-context.tsx";

const KINDS: { id: FormFieldKind; label: string }[] = [
  { id: "text", label: "One line" },
  { id: "email", label: "Email" },
  { id: "long", label: "Several lines" },
  { id: "check", label: "Tick box" },
];

/** A name no field of this form has: it is what the value is sent under. */
const freeId = (fields: readonly FormField[]): string => {
  let n = 1;
  while (fields.some((f) => f.id === `f${n}`)) n++;
  return `f${n}`;
};

export default function FormSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  if (node.type !== "frame" || !node.props.form) return null;
  const { form } = node.props;
  const set = (patch: Partial<Form>) => {
    const done = run(
      store,
      [
        {
          type: "node.updateProps",
          params: { nodeId: node.id, props: { form: { ...form, ...patch } } },
        },
      ],
      "Form",
    );
    return done ? null : "Not accepted";
  };
  const field = (i: number, patch: Partial<FormField>) =>
    set({ fields: form.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const words = (next: string, apply: (value: string) => string | null) =>
    next.trim() ? apply(next.trim()) : "Needed";
  return (
    <PanelSection
      id="form"
      title="Form"
      actions={
        form.fields.length < MAX_FORM_FIELDS ? (
          <AddAction
            label="Add field"
            onPress={() =>
              set({
                fields: [...form.fields, { id: freeId(form.fields), label: "Field", kind: "text" }],
              })
            }
          />
        ) : null
      }
    >
      {form.fields.map((f, i) => (
        <div key={f.id} className="ed-level">
          <WordField
            label={`Field ${i + 1}`}
            value={f.label}
            apply={(label) => words(label, (v) => field(i, { label: v.slice(0, 100) }))}
          />
          <Choice
            label="Kind"
            value={f.kind}
            options={KINDS}
            onChange={(kind) => field(i, { kind })}
          />
          <Check
            label="Required"
            isOn={f.required === true}
            onChange={(required) => field(i, { required })}
          />
          {form.fields.length > 1 ? (
            <IconAction
              label={`Remove field ${i + 1}`}
              icon={X}
              onPress={() => set({ fields: form.fields.filter((_, j) => j !== i) })}
            />
          ) : null}
        </div>
      ))}
      <WordField
        label="Button"
        value={form.button}
        apply={(button) => words(button, (v) => set({ button: v.slice(0, 40) }))}
      />
      <WordField
        label="After sending"
        value={form.thanks}
        apply={(thanks) => words(thanks, (v) => set({ thanks: v.slice(0, 300) }))}
      />
    </PanelSection>
  );
}
