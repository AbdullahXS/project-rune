import { QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { Job } from "../../api/production.ts";
import { TextField } from "../../ui/primitives.tsx";
import { editableWorkspaces } from "../permissions.ts";
import { keys, production, queryClient, unwrap, useClients, useWorkspaces } from "../query.ts";
import { go } from "../route.ts";
import { FormDialog, Select } from "../ui.tsx";
import { DEFAULT_PATTERN, patternError, previewPath } from "./naming.ts";

function Form({ org, job, onClose }: { org: Org; job?: Job; onClose: () => void }) {
  const workspaces = useWorkspaces(org.id);
  const clients = useClients(org.id);
  const client = useQueryClient();
  const presets = useQuery({
    queryKey: keys.of(org.id, "presets"),
    queryFn: () => unwrap(production.presets.list(org.id)),
  });
  const options = editableWorkspaces(workspaces.data ?? []);
  const [chosen, setChosen] = useState("");
  const workspaceId = job?.workspace_id ?? (chosen || options[0]?.id || "");
  const [title, setTitle] = useState(job ? `${job.title}: final files`.slice(0, 200) : "");
  const [message, setMessage] = useState("");
  const [preset, setPreset] = useState("");
  const [pattern, setPattern] = useState(DEFAULT_PATTERN);
  const [folder, setFolder] = useState("{format}");
  const workspace = workspaces.data?.find((w) => w.id === workspaceId);
  const bad = patternError(pattern) ?? patternError(folder);
  const example = previewPath(
    folder,
    pattern,
    {
      client: clients.data?.find((c) => c.id === workspace?.client_id)?.name ?? "Client",
      project: "Project",
      name: "Home",
      width: "1080",
      height: "1920",
      format: "png",
    },
    "png",
  );
  const naming = (presets.data ?? []).filter((p) => p.kind === "naming");

  return (
    <FormDialog
      title="New delivery"
      submitLabel="Create delivery"
      onClose={onClose}
      canSubmit={Boolean(title.trim() && workspaceId) && !bad}
      onSubmit={async () => {
        const r = await production.deliveries.create(org.id, {
          title: title.trim(),
          workspace_id: workspaceId,
          job_id: job?.id ?? null,
          message,
          naming_pattern: pattern,
          folder_pattern: folder,
        });
        if (!r.ok) return errorMessage(r.error);
        await client.invalidateQueries({ queryKey: keys.org(org.id) });
        go(org.id, "deliveries", r.data.id);
        return null;
      }}
    >
      <TextField label="Title" value={title} onChange={setTitle} autoFocus maxLength={200} />
      {job ? null : (
        <Select
          label="Workspace"
          value={workspaceId}
          onChange={setChosen}
          options={options.map((w) => ({ value: w.id, label: w.name }))}
        />
      )}
      <TextField
        label="Message to the recipient"
        multiline
        value={message}
        onChange={setMessage}
        maxLength={5000}
      />
      {naming.length ? (
        <Select
          label="Naming preset"
          value={preset}
          onChange={(id) => {
            setPreset(id);
            const config = naming.find((p) => p.id === id)?.config as
              | { naming_pattern?: string; folder_pattern?: string }
              | undefined;
            if (config?.naming_pattern) setPattern(config.naming_pattern);
            if (config) setFolder(config.folder_pattern ?? "");
          }}
          options={[
            { value: "", label: "Custom" },
            ...naming.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
      ) : null}
      {bad ? null : (
        <p className="hint" data-testid="naming-preview">
          Files will be named like <code>{example}</code>
        </p>
      )}
      {/* Open while the pattern is wrong, so the reason can be seen and fixed. */}
      <details className="bz-advanced" open={bad ? true : undefined}>
        <summary>Advanced</summary>
        <TextField label="File names" value={pattern} onChange={setPattern} maxLength={200} />
        <TextField label="Folders" value={folder} onChange={setFolder} maxLength={200} />
        {bad ? <p className="field-error">{bad}</p> : null}
      </details>
    </FormDialog>
  );
}

export default function NewDelivery(props: { org: Org; job?: Job; onClose: () => void }) {
  return (
    <QueryClientProvider client={queryClient}>
      <Form {...props} />
    </QueryClientProvider>
  );
}
