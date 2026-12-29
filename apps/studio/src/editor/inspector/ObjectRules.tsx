/** What the selected element may become: type size range, most lines, colours, and why. */
import {
  colorsOf,
  hexColor,
  keptBy,
  mayChangeRules,
  type NodeRules,
  ROLES,
  type Role,
  type RuneDocument,
  type RuneNode,
  textOf,
} from "@rune/document";
import { Button } from "../../ui/primitives.tsx";
import { Named, PanelSection } from "../controls/index.tsx";
import { SelectField } from "../interface/bits.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { DraftField } from "./DraftField.tsx";
import "./rules.css";

/** The colours that can be allowed: the project's, then any others already in the rule or used. */
export function colourChoices(doc: RuneDocument, node: RuneNode) {
  const out = new Map<string, NonNullable<NodeRules["colors"]>[number]>();
  for (const key of Object.keys(doc.dna.color)) {
    const value = { token: `color.${key}` };
    const hex = hexColor(doc, value);
    if (hex && !out.has(hex)) out.set(hex, value);
  }
  for (const value of node.rules?.colors ?? []) {
    const hex = hexColor(doc, value);
    if (hex && !out.has(hex)) out.set(hex, value);
  }
  for (const hex of colorsOf(doc, node.id)) if (!out.has(hex)) out.set(hex, hex);
  return out;
}

const KEEPERS: { value: Role; label: string }[] = [
  { value: "creator", label: "Members" },
  { value: "manager", label: "Managers and above" },
  { value: "admin", label: "Admins and owners" },
  { value: "owner", label: "Owners" },
];

export function ObjectRules({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const role = useEditor((s) => s.role);
  const may = mayChangeRules(doc, role);
  const least = doc.settings.rulesBy;
  const rules = node.rules ?? {};
  const text = textOf(node) !== null;

  const save = (patch: Partial<NodeRules>): string | null => {
    const next: Record<string, unknown> = { ...rules, ...patch };
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    const result = store
      .getState()
      .dispatch([{ type: "node.setRules", params: { nodeId: node.id, rules: next } }], {
        label: "Change rules",
        coalesceKey: `rules:${node.id}:${Object.keys(patch).join()}`,
      });
    return result.ok ? null : result.error.message;
  };

  const number = (
    label: string,
    value: number | undefined,
    apply: (n?: number) => string | null,
  ) => (
    <DraftField
      key={`${node.id}-${label}`}
      label={label}
      value={value === undefined ? "" : String(value)}
      apply={(raw) => {
        const t = raw.trim();
        if (t && !/^\d+$/.test(t)) return "Whole numbers only.";
        return apply(t ? Number(t) : undefined);
      }}
    />
  );
  const size = (key: "min" | "max") => (n?: number) => {
    const next = { ...rules.size, [key]: n };
    if (n === undefined) delete next[key];
    return save({ size: Object.keys(next).length > 0 ? next : undefined });
  };

  const choices = colourChoices(doc, node);
  const allowed = new Set((rules.colors ?? []).map((c) => hexColor(doc, c)));
  const toggle = (hex: string) => {
    const next = new Set(allowed);
    if (!next.delete(hex)) next.add(hex);
    const colors = [...choices].flatMap(([h, value]) => (next.has(h) ? [value] : []));
    save({ colors: colors.length > 0 ? colors : undefined });
  };

  return (
    <PanelSection id="rules" title="Rules" startOpen={Boolean(node.rules)}>
      {may || !least ? null : <p className="hint">{keptBy(least)}</p>}
      <fieldset className="rule-set" disabled={!may && Boolean(node.rules)} aria-label="Rules">
        {text ? (
          <>
            {number("Smallest size", rules.size?.min, size("min"))}
            {number("Largest size", rules.size?.max, size("max"))}
            {number("Most lines", rules.lines, (lines) => save({ lines }))}
          </>
        ) : null}
        <fieldset className="rule-colours" aria-label="Allowed colours">
          {[...choices.keys()].map((hex) => (
            <button
              key={hex}
              type="button"
              className="rule-colour"
              style={{ background: hex }}
              aria-label={`Allow ${hex}`}
              aria-pressed={allowed.has(hex)}
              onClick={() => toggle(hex)}
            />
          ))}
        </fieldset>
        <DraftField
          key={`${node.id}-note`}
          label="Why"
          value={rules.note ?? ""}
          apply={(note) => save({ note: note || undefined })}
        />
        {node.rules ? (
          <Button
            onPress={() =>
              store
                .getState()
                .dispatch([{ type: "node.setRules", params: { nodeId: node.id, rules: null } }], {
                  label: "Remove rules",
                })
            }
          >
            Remove rules
          </Button>
        ) : null}
      </fieldset>
      {role && may && node.rules ? (
        <Named label="Who changes rules in this project">
          <SelectField
            label="Who changes rules in this project"
            value={least ?? ""}
            options={[
              { value: "", label: "Everyone who can edit" },
              ...KEEPERS.filter((k) => ROLES.indexOf(k.value) <= ROLES.indexOf(role)),
            ]}
            onChange={(next) =>
              store
                .getState()
                .dispatch([{ type: "settings.keepRules", params: { role: next || null } }], {
                  label: "Who changes rules",
                })
            }
          />
        </Named>
      ) : null}
    </PanelSection>
  );
}
