import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { Job, JobQuery, JobStatus, Priority } from "../../api/production.ts";
import { useSession } from "../../sync/hooks.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { FirstWorkspace } from "../clients/Workspaces.tsx";
import { Field } from "../parts.tsx";
import { editableWorkspaces } from "../permissions.ts";
import { keys, production, unwrap, useMembers, useWorkspaces } from "../query.ts";
import { go, href } from "../route.ts";
import { Check, Empty, Failed, FormDialog, Loading, Notice, Select, Tools } from "../ui.tsx";
import {
  canEdit,
  isOverdue,
  MOVES,
  memberName,
  PRIORITIES,
  PRIORITY_LABEL,
  STATUS_LABEL,
  STATUSES,
  shortDay,
} from "../work.ts";

export function NewJob({ org, onClose }: { org: Org; onClose: () => void }) {
  const workspaces = useWorkspaces(org.id);
  const client = useQueryClient();
  const options = editableWorkspaces(workspaces.data ?? []);
  const [workspace, setWorkspace] = useState("");
  const workspaceId = workspace || options[0]?.id || "";
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("normal");
  const [due, setDue] = useState("");
  return (
    <FormDialog
      title="New job"
      submitLabel="Create job"
      onClose={onClose}
      canSubmit={Boolean(title.trim() && workspaceId)}
      onSubmit={async () => {
        const r = await production.jobs.create(org.id, {
          workspace_id: workspaceId,
          title: title.trim(),
          description,
          priority: priority as Priority,
          due_date: due || null,
        });
        if (!r.ok) return errorMessage(r.error);
        await client.invalidateQueries({ queryKey: keys.org(org.id) });
        go(org.id, "production", r.data.id);
        return null;
      }}
    >
      {options.length === 0 && workspaces.data ? (
        <Notice tone="error">Create a workspace first: every job belongs to one.</Notice>
      ) : null}
      <TextField label="Title" value={title} onChange={setTitle} autoFocus maxLength={200} />
      <Select
        label="Workspace"
        value={workspaceId}
        onChange={setWorkspace}
        options={options.map((w) => ({ value: w.id, label: w.name }))}
      />
      <TextField
        label="Description"
        multiline
        value={description}
        onChange={setDescription}
        maxLength={5000}
      />
      <Select label="Priority" value={priority} onChange={setPriority} options={PRIORITIES} />
      <Field label="Due date" value={due} onChange={setDue} />
    </FormDialog>
  );
}

/** Status moves as a plain menu: keyboard and touch work, and only legal moves are listed. */
export function MoveStatus({
  org,
  job,
  disabled,
  onError,
}: {
  org: Org;
  job: Job;
  disabled?: boolean;
  onError: (message: string | null) => void;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  return (
    <Select
      hideLabel
      label={`Status of ${job.title}`}
      value={job.status}
      isDisabled={disabled || busy}
      onChange={async (to) => {
        setBusy(true);
        onError(null);
        const r = await production.jobs.move(org.id, job.id, to as JobStatus, job.version);
        if (!r.ok) {
          const allowed = (r.error.details as { allowed?: JobStatus[] } | undefined)?.allowed;
          onError(
            allowed
              ? `“${job.title}” can only move to ${allowed.map((s) => STATUS_LABEL[s]).join(", ")}.`
              : errorMessage(r.error),
          );
        }
        await client.invalidateQueries({ queryKey: keys.org(org.id) });
        setBusy(false);
      }}
      options={[job.status, ...MOVES[job.status]].map((s) => ({
        value: s,
        label: STATUS_LABEL[s],
      }))}
    />
  );
}

export function useJobs(orgId: string, query: JobQuery) {
  return useInfiniteQuery({
    queryKey: keys.of(orgId, "jobs", query),
    queryFn: ({ pageParam }) =>
      unwrap(production.jobs.list(orgId, { ...query, ...(pageParam && { cursor: pageParam }) })),
    initialPageParam: "",
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

type JobSort = NonNullable<JobQuery["sort"]>;
export const SORTS: { value: JobSort; label: string }[] = [
  { value: "due", label: "Due first" },
  { value: "created", label: "Recently added" },
];

export default function Jobs({ org, board }: { org: Org; board: boolean }) {
  const userId = useSession().user?.id;
  const workspaces = useWorkspaces(org.id);
  const members = useMembers(org.id);
  const [creating, setCreating] = useState(false);
  const [text, setText] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [chosen, setSort] = useState<JobSort>("due");
  // Cards on the board keep the order they were dragged into.
  const sort = board ? "board" : chosen;
  const [mine, setMine] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState<JobStatus | null>(null);
  const client = useQueryClient();

  const query: JobQuery = {
    sort,
    limit: board ? 100 : 50,
    ...(text.trim() && { q: text.trim() }),
    ...(workspace && { workspace_id: workspace }),
    ...(!board && status && { status: [status as JobStatus] }),
    ...(priority && { priority: priority as Priority }),
    ...(mine && userId && { assignee_id: userId }),
  };
  const jobs = useJobs(org.id, query);
  const items = jobs.data?.pages.flatMap((p) => p.items);
  const mayCreate = editableWorkspaces(workspaces.data ?? []).length > 0;
  const workspaceName = (id: string) => workspaces.data?.find((w) => w.id === id)?.name ?? "";
  const who = (job: Job) =>
    job.assignee_ids?.length
      ? job.assignee_ids.map((id) => memberName(members.data, id)).join(", ")
      : "";
  const filtered = Boolean(text || workspace || status || priority || mine);

  const drop = async (id: string, to: JobStatus) => {
    const job = items?.find((j) => j.id === id);
    setOver(null);
    if (!job || job.status === to) return;
    if (!MOVES[job.status].includes(to))
      return setError(
        `“${job.title}” can't go from ${STATUS_LABEL[job.status]} to ${STATUS_LABEL[to]}.`,
      );
    const r = await production.jobs.move(org.id, job.id, to, job.version);
    setError(r.ok ? null : errorMessage(r.error));
    await client.invalidateQueries({ queryKey: keys.org(org.id) });
  };

  return (
    <>
      <Tools>
        <input
          type="search"
          className="input"
          aria-label="Search jobs"
          placeholder="Search jobs"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Select
          hideLabel
          label="Workspace"
          value={workspace}
          onChange={setWorkspace}
          options={[
            { value: "", label: "All workspaces" },
            ...(workspaces.data ?? []).map((w) => ({ value: w.id, label: w.name })),
          ]}
        />
        {board ? null : (
          <Select
            hideLabel
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "", label: "Any status" },
              ...STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] })),
            ]}
          />
        )}
        <Select
          hideLabel
          label="Priority"
          value={priority}
          onChange={setPriority}
          options={[{ value: "", label: "Any priority" }, ...PRIORITIES]}
        />
        {board ? null : (
          <Select
            hideLabel
            label="Order"
            value={sort}
            onChange={(v) => setSort(v as JobSort)}
            options={SORTS}
          />
        )}
        <Check label="Assigned to me" checked={mine} onChange={setMine} />
        {mayCreate ? (
          <Button variant="primary" onPress={() => setCreating(true)}>
            New job
          </Button>
        ) : null}
      </Tools>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!items ? (
        jobs.error ? (
          <Failed error={jobs.error} retry={() => void jobs.refetch()} />
        ) : (
          <Loading />
        )
      ) : items.length === 0 ? (
        <Empty
          title={filtered ? "No job matches" : "No jobs yet"}
          action={
            mayCreate && !filtered ? (
              <Button onPress={() => setCreating(true)}>New job</Button>
            ) : filtered ? null : (
              <FirstWorkspace org={org} />
            )
          }
        >
          {filtered
            ? "Try fewer filters."
            : "Accept a request, run a recurring procedure, or create a job yourself."}
        </Empty>
      ) : board ? (
        <div className="bz-board">
          {STATUSES.map((column) => {
            const cards = items.filter((j) => j.status === column);
            if (column === "cancelled" && cards.length === 0) return null;
            return (
              <section
                key={column}
                aria-label={STATUS_LABEL[column]}
                data-over={over === column || undefined}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(column);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  void drop(e.dataTransfer.getData("text/plain"), column);
                }}
              >
                <h2>
                  {STATUS_LABEL[column]} <span>{cards.length}</span>
                </h2>
                <ul>
                  {cards.map((job) => (
                    <li
                      key={job.id}
                      draggable={canEdit(workspaces.data, job.workspace_id)}
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", job.id)}
                    >
                      <a className="bz-primary" href={href(org.id, "production", job.id)}>
                        {job.title}
                      </a>
                      <small>
                        {[workspaceName(job.workspace_id), who(job)].filter(Boolean).join(" · ")}
                      </small>
                      <small data-late={isOverdue(job.due_date, job.status) || undefined}>
                        {PRIORITY_LABEL[job.priority]}
                        {job.due_date ? ` · due ${shortDay(job.due_date)}` : ""}
                        {job.tasks_total ? ` · ${job.tasks_done}/${job.tasks_total} tasks` : ""}
                      </small>
                      <MoveStatus
                        org={org}
                        job={job}
                        disabled={!canEdit(workspaces.data, job.workspace_id)}
                        onError={setError}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <table className="bz-table">
          <thead>
            <tr>
              <th scope="col">Job</th>
              <th scope="col" className="bz-wide">
                Assigned to
              </th>
              <th scope="col" className="bz-wide">
                Priority
              </th>
              <th scope="col">Due</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((job) => (
              <tr key={job.id} data-muted={job.status === "cancelled" || undefined}>
                <td>
                  <a className="bz-primary" href={href(org.id, "production", job.id)}>
                    {job.title}
                  </a>
                  <small>{workspaceName(job.workspace_id)}</small>
                </td>
                <td className="bz-wide">{who(job)}</td>
                <td className="bz-wide">{PRIORITY_LABEL[job.priority]}</td>
                <td data-late={isOverdue(job.due_date, job.status) || undefined}>
                  {shortDay(job.due_date)}
                  {isOverdue(job.due_date, job.status) ? <small>Overdue</small> : null}
                </td>
                <td className="bz-cell-control">
                  <MoveStatus
                    org={org}
                    job={job}
                    disabled={!canEdit(workspaces.data, job.workspace_id)}
                    onError={setError}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {jobs.hasNextPage ? (
        <div className="bz-more">
          <Button isDisabled={jobs.isFetchingNextPage} onPress={() => void jobs.fetchNextPage()}>
            Load more
          </Button>
        </div>
      ) : null}
      {creating ? <NewJob org={org} onClose={() => setCreating(false)} /> : null}
    </>
  );
}
