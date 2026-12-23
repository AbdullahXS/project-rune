import type { RuneComponent } from "@rune/document";
import { Component, MoreHorizontal, Pencil, Plus, SquarePen, Trash2 } from "lucide-react";
import { useState } from "react";
import {
  Form,
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
} from "react-aria-components";
import { Button, Dialog, MenuItem, TextField } from "../../ui/primitives.tsx";
import { createComponent, run } from "../commands.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { insertInstance } from "./insert-instance.ts";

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
  const components = Object.values(doc.components ?? {});
  const selected = selection ? doc.nodes[selection] : undefined;
  const canCreate = Boolean(selected?.parentId && selected.type !== "instance");
  const uses = (id: string) =>
    Object.values(doc.nodes).filter((n) => n.type === "instance" && n.props.componentId === id)
      .length;

  return (
    <div className="stack">
      <Button
        isDisabled={!canCreate}
        onPress={() => selection && createComponent(store, selection)}
      >
        <Plus size={14} aria-hidden /> Create from selection
      </Button>
      {components.length === 0 ? (
        <p className="hint">Select something on the page, then create a component to reuse it.</p>
      ) : null}
      {message ? (
        <p className="field-error" role="alert">
          {message}
        </p>
      ) : null}
      <ul className="asset-list">
        {components.map((c) => {
          const count = uses(c.id);
          return (
            <li key={c.id} className="page-row">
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
                <span className="tree-label">{c.name}</span>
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
                      else if (key === "delete") {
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
                    <MenuItem id="delete" icon={Trash2} {...(count > 0 ? { hint: "In use" } : {})}>
                      Delete
                    </MenuItem>
                  </RacMenu>
                </Popover>
              </MenuTrigger>
            </li>
          );
        })}
      </ul>
      {renaming ? <RenameComponent component={renaming} onClose={() => setRenaming(null)} /> : null}
    </div>
  );
}
