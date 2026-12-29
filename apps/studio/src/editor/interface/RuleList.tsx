/** What an element does when one thing sets it off: the first rule that applies is carried out. */
import type { Action, Condition, Operation, Rule, VariableKind } from "@rune/document";
import { Minus, Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../ui/primitives.tsx";
import { IconAction } from "../controls/index.tsx";
import { useEditorStore } from "../store-context.tsx";
import { ActionFields, newAction } from "./ActionFields.tsx";
import { ConditionFields, testOf } from "./ConditionFields.tsx";

export interface Wanted {
  kind?: VariableKind | undefined;
  use: (id: string) => void;
}

export type SaveRules = (
  next: readonly Rule[],
  options?: { ops?: Operation[]; key?: string },
) => string | null;

export function RuleList({
  title,
  name,
  rules,
  save,
  withVariable,
  onWanted,
  onRemove,
  children,
}: {
  /** "On click". */
  title: string;
  /** "Click", which with a number names each rule for a screen reader. */
  name: string;
  rules: readonly Rule[];
  save: SaveRules;
  /** Goes on with a variable: the first one that fits, or a new one. */
  withVariable: (use: (id: string) => void) => void;
  /** An action waits for a variable that is being made. */
  onWanted: (wanted: Wanted) => void;
  onRemove: (at: number) => void;
  /** Settings of what sets them off, above the first rule's actions. */
  children?: ReactNode;
}) {
  const store = useEditorStore();
  const condition = (variable: string): Condition => ({
    match: "all",
    tests: [testOf(store.getState().doc, variable)],
  });
  /** Puts an action of a kind into a rule, in place of the one at `at` or after the last. */
  const setKind = (i: number, at: number, kind: Action["do"]) => {
    const put = () => {
      const made = newAction(store.getState().doc, kind);
      if (!made) return false;
      const rule = rules[i] as Rule;
      const actions = rule.actions.toSpliced(at, 1, made.action);
      save(rules.with(i, { ...rule, actions }), { ops: made.ops });
      return true;
    };
    if (!put()) {
      onWanted({
        kind: kind === "add" ? "number" : kind === "toggle" ? "switch" : undefined,
        use: put,
      });
    }
  };
  return rules.map((rule, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: rules have no identity of their own
    <fieldset className="nf-group nf-rule" key={i} aria-label={`${name} ${i + 1}`}>
      <div className="nf-head">
        <strong>
          {i === 0 ? title : "Otherwise"}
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
        <IconAction label="Remove interaction" icon={Trash2} onPress={() => onRemove(i)} />
      </div>
      {i === 0 ? children : null}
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
            onPress={() => save(rules.with(i, { ...rule, actions: rule.actions.toSpliced(at, 1) }))}
          />
        </div>
      ))}
      {rule.actions.length < 10 ? (
        <Button
          variant="ghost"
          onPress={() =>
            save(rules.with(i, { ...rule, actions: [...rule.actions, { do: "go", href: "/" }] }))
          }
        >
          <Plus size={14} aria-hidden /> Action
        </Button>
      ) : null}
    </fieldset>
  ));
}
