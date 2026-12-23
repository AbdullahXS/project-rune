/** The structured creative brief: one editor for requests, jobs, templates and procedures. */
import { Pencil } from "lucide-react";
import { useState } from "react";
import type { BriefContent, Deliverable } from "../../api/production.ts";
import { Button, IconButton, TextField } from "../../ui/primitives.tsx";
import { Section } from "../ui.tsx";

const FIELDS = [
  ["objective", "Objective", "What should this achieve?"],
  ["audience", "Audience", "Who is it for?"],
  ["key_message", "Key message", "The one thing to take away"],
  ["tone", "Tone", "Voice and mood"],
  ["constraints", "Constraints", "Brand rules, legal text, what to avoid"],
] as const;

export const isEmptyBrief = (b: BriefContent) =>
  !FIELDS.some(([key]) => b[key]?.trim()) && !b.deliverables?.length && !b.references?.length;

/** Drop unfinished rows before sending. */
export const cleanBrief = (b: BriefContent): BriefContent => ({
  ...b,
  deliverables: (b.deliverables ?? []).filter((d) => d.name.trim()),
  references: (b.references ?? []).map((r) => r.trim()).filter(Boolean),
});

export function BriefFields({
  value,
  onChange,
}: {
  value: BriefContent;
  onChange: (v: BriefContent) => void;
}) {
  const rows = value.deliverables ?? [];
  const set = (index: number, change: Partial<Deliverable>) =>
    onChange({
      ...value,
      deliverables: rows.map((d, i) => (i === index ? { ...d, ...change } : d)),
    });
  const number = (v: string) => (v ? Math.max(1, Math.round(Number(v))) || null : null);
  return (
    <>
      {FIELDS.map(([key, label]) => (
        <TextField
          key={key}
          label={label}
          multiline
          value={value[key] ?? ""}
          onChange={(v) => onChange({ ...value, [key]: v })}
          maxLength={5000}
        />
      ))}
      <fieldset className="bz-fieldset">
        <legend>Deliverables</legend>
        {rows.map((d, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity of their own
          <div className="bz-deliverable" key={i}>
            <input
              className="input"
              aria-label={`Deliverable ${i + 1} name`}
              placeholder="Name, such as Story ad"
              value={d.name}
              onChange={(e) => set(i, { name: e.target.value })}
            />
            <input
              className="input"
              aria-label={`Deliverable ${i + 1} format`}
              placeholder="Format"
              value={d.format ?? ""}
              onChange={(e) => set(i, { format: e.target.value })}
            />
            <input
              className="input"
              type="number"
              min={1}
              aria-label={`Deliverable ${i + 1} width`}
              placeholder="W"
              value={d.width ?? ""}
              onChange={(e) => set(i, { width: number(e.target.value) })}
            />
            <input
              className="input"
              type="number"
              min={1}
              aria-label={`Deliverable ${i + 1} height`}
              placeholder="H"
              value={d.height ?? ""}
              onChange={(e) => set(i, { height: number(e.target.value) })}
            />
            <Button
              variant="ghost"
              aria-label={`Remove deliverable ${i + 1}`}
              onPress={() => onChange({ ...value, deliverables: rows.filter((_, at) => at !== i) })}
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          onPress={() =>
            onChange({
              ...value,
              deliverables: [...rows, { name: "", format: "", quantity: 1 } as Deliverable],
            })
          }
        >
          Add deliverable
        </Button>
      </fieldset>
      <TextField
        label="References (one per line)"
        multiline
        value={(value.references ?? []).join("\n")}
        onChange={(v) => onChange({ ...value, references: v.split("\n") })}
      />
    </>
  );
}

export function BriefView({ value }: { value: BriefContent }) {
  if (isEmptyBrief(value)) return <p className="hint">No brief</p>;
  return (
    <dl className="bz-facts">
      {FIELDS.map(([key, label]) =>
        value[key] ? (
          <div key={key} className="bz-contents">
            <dt>{label}</dt>
            <dd className="bz-pre">{value[key]}</dd>
          </div>
        ) : null,
      )}
      {value.deliverables?.length ? (
        <>
          <dt>Deliverables</dt>
          <dd>
            <ul className="bz-plain">
              {value.deliverables.map((d, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: display only
                <li key={i}>
                  {d.name}
                  {d.format ? `, ${d.format}` : ""}
                  {d.width && d.height ? `, ${d.width} × ${d.height}` : ""}
                </li>
              ))}
            </ul>
          </dd>
        </>
      ) : null}
      {value.references?.length ? (
        <>
          <dt>References</dt>
          <dd className="bz-pre">{value.references.join("\n")}</dd>
        </>
      ) : null}
    </dl>
  );
}

/** View, then edit in place. The draft stays until the server has it. */
export function BriefPanel({
  value,
  editable,
  onSave,
}: {
  value: BriefContent;
  editable: boolean;
  onSave: (v: BriefContent) => Promise<string | null>;
}) {
  const [draft, setDraft] = useState<BriefContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <Section
      title="Brief"
      actions={
        editable && !draft ? (
          <IconButton
            icon={Pencil}
            label={isEmptyBrief(value) ? "Write the brief" : "Edit brief"}
            onPress={() => setDraft(value)}
          />
        ) : null
      }
    >
      {draft ? (
        <div className="bz-form bz-wideform">
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
          <BriefFields value={draft} onChange={setDraft} />
          <div className="bz-row">
            <Button
              variant="primary"
              onPress={async () => {
                const problem = await onSave(cleanBrief(draft));
                setError(problem);
                if (!problem) setDraft(null);
              }}
            >
              Save brief
            </Button>
            <Button variant="ghost" onPress={() => setDraft(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <BriefView value={value} />
      )}
    </Section>
  );
}
