import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { BriefContent, Priority, Procedure } from "../../api/production.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { Field } from "../parts.tsx";
import { atLeast, editableWorkspaces } from "../permissions.ts";
import { keys, production, unwrap, useAction, useMembers, useWorkspaces } from "../query.ts";
import { go } from "../route.ts";
import {
  Check,
  ConfirmDialog,
  Empty,
  FormDialog,
  formatDate,
  Load,
  Notice,
  Select,
} from "../ui.tsx";
import { PRIORITIES, today } from "../work.ts";
import { BriefFields, cleanBrief, isEmptyBrief } from "./brief.tsx";

const REPEAT = { daily: "Every day", weekly: "Every week", monthly: "Every month" } as const;

function Editor({ org, item, onClose }: { org: Org; item: Procedure | null; onClose: () => void }) {
  const workspaces = useWorkspaces(org.id);
  const members = useMembers(org.id);
  const options = editableWorkspaces(workspaces.data ?? []);
  const save = useAction(keys.of(org.id, "procedures"));
  const [f, setF] = useState(() => ({
    name: item?.name ?? "",
    workspace_id: item?.workspace_id ?? "",
    title_template: item?.title_template ?? "",
    description: item?.description ?? "",
    priority: item?.priority ?? "normal",
    due_offset_days: item?.due_offset_days?.toString() ?? "",
    recurrence: item?.recurrence ?? "",
    start: item?.start?.slice(0, 10) ?? today(1),
    active: item?.active ?? true,
    tasks: (item?.tasks ?? []).map((t) => String((t as { title?: string }).title ?? "")).join("\n"),
  }));
  const [assignees, setAssignees] = useState(item?.assignee_ids ?? []);
  const [brief, setBrief] = useState<BriefContent>((item?.brief as BriefContent) ?? {});
  const set = (key: keyof typeof f) => (value: string) => setF((x) => ({ ...x, [key]: value }));
  const workspaceId = f.workspace_id || options[0]?.id || "";

  return (
    <FormDialog
      title={item ? "Edit procedure" : "New recurring procedure"}
      submitLabel="Save procedure"
      onClose={onClose}
      canSubmit={Boolean(f.name.trim() && f.title_template.trim() && workspaceId)}
      onSubmit={async () => {
        const content = cleanBrief(brief);
        const body = {
          name: f.name.trim(),
          workspace_id: workspaceId,
          title_template: f.title_template.trim(),
          description: f.description,
          priority: f.priority as Priority,
          due_offset_days: f.due_offset_days === "" ? null : Number(f.due_offset_days),
          recurrence: (f.recurrence || null) as "daily" | "weekly" | "monthly" | null,
          start: f.recurrence ? `${f.start}T09:00:00` : null,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          active: f.active,
          assignee_ids: assignees,
          brief: isEmptyBrief(content) ? null : (content as never),
          tasks: f.tasks
            .split("\n")
            .map((t) => t.trim())
            .filter(Boolean)
            .map((title) => ({ title })),
        };
        const r = item
          ? await production.procedures.update(org.id, item.id, body)
          : await production.procedures.create(org.id, body);
        if (!r.ok) return errorMessage(r.error);
        await save.run(async () => r);
        return null;
      }}
    >
      <TextField label="Name" value={f.name} onChange={set("name")} autoFocus maxLength={200} />
      <Select
        label="Workspace"
        value={workspaceId}
        onChange={set("workspace_id")}
        options={options.map((w) => ({ value: w.id, label: w.name }))}
      />
      <TextField
        label="Job title"
        hint="{date}, {week} and {month} are filled in when the job is made."
        value={f.title_template}
        onChange={set("title_template")}
        maxLength={200}
      />
      <TextField
        label="Description"
        multiline
        value={f.description}
        onChange={set("description")}
        maxLength={5000}
      />
      <Select label="Priority" value={f.priority} onChange={set("priority")} options={PRIORITIES} />
      <Field
        label="Due this many days later"
        type="number"
        value={f.due_offset_days}
        onChange={set("due_offset_days")}
      />
      <Select
        label="Repeats"
        value={f.recurrence}
        onChange={set("recurrence")}
        options={[
          { value: "", label: "Only when run by hand" },
          ...Object.entries(REPEAT).map(([value, label]) => ({ value, label })),
        ]}
      />
      {f.recurrence ? <Field label="Starting" value={f.start} onChange={set("start")} /> : null}
      <TextField
        label="Checklist"
        hint="One task per line"
        multiline
        value={f.tasks}
        onChange={set("tasks")}
      />
      <fieldset className="bz-fieldset">
        <legend>Assign to</legend>
        <div className="bz-checks">
          {(members.data ?? [])
            .filter((m) => m.status === "active" && m.role !== "guest")
            .map((m) => (
              <Check
                key={m.user_id}
                label={m.display_name || m.email}
                checked={assignees.includes(m.user_id)}
                onChange={(on) =>
                  setAssignees((a) => (on ? [...a, m.user_id] : a.filter((id) => id !== m.user_id)))
                }
              />
            ))}
        </div>
      </fieldset>
      <details className="bz-details">
        <summary>Brief</summary>
        <BriefFields value={brief} onChange={setBrief} />
      </details>
      <Check
        label="Active"
        checked={f.active}
        onChange={(active) => setF((x) => ({ ...x, active }))}
      />
    </FormDialog>
  );
}

export default function Procedures({ org }: { org: Org }) {
  const query = useQuery({
    queryKey: keys.of(org.id, "procedures"),
    queryFn: () => unwrap(production.procedures.list(org.id)),
  });
  const workspaces = useWorkspaces(org.id);
  const action = useAction(keys.org(org.id));
  const [editing, setEditing] = useState<Procedure | null | undefined>(undefined);
  const [removing, setRemoving] = useState<Procedure | null>(null);
  const may = atLeast(org.role, "creator");
  return (
    <>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      {may ? (
        <div className="bz-filters">
          <Button variant="primary" onPress={() => setEditing(null)}>
            New procedure
          </Button>
        </div>
      ) : null}
      <Load query={query}>
        {(list) =>
          list.length === 0 ? (
            <Empty title="No recurring procedures">
              Set up work that repeats, such as a monthly report, and the jobs create themselves.
            </Empty>
          ) : (
            <table className="bz-table">
              <thead>
                <tr>
                  <th scope="col">Procedure</th>
                  <th scope="col" className="bz-wide">
                    Next run
                  </th>
                  <th scope="col">
                    <span className="bz-sr">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id} data-muted={!p.active || undefined}>
                    <td>
                      <span className="bz-primary">{p.name}</span>
                      <small>
                        {p.recurrence ? REPEAT[p.recurrence] : "By hand"} ·{" "}
                        {workspaces.data?.find((w) => w.id === p.workspace_id)?.name}
                        {p.active ? "" : " · paused"}
                      </small>
                    </td>
                    <td className="bz-wide">
                      {p.active && p.next_run_at ? formatDate(p.next_run_at) : "—"}
                    </td>
                    <td className="bz-cell-actions">
                      {may ? (
                        <>
                          <Button
                            aria-label={`Run ${p.name} now`}
                            isDisabled={action.busy}
                            onPress={async () => {
                              const made = await action.run(() =>
                                production.procedures.run(org.id, p.id),
                              );
                              if (made) go(org.id, "production", made.data.id);
                            }}
                          >
                            Run now
                          </Button>
                          <Button
                            variant="ghost"
                            aria-label={`Edit ${p.name}`}
                            onPress={() => setEditing(p)}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            aria-label={`Delete ${p.name}`}
                            onPress={() => setRemoving(p)}
                          >
                            Delete
                          </Button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
      </Load>
      {editing !== undefined ? (
        <Editor org={org} item={editing} onClose={() => setEditing(undefined)} />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={`Delete ${removing.name}?`}
          body={<p>Jobs it already created stay.</p>}
          confirmLabel="Delete procedure"
          onConfirm={async () => {
            await action.run(() => production.procedures.remove(org.id, removing.id));
            return null;
          }}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </>
  );
}
