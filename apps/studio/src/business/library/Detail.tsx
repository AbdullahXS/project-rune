import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Form } from "react-aria-components";
import type { Collection, Folder, Org, Resource, Workspace } from "../../api/endpoints.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button, IconButton, TextField } from "../../ui/primitives.tsx";
import { keptFor } from "../deleted/kept.ts";
import { atLeast, canEditLibrary, editableWorkspaces, everywhere } from "../permissions.ts";
import { endpoints, keys, unwrap, useAction, useCapabilities } from "../query.ts";
import { ConfirmDialog, Load, Notice, Select } from "../ui.tsx";
import { describeResource } from "./ResourceGrid.tsx";
import { Thumb, useObjectUrl } from "./thumbs.tsx";

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "application/pdf": "pdf",
  "font/woff2": "woff2",
  "font/woff": "woff",
  "font/ttf": "ttf",
  "font/otf": "otf",
};

export function downloadName(resource: Resource): string {
  const ext = EXTENSIONS[resource.mime];
  if (!ext || resource.name.toLowerCase().endsWith(`.${ext}`)) return resource.name;
  return `${resource.name}.${ext}`;
}

/** The whole image for rasters; SVG only as an <img>, where scripts cannot run. */
function Preview({ orgId, resource }: { orgId: string; resource: Resource }) {
  const image = resource.mime.startsWith("image/");
  const query = useQuery({
    queryKey: keys.of(orgId, "file", resource.sha256),
    queryFn: () => unwrap(endpoints.resources.download(orgId, resource.id)),
    enabled: image && resource.bytes < 8 * 1024 * 1024,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 30_000,
  });
  // The download is served as an attachment with a generic type, so restate what it is.
  const [blob, setBlob] = useState<Blob>();
  useEffect(() => {
    setBlob(query.data && new Blob([query.data], { type: resource.mime }));
  }, [query.data, resource.mime]);
  const url = useObjectUrl(blob);
  return (
    <div className="bz-preview">
      {url ? (
        <img src={url} alt={`Preview of ${resource.name}`} />
      ) : (
        <Thumb orgId={orgId} resource={resource} />
      )}
    </div>
  );
}

export function Detail({
  org,
  resource,
  folders,
  collections,
  workspaces,
  onClose,
  onSelect,
}: {
  org: Org;
  resource: Resource;
  folders: Folder[];
  collections: Collection[];
  workspaces: Workspace[];
  onClose: () => void;
  onSelect: (resource: Resource) => void;
}) {
  const editable = canEditLibrary(org.role, resource.workspace_id, workspaces);
  const changed = useAction(keys.of(org.id, "resources"), keys.of(org.id, "duplicates"));
  const capabilities = useCapabilities();
  const [form, setForm] = useState(() => ({
    name: resource.name,
    description: resource.description,
    tags: resource.tags.join(", "),
    license: resource.license,
    source_url: resource.source_url,
  }));
  const [saved, setSaved] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const usage = useQuery({
    queryKey: keys.of(org.id, "usage", resource.id),
    queryFn: () => unwrap(endpoints.resources.usage(org.id, resource.id)),
  });
  const duplicates = useQuery({
    queryKey: keys.of(org.id, "duplicates"),
    queryFn: () => unwrap(endpoints.resources.duplicates(org.id)),
  });
  const twins = duplicates.data
    ?.find((g) => g.sha256 === resource.sha256)
    ?.items.filter((r) => r.id !== resource.id);

  const set = (key: keyof typeof form) => (value: string) => {
    setSaved(false);
    setForm((f) => ({ ...f, [key]: value }));
  };

  const update = (body: Parameters<typeof endpoints.resources.update>[2]) =>
    changed.run(async () => {
      const r = await endpoints.resources.update(org.id, resource.id, body);
      if (r.ok) onSelect(r.data);
      return r;
    });

  const download = async () => {
    setDownloading(true);
    setNotice(null);
    const r = await endpoints.resources.download(org.id, resource.id);
    setDownloading(false);
    if (!r.ok) return setNotice("The file couldn't be downloaded. Try again.");
    await getPlatform().files.save(r.data, downloadName(resource));
  };

  const folderOptions = folders.filter((f) => f.workspace_id === resource.workspace_id);
  const places = [
    ...(atLeast(org.role, "creator") ? [{ value: "", label: everywhere() }] : []),
    ...editableWorkspaces(workspaces).map((w) => ({ value: w.id, label: w.name })),
  ];
  const owned = collections.filter((c) => canEditLibrary(org.role, c.workspace_id, workspaces));

  return (
    <aside
      className="bz-detail"
      aria-label={`Details of ${resource.name}`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onClose();
      }}
    >
      <div className="bz-detail-head">
        <h2 ref={heading} tabIndex={-1}>
          {resource.name}
        </h2>
        <IconButton icon={X} label="Close details" onPress={onClose} />
      </div>
      <Preview orgId={org.id} resource={resource} />
      <p className="hint">
        {describeResource(resource)} · {resource.mime}
      </p>
      {notice ? <Notice tone="error">{notice}</Notice> : null}
      {changed.error ? <Notice tone="error">{changed.error}</Notice> : null}
      <div className="bz-row">
        <Button onPress={() => void download()} isDisabled={downloading}>
          {downloading ? "Downloading…" : "Download"}
        </Button>
        {editable ? (
          <Button variant="ghost" className="btn-danger" onPress={() => setDeleting(true)}>
            Delete
          </Button>
        ) : null}
      </div>

      {editable ? (
        <Form
          className="bz-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const tags = form.tags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean);
            if (await update({ ...form, name: form.name.trim(), tags })) setSaved(true);
          }}
        >
          <TextField label="Name" value={form.name} onChange={set("name")} maxLength={200} />
          <TextField
            label="Description"
            value={form.description}
            onChange={set("description")}
            multiline
            maxLength={5000}
          />
          <TextField label="Tags" value={form.tags} onChange={set("tags")} />
          <TextField
            label="Licence"
            value={form.license}
            onChange={set("license")}
            maxLength={200}
          />
          <TextField
            label="Source address"
            type="url"
            value={form.source_url}
            onChange={set("source_url")}
            maxLength={2000}
          />
          <div className="bz-row">
            <Button type="submit" isDisabled={changed.busy || !form.name.trim()}>
              Save details
            </Button>
            {saved ? (
              <span className="hint" role="status">
                Saved.
              </span>
            ) : null}
          </div>
          <Select
            label="Folder"
            value={resource.folder_id ?? ""}
            onChange={(folder) => void update({ folder_id: folder || null })}
            options={[
              { value: "", label: "No folder" },
              ...folderOptions.map((f) => ({ value: f.id, label: f.name })),
            ]}
          />
          {places.length > 1 ? (
            <Select
              label="Belongs to"
              value={resource.workspace_id ?? ""}
              onChange={(w) => void update({ workspace_id: w || null })}
              options={places}
            />
          ) : null}
        </Form>
      ) : (
        <dl className="bz-facts">
          {resource.description ? (
            <>
              <dt>Description</dt>
              <dd>{resource.description}</dd>
            </>
          ) : null}
          {resource.tags.length ? (
            <>
              <dt>Tags</dt>
              <dd>{resource.tags.join(", ")}</dd>
            </>
          ) : null}
          <dt>Licence</dt>
          <dd>{resource.license || "Not recorded"}</dd>
          <dt>Source</dt>
          <dd>{resource.source_url || "Not recorded"}</dd>
        </dl>
      )}

      {owned.length > 0 ? (
        <Select
          label="Add to a collection"
          value=""
          onChange={async (id) => {
            if (!id) return;
            const name = owned.find((c) => c.id === id)?.name;
            if (await changed.run(() => endpoints.collections.add(org.id, id, resource.id)))
              setNotice(null);
            else setNotice(`Couldn't add it to ${name}.`);
          }}
          options={[
            { value: "", label: "Choose a collection…" },
            ...owned.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
      ) : null}

      <h3>Used in</h3>
      <Load query={usage}>
        {(list) =>
          list.length ? (
            <ul className="bz-plain">
              {list.map((p) => (
                <li key={p.id}>{p.name}</li>
              ))}
            </ul>
          ) : (
            <p className="hint">No project you can see uses this file.</p>
          )
        }
      </Load>
      {twins?.length ? (
        <>
          <h3>Identical files</h3>
          <ul className="bz-plain">
            {twins.map((r) => (
              <li key={r.id}>
                <Button variant="ghost" onPress={() => onSelect(r)}>
                  {r.name}
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {deleting ? (
        <ConfirmDialog
          title={`Delete ${resource.name}?`}
          body={
            <p>
              It leaves the library. Projects that already use it keep working.{" "}
              {keptFor(capabilities.data?.deleted_keep_days)}
            </p>
          }
          confirmLabel="Delete file"
          onConfirm={async () => {
            const done = await changed.run(() => endpoints.resources.remove(org.id, resource.id));
            if (done) onClose();
            return null;
          }}
          onClose={() => setDeleting(false)}
        />
      ) : null}
    </aside>
  );
}
