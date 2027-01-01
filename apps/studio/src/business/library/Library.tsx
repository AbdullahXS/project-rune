import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutGrid, List, Pencil, Star, Tag, Upload as UploadIcon, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Folder, Resource, ResourceKind, ResourceQuery } from "../../api/endpoints.ts";
import { TagDialog } from "../../assets/TagDialog.tsx";
import { Button, IconButton, Segmented } from "../../ui/primitives.tsx";
import type { SectionProps } from "../nav.ts";
import { atLeast, canEditLibrary, editableWorkspaces, everywhere } from "../permissions.ts";
import { endpoints, keys, unwrap, useAction, useCapabilities, useWorkspaces } from "../query.ts";
import { Empty, Notice, Page, Select, Tools } from "../ui.tsx";
import { Detail } from "./Detail.tsx";
import { setFavourite, useFavourites } from "./favourites.ts";
import { folderOptions, KINDS, type Organise, OrganiseDialog } from "./organise.tsx";
import { ResourceGrid, useResourceSearch } from "./ResourceGrid.tsx";
import { createUploadQueue, type Upload, type UploadQueue } from "./uploads.ts";
import "./library.css";

/** Named here since the contract test reads it from here. */
export { KINDS };

const VIEW = "rune.library.view";
function FolderTree({
  folders,
  parent,
  current,
  onSelect,
  onEdit,
  editable,
  depth = 0,
}: {
  folders: Folder[];
  parent: string | null;
  current: string;
  onSelect: (id: string) => void;
  onEdit: (folder: Folder) => void;
  editable: (folder: Folder) => boolean;
  depth?: number;
}) {
  const here = folders.filter((f) => f.parent_id === parent);
  if (here.length === 0 || depth > 10) return null;
  return (
    <ul>
      {here.map((f) => (
        <li key={f.id}>
          <div className="bz-navrow">
            <button
              type="button"
              aria-current={current === f.id ? "true" : undefined}
              onClick={() => onSelect(current === f.id ? "" : f.id)}
            >
              {f.name}
            </button>
            {editable(f) ? (
              <IconButton icon={Pencil} label={`Edit folder ${f.name}`} onPress={() => onEdit(f)} />
            ) : null}
          </div>
          <FolderTree
            folders={folders}
            parent={f.id}
            current={current}
            onSelect={onSelect}
            onEdit={onEdit}
            editable={editable}
            depth={depth + 1}
          />
        </li>
      ))}
    </ul>
  );
}

function UploadRow({ item, queue }: { item: Upload; queue: UploadQueue }) {
  const active = item.status === "waiting" || item.status === "sending";
  return (
    <li data-status={item.status}>
      <span className="bz-upload-name">{item.file.name}</span>
      {item.status === "sending" ? (
        <progress
          max={1}
          value={item.progress}
          aria-label={`Upload progress of ${item.file.name}`}
        />
      ) : (
        <small>
          {item.status === "waiting"
            ? "Waiting"
            : item.status === "done"
              ? item.duplicate
                ? "Uploaded. The library already had an identical file."
                : "Uploaded"
              : item.status === "cancelled"
                ? "Cancelled"
                : item.message}
        </small>
      )}
      {active ? (
        <Button variant="ghost" onPress={() => queue.cancel(item.id)}>
          Cancel
        </Button>
      ) : item.status === "failed" || item.status === "cancelled" ? (
        <Button variant="ghost" onPress={() => queue.retry(item.id)}>
          Retry
        </Button>
      ) : null}
    </li>
  );
}

function useUploadQueue(orgId: string) {
  const client = useQueryClient();
  const capabilities = useCapabilities();
  const max = useRef<number | undefined>(undefined);
  max.current = capabilities.data?.max_upload_bytes;
  const queue = useMemo(
    () =>
      createUploadQueue({
        send: (file, fields, options) => endpoints.resources.upload(orgId, file, fields, options),
        maxBytes: () => max.current,
        onUploaded: () => {
          void client.invalidateQueries({ queryKey: keys.of(orgId, "resources") });
          void client.invalidateQueries({ queryKey: keys.of(orgId, "duplicates") });
        },
      }),
    [orgId, client],
  );
  const items = useSyncExternalStore(queue.subscribe, queue.items);
  return { queue, items };
}

export default function Library({ org, id }: SectionProps) {
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [tag, setTag] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [folderId, setFolderId] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const [view, setView] = useState<"grid" | "list">(() =>
    localStorage.getItem(VIEW) === "list" ? "list" : "grid",
  );
  const [open, setOpen] = useState<Resource | null>(null);
  const [organise, setOrganise] = useState<Organise | null>(null);
  const [dragging, setDragging] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [onlyFavourites, setOnlyFavourites] = useState(false);
  const [tagging, setTagging] = useState(false);
  const favourites = useFavourites();
  const changed = useAction(keys.of(org.id, "resources"));
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const workspaces = useWorkspaces(org.id);
  const folders = useQuery({
    queryKey: keys.of(org.id, "folders"),
    queryFn: () => unwrap(endpoints.folders.list(org.id)),
  });
  const collections = useQuery({
    queryKey: keys.of(org.id, "collections"),
    queryFn: () => unwrap(endpoints.collections.list(org.id)),
  });

  const filters: ResourceQuery = {
    ...(search && { q: search }),
    ...(kind && { kind: kind as ResourceKind }),
    ...(tag.trim() && { tag: [tag.trim().toLowerCase()] }),
    ...(workspaceId && { workspace_id: workspaceId }),
    ...(folderId && { folder_id: folderId }),
    ...(collectionId && { collection_id: collectionId }),
  };
  const filtered = Object.keys(filters).length > 0;
  const results = useResourceSearch(org.id, filters);
  // A search result links straight to one file.
  useEffect(() => {
    if (id) void endpoints.resources.get(org.id, id).then((r) => r.ok && setOpen(r.data));
  }, [org.id, id]);
  const { queue, items } = useUploadQueue(org.id);

  const allWorkspaces = workspaces.data ?? [];
  const folder = folders.data?.find((f) => f.id === folderId);
  // Uploads go where you are looking; otherwise to the widest place you may write to.
  const target = folder
    ? folder.workspace_id
    : workspaceId ||
      (atLeast(org.role, "creator") ? null : (editableWorkspaces(allWorkspaces)[0]?.id ?? null));
  const canUpload =
    workspaces.data !== undefined && canEditLibrary(org.role, target, allWorkspaces);
  const targetName = [
    target ? allWorkspaces.find((w) => w.id === target)?.name : everywhere(),
    folder?.name,
  ]
    .filter(Boolean)
    .join(" / ");

  const add = (files: FileList | null) => {
    if (!files?.length || !canUpload) return;
    queue.add([...files], { workspace_id: target, folder_id: folderId || null });
  };

  const visibleFolders = (folders.data ?? []).filter(
    (f) => !workspaceId || f.workspace_id === workspaceId,
  );
  const loaded = results.data?.pages.flatMap((p) => p.items) ?? [];
  const chosen = loaded.filter((r) => picked.has(r.id));
  const mine = chosen.filter((r) => canEditLibrary(org.role, r.workspace_id, allWorkspaces));
  const allFavourites = chosen.length > 0 && chosen.every((r) => favourites.has(r.id));
  // A folder belongs to one workspace, so files of several cannot go into the same one.
  const home = mine[0]?.workspace_id ?? null;
  const together = mine.length > 0 && mine.every((r) => r.workspace_id === home);
  /** One after the other: the first refusal stops, and says why. */
  const each = async (body: (r: Resource) => Parameters<typeof endpoints.resources.update>[2]) => {
    for (const r of mine) {
      const done = await changed.run(() => endpoints.resources.update(org.id, r.id, body(r)));
      if (!done) return;
    }
    setPicked(new Set());
  };
  const canOrganise = canEditLibrary(org.role, target, allWorkspaces);

  return (
    <Page
      title="Resources"
      actions={
        canUpload ? (
          <Button variant="primary" onPress={() => picker.current?.click()}>
            <UploadIcon size={15} aria-hidden /> Upload
          </Button>
        ) : null
      }
    >
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        data-testid="library-upload"
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="bz-library" data-detail={open ? "" : undefined}>
        <nav className="bz-shelves" aria-label="Library filters">
          <Select
            hideLabel
            label="Workspace"
            value={workspaceId}
            onChange={(v) => {
              setWorkspaceId(v);
              setFolderId("");
              setCollectionId("");
            }}
            options={[
              { value: "", label: "All workspaces" },
              ...allWorkspaces.map((w) => ({ value: w.id, label: w.name })),
            ]}
          />
          <div className="bz-shelf-head">
            <h2>Folders</h2>
            {canOrganise ? (
              <Button
                variant="ghost"
                aria-label={folder ? `New folder inside ${folder.name}` : "New folder"}
                onPress={() =>
                  setOrganise({
                    kind: "folder",
                    item: null,
                    parent: folder ?? null,
                    workspaceId: target,
                  })
                }
              >
                New
              </Button>
            ) : null}
          </div>
          <FolderTree
            folders={visibleFolders}
            parent={null}
            current={folderId}
            onSelect={(id) => {
              setFolderId(id);
              setCollectionId("");
            }}
            onEdit={(f) =>
              setOrganise({ kind: "folder", item: f, parent: null, workspaceId: f.workspace_id })
            }
            editable={(f) => canEditLibrary(org.role, f.workspace_id, allWorkspaces)}
          />
          <div className="bz-shelf-head">
            <h2>Collections</h2>
            {canOrganise ? (
              <Button
                variant="ghost"
                aria-label="New collection"
                onPress={() => setOrganise({ kind: "collection", item: null, workspaceId: target })}
              >
                New
              </Button>
            ) : null}
          </div>
          <ul>
            {collections.data?.map((c) => (
              <li key={c.id} className="bz-navrow">
                <button
                  type="button"
                  aria-current={collectionId === c.id ? "true" : undefined}
                  onClick={() => {
                    setCollectionId(collectionId === c.id ? "" : c.id);
                    setFolderId("");
                  }}
                >
                  {c.name}
                </button>
                {canEditLibrary(org.role, c.workspace_id, allWorkspaces) ? (
                  <IconButton
                    icon={Pencil}
                    label={`Edit collection ${c.name}`}
                    onPress={() =>
                      setOrganise({ kind: "collection", item: c, workspaceId: c.workspace_id })
                    }
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </nav>

        <section
          className="bz-shelf"
          aria-label="Files in the library"
          data-dragging={dragging || undefined}
          onDragOver={(e) => {
            if (!canUpload || !e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={(e) => {
            if (!canUpload) return;
            e.preventDefault();
            setDragging(false);
            add(e.dataTransfer.files);
          }}
        >
          <Tools>
            <input
              type="search"
              className="input"
              aria-label="Search files"
              placeholder="Search names and descriptions"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <Select hideLabel label="Type" value={kind} onChange={setKind} options={KINDS} />
            <input
              className="input bz-tag-filter"
              aria-label="Filter by tag"
              placeholder="Tag"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
            />
            <IconButton
              icon={Star}
              label="Only favourites"
              aria-pressed={onlyFavourites}
              onPress={() => setOnlyFavourites(!onlyFavourites)}
            />
            <Segmented
              label="Layout"
              iconOnly
              value={view}
              onChange={(v) => {
                setView(v);
                localStorage.setItem(VIEW, v);
              }}
              options={[
                { id: "grid", label: "Grid", icon: LayoutGrid },
                { id: "list", label: "List", icon: List },
              ]}
            />
          </Tools>
          {items.length > 0 ? (
            <div className="bz-uploads">
              <div className="bz-shelf-head">
                <h2>Uploads</h2>
                <Button variant="ghost" onPress={() => queue.clearFinished()}>
                  Clear finished
                </Button>
              </div>
              <ul aria-live="polite">
                {items.map((item) => (
                  <UploadRow key={item.id} item={item} queue={queue} />
                ))}
              </ul>
            </div>
          ) : null}

          {changed.error ? <Notice tone="error">{changed.error}</Notice> : null}
          {chosen.length > 0 ? (
            <div className="lib-bar" role="toolbar" aria-label="Selected files">
              <span>{chosen.length} selected</span>
              <IconButton
                icon={Star}
                label={allFavourites ? "Not a favourite" : "Favourite"}
                aria-pressed={allFavourites}
                onPress={() =>
                  void setFavourite(
                    chosen.map((r) => r.id),
                    !allFavourites,
                  )
                }
              />
              {mine.length > 0 ? (
                <IconButton
                  icon={Tag}
                  label="Tags"
                  isDisabled={changed.busy}
                  onPress={() => setTagging(true)}
                />
              ) : null}
              {together ? (
                <Select
                  hideLabel
                  label="Move to folder"
                  value=""
                  isDisabled={changed.busy}
                  onChange={(to) =>
                    to && void each(() => ({ folder_id: to === "none" ? null : to }))
                  }
                  options={[
                    { value: "", label: "Move to…" },
                    { value: "none", label: "No folder" },
                    ...folderOptions((folders.data ?? []).filter((f) => f.workspace_id === home)),
                  ]}
                />
              ) : null}
              <IconButton icon={X} label="Clear selection" onPress={() => setPicked(new Set())} />
            </div>
          ) : null}
          <ResourceGrid
            orgId={org.id}
            picked={picked}
            onPicked={setPicked}
            favourites={favourites}
            {...(onlyFavourites && { only: favourites })}
            search={results}
            view={view}
            selected={open?.id ?? null}
            onOpen={setOpen}
            empty={
              filtered || onlyFavourites ? (
                <Empty title="Nothing matches" />
              ) : (
                <Empty title="The library is empty" />
              )
            }
          />
          {canUpload && dragging ? (
            <div className="bz-drop" aria-hidden>
              Drop to upload to {targetName}
            </div>
          ) : null}
        </section>

        {open ? (
          <Detail
            key={open.id}
            org={org}
            resource={open}
            folders={folders.data ?? []}
            collections={collections.data ?? []}
            workspaces={allWorkspaces}
            onClose={() => setOpen(null)}
            onSelect={setOpen}
          />
        ) : null}
      </div>
      {tagging ? (
        <TagDialog
          assets={mine}
          known={[...new Set(loaded.flatMap((r) => r.tags))].sort()}
          onClose={() => setTagging(false)}
          onSave={({ addTags = [], removeTags = [] }) => {
            setTagging(false);
            void each((r) => ({
              tags: [...new Set([...r.tags, ...addTags])].filter((t) => !removeTags.includes(t)),
            }));
          }}
        />
      ) : null}
      {organise ? (
        <OrganiseDialog
          org={org}
          target={organise}
          folders={folders.data ?? []}
          onClose={() => setOrganise(null)}
          onDeleted={() => {
            setFolderId("");
            setCollectionId("");
          }}
        />
      ) : null}
    </Page>
  );
}
