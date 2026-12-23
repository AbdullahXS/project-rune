import { createDocument, type RuneDocument } from "@rune/document";
import { createFromTemplate, TEMPLATES } from "@rune/patterns";
import { useState } from "react";
import type { Org, Workspace } from "../../api/endpoints.ts";
import { navigate } from "../../app/router.ts";
import { ARTBOARD_PRESETS, createGraphic } from "../../features/projects/artboards.ts";
import { KIND_LABEL } from "../../features/projects/format.ts";
import { getPlatform } from "../../platform/index.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import { TextField } from "../../ui/primitives.tsx";
import { atLeast, editableWorkspaces } from "../permissions.ts";
import { keys, useAction, useClients, useWorkspaces } from "../query.ts";
import { FormDialog, Select } from "../ui.tsx";

/** Options for a workspace select, grouped by client. */
export function useWorkspaceOptions(org: Org, filter: (w: Workspace[]) => Workspace[]) {
  const workspaces = useWorkspaces(org.id);
  const clients = useClients(org.id, atLeast(org.role, "viewer"));
  return filter(workspaces.data ?? []).map((w) => {
    const client = clients.data?.find((c) => c.id === w.client_id)?.name;
    return {
      value: w.id,
      label: w.name,
      ...(clients.data && { group: client ?? "Internal" }),
    };
  });
}

export function NewOrgProject({ org, onClose }: { org: Org; onClose: () => void }) {
  const options = useWorkspaceOptions(org, editableWorkspaces);
  const [name, setName] = useState("");
  const [start, setStart] = useState("website");
  const [chosen, setChosen] = useState("");
  const workspaceId = chosen || options[0]?.value || "";
  const changed = useAction(keys.of(org.id, "projects"), keys.of(org.id, "activity"));

  const build = (title: string): RuneDocument => {
    if (start === "website" || start === "ui") return createDocument({ name: title, kind: start });
    if (start === "graphic") return createGraphic(title, ARTBOARD_PRESETS[0]);
    return createFromTemplate(start, { name: title });
  };

  return (
    <FormDialog
      title="New project"
      submitLabel="Create and open"
      onClose={onClose}
      canSubmit={Boolean(name.trim() && workspaceId)}
      onSubmit={async () => {
        const platform = getPlatform();
        const doc = build(name.trim());
        await platform.projects.put(doc);
        const r = await getSyncEngine().uploadToWorkspace(doc.id, org.id, workspaceId);
        if (!r.ok) {
          // Nothing was created for the organisation, so do not leave a stray local project.
          await platform.projects.remove(doc.id);
          return r.message;
        }
        await changed.run(async () => ({ ok: true, data: null }));
        navigate({ name: "editor", id: doc.id });
        return "";
      }}
    >
      <TextField label="Name" value={name} onChange={setName} autoFocus maxLength={200} />
      <Select label="Workspace" value={workspaceId} onChange={setChosen} options={options} />
      <Select
        label="Start from"
        value={start}
        onChange={setStart}
        options={[
          ...Object.entries(KIND_LABEL).map(([value, label]) => ({
            value,
            label: `Blank ${label.toLowerCase()}`,
            group: "Blank",
          })),
          ...TEMPLATES.map((t) => ({ value: t.id, label: t.name, group: "Templates" })),
        ]}
      />
    </FormDialog>
  );
}

export interface Movable {
  name: string;
  /** Present when a copy is in this browser. */
  localId?: string;
  remoteId?: string;
}

export function MoveDialog({
  org,
  projects,
  onClose,
}: {
  org: Org;
  projects: Movable[];
  onClose: () => void;
}) {
  const options = useWorkspaceOptions(org, editableWorkspaces);
  const [index, setIndex] = useState("0");
  const [chosen, setChosen] = useState("");
  const workspaceId = chosen || options[0]?.value || "";
  const project = projects[Number(index)];
  const changed = useAction(keys.of(org.id, "projects"), keys.of(org.id, "activity"), ["personal"]);

  return (
    <FormDialog
      title={`Move into ${org.name}`}
      submitLabel="Move"
      onClose={onClose}
      canSubmit={Boolean(project && workspaceId)}
      onSubmit={async () => {
        if (!project) return "Choose a project.";
        const engine = getSyncEngine();
        const r = project.localId
          ? await engine.uploadToWorkspace(project.localId, org.id, workspaceId)
          : await engine.moveRemote(project.remoteId as string, org.id, workspaceId);
        await changed.run(async () => ({ ok: true, data: null }));
        return r.ok ? null : r.message;
      }}
    >
      {projects.length > 1 ? (
        <Select
          label="Project"
          value={index}
          onChange={setIndex}
          options={projects.map((p, i) => ({ value: String(i), label: p.name }))}
        />
      ) : (
        <p>"{project?.name}"</p>
      )}
      <Select label="Workspace" value={workspaceId} onChange={setChosen} options={options} />
      <p className="field-hint">
        People with access to the workspace will be able to open it. It stops being yours alone, and
        can't be moved back.
      </p>
    </FormDialog>
  );
}
