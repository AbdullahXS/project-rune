/** Creating, renaming and deleting folders and collections. */
import { useState } from "react";
import type { Collection, Folder, Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { endpoints, keys, useAction } from "../query.ts";
import { FormDialog, Select } from "../ui.tsx";

export type Organise =
  | { kind: "folder"; item: Folder | null; parent: Folder | null; workspaceId: string | null }
  | { kind: "collection"; item: Collection | null; workspaceId: string | null };

export const KINDS = [
  { value: "", label: "All types" },
  { value: "image", label: "Images" },
  { value: "vector", label: "Vectors" },
  { value: "font", label: "Fonts" },
  { value: "document", label: "Documents" },
];

/** All folders with where they lie, in the order of the tree. */
export function folderOptions(folders: readonly Folder[]): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  const walk = (parent: string | null, path: string, depth: number) => {
    if (depth > 10) return;
    for (const f of folders) {
      if (f.parent_id !== parent) continue;
      const label = path ? `${path} / ${f.name}` : f.name;
      out.push({ value: f.id, label });
      walk(f.id, label, depth + 1);
    }
  };
  walk(null, "", 0);
  return out;
}

/** A folder can't move under itself or its own children. */
export function possibleParents(folders: Folder[], folder: Folder): Folder[] {
  const banned = new Set([folder.id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const f of folders) {
      if (f.parent_id && banned.has(f.parent_id) && !banned.has(f.id)) {
        banned.add(f.id);
        grew = true;
      }
    }
  }
  return folders.filter((f) => !banned.has(f.id) && f.workspace_id === folder.workspace_id);
}

export function OrganiseDialog({
  org,
  target,
  folders,
  onClose,
  onDeleted,
}: {
  org: Org;
  target: Organise;
  folders: Folder[];
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(target.item?.name ?? "");
  const [parent, setParent] = useState(
    target.kind === "folder" ? (target.item?.parent_id ?? target.parent?.id ?? "") : "",
  );
  const [removing, setRemoving] = useState(false);
  const changed = useAction(
    keys.of(org.id, "folders"),
    keys.of(org.id, "collections"),
    keys.of(org.id, "resources"),
  );
  const noun = target.kind === "folder" ? "folder" : "collection";

  const save = async () => {
    const title = name.trim();
    if (target.kind === "folder") {
      return target.item
        ? endpoints.folders.update(org.id, target.item.id, {
            name: title,
            parent_id: parent || null,
          })
        : endpoints.folders.create(org.id, {
            name: title,
            workspace_id: target.parent?.workspace_id ?? target.workspaceId,
            parent_id: target.parent?.id ?? null,
          });
    }
    return target.item
      ? endpoints.collections.update(org.id, target.item.id, { name: title })
      : endpoints.collections.create(org.id, { name: title, workspace_id: target.workspaceId });
  };

  return (
    <FormDialog
      title={
        removing ? `Delete ${target.item?.name}?` : target.item ? `Edit ${noun}` : `New ${noun}`
      }
      submitLabel={removing ? `Delete ${noun}` : target.item ? "Save" : `Create ${noun}`}
      danger={removing}
      onClose={onClose}
      canSubmit={removing || Boolean(name.trim())}
      onSubmit={async () => {
        const item = target.item;
        const r =
          removing && item
            ? target.kind === "folder"
              ? await endpoints.folders.remove(org.id, item.id)
              : await endpoints.collections.remove(org.id, item.id)
            : await save();
        if (!r.ok) return errorMessage(r.error);
        await changed.run(async () => ({ ok: true, data: null }));
        if (removing) onDeleted();
        return null;
      }}
    >
      {removing ? (
        <p>
          {target.kind === "folder"
            ? "Only an empty folder can be deleted."
            : "The files stay in the library."}
        </p>
      ) : (
        <>
          <TextField label="Name" value={name} onChange={setName} autoFocus maxLength={200} />
          {target.kind === "folder" && target.item ? (
            <Select
              label="Inside"
              value={parent}
              onChange={setParent}
              options={[
                { value: "", label: "Top level" },
                ...possibleParents(folders, target.item).map((f) => ({
                  value: f.id,
                  label: f.name,
                })),
              ]}
            />
          ) : null}
          {target.item ? (
            <div>
              <Button variant="ghost" className="btn-danger" onPress={() => setRemoving(true)}>
                Delete this {noun}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </FormDialog>
  );
}
