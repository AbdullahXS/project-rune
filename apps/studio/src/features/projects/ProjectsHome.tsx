import { commit, createId, loadDocument } from "@rune/document";
import {
  Building2,
  CircleHelp,
  Cloud,
  CloudUpload,
  Copy,
  Ellipsis,
  FileUp,
  Info,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  ScrollText,
  Settings as SettingsIcon,
  Trash2,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Form, Menu, MenuTrigger, Popover, Button as RacButton } from "react-aria-components";
import { api, type RemoteProjectSummary } from "../../api/client.ts";
import type { Org } from "../../api/endpoints.ts";
import { localChosen } from "../../api/local.ts";
import { copyPlace, hasWorkspace, useOffer } from "../../api/server.ts";
import { navigate } from "../../app/router.ts";
import { reportError } from "../../engine/errors.ts";
import { entriesOf } from "../../entries/index.ts";
import type { EntryStart } from "../../entries/types.ts";
import { HelpHost, openHelp } from "../../help/HelpHost.tsx";
import { openFiles, START_IMPORT } from "../../open/open-files.ts";
import { getPlatform, type ProjectSummary } from "../../platform/index.ts";
import { useSession } from "../../sync/hooks.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import { mergeProjects, type ProjectRow } from "../../sync/status.ts";
import { Wordmark } from "../../ui/Brand.tsx";
import { Button, Dialog, MenuItem, Segmented, TextField } from "../../ui/primitives.tsx";
import { ThemeToggle } from "../../ui/ThemeToggle.tsx";
import { WORKSPACES, type WorkspaceId } from "../../workspaces/registry.ts";
import { WorkspaceCards } from "../../workspaces/WorkspaceCards.tsx";
import { WorkspaceMark } from "../../workspaces/WorkspaceMark.tsx";
import { AccountMenu } from "../auth/AccountMenu.tsx";
import { Notices } from "../notices/Notices.tsx";
import { ConflictDialog } from "../sync/ConflictDialog.tsx";
import { SyncBadge } from "../sync/SyncBadge.tsx";
import { updates, useUpdates } from "../updates.ts";
import { DeletedProjects, emptyOld } from "./DeletedProjects.tsx";
import { DeleteProject } from "./DeleteProject.tsx";
import { timeAgo, typeLabel } from "./format.ts";
import { ProjectThumb } from "./ProjectThumb.tsx";
import { StorageNote } from "./StorageNote.tsx";
import "./projects.css";

// Templates and their previews are only needed once someone starts a project.
const Settings = lazy(() =>
  import("../../engine/Settings.tsx").then((m) => ({ default: m.Settings })),
);
const About = lazy(() => import("../about/About.tsx"));
const ErrorLog = lazy(() =>
  import("../../engine/ErrorLog.tsx").then((m) => ({ default: m.ErrorLog })),
);
const TeamProjects = lazy(() => import("./TeamProjects.tsx"));
const NewProjectDialog = lazy(() =>
  import("./NewProjectDialog.tsx").then((m) => ({ default: m.NewProjectDialog })),
);

type View = "grid" | "list";
type Sort = "edited" | "name";

const rowType = (row: ProjectRow) => typeLabel({ kind: row.kind, workspace: row.local?.workspace });

const VIEW_KEY = "rune.home.view";
const storedView = (): View => {
  try {
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
};

/** A "…" button with its menu. */
function More({
  label,
  isOpen,
  onOpenChange,
  children,
}: {
  label: string;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <MenuTrigger {...(isOpen !== undefined && { isOpen })} {...(onOpenChange && { onOpenChange })}>
      <RacButton aria-label={label} className="btn btn-icon home-more">
        <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
      </RacButton>
      <Popover placement="bottom end" offset={4}>
        <Menu className="menu">{children}</Menu>
      </Popover>
    </MenuTrigger>
  );
}

/** Only there when the installed app has found a newer version. */
function UpdateButton() {
  const { step, version, percent } = useUpdates();
  useEffect(() => void updates.lookAtStart(), []);
  if (!version) return null;
  return (
    <Button isDisabled={step === "fetching"} onPress={() => void updates.install()}>
      {step === "fetching"
        ? `Updating ${percent}%`
        : step === "failed"
          ? "Try update again"
          : "Update"}
    </Button>
  );
}

/** True while the window is no wider than this many pixels (matches projects.css). */
function useNarrow(width: number) {
  const query = `(max-width: ${width}px)`;
  const [narrow, setNarrow] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const change = () => setNarrow(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [query]);
  return narrow;
}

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
  const [creating, setCreating] = useState<WorkspaceId | true | false>(false);
  const [logOpen, setLogOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);
  const [deleted, setDeleted] = useState<ProjectSummary[]>([]);
  const [binOpen, setBinOpen] = useState(false);
  const [deleting, setDeleting] = useState<ProjectRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [remote, setRemote] = useState<RemoteProjectSummary[] | null>(null);
  const [cloudNote, setCloudNote] = useState<string | null>(null);
  const [resolving, setResolving] = useState<ProjectSummary | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("edited");
  const [kind, setKind] = useState("all");
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [view, setViewState] = useState<View>(storedView);
  const [menu, setMenu] = useState<string | null>(null);
  // The toolbar has no room for its own controls, and the list beside the projects is away.
  const narrow = useNarrow(720);
  const single = useNarrow(899.98);
  const [added, setAdded] = useState<EntryStart | null>(null);
  const setView = (next: View) => {
    setViewState(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Private windows may refuse storage; the choice then lasts for this visit.
    }
  };
  const session = useSession();
  const signedIn = session.status === "signedIn";
  const workspace = useOffer(hasWorkspace);

  const refresh = useCallback(async () => {
    try {
      setProjects(await getPlatform().projects.list());
    } catch (error) {
      reportError(error, "projects");
      setProjects([]);
      setNotice("Local storage is unavailable, so saved projects cannot be shown.");
    }
    await emptyOld().then(setDeleted, (error) => reportError(error, "deleted projects"));
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const refreshRemote = useCallback(async () => {
    if (!api.isSignedIn()) {
      setRemote(null);
      setCloudNote(null);
      setOrgs([]);
      return;
    }
    // Their projects are a click away. Those of one's own do not wait for this.
    void api.http
      .call(() => api.http.client.GET("/orgs"))
      .then((found) => found.ok && setOrgs(found.data));
    const r = await api.projects.list();
    if (r.ok) {
      setRemote(r.data);
      setCloudNote(null);
    } else {
      setRemote(null);
      setCloudNote(
        r.error.kind === "network"
          ? `Offline. Projects in the ${copyPlace()} are hidden.`
          : `Projects in the ${copyPlace()} could not be loaded.`,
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
    const found = rows.filter(
      (r) => r.name.toLocaleLowerCase().includes(needle) && (kind === "all" || rowType(r) === kind),
    );
    return sort === "name"
      ? found.sort((a, b) => a.name.localeCompare(b.name))
      : found.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [rows, query, sort, kind]);

  // Only the types there are; one that has just gone is not kept as an empty filter.
  const types = useMemo(() => [...new Set(rows.map(rowType))].sort(), [rows]);
  useEffect(() => {
    if (kind !== "all" && !types.includes(kind)) setKind("all");
  }, [kind, types]);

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

  const open = async (files: File[]) => {
    setNotice(null);
    try {
      const problems = await openFiles(files);
      if (problems.length > 0) setNotice(problems.join(" "));
    } catch (error) {
      setNotice(reportError(error, "import").message);
    }
    await refresh();
  };

  const importFile = async () => {
    setNotice(null);
    const file = await getPlatform().files.open(START_IMPORT.accept);
    if (file) await open([file]);
  };

  const loaded = projects !== null;
  const team = orgs.find((o) => o.id === teamId);
  const empty = loaded && rows.length === 0 && !team;
  const show = (next: string) => {
    setTeamId(null);
    setKind(next);
  };

  const starts = entriesOf("start");
  const begin = async (entry: EntryStart) => {
    setNotice(null);
    if (entry.Dialog) return setAdded(entry);
    try {
      await entry.run?.();
    } catch (error) {
      setNotice(reportError(error, entry.label).message);
    }
    await refresh();
  };
  const beside = single || empty ? [] : starts.filter((s) => !s.small);

  const actions = (row: ProjectRow) => {
    const local = row.local;
    return (
      <More
        label={`Actions for ${row.name}`}
        isOpen={menu === row.key}
        onOpenChange={(open) => setMenu(open ? row.key : null)}
      >
        {local ? (
          <>
            <MenuItem icon={Pencil} onAction={() => setRenaming(local)}>
              Rename
            </MenuItem>
            <MenuItem icon={Copy} onAction={() => void duplicate(local)}>
              Duplicate
            </MenuItem>
          </>
        ) : null}
        {local && row.badge === "local" && signedIn ? (
          <MenuItem icon={CloudUpload} onAction={() => void upload(local)}>
            {localChosen() ? "Add to workspace" : "Upload"}
          </MenuItem>
        ) : null}
        <MenuItem icon={Trash2} onAction={() => setDeleting(row)}>
          Delete
        </MenuItem>
      </More>
    );
  };

  return (
    <main
      className="home"
      data-empty={empty ? "" : undefined}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        const files = [...e.dataTransfer.files];
        if (files.length === 0) return;
        e.preventDefault();
        void open(files);
      }}
    >
      <aside className="home-list">
        <span className="home-logo">
          <Wordmark height={16} />
        </span>
        {!loaded ? null : empty ? (
          <WorkspaceCards onPick={setCreating} />
        ) : (
          <nav aria-label="Projects by type">
            {["all", ...types].map((k) => {
              const mark = WORKSPACES.find((w) => w.label === k);
              return (
                <button
                  key={k}
                  type="button"
                  className="home-source"
                  aria-current={kind === k && !team ? "true" : undefined}
                  onClick={() => show(k)}
                >
                  {mark ? (
                    <WorkspaceMark id={mark.id} size={24} />
                  ) : (
                    <LayoutGrid size={16} strokeWidth={1.5} aria-hidden />
                  )}
                  <span>{k === "all" ? "All projects" : k}</span>
                </button>
              );
            })}
            {orgs.length > 0 ? <hr className="home-line" /> : null}
            {orgs.map((o) => (
              <button
                key={o.id}
                type="button"
                className="home-source"
                aria-current={team?.id === o.id ? "true" : undefined}
                onClick={() => setTeamId(o.id)}
              >
                <Building2 size={16} strokeWidth={1.5} aria-hidden />
                <span>{o.name}</span>
              </button>
            ))}
            {beside.length > 0 ? <hr className="home-line" /> : null}
            {beside.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="home-source"
                onClick={() => void begin(entry)}
              >
                <entry.icon size={16} strokeWidth={1.5} aria-hidden />
                <span>{entry.label}</span>
              </button>
            ))}
          </nav>
        )}
      </aside>
      <header className="home-bar">
        <span className="home-logo">
          <Wordmark height={16} />
        </span>
        {empty ? (
          <span className="spacer" />
        ) : (
          <>
            <h1 className="home-title">{team ? team.name : kind === "all" ? "Projects" : kind}</h1>
            <input
              type="search"
              className="input home-search"
              aria-label="Search projects"
              placeholder="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {/* The table of a team has an order of its own. */}
            {team ? null : (
              <>
                <select
                  className="input home-select home-type home-wide"
                  aria-label="Type"
                  value={kind}
                  onChange={(e) => setKind(e.target.value)}
                >
                  <option value="all">All types</option>
                  {types.map((label) => (
                    <option key={label} value={label}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  className="input home-select home-wide"
                  aria-label="Sort projects"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as Sort)}
                >
                  <option value="edited">Last edited</option>
                  <option value="name">Name</option>
                </select>
                <span className="home-wide">
                  <Segmented<View>
                    label="View"
                    value={view}
                    onChange={setView}
                    iconOnly
                    options={[
                      { id: "grid", label: "Grid", icon: LayoutGrid, title: "Grid" },
                      { id: "list", label: "List", icon: List, title: "List" },
                    ]}
                  />
                </span>
              </>
            )}
          </>
        )}
        {/* Not before the projects are read: without any, the button in the middle takes its place,
            and a press on this one would be lost. */}
        {!loaded || empty || team ? null : (
          <Button
            variant="primary"
            className="home-new"
            aria-label="New project"
            onPress={() => setCreating(true)}
          >
            <Plus size={16} strokeWidth={1.5} aria-hidden />
            <span className="home-new-label">New project</span>
          </Button>
        )}
        <UpdateButton />
        <More label="More">
          <MenuItem icon={FileUp} onAction={() => void importFile()}>
            {START_IMPORT.label}
          </MenuItem>
          {starts
            .filter((s) => !beside.includes(s))
            .map((s) => (
              <MenuItem key={s.id} icon={s.icon} onAction={() => void begin(s)}>
                {s.label}
              </MenuItem>
            ))}
          {/* The list beside the projects is away, or there is none yet. */}
          {single || empty
            ? orgs.map((o) => (
                <MenuItem key={o.id} icon={Building2} onAction={() => setTeamId(o.id)}>
                  {o.name}
                </MenuItem>
              ))
            : null}
          {single && team ? (
            <MenuItem icon={LayoutGrid} onAction={() => show("all")}>
              All projects
            </MenuItem>
          ) : null}
          {workspace ? (
            <MenuItem icon={Building2} onAction={() => (window.location.hash = "#/b/")}>
              {localChosen() ? "Workspace" : "Organisations"}
            </MenuItem>
          ) : null}
          {deleted.length > 0 ? (
            <MenuItem icon={Trash2} onAction={() => setBinOpen(true)}>
              Recently deleted
            </MenuItem>
          ) : null}
          <MenuItem icon={SettingsIcon} onAction={() => setSettingsOpen(true)}>
            Settings
          </MenuItem>
          <MenuItem icon={ScrollText} onAction={() => setLogOpen(true)}>
            Error log
          </MenuItem>
          <MenuItem icon={CircleHelp} onAction={openHelp}>
            Help
          </MenuItem>
          <MenuItem icon={Info} onAction={() => setAboutOpen(true)}>
            About Rune
          </MenuItem>
          {narrow && !empty && !team ? (
            <>
              <MenuItem
                icon={view === "grid" ? List : LayoutGrid}
                onAction={() => setView(view === "grid" ? "list" : "grid")}
              >
                {view === "grid" ? "List view" : "Grid view"}
              </MenuItem>
              <MenuItem onAction={() => setSort(sort === "edited" ? "name" : "edited")}>
                {sort === "edited" ? "Sort by name" : "Sort by date"}
              </MenuItem>
              {["all", ...types]
                .filter((k) => k !== kind)
                .map((k) => (
                  <MenuItem key={k} onAction={() => setKind(k)}>
                    {k === "all" ? "All types" : `Only ${k}`}
                  </MenuItem>
                ))}
            </>
          ) : null}
        </More>
        <ThemeToggle />
        <Notices />
        <AccountMenu />
      </header>

      <div className="home-body">
        {cloudNote ? (
          <p className="home-note" role="status">
            {cloudNote}
          </p>
        ) : null}
        {notice ? (
          <div className="notice" role="alert">
            {notice}
          </div>
        ) : null}
        {projects === null ? null : <StorageNote revision={projects.length} />}
        {!loaded ? null : team ? (
          <Suspense fallback={null}>
            <TeamProjects key={team.id} org={team} query={query} />
          </Suspense>
        ) : empty ? (
          <div className="home-empty">
            <span className="home-art" aria-hidden>
              {(["logo", "website", "illustration"] as const).map((id) => (
                <WorkspaceMark key={id} id={id} size={96} />
              ))}
            </span>
            <h1>No projects</h1>
            <Button variant="primary" className="home-start" onPress={() => setCreating(true)}>
              New project
            </Button>
            {orgs.map((o) => (
              <Button key={o.id} onPress={() => setTeamId(o.id)}>
                Projects of {o.name}
              </Button>
            ))}
          </div>
        ) : (
          <>
            {shown.length === 0 ? <p className="home-note">No matches</p> : null}
            <ul className="home-items" data-view={view}>
              {shown.map((row) => (
                <li
                  key={row.key}
                  className="project-row"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu(row.key);
                  }}
                >
                  <button
                    type="button"
                    className="project-open"
                    disabled={busyKey === row.key}
                    onClick={() => void openRow(row)}
                  >
                    {row.local ? (
                      <ProjectThumb id={row.local.id} updatedAt={row.updatedAt} />
                    ) : (
                      <span className="home-thumb" aria-hidden>
                        <Cloud size={20} strokeWidth={1.5} />
                      </span>
                    )}
                    <span className="project-name">{row.name}</span>
                    <span className="project-meta">
                      <span className="home-kind">{rowType(row)}</span>
                      <span>
                        {busyKey === row.key && !row.local
                          ? "Downloading…"
                          : timeAgo(row.updatedAt)}
                      </span>
                    </span>
                  </button>
                  <span className="home-side">
                    {signedIn || (workspace && row.badge !== "local") ? (
                      <SyncBadge badge={row.badge} />
                    ) : null}
                    {row.local && row.badge === "conflict" ? (
                      <Button onPress={() => setResolving(row.local ?? null)}>Resolve</Button>
                    ) : null}
                    {actions(row)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {settingsOpen ? (
        <Suspense fallback={null}>
          <Settings onClose={() => setSettingsOpen(false)} />
        </Suspense>
      ) : null}
      {added?.Dialog ? (
        <Suspense fallback={null}>
          <added.Dialog
            onClose={() => {
              setAdded(null);
              void refresh();
            }}
          />
        </Suspense>
      ) : null}
      {aboutOpen ? (
        <Suspense fallback={null}>
          <About onClose={() => setAboutOpen(false)} />
        </Suspense>
      ) : null}
      {logOpen ? (
        <Suspense fallback={null}>
          <ErrorLog onClose={() => setLogOpen(false)} />
        </Suspense>
      ) : null}
      <HelpHost />
      {creating ? (
        <Suspense fallback={null}>
          <NewProjectDialog
            open
            initialWorkspace={creating === true ? undefined : creating}
            onClose={() => setCreating(false)}
          />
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
      {binOpen ? (
        <DeletedProjects
          projects={deleted}
          onClose={() => setBinOpen(false)}
          onChanged={() => void refresh()}
        />
      ) : null}
      {deleting ? (
        <DeleteProject
          row={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => void Promise.all([refresh(), refreshRemote()])}
        />
      ) : null}
    </main>
  );
}
