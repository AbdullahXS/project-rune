/** One thing that a click does. */
import type { Action, Operation, RuneDocument } from "@rune/document";
import { pageForHref } from "../frames/links.ts";
import { LinkField } from "../inspector/LinkField.tsx";
import { useEditorStore } from "../store-context.tsx";
import { NumberInput, SelectField } from "./bits.tsx";
import { op } from "./ops.ts";
import { addOverlay, canBeOverlay, NEW_OVERLAY } from "./overlay-model.ts";
import { TransitionFields } from "./TransitionFields.tsx";
import { ValueInput } from "./ValueInput.tsx";
import { VariableSelect } from "./VariableSelect.tsx";

export const ACTIONS: { value: Action["do"]; label: string }[] = [
  { value: "go", label: "Go to" },
  { value: "back", label: "Go back" },
  { value: "open", label: "Open overlay" },
  { value: "swap", label: "Swap overlay" },
  { value: "close", label: "Close overlay" },
  { value: "set", label: "Set variable" },
  { value: "add", label: "Add to number" },
  { value: "toggle", label: "Switch on or off" },
  { value: "mode", label: "Change mode" },
];

/** Whether the project has what an action needs. Variables can be made on the spot. */
const possible = (doc: RuneDocument, kind: Action["do"]) =>
  kind !== "mode" || Object.keys(doc.modeGroups ?? {}).length > 0;

const variableOf = (doc: RuneDocument, type: string) =>
  Object.values(doc.variables ?? {}).find((v) => typeof v.value === type || type === "any");

/**
 * An action of a kind with sensible first settings, and what must be made for it. Null when it
 * needs a variable that does not exist yet.
 */
export function newAction(
  doc: RuneDocument,
  kind: Action["do"],
): { action: Action; ops: Operation[] } | null {
  const only = (action: Action) => ({ action, ops: [] });
  if (kind === "go") return only({ do: "go", href: "/" });
  if (kind === "back" || kind === "close") return only({ do: kind });
  if (kind === "open" || kind === "swap") {
    const pageId = doc.pageOrder.find((id) => doc.pages[id]?.overlay);
    if (pageId) return only({ do: kind, pageId });
    const made = addOverlay(doc);
    return { action: { do: kind, pageId: made.pageId }, ops: made.ops };
  }
  if (kind === "mode") {
    const group = Object.values(doc.modeGroups ?? {})[0];
    const mode = group?.modes[1] ?? group?.modes[0];
    return group && mode ? only({ do: "mode", groupId: group.id, modeId: mode.id }) : null;
  }
  const variable = variableOf(
    doc,
    kind === "add" ? "number" : kind === "toggle" ? "boolean" : "any",
  );
  if (!variable) return null;
  if (kind === "add") return only({ do: "add", variable: variable.id, by: 1 });
  if (kind === "toggle") return only({ do: "toggle", variable: variable.id });
  const { value } = variable;
  return only({
    do: "set",
    variable: variable.id,
    value: typeof value === "boolean" ? !value : value,
  });
}

const OVER = "Overlays";
const NEW = "+";

export function ActionFields({
  action,
  onChange,
  onKind,
}: {
  action: Action;
  onChange: (next: Action, options?: { ops?: Operation[]; key?: string }) => string | null;
  onKind: (kind: Action["do"]) => void;
}) {
  const store = useEditorStore();
  const { doc } = store.getState();
  const groups = Object.values(doc.modeGroups ?? {});
  return (
    <div className="nf-control">
      <SelectField
        label="Action"
        value={action.do}
        options={ACTIONS.filter((a) => a.value === action.do || possible(doc, a.value))}
        onChange={(kind) => onKind(kind as Action["do"])}
      />
      {action.do === "go" ? (
        <LinkField
          label="Destination"
          value={action.href}
          apply={(href) => onChange({ ...action, href }, { key: "href" })}
        />
      ) : null}
      {(action.do === "go" && !action.newTab && pageForHref(doc, action.href)) ||
      action.do === "open" ? (
        <TransitionFields
          value={action.transition}
          overlay={action.do === "open"}
          onChange={(transition, key) => {
            const { transition: _, ...rest } = action;
            onChange({ ...rest, ...(transition && { transition }) }, key ? { key } : {});
          }}
        />
      ) : null}
      {action.do === "open" || action.do === "swap" ? (
        <SelectField
          label="Overlay"
          value={action.pageId}
          options={[
            ...doc.pageOrder
              .filter((id) => doc.pages[id]?.overlay || canBeOverlay(doc, id))
              .map((id) => ({
                value: id,
                label: doc.pages[id]?.name ?? id,
                group: doc.pages[id]?.overlay ? OVER : "Make an overlay of",
              })),
            { value: NEW, label: "New overlay" },
          ]}
          onChange={(id) => {
            if (id === NEW) {
              const { pageId, ops } = addOverlay(doc);
              onChange({ ...action, pageId }, { ops });
            } else if (doc.pages[id]?.overlay) onChange({ ...action, pageId: id });
            else {
              onChange(
                { ...action, pageId: id },
                { ops: [op("page.setOverlay", { pageId: id, overlay: NEW_OVERLAY })] },
              );
            }
          }}
        />
      ) : null}
      {action.do === "set" ? (
        <>
          <VariableSelect
            label="Variable"
            value={action.variable}
            onChange={(variable) => {
              const value = store.getState().doc.variables?.[variable]?.value ?? false;
              onChange({ do: "set", variable, value: typeof value === "boolean" ? !value : value });
            }}
          />
          <ValueInput
            label="New value"
            value={action.value}
            onChange={(value) => onChange({ ...action, value }, { key: "value" })}
          />
        </>
      ) : null}
      {action.do === "add" ? (
        <>
          <VariableSelect
            label="Variable"
            kind="number"
            value={action.variable}
            onChange={(variable) => onChange({ ...action, variable })}
          />
          <NumberInput
            label="Amount"
            value={action.by}
            min={-1e6}
            max={1e6}
            onChange={(by) => onChange({ ...action, by }, { key: "by" })}
          />
        </>
      ) : null}
      {action.do === "toggle" ? (
        <VariableSelect
          label="Variable"
          kind="switch"
          value={action.variable}
          onChange={(variable) => onChange({ ...action, variable })}
        />
      ) : null}
      {action.do === "mode" ? (
        <SelectField
          label="Mode"
          value={`${action.groupId} ${action.modeId}`}
          options={groups.flatMap((g) =>
            g.modes.map((m) => ({ value: `${g.id} ${m.id}`, label: m.name, group: g.name })),
          )}
          onChange={(v) => {
            const [groupId = "", modeId = ""] = v.split(" ");
            onChange({ do: "mode", groupId, modeId });
          }}
        />
      ) : null}
    </div>
  );
}
