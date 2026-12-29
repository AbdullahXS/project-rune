/** What sets an element off and what it does then, when it is shown, and its text's variable. */
import { screenOf } from "@rune/compiler";
import {
  type Bindings,
  type Condition,
  type Interactions,
  type Rule,
  type RuneNode,
  showsVariable,
} from "@rune/document";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { Menu, MenuItem } from "../../ui/primitives.tsx";
import { IconAction, PanelSection } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { NumberInput, op, Setting, Switch, useRun } from "./bits.tsx";
import { ConditionFields, testOf } from "./ConditionFields.tsx";
import { RuleList, type SaveRules, type Wanted } from "./RuleList.tsx";
import { VariableDialog } from "./VariableDialog.tsx";
import { VariableSelect } from "./VariableSelect.tsx";

const NEW_RULE: Rule = { actions: [{ do: "go", href: "/" }] };
/** Long enough to see the screen first. */
const NEW_DELAY = 800;

export default function InteractionsSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const run = useRun();
  const variables = useEditor((s) => s.doc.variables);
  // Lists of pages and modes follow the document too.
  const doc = useEditor((s) => s.doc);
  /** An action or condition waits for a variable that is being made. */
  const [wanted, setWanted] = useState<Wanted | null>(null);
  const { click = [], hover = [], delay } = node.interactions ?? {};
  const { bind } = node;
  const isPage = node.type === "root";
  // Only what lies on the screen itself can stay there.
  const screen = screenOf(doc, node);
  const canStay = screen !== undefined && !screen.overlay;

  const saveAll = (
    patch: { [K in keyof Interactions]?: Interactions[K] | undefined },
    options: Parameters<SaveRules>[1] = {},
  ) => {
    const now = store.getState().doc.nodes[node.id]?.interactions;
    const next = Object.fromEntries(
      Object.entries({ ...now, ...patch }).filter(([, v]) => v !== undefined),
    );
    return run(
      [
        ...(options.ops ?? []),
        op("node.setInteractions", {
          nodeId: node.id,
          interactions: Object.keys(next).length > 0 ? next : null,
        }),
      ],
      "Change interaction",
      options.key && `interaction:${node.id}:${options.key}`,
    );
  };
  const saver =
    (kind: "click" | "hover"): SaveRules =>
    (next, { key, ...options } = {}) =>
      saveAll(
        { [kind]: next.length > 0 ? [...next] : undefined },
        { ...options, ...(key && { key: `${kind}:${key}` }) },
      );
  const saveDelay: SaveRules = (next, { key, ...options } = {}) =>
    saveAll(
      {
        delay: next.length > 0 ? { after: delay?.after ?? NEW_DELAY, rules: [...next] } : undefined,
      },
      { ...options, ...(key && { key: `delay:${key}` }) },
    );
  const saveBind = (patch: { [K in keyof Bindings]?: Bindings[K] | undefined }, key?: string) => {
    const next = Object.fromEntries(
      Object.entries({ ...bind, ...patch }).filter(([, v]) => v !== undefined),
    );
    run(
      [
        op("node.setBindings", {
          nodeId: node.id,
          bind: Object.keys(next).length > 0 ? next : null,
        }),
      ],
      "Change binding",
      key && `bind:${node.id}:${key}`,
    );
  };
  const stay = (stays: boolean) =>
    run(
      [op("node.setStays", { nodeId: node.id, stays })],
      stays ? "Keep in place" : "Let it scroll",
    );
  const withVariable = (use: (id: string) => void) => {
    const first = Object.keys(variables ?? {})[0];
    if (first) use(first);
    else setWanted({ use });
  };
  const condition = (variable: string): Condition => ({
    match: "all",
    tests: [testOf(store.getState().doc, variable)],
  });
  const delayed = delay?.rules ?? [];
  const count =
    click.length +
    hover.length +
    delayed.length +
    Object.keys(bind ?? {}).length +
    (node.stays ? 1 : 0);
  const list = (title: string, name: string, rules: readonly Rule[], save: SaveRules) => ({
    title,
    name,
    rules,
    save,
    withVariable,
    onWanted: setWanted,
    onRemove: (at: number) => save(rules.toSpliced(at, 1)),
  });

  return (
    <PanelSection
      id="interactions"
      title="Interactions"
      summary={count > 0 ? `${count} on` : undefined}
      actions={
        <Menu
          trigger={
            <RacButton className="ct-icon" aria-label="Add interaction">
              <Plus size={16} strokeWidth={1.5} aria-hidden />
            </RacButton>
          }
        >
          {isPage ? null : (
            <>
              <MenuItem id="click" onAction={() => saver("click")([...click, NEW_RULE])}>
                On click
              </MenuItem>
              <MenuItem id="hover" onAction={() => saver("hover")([...hover, NEW_RULE])}>
                On hover
              </MenuItem>
            </>
          )}
          <MenuItem id="delay" onAction={() => saveDelay([...delayed, NEW_RULE])}>
            After a delay
          </MenuItem>
          {isPage ? null : (
            <MenuItem
              id="shown"
              onAction={() => withVariable((id) => saveBind({ shown: condition(id) }))}
            >
              Show only if
            </MenuItem>
          )}
          {!isPage && showsVariable(node) ? (
            <MenuItem id="text" onAction={() => withVariable((id) => saveBind({ text: id }))}>
              Text from variable
            </MenuItem>
          ) : null}
          {canStay && !node.stays ? (
            <MenuItem id="stays" onAction={() => stay(true)}>
              Stay while scrolling
            </MenuItem>
          ) : null}
        </Menu>
      }
    >
      {count > 0 ? (
        <>
          <RuleList {...list("On click", "Click", click, saver("click"))} />
          <RuleList {...list("On hover", "Hover", hover, saver("hover"))} />
          <RuleList {...list("After a delay", "Delay", delayed, saveDelay)}>
            <Setting label="Wait">
              <NumberInput
                label="Delay in milliseconds"
                value={delay?.after ?? NEW_DELAY}
                min={0}
                max={60000}
                unit="ms"
                onChange={(after) =>
                  delay &&
                  saveAll({ delay: { ...delay, after: Math.round(after) } }, { key: "after" })
                }
              />
            </Setting>
          </RuleList>
          {bind?.shown ? (
            <fieldset className="nf-group nf-rule" aria-label="Show only if">
              <div className="nf-head">
                <strong>Show only if</strong>
                <IconAction
                  label="Always show"
                  icon={Trash2}
                  onPress={() => saveBind({ shown: undefined })}
                />
              </div>
              <ConditionFields
                value={bind.shown}
                onChange={(shown, key) => saveBind({ shown: shown ?? undefined }, key)}
              />
            </fieldset>
          ) : null}
          {bind?.text !== undefined ? (
            <Setting label="Text from" onReset={() => saveBind({ text: undefined })}>
              <VariableSelect
                label="Text from"
                value={bind.text}
                onChange={(text) => saveBind({ text })}
              />
            </Setting>
          ) : null}
          {node.stays ? (
            <Setting label="Stays">
              <span className="nf-note">While scrolling</span>
              <Switch label="Stays while scrolling" isOn onChange={() => stay(false)} />
            </Setting>
          ) : null}
        </>
      ) : null}
      {wanted ? (
        <VariableDialog kind={wanted.kind} onDone={wanted.use} onClose={() => setWanted(null)} />
      ) : null}
    </PanelSection>
  );
}
