/** What a component lets each copy choose: a variant, a switch, a text, another part. */
import {
  type ComponentProperty,
  type ComponentSet,
  isPartProperty,
  propertyValue,
  type RuneDocument,
  type RuneNode,
  setOf,
  variantLabel,
  variantOf,
} from "@rune/document";
import { PanelSection } from "../controls/index.tsx";
import { WordField } from "../inspector/words.tsx";
import { useEditor } from "../store-context.tsx";
import { op, SelectField, Setting, Switch, useRun, WordChoice } from "./bits.tsx";

type Instance = Extract<RuneNode, { type: "instance" }>;
const ON = /^(?:on|yes|true)$/i;
const OFF = /^(?:off|no|false)$/i;

/** The set that all these instances share, or null. */
function sharedSet(doc: RuneDocument, nodes: readonly RuneNode[]): ComponentSet | null {
  const sets = nodes.map((n) => (n.type === "instance" ? setOf(doc, n.props.componentId) : null));
  const [first] = sets;
  return first && sets.every((s) => s?.id === first.id) ? first : null;
}

/** Everything that can stand where this part is. */
function swapOptions(doc: RuneDocument, part: RuneNode, ownSet: ComponentSet) {
  if (part.type === "instance") {
    const own = new Set(ownSet.variants.map((v) => v.componentId));
    return Object.values(doc.components ?? {})
      .filter((c) => !own.has(c.id) && doc.nodes[c.rootId]?.type !== "section")
      .map((c) => {
        const set = setOf(doc, c.id);
        const variant = set && variantOf(set, c.id);
        return set && variant
          ? { value: c.id, label: variantLabel(set, variant), group: set.name }
          : { value: c.id, label: c.name };
      });
  }
  const kind = part.type === "image" ? "image" : "vector";
  return Object.values(doc.assets)
    .filter((a) => a.kind === kind)
    .map((a) => ({ value: a.id, label: a.name }));
}

/** Null when the values differ. */
const common = <T,>(values: readonly T[]): T | null =>
  values.every((v) => v === values[0]) ? (values[0] ?? null) : null;

function Property({
  doc,
  set,
  property,
  nodes,
}: {
  doc: RuneDocument;
  set: ComponentSet;
  property: ComponentProperty;
  nodes: readonly Instance[];
}) {
  const run = useRun();
  const { name, id } = property;
  const label = `Change ${name}`;
  if (!isPartProperty(property)) {
    if (property.options.length < 2) return null;
    const value = common(nodes.map((n) => variantOf(set, n.props.componentId)?.values[id] ?? ""));
    const choose = (next: string) =>
      run(
        nodes.map((n) => op("instance.choose", { nodeId: n.id, values: { [id]: next } })),
        label,
      );
    const on = property.options.find((o) => ON.test(o));
    const off = property.options.find((o) => OFF.test(o));
    return (
      <Setting label={name}>
        {property.options.length === 2 && on && off && value !== null ? (
          <Switch label={name} isOn={value === on} onChange={(v) => choose(v ? on : off)} />
        ) : (
          <WordChoice
            label={name}
            value={value}
            options={property.options.map((o) => ({ value: o, label: o }))}
            onChange={choose}
          />
        )}
      </Setting>
    );
  }
  const states = nodes.flatMap(
    (n) => propertyValue(doc, property, n.props.componentId, n.props.overrides) ?? [],
  );
  const [first] = states;
  // Not every variant has the part.
  if (!first || states.length < nodes.length) return null;
  const value = common(states.map((s) => s.value));
  const apply = (next: string | boolean | null, key?: string) =>
    run(
      nodes.map((n) => op("instance.setProperty", { nodeId: n.id, propertyId: id, value: next })),
      label,
      key,
    );
  return (
    <Setting label={name} onReset={states.some((s) => s.changed) && (() => apply(null))}>
      {property.kind === "switch" ? (
        <Switch label={name} isOn={value === true} onChange={(v) => apply(v)} />
      ) : property.kind === "text" ? (
        <WordField
          label={name}
          placeholder={value === null ? "Mixed" : name}
          value={typeof value === "string" ? value : ""}
          apply={(v) => apply(v, `property:${id}:${nodes.map((n) => n.id).join()}`)}
        />
      ) : (
        <SelectField
          label={name}
          value={typeof value === "string" ? value : ""}
          empty={value === null ? "Mixed" : "Choose"}
          options={swapOptions(doc, first.part, set)}
          onChange={(v) => apply(v)}
        />
      )}
    </Setting>
  );
}

export function InstanceProperties({ nodes }: { nodes: readonly RuneNode[] }) {
  const doc = useEditor((s) => s.doc);
  const set = sharedSet(doc, nodes);
  if (!set || set.properties.length === 0) return null;
  return (
    <PanelSection id="properties" title="Properties">
      {set.properties.map((p) => (
        <Property key={p.id} doc={doc} set={set} property={p} nodes={nodes as Instance[]} />
      ))}
    </PanelSection>
  );
}

export default function OneInstance({ node }: { node: RuneNode }) {
  return <InstanceProperties nodes={[node]} />;
}
