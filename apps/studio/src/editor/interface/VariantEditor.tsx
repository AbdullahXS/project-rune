/** While a component is edited: its variants, and what each copy may choose. */
import {
  type ComponentProperty,
  canBind,
  createId,
  isPartProperty,
  type PartProperty,
  partsOf,
  type RuneNode,
  setOf,
  variantLabel,
  variantOf,
} from "@rune/document";
import { Ellipsis, Plus } from "lucide-react";
import { useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { PanelSection } from "../controls/index.tsx";
import { nodeLabel } from "../node-meta.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { NameDialog, op, SelectField, Setting, Switch, unused, useRun } from "./bits.tsx";

const KINDS: { kind: ComponentProperty["kind"]; label: string; name: string }[] = [
  { kind: "choice", label: "Choice of variant", name: "Size" },
  { kind: "switch", label: "Show or hide", name: "Show" },
  { kind: "text", label: "Text", name: "Label" },
  { kind: "swap", label: "Swapped part", name: "Icon" },
  { kind: "slot", label: "Slot for elements", name: "Content" },
];
const NEW = "+";

type Asking = { title: string; start: string; save: (name: string) => string | null };

export default function VariantEditor({ node }: { node?: RuneNode | undefined }) {
  const store = useEditorStore();
  const run = useRun();
  const doc = useEditor((s) => s.doc);
  const componentId = useEditor((s) => s.componentId);
  const mode = useEditor((s) => s.mode);
  const [asking, setAsking] = useState<Asking | null>(null);
  const component = componentId ? doc.components?.[componentId] : undefined;
  if (!component) return null;
  const set = setOf(doc, component.id);
  const variant = set && variantOf(set, component.id);
  const open = (id: string) => store.getState().editComponent(id);

  /** Copies this variant under a free option of the first choice, and opens the copy. */
  const addVariant = () => {
    const id = createId("c");
    const setId = set?.id ?? createId("t");
    const choice = set?.properties.find((p) => p.kind === "choice");
    const choiceId = choice?.id ?? createId("q");
    const options = choice?.kind === "choice" ? choice.options : ["Default"];
    const used = new Set(set?.variants.map((v) => v.values[choiceId]));
    const option = options.find((o) => set && !used.has(o)) ?? unused(options, "Variant 2");
    const problem = run(
      [
        ...(set ? [] : [op("componentSet.create", { setId, componentIds: [component.id] })]),
        ...(choice
          ? []
          : [
              op("componentSet.addProperty", {
                setId,
                propertyId: choiceId,
                name: "Variant",
                kind: "choice",
                options,
              }),
            ]),
        op("componentSet.addVariant", {
          fromId: component.id,
          componentId: id,
          values: { [choiceId]: option },
        }),
      ],
      "Add variant",
    );
    if (!problem) open(id);
  };

  const addProperty = (kind: ComponentProperty["kind"], suggestion: string) => {
    // The selected part is most likely the one that is meant.
    const parts = kind !== "choice" && node && canBind(kind, node) ? [node.id] : undefined;
    const setId = set?.id ?? createId("t");
    setAsking({
      title: "New property",
      start: parts && node?.name ? node.name.slice(0, 60) : suggestion,
      save: (name) =>
        run(
          [
            ...(set ? [] : [op("componentSet.create", { setId, componentIds: [component.id] })]),
            op("componentSet.addProperty", { setId, name, kind, ...(parts && { parts }) }),
          ],
          "Add property",
        ),
    });
  };

  const update = (property: ComponentProperty, change: Record<string, unknown>, label: string) =>
    run(
      [
        op("componentSet.updateProperty", {
          setId: set?.id,
          propertyId: property.id,
          ...change,
        }),
      ],
      label,
    );

  const parts = new Set(partsOf(doc, component.id).map((n) => n.id));
  const controlled = (property: PartProperty) =>
    property.parts
      .filter((id) => parts.has(id))
      .flatMap((id) => (doc.nodes[id] ? nodeLabel(doc.nodes[id] as RuneNode, mode) : []))
      .join(", ");

  return (
    <PanelSection
      id="variants"
      title="Component"
      actions={
        <Menu
          trigger={
            <RacButton className="ct-icon" aria-label="Add property">
              <Plus size={16} strokeWidth={1.5} aria-hidden />
            </RacButton>
          }
        >
          {KINDS.map(({ kind, label, name }) => (
            <MenuItem key={kind} id={kind} onAction={() => addProperty(kind, name)}>
              {label}
            </MenuItem>
          ))}
        </Menu>
      }
    >
      {set && set.variants.length > 1 ? (
        <SelectField
          label="Variant"
          value={component.id}
          options={set.variants.map((v) => ({
            value: v.componentId,
            label: variantLabel(set, v),
          }))}
          onChange={open}
        />
      ) : null}
      {set?.properties.map((property) => (
        <div className="nf-head" key={property.id}>
          <Setting label={property.name}>
            {property.kind === "choice" ? (
              <SelectField
                label={`${property.name} of this variant`}
                value={variant?.values[property.id] ?? ""}
                options={[
                  ...property.options.map((o) => ({ value: o, label: o })),
                  { value: NEW, label: "New option…" },
                ]}
                onChange={(value) => {
                  const setOption = (option: string) =>
                    run(
                      [
                        op("componentSet.setVariant", {
                          componentId: component.id,
                          values: { [property.id]: option },
                        }),
                      ],
                      `Change ${property.name}`,
                    );
                  if (value === NEW) setAsking({ title: "New option", start: "", save: setOption });
                  else setOption(value);
                }}
              />
            ) : (
              <span className="nf-note">{controlled(property) || "No part"}</span>
            )}
          </Setting>
          <Menu
            trigger={
              <RacButton className="ct-icon" aria-label={`Actions for ${property.name}`}>
                <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
              </RacButton>
            }
          >
            <MenuItem
              id="rename"
              onAction={() =>
                setAsking({
                  title: "Rename property",
                  start: property.name,
                  save: (name) => update(property, { name }, "Rename property"),
                })
              }
            >
              Rename
            </MenuItem>
            {property.kind === "choice" && variant?.values[property.id] ? (
              <MenuItem
                id="option"
                onAction={() => {
                  const from = variant.values[property.id] as string;
                  setAsking({
                    title: "Rename option",
                    start: from,
                    save: (to) => update(property, { renameOption: { from, to } }, "Rename option"),
                  });
                }}
              >
                {`Rename “${variant.values[property.id]}”`}
              </MenuItem>
            ) : null}
            <MenuItem
              id="remove"
              onAction={() =>
                run(
                  [
                    op("componentSet.removeProperty", {
                      setId: set.id,
                      propertyId: property.id,
                    }),
                  ],
                  "Remove property",
                )
              }
            >
              Remove
            </MenuItem>
          </Menu>
        </div>
      ))}
      {node && parts.has(node.id)
        ? set?.properties
            .filter(isPartProperty)
            .filter((p) => canBind(p.kind, node))
            .map((p) => (
              <Setting key={p.id} label="Selected part">
                <span className="nf-note">Set by {p.name}</span>
                <Switch
                  label={`Selected part is set by ${p.name}`}
                  isOn={p.parts.includes(node.id)}
                  onChange={(on) =>
                    update(p, on ? { bind: [node.id] } : { unbind: [node.id] }, "Change property")
                  }
                />
              </Setting>
            ))
        : null}
      <Button onPress={addVariant}>
        <Plus size={14} aria-hidden /> Add variant
      </Button>
      {asking ? (
        <NameDialog
          title={asking.title}
          start={asking.start}
          onSave={asking.save}
          onClose={() => setAsking(null)}
        />
      ) : null}
    </PanelSection>
  );
}
