import { commit, createId, loadDocument } from "@rune/document";
import { CloudUpload, Copy, FileUp, Moon, Pencil, Plus, Trash2 } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Form } from "react-aria-components";
import { api, type RemoteProjectSummary } from "../../api/client.ts";
import { navigate } from "../../app/router.ts";
import { getPlatform, type ProjectSummary } from "../../platform/index.ts";
import { useSession } from "../../sync/hooks.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import { mergeProjects, type ProjectRow } from "../../sync/status.ts";
import { Button, Dialog, IconButton, TextField } from "../../ui/primitives.tsx";
import { ThemeToggle } from "../../ui/ThemeToggle.tsx";
import { AccountMenu } from "../auth/AccountMenu.tsx";
import { importProject } from "../project-files.ts";
import { ConflictDialog } from "../sync/ConflictDialog.tsx";
import { SyncBadge } from "../sync/SyncBadge.tsx";
import { KIND_LABEL, timeAgo } from "./format.ts";
import { StorageNote } from "./StorageNote.tsx";

// Templates and their previews are only needed once someone starts a project.
const NewProjectDialog = lazy(() =>
  import("./NewProjectDialog.tsx").then((m) => ({ default: m.NewProjectDialog })),
);

function RenameDialog({
  project,
  onClose,
  onDone,
}: {
  project: ProjectSummary | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setName(project?.name ?? "");
    setError(null);
  }, [project]);
  const save = async () => {
    if (!project) return;
    const platform = getPlatform();
    const loaded = loadDocument(await platform.projects.get(project.id));
    if (!loaded.ok) return setError(loaded.message);
    const result = commit(loaded.doc, [{ type: "meta.update", params: { name: name.trim() } }], {
      actor: "user",
    });
    if (!result.ok) return setError(result.error.message);
    await platform.projects.put(result.doc);
    onDone();
    onClose();
  };
  return (
    <Dialog title="Rename project" isOpen={project !== null} onOpenChange={(o) => !o && onClose()}>
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 16 }}
      >
        <TextField label="Name" value={name} onChange={setName} autoFocus error={error} />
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

export function ProjectsHome() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [remote, setRemote] = useState<RemoteProjectSummary[] | null>(null);
  const [cloudNote, setCloudNote] = useState<string | null>(null);
  const [resolving, setResolving] = useState<ProjectSummary | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"edited" | "name">("edited");
  const session = useSession();
  const signedIn = session.status === "signedIn";

  const refresh = useCallback(async () => {
    try {
      setProjects(await getPlatform().projects.list());
    } catch (error) {
      console.error("Could not list projects", error);
      setProjects([]);
      setNotice("Local storage is unavailable, so saved projects cannot be shown.");
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const refreshRemote = useCallback(async () => {
    if (!api.isSignedIn()) {
      setRemote(null);
      setCloudNote(null);
      return;
    }
    const r = await api.projects.list();
    if (r.ok) {
      setRemote(r.data);
      setCloudNote(null);
    } else {
      setRemote(null);
      setCloudNote(
        r.error.kind === "network"
          ? "Cloud projects can't be loaded right now. Your local projects are unaffected."
          : "Cloud projects could not be loaded. Your local projects are unaffected.",
      );
    }
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-list when the session changes
  useEffect(() => void refreshRemote(), [refreshRemote, session.status]);

  // Badges follow the sync engine (pushes finishing, conflicts, resolutions).
  useEffect(() => getSyncEngine().subscribe(() => void refresh()), [refresh]);

  const rows = useMemo(() => mergeProjects(projects ?? [], remote), [projects, remote]);
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const found = rows.filter((r) => r.name.toLocaleLowerCase().includes(needle));
    return sort === "name"
      ? found.sort((a, b) => a.name.localeCompare(b.name))
      : found.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [rows, query, sort]);

  /** A copy under a new id. Assets are content-addressed, so the files are shared. */
  const duplicate = async (p: ProjectSummary) => {
    setNotice(null);
    const platform = getPlatform();
    const loaded = loadDocument(await platform.projects.get(p.id));
    if (!loaded.ok) return setNotice(`Could not duplicate "${p.name}". ${loaded.message}`);
    const name = `${loaded.doc.meta.name.slice(0, 195)} copy`;
    await platform.projects.put({
      ...loaded.doc,
      id: createId("d"),
      meta: { ...loaded.doc.meta, name },
    });
    await refresh();
  };

  const openRow = async (row: ProjectRow) => {
    setNotice(null);
    if (row.local) return navigate({ name: "editor", id: row.local.id });
    if (!row.remote || busyKey) return;
    setBusyKey(row.key);
    const r = await getSyncEngine().download(row.remote.id);
    setBusyKey(null);
    if (r.ok) navigate({ name: "editor", id: r.data.localId });
    else setNotice(r.message);
  };

  const upload = async (p: ProjectSummary) => {
    setNotice(null);
    setBusyKey(`l:${p.id}`);
    const r = await getSyncEngine().upload(p.id);
    setBusyKey(null);
    if (!r.ok) setNotice(`Could not upload "${p.name}". ${r.message}`);
    await Promise.all([refresh(), refreshRemote()]);
  };

  const importFile = async () => {
    setNotice(null);
    const platform = getPlatform();
    const file = await platform.files.open([".rune"]);
    if (!file) return;
    const result = await importProject(new Uint8Array(await file.arrayBuffer()));
    if (!result.ok) return setNotice(`Could not import "${file.name}". ${result.message}`);
    navigate({ name: "editor", id: result.id });
  };

  return (
    <main className="home">
      <div className="home-inner">
        <div className="brand">
          <span className="brand-mark">
            <Moon size={11} strokeWidth={2.5} aria-hidden />
          </span>
          Rune
        </div>
        <div className="home-head">
          <h1>Projects</h1>
          <Button onPress={() => void importFile()}>
            <FileUp size={15} aria-hidden /> Import .rune
          </Button>
          <Button variant="primary" onPress={() => setCreating(true)}>
            <Plus size={15} aria-hidden /> New project
          </Button>
          <Button variant="ghost" onPress={() => (window.location.hash = "#/b/")}>
            Organisations
          </Button>
          <ThemeToggle />
          <AccountMenu />
        </div>
        {session.status !== "signedIn" ? (
          <p className="hint row-note">
            Projects are stored in this browser and work offline. Sign in to back them up and open
            them on other devices.
          </p>
        ) : null}
        {cloudNote ? <p className="hint row-note">{cloudNote}</p> : null}
        {notice ? (
          <div className="notice" role="alert">
            {notice}
          </div>
        ) : null}
        {projects === null ? null : rows.length === 0 ? (
          <div className="empty">
            <h2>No projects yet</h2>
            <p>Projects are stored privately in this browser. Start one to open the editor.</p>
            <Button variant="primary" onPress={() => setCreating(true)}>
              <Plus size={15} aria-hidden /> New project
            </Button>
          </div>
        ) : (
          <>
            <div className="home-filter">
              <input
                type="search"
                className="input"
                aria-label="Search projects"
                placeholder="Search projects"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                className="input"
                aria-label="Sort projects"
                value={sort}
                onChange={(e) => setSort(e.target.value as "edited" | "name")}
              >
                <option value="edited">Last edited</option>
                <option value="name">Name</option>
              </select>
            </div>
            {shown.length === 0 ? <p className="hint">No project matches "{query}".</p> : null}
            <ul className="project-list">
              {shown.map((row) => (
                <li key={row.key} className="project-row">
                  <button
                    type="button"
                    className="project-open"
                    disabled={busyKey === row.key}
                    onClick={() => void openRow(row)}
                  >
                    <span className="project-name">{row.name}</span>
                    <span className="project-meta">
                      {KIND_LABEL[row.kind as keyof typeof KIND_LABEL] ?? row.kind}
                      {row.local
                        ? ` · ${row.local.pageCount} ${row.local.pageCount === 1 ? "page" : "pages"}`
                        : ""}{" "}
                      ·{" "}
                      {busyKey === row.key && !row.local ? "Downloading…" : timeAgo(row.updatedAt)}
                    </span>
                  </button>
                  {signedIn || row.badge !== "local" ? <SyncBadge badge={row.badge} /> : null}
                  {row.local && row.badge === "conflict" ? (
                    <Button onPress={() => setResolving(row.local ?? null)}>Resolve</Button>
                  ) : null}
                  {row.local && row.badge === "local" && signedIn ? (
                    <IconButton
                      icon={CloudUpload}
                      label={`Upload ${row.name} to cloud`}
                      isDisabled={busyKey === row.key}
                      onPress={() => row.local && void upload(row.local)}
                    />
                  ) : null}
                  {row.local ? (
                    <>
                      <IconButton
                        icon={Pencil}
                        label={`Rename ${row.name}`}
                        onPress={() => setRenaming(row.local ?? null)}
                      />
                      <IconButton
                        icon={Copy}
                        label={`Duplicate ${row.name}`}
                        onPress={() => row.local && void duplicate(row.local)}
                      />
                      <IconButton
                        icon={Trash2}
                        label={`Delete ${row.name}`}
                        onPress={() => setDeleting(row.local ?? null)}
                      />
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        )}
        {projects === null ? null : <StorageNote revision={projects.length} />}
      </div>
      {creating ? (
        <Suspense fallback={null}>
          <NewProjectDialog open onClose={() => setCreating(false)} />
        </Suspense>
      ) : null}
      <RenameDialog
        project={renaming}
        onClose={() => setRenaming(null)}
        onDone={() => void refresh()}
      />
      <ConflictDialog
        projectId={resolving?.id ?? ""}
        projectName={resolving?.name ?? ""}
        isOpen={resolving !== null}
        onClose={() => setResolving(null)}
        onResolved={() => void Promise.all([refresh(), refreshRemote()])}
      />
      <Dialog
        title="Delete project?"
        isOpen={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
      >
        <p>
          "{deleting?.name}" will be removed from this browser.
          {deleting?.cloud ? " Its cloud copy is kept." : ""} This cannot be undone.
        </p>
        <div className="dialog-actions">
          <Button onPress={() => setDeleting(null)}>Cancel</Button>
          <Button
            variant="danger"
            onPress={async () => {
              if (deleting) await getPlatform().projects.remove(deleting.id);
              setDeleting(null);
              await refresh();
            }}
          >
            Delete
          </Button>
        </div>
      </Dialog>
    </main>
  );
}
