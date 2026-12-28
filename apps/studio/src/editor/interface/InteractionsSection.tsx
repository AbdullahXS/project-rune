/** What a click does, when an element is shown, and the variable its text follows. */
import {
  type Action,
  type Bindings,
  type Condition,
  type Operation,
  type Rule,
  type RuneNode,
  showsVariable,
  type VariableKind,
} from "@rune/document";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { IconAction, PanelSection } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { ActionFields, newAction } from "./ActionFields.tsx";
import { op, Setting, useRun } from "./bits.tsx";
import { ConditionFields, testOf } from "./ConditionFields.tsx";
import { VariableDialog } from "./VariableDialog.tsx";
import { VariableSelect } from "./VariableSelect.tsx";

interface Wanted {
  kind?: VariableKind | undefined;
  use: (id: string) => void;
}

export default function InteractionsSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const run = useRun();
  const variables = useEditor((s) => s.doc.variables);
  // Lists of pages and modes follow the document too.
  useEditor((s) => s.doc);
  /** An action or condition waits for a variable that is being made. */
  const [wanted, setWanted] = useState<Wanted | null>(null);
  const rules = node.interactions?.click ?? [];
  const { bind } = node;

  const save = (next: readonly Rule[], options: { ops?: Operation[]; key?: string } = {}) =>
    run(
      [
        ...(options.ops ?? []),
        op("node.setInteractions", {
          nodeId: node.id,
          interactions: next.length > 0 ? { click: next } : null,
        }),
      ],
      "Change interaction",
      options.key && `interaction:${node.id}:${options.key}`,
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
  /** Goes on with a variable: the first one that fits, or a new one. */
  const withVariable = (use: (id: string) => void) => {
    const first = Object.keys(variables ?? {})[0];
    if (first) use(first);
    else setWanted({ use });
  };
  /** Puts an action of a kind into a rule, in place of the one at `at` or after the last. */
  const setKind = (i: number, at: number, kind: Action["do"]) => {
    const put = () => {
      const now = store.getState().doc;
      const made = newAction(now, kind);
      if (!made) return false;
      const rule = rules[i] as Rule;
      const actions = rule.actions.toSpliced(at, 1, made.action);
      save(rules.with(i, { ...rule, actions }), { ops: made.ops });
      return true;
    };
    if (!put()) {
      setWanted({
        kind: kind === "add" ? "number" : kind === "toggle" ? "switch" : undefined,
        use: put,
      });
    }
  };
  const condition = (variable: string): Condition => ({
    match: "all",
    tests: [testOf(store.getState().doc, variable)],
  });
  const count = rules.length + Object.keys(bind ?? {}).length;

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
          <MenuItem
            id="click"
            onAction={() => save([...rules, { actions: [{ do: "go", href: "/" }] }])}
          >
            On click
          </MenuItem>
          <MenuItem
            id="shown"
            onAction={() => withVariable((id) => saveBind({ shown: condition(id) }))}
          >
            Show only if
          </MenuItem>
          {showsVariable(node) ? (
            <MenuItem id="text" onAction={() => withVariable((id) => saveBind({ text: id }))}>
              Text from variable
            </MenuItem>
          ) : null}
        </Menu>
      }
    >
      {count > 0 ? (
        <>
          {rules.map((rule, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rules have no identity of their own
            <fieldset className="nf-group nf-rule" key={i} aria-label={`Click ${i + 1}`}>
              <div className="nf-head">
                <strong>
                  {i === 0 ? "On click" : "Otherwise"}
                  {rule.when ? ", if" : ""}
                </strong>
                {rule.when ? null : (
                  <Button
                    variant="ghost"
                    onPress={() =>
                      withVariable((id) => save(rules.with(i, { ...rule, when: condition(id) })))
                    }
                  >
                    If…
                  </Button>
                )}
                <IconAction
                  label="Remove interaction"
                  icon={Trash2}
                  onPress={() => save(rules.toSpliced(i, 1))}
                />
              </div>
              {rule.when ? (
                <ConditionFields
                  value={rule.when}
                  onChange={(when, key) => {
                    const { when: _, ...rest } = rule;
                    save(rules.with(i, when ? { ...rest, when } : rest), {
                      ...(key && { key: `${i}:${key}` }),
                    });
                  }}
                />
              ) : null}
              {rule.actions.map((action, at) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: actions have no identity of their own
                <div className="nf-act" key={at}>
                  <ActionFields
                    action={action}
                    onKind={(kind) => setKind(i, at, kind)}
                    onChange={(next, options) =>
                      save(rules.with(i, { ...rule, actions: rule.actions.with(at, next) }), {
                        ...options,
                        ...(options?.key && { key: `${i}:${at}:${options.key}` }),
                      })
                    }
                  />
                  <IconAction
                    label="Remove action"
                    icon={Minus}
                    onPress={() =>
                      save(rules.with(i, { ...rule, actions: rule.actions.toSpliced(at, 1) }))
                    }
                  />
                </div>
              ))}
              {rule.actions.length < 10 ? (
                <Button
                  variant="ghost"
                  onPress={() =>
                    save(
                      rules.with(i, {
                        ...rule,
                        actions: [...rule.actions, { do: "go", href: "/" }],
                      }),
                    )
                  }
                >
                  <Plus size={14} aria-hidden /> Action
                </Button>
              ) : null}
            </fieldset>
          ))}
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
        </>
      ) : null}
      {wanted ? (
        <VariableDialog kind={wanted.kind} onDone={wanted.use} onClose={() => setWanted(null)} />
      ) : null}
    </PanelSection>
  );
}
