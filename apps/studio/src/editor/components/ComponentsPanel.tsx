import { type RuneComponent, setOf, variantLabel, variantOf } from "@rune/document";
import {
  Combine,
  Component,
  MoreHorizontal,
  Pencil,
  Plus,
  SquarePen,
  Trash2,
  Ungroup,
} from "lucide-react";
import { Fragment, useState } from "react";
import {
  Form,
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
  SubmenuTrigger,
} from "react-aria-components";
import { Button, Dialog, MenuItem, TextField } from "../../ui/primitives.tsx";
import { createComponent, run } from "../commands.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { insertInstance } from "./insert-instance.ts";
import "../interface/interface.css";

function RenameComponent({
  component,
  onClose,
}: {
  component: RuneComponent;
  onClose: () => void;
}) {
  const store = useEditorStore();
  const [name, setName] = useState(component.name);
  return (
    <Dialog title="Rename component" isOpen onOpenChange={(o) => !o && onClose()}>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            store,
            [
              {
                type: "component.rename",
                params: { componentId: component.id, name: name.trim() },
              },
            ],
            "Rename component",
          );
          onClose();
        }}
      >
        <TextField label="Name" value={name} onChange={setName} autoFocus maxLength={120} />
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={!name.trim()}>
            Save
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

export function ComponentsPanel() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const [renaming, setRenaming] = useState<RuneComponent | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const sets = Object.values(doc.componentSets ?? {});
  // Variants stand together below the name of their set.
  const alone = Object.values(doc.components ?? {}).filter((c) => !setOf(doc, c.id));
  const components = [
    ...sets.flatMap((s) => s.variants.flatMap((v) => doc.components?.[v.componentId] ?? [])),
    ...alone,
  ];
  const selected = selection ? doc.nodes[selection] : undefined;
  const canCreate = Boolean(selected?.parentId && selected.type !== "instance");
  const uses = (id: string) =>
    Object.values(doc.nodes).filter((n) => n.type === "instance" && n.props.componentId === id)
      .length;

  /** Makes a component a variant of a set, or of another component. */
  const combine = (c: RuneComponent, target: string) => {
    const set = doc.componentSets?.[target];
    const problem = store
      .getState()
      .dispatch(
        [
          set
            ? { type: "componentSet.include", params: { setId: set.id, componentId: c.id } }
            : { type: "componentSet.create", params: { componentIds: [target, c.id] } },
        ],
        { label: "Combine as variants" },
      );
    setMessage(problem.ok ? null : problem.error.message);
  };

  return (
    <div className="stack">
      <Button
        isDisabled={!canCreate}
        onPress={() => selection && createComponent(store, selection)}
      >
        <Plus size={14} aria-hidden /> Create from selection
      </Button>
      {components.length === 0 ? <p className="hint">No components</p> : null}
      {message ? (
        <p className="field-error" role="alert">
          {message}
        </p>
      ) : null}
      <ul className="asset-list">
        {components.map((c) => {
          const count = uses(c.id);
          const set = setOf(doc, c.id);
          const variant = set && variantOf(set, c.id);
          const several = set && set.variants.length > 1 ? set : null;
          const label = several && variant ? variantLabel(several, variant) : c.name;
          const row = (
            <li key={c.id} className={several ? "page-row nf-variant" : "page-row"}>
              <button
                type="button"
                className="list-item"
                aria-label={`Insert ${c.name}`}
                onClick={() =>
                  setMessage(
                    insertInstance(store, c.id) ? null : "Add a section to this page first.",
                  )
                }
              >
                <Component size={14} className="tree-icon" aria-hidden />
                <span className="tree-label">{label}</span>
                <span className="muted page-slug">{count}×</span>
              </button>
              <MenuTrigger>
                <RacButton className="tree-more" aria-label={`Component actions for ${c.name}`}>
                  <MoreHorizontal size={14} aria-hidden />
                </RacButton>
                <Popover placement="bottom end" offset={4}>
                  <RacMenu
                    className="menu"
                    disabledKeys={count > 0 ? ["delete"] : []}
                    onAction={(key) => {
                      if (key === "insert") insertInstance(store, c.id);
                      else if (key === "edit") store.getState().editComponent(c.id);
                      else if (key === "rename") setRenaming(c);
                      else if (key === "separate" && set) {
                        run(
                          store,
                          [
                            {
                              type: "componentSet.separate",
                              params: { setId: set.id, componentId: c.id },
                            },
                          ],
                          "Separate variant",
                        );
                      } else if (key === "delete") {
                        run(
                          store,
                          [{ type: "component.delete", params: { componentId: c.id } }],
                          "Delete component",
                        );
                      }
                    }}
                  >
                    <MenuItem id="insert" icon={Plus}>
                      Insert instance
                    </MenuItem>
                    <MenuItem id="edit" icon={SquarePen}>
                      Edit component
                    </MenuItem>
                    <MenuItem id="rename" icon={Pencil}>
                      Rename
                    </MenuItem>
                    {set ? null : (
                      <SubmenuTrigger>
                        <MenuItem id="combine" icon={Combine}>
                          Variant of
                        </MenuItem>
                        <Popover>
                          <RacMenu
                            className="menu"
                            onAction={(key) => combine(c, String(key))}
                            renderEmptyState={() => <p className="hint">No other component</p>}
                          >
                            {[
                              ...sets.map((s) => ({ id: s.id, name: s.name })),
                              ...alone.filter((o) => o.id !== c.id),
                            ].map((o) => (
                              <MenuItem key={o.id} id={o.id}>
                                {o.name}
                              </MenuItem>
                            ))}
                          </RacMenu>
                        </Popover>
                      </SubmenuTrigger>
                    )}
                    {several ? (
                      <MenuItem id="separate" icon={Ungroup}>
                        Separate
                      </MenuItem>
                    ) : null}
                    <MenuItem id="delete" icon={Trash2} {...(count > 0 ? { hint: "In use" } : {})}>
                      Delete
                    </MenuItem>
                  </RacMenu>
                </Popover>
              </MenuTrigger>
            </li>
          );
          return several?.variants[0]?.componentId === c.id ? (
            <Fragment key={c.id}>
              <li className="nf-set">{several.name}</li>
              {row}
            </Fragment>
          ) : (
            row
          );
        })}
      </ul>
      {renaming ? <RenameComponent component={renaming} onClose={() => setRenaming(null)} /> : null}
    </div>
  );
}
