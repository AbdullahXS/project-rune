import { commit, createDocument, createId, loadDocument, type RuneDocument } from "@rune/document";
import { FileUp, Moon, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Form, Label as RacLabel, Radio, RadioGroup } from "react-aria-components";
import { navigate } from "../../app/router.ts";
import { getPlatform, type ProjectSummary } from "../../platform/index.ts";
import { Button, Dialog, IconButton, TextField } from "../../ui/primitives.tsx";
import { ThemeToggle } from "../../ui/ThemeToggle.tsx";
import { unpackRune } from "../rune-file.ts";
import { KIND_LABEL, timeAgo } from "./format.ts";

type Kind = RuneDocument["meta"]["kind"];

function NewProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("website");
  const [busy, setBusy] = useState(false);
  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    const doc = createDocument({ name: trimmed, kind });
    await getPlatform().projects.put(doc);
    navigate({ name: "editor", id: doc.id });
  };
  return (
    <Dialog title="New project" isOpen={open} onOpenChange={(o) => !o && onClose()}>
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 16 }}
      >
        <TextField
          label="Name"
          value={name}
          onChange={setName}
          autoFocus
          maxLength={200}
          isRequired
        />
        <RadioGroup value={kind} onChange={(v) => setKind(v as Kind)} className="field">
          <RacLabel className="field-label">Kind</RacLabel>
          <div className="row" style={{ marginTop: 4 }}>
            {(["website", "ui", "graphic"] as const).map((k) => (
              <Radio key={k} value={k} className="btn" style={{ cursor: "default" }}>
                {({ isSelected }) => (
                  <span
                    style={{
                      color: isSelected ? "var(--accent)" : undefined,
                      fontWeight: isSelected ? 600 : 500,
                    }}
                  >
                    {KIND_LABEL[k]}
                  </span>
                )}
              </Radio>
            ))}
          </div>
        </RadioGroup>
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={!name.trim() || busy}>
            Create project
          </Button>
        </div>
      </Form>
    </Dialog>
  );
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
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const importFile = async () => {
    setNotice(null);
    const platform = getPlatform();
    const file = await platform.files.open([".rune"]);
    if (!file) return;
    const result = unpackRune(new Uint8Array(await file.arrayBuffer()));
    if (!result.ok) return setNotice(`Could not import "${file.name}". ${result.message}`);
    // A fresh id: importing never overwrites an existing project.
    const doc: RuneDocument = { ...result.doc, id: createId("d") };
    await platform.projects.put(doc);
    navigate({ name: "editor", id: doc.id });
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
          <ThemeToggle />
        </div>
        {notice ? (
          <div className="notice" role="alert">
            {notice}
          </div>
        ) : null}
        {projects === null ? null : projects.length === 0 ? (
          <div className="empty">
            <h2>No projects yet</h2>
            <p>Projects are stored privately in this browser. Start one to open the editor.</p>
            <Button variant="primary" onPress={() => setCreating(true)}>
              <Plus size={15} aria-hidden /> New project
            </Button>
          </div>
        ) : (
          <ul className="project-list">
            {projects.map((p) => (
              <li key={p.id} className="project-row">
                <button
                  type="button"
                  className="project-open"
                  onClick={() => navigate({ name: "editor", id: p.id })}
                >
                  <span className="project-name">{p.name}</span>
                  <span className="project-meta">
                    {KIND_LABEL[p.kind]} · {p.pageCount} {p.pageCount === 1 ? "page" : "pages"} ·{" "}
                    {timeAgo(p.updatedAt)}
                  </span>
                </button>
                <IconButton
                  icon={Pencil}
                  label={`Rename ${p.name}`}
                  onPress={() => setRenaming(p)}
                />
                <IconButton
                  icon={Trash2}
                  label={`Delete ${p.name}`}
                  onPress={() => setDeleting(p)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      <NewProjectDialog open={creating} onClose={() => setCreating(false)} />
      <RenameDialog
        project={renaming}
        onClose={() => setRenaming(null)}
        onDone={() => void refresh()}
      />
      <Dialog
        title="Delete project?"
        isOpen={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
      >
        <p>"{deleting?.name}" will be removed from this browser. This cannot be undone.</p>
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
