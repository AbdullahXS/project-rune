/** One job: what it is, the brief, the work list, the conversation and what came of it. */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import type { Member, Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { Job, JobComment, Priority } from "../../api/production.ts";
import type { components } from "../../api/schema.d.ts";
import { namedIn } from "../../comments/mentions.ts";
import { useSession } from "../../sync/hooks.ts";
import { Button, MenuItem, TextField } from "../../ui/primitives.tsx";
import { activityText } from "../home/activity.tsx";
import { Field } from "../parts.tsx";
import { atLeast } from "../permissions.ts";
import {
  keys,
  production,
  unwrap,
  useAction,
  useActivity,
  useMembers,
  useOrgProjects,
  useWorkspaces,
} from "../query.ts";
import { go, href } from "../route.ts";
import {
  Check,
  FormDialog,
  formatDate,
  Load,
  More,
  Notice,
  Page,
  Section,
  Select,
} from "../ui.tsx";
import {
  canEdit,
  memberName,
  PRIORITIES,
  PRIORITY_LABEL,
  REVIEW_STATUS,
  shortDay,
} from "../work.ts";
import { BriefPanel } from "./brief.tsx";
import { MoveStatus } from "./Jobs.tsx";

type ProjectKind = NonNullable<components["schemas"]["JobProjectIn"]["kind"]>;
export const PROJECT_KINDS: { value: ProjectKind; label: string }[] = [
  { value: "website", label: "Website" },
  { value: "ui", label: "Interface" },
  { value: "graphic", label: "Graphic" },
];

const StartReview = lazy(() => import("../reviews/StartReview.tsx"));
const NewDelivery = lazy(() => import("../deliveries/NewDelivery.tsx"));

function People({
  legend,
  members,
  chosen,
  onChange,
}: {
  legend: string;
  members: Member[];
  chosen: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="bz-fieldset">
      <legend>{legend}</legend>
      <div className="bz-checks">
        {members.map((m) => (
          <Check
            key={m.user_id}
            label={m.display_name || m.email}
            checked={chosen.includes(m.user_id)}
            onChange={(on) =>
              onChange(on ? [...chosen, m.user_id] : chosen.filter((id) => id !== m.user_id))
            }
          />
        ))}
      </div>
    </fieldset>
  );
}

/**
 * The draft lives in this dialog. A version conflict reloads the job behind it and leaves the
 * draft alone, so saving again applies exactly what is on screen.
 */
function EditJob({
  org,
  job,
  members,
  onClose,
}: {
  org: Org;
  job: Job;
  members: Member[];
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [title, setTitle] = useState(job.title);
  const [description, setDescription] = useState(job.description);
  const [priority, setPriority] = useState<string>(job.priority);
  const [due, setDue] = useState(job.due_date ?? "");
  const [assignees, setAssignees] = useState(job.assignee_ids ?? []);
  const [stakeholders, setStakeholders] = useState(job.stakeholder_ids ?? []);
  const staff = members.filter((m) => m.status === "active" && m.role !== "guest");
  return (
    <FormDialog
      title="Edit job"
      submitLabel="Save job"
      onClose={onClose}
      canSubmit={Boolean(title.trim())}
      onSubmit={async () => {
        // `job` is the latest copy, so its version is the one being replaced.
        const r = await production.jobs.update(org.id, job.id, {
          version: job.version,
          title: title.trim(),
          description,
          priority: priority as Priority,
          due_date: due || null,
          assignee_ids: assignees,
          stakeholder_ids: stakeholders,
        });
        await client.invalidateQueries({ queryKey: keys.org(org.id) });
        return r.ok ? null : errorMessage(r.error);
      }}
    >
      <TextField label="Title" value={title} onChange={setTitle} maxLength={200} />
      <TextField
        label="Description"
        multiline
        value={description}
        onChange={setDescription}
        maxLength={5000}
      />
      <Select label="Priority" value={priority} onChange={setPriority} options={PRIORITIES} />
      <Field label="Due date" value={due} onChange={setDue} />
      <People legend="Assigned to" members={staff} chosen={assignees} onChange={setAssignees} />
      <People
        legend="Stakeholders (kept informed)"
        members={members.filter((m) => m.status === "active")}
        chosen={stakeholders}
        onChange={setStakeholders}
      />
    </FormDialog>
  );
}

function Checklist({ org, job, editable }: { org: Org; job: Job; editable: boolean }) {
  const members = useMembers(org.id);
  const key = keys.of(org.id, "tasks", job.id);
  const tasks = useQuery({
    queryKey: key,
    queryFn: () => unwrap(production.tasks.list(org.id, job.id)),
  });
  const action = useAction(key, keys.of(org.id, "job", job.id), keys.of(org.id, "jobs"));
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [due, setDue] = useState("");
  const staff = (members.data ?? []).filter((m) => m.status === "active" && m.role !== "guest");
  return (
    <>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <Load query={tasks}>
        {(list) =>
          list.length === 0 ? (
            <p className="hint">No tasks</p>
          ) : (
            <ul className="bz-grants">
              {list.map((t) => (
                <li key={t.id}>
                  <label className="bz-check">
                    <input
                      type="checkbox"
                      checked={Boolean(t.done_at)}
                      disabled={!editable}
                      onChange={(e) => {
                        const done = e.target.checked;
                        const shown = done ? new Date().toISOString() : null;
                        client.setQueryData(key, (all: typeof list | undefined) =>
                          all?.map((x) => (x.id === t.id ? { ...x, done_at: shown } : x)),
                        );
                        // A refusal refetches and puts the box back.
                        void action
                          .run(() => production.tasks.update(org.id, job.id, t.id, { done }))
                          .then((ok) => {
                            if (!ok) void tasks.refetch();
                          });
                      }}
                    />
                    <span data-done={Boolean(t.done_at) || undefined}>
                      {t.title}
                      <small>
                        {[
                          t.assignee_id ? memberName(members.data, t.assignee_id) : null,
                          t.due_date ? `due ${shortDay(t.due_date)}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                  </label>
                  {editable ? (
                    <More label={`More for ${t.title}`}>
                      <MenuItem
                        id="delete"
                        onAction={() =>
                          void action.run(() => production.tasks.remove(org.id, job.id, t.id))
                        }
                      >
                        Delete
                      </MenuItem>
                    </More>
                  ) : null}
                </li>
              ))}
            </ul>
          )
        }
      </Load>
      {editable ? (
        <form
          className="bz-inline"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!title.trim()) return;
            const done = await action.run(() =>
              production.tasks.create(org.id, job.id, {
                title: title.trim(),
                assignee_id: assignee || null,
                due_date: due || null,
              }),
            );
            if (done) setTitle("");
          }}
        >
          <input
            className="input bz-grow"
            aria-label="New task"
            placeholder="Add a task"
            value={title}
            maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Select
            hideLabel
            label="Task assignee"
            value={assignee}
            onChange={setAssignee}
            options={[
              { value: "", label: "Anyone" },
              ...staff.map((m) => ({ value: m.user_id, label: m.display_name || m.email })),
            ]}
          />
          <input
            className="input"
            type="date"
            aria-label="Task due date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
          {/* Enter adds: a form with several fields needs a submit control for that. */}
          <button type="submit" className="bz-sr" tabIndex={-1}>
            Add task
          </button>
        </form>
      ) : null}
    </>
  );
}

/** The names mentioned in a body, from the `@Name` text the picker inserted. */
export function mentionsIn(body: string, members: Member[]): string[] {
  return namedIn(
    body,
    members.map((m) => ({ user_id: m.user_id, name: m.display_name || m.email })),
  );
}

function Discussion({ org, job }: { org: Org; job: Job }) {
  const userId = useSession().user?.id;
  const members = useMembers(org.id);
  const key = keys.of(org.id, "discussion", job.id);
  const comments = useQuery({
    queryKey: key,
    queryFn: () => unwrap(production.discussion.list(org.id, job.id)),
  });
  const action = useAction(key);
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<JobComment | null>(null);
  const staff = (members.data ?? []).filter(
    (m) => m.status === "active" && m.role !== "guest" && m.user_id !== userId,
  );
  const typed = /(?:^|\s)@([^@\n]{0,30})$/.exec(body)?.[1]?.toLowerCase();
  const suggestions =
    typed === undefined
      ? []
      : staff
          .filter((m) => (m.display_name || m.email).toLowerCase().startsWith(typed))
          .slice(0, 5);
  const mention = (m: Member) =>
    setBody((b) => b.replace(/@[^@\n]{0,30}$/, `@${m.display_name || m.email} `));

  return (
    <>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <Load query={comments}>
        {(list) =>
          list.length === 0 ? (
            <p className="hint">No messages</p>
          ) : (
            <ul className="bz-list">
              {list.map((c) => (
                <li key={c.id} className="bz-item">
                  <small>
                    {memberName(members.data, c.author_id)} · {formatDate(c.created_at)}
                    {c.edited_at ? " · edited" : ""}
                  </small>
                  {editing?.id === c.id ? (
                    <div className="bz-form">
                      <textarea
                        className="input textarea"
                        aria-label="Edit comment"
                        value={editing.body}
                        onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                      />
                      <div className="bz-row">
                        <Button
                          onPress={async () => {
                            const done = await action.run(() =>
                              production.discussion.edit(
                                org.id,
                                job.id,
                                c.id,
                                editing.body,
                                mentionsIn(editing.body, staff),
                              ),
                            );
                            if (done) setEditing(null);
                          }}
                        >
                          Save
                        </Button>
                        <Button variant="ghost" onPress={() => setEditing(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="bz-pre">{c.deleted_at ? <em>Comment removed</em> : c.body}</p>
                  )}
                  {c.author_id === userId && !c.deleted_at && editing?.id !== c.id ? (
                    <More label="Comment actions">
                      <MenuItem id="edit" onAction={() => setEditing(c)}>
                        Edit
                      </MenuItem>
                      <MenuItem
                        id="remove"
                        onAction={() =>
                          void action.run(() => production.discussion.remove(org.id, job.id, c.id))
                        }
                      >
                        Remove
                      </MenuItem>
                    </More>
                  ) : null}
                </li>
              ))}
            </ul>
          )
        }
      </Load>
      <form
        className="bz-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!body.trim()) return;
          const sent = await action.run(() =>
            production.discussion.add(org.id, job.id, body.trim(), mentionsIn(body, staff)),
          );
          if (sent) setBody("");
        }}
      >
        <textarea
          className="input textarea"
          aria-label="Write to the team"
          placeholder="Message, @ to mention"
          value={body}
          maxLength={5000}
          onChange={(e) => setBody(e.target.value)}
        />
        {suggestions.length ? (
          <fieldset className="bz-fieldset bz-row">
            <legend>People to mention</legend>
            {suggestions.map((m) => (
              <Button key={m.user_id} onPress={() => mention(m)}>
                @{m.display_name || m.email}
              </Button>
            ))}
          </fieldset>
        ) : null}
        {body.trim() ? (
          <div className="bz-row">
            <Button type="submit" variant="primary" isDisabled={action.busy}>
              Post
            </Button>
          </div>
        ) : null}
      </form>
    </>
  );
}

function ProjectPanel({ org, job, editable }: { org: Org; job: Job; editable: boolean }) {
  const projects = useOrgProjects(org.id);
  const action = useAction(keys.org(org.id));
  const [kind, setKind] = useState<ProjectKind>("website");
  const [link, setLink] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const project = projects.data?.find((p) => p.id === job.project_id);
  const available = (projects.data ?? []).filter((p) => p.workspace_id === job.workspace_id);

  const open = async () => {
    if (!job.project_id) return;
    setOpening(true);
    setNotice(null);
    const { prepareProject } = await import("../projects/open.ts");
    const r = await prepareProject(job.project_id, editable);
    setOpening(false);
    if (r.ok) r.open();
    else setNotice(r.message);
  };

  if (job.project_id)
    return (
      <>
        {notice ? <Notice tone="error">{notice}</Notice> : null}
        <div className="bz-row">
          <strong>{project?.name ?? "Project"}</strong>
          <Button isDisabled={opening} onPress={() => void open()}>
            {editable ? "Open in Studio" : "View in Studio"}
          </Button>
          {editable ? (
            <Button
              variant="ghost"
              onPress={() =>
                void action.run(() =>
                  production.jobs.update(org.id, job.id, {
                    version: job.version,
                    project_id: null,
                  }),
                )
              }
            >
              Unlink
            </Button>
          ) : null}
        </div>
      </>
    );
  if (!editable) return <p className="hint">No project</p>;
  return (
    <>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <div className="bz-inline">
        <Select
          hideLabel
          label="Kind of project"
          value={kind}
          onChange={(v) => setKind(v as ProjectKind)}
          options={PROJECT_KINDS}
        />
        <Button
          isDisabled={action.busy}
          onPress={() =>
            void action.run(() =>
              production.jobs.project(org.id, job.id, {
                kind,
                name: job.title,
              }),
            )
          }
        >
          Create project
        </Button>
      </div>
      {available.length ? (
        <div className="bz-inline">
          <Select
            hideLabel
            label="Existing project"
            value={link}
            onChange={setLink}
            options={[
              { value: "", label: "Or link an existing one…" },
              ...available.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <Button
            isDisabled={!link || action.busy}
            onPress={() =>
              void action.run(() =>
                production.jobs.update(org.id, job.id, { version: job.version, project_id: link }),
              )
            }
          >
            Link
          </Button>
        </div>
      ) : null}
    </>
  );
}

export default function JobPage({ org, jobId }: { org: Org; jobId: string }) {
  const workspaces = useWorkspaces(org.id);
  const members = useMembers(org.id);
  const activity = useActivity(org.id);
  const job = useQuery({
    queryKey: keys.of(org.id, "job", jobId),
    queryFn: () => unwrap(production.jobs.get(org.id, jobId)),
  });
  const brief = useQuery({
    queryKey: keys.of(org.id, "job", jobId, "brief"),
    queryFn: () => unwrap(production.jobs.brief(org.id, jobId)),
  });
  const reviews = useQuery({
    queryKey: keys.of(org.id, "reviews", { job_id: jobId }),
    queryFn: () => unwrap(production.reviews.list(org.id, { job_id: jobId })),
  });
  const deliveries = useQuery({
    queryKey: keys.of(org.id, "deliveries", "all"),
    queryFn: () => unwrap(production.deliveries.list(org.id, { limit: 100 })),
  });
  const [editing, setEditing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [delivering, setDelivering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Load query={job}>
      {(j) => {
        const editable = canEdit(workspaces.data, j.workspace_id);
        const mine = deliveries.data?.items.filter((d) => d.job_id === j.id) ?? [];
        const history = (activity.data?.items ?? []).filter((a) => a.object_id === j.id);
        const workspace = workspaces.data?.find((w) => w.id === j.workspace_id);
        return (
          <Page
            title={j.title}
            back={{ href: href(org.id, "production"), label: "Production" }}
            context={workspace?.name}
            actions={
              <>
                <MoveStatus org={org} job={j} disabled={!editable} onError={setError} />
                {editable ? <Button onPress={() => setEditing(true)}>Edit job</Button> : null}
              </>
            }
          >
            {error ? <Notice tone="error">{error}</Notice> : null}
            <div className="bz-cols">
              <div>
                <Load query={brief}>
                  {(b) => (
                    <BriefPanel
                      value={b.content}
                      editable={editable}
                      onSave={async (content) => {
                        const saved = await production.jobs.putBrief(org.id, j.id, content);
                        if (!saved.ok) return errorMessage(saved.error);
                        await brief.refetch();
                        return null;
                      }}
                    />
                  )}
                </Load>
                <Section title="Checklist">
                  <Checklist org={org} job={j} editable={editable} />
                </Section>
                <Section title="Discussion (team only)">
                  <Discussion org={org} job={j} />
                </Section>
                <Section title="Activity">
                  {history.length === 0 ? (
                    <p className="hint">No activity</p>
                  ) : (
                    <ul className="bz-feed">
                      {history.map((a) => (
                        <li key={a.id}>
                          <span>{activityText(a, members.data)}</span>
                          <time dateTime={a.created_at}>{formatDate(a.created_at)}</time>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
              </div>
              <aside className="bz-pane" aria-label="Job details">
                <dl className="bz-facts">
                  <dt>Priority</dt>
                  <dd>{PRIORITY_LABEL[j.priority]}</dd>
                  {j.due_date ? (
                    <>
                      <dt>Due</dt>
                      <dd>{shortDay(j.due_date)}</dd>
                    </>
                  ) : null}
                  {j.assignee_ids?.length ? (
                    <>
                      <dt>Assigned to</dt>
                      <dd>{j.assignee_ids.map((id) => memberName(members.data, id)).join(", ")}</dd>
                    </>
                  ) : null}
                  {j.stakeholder_ids?.length ? (
                    <>
                      <dt>Stakeholders</dt>
                      <dd>
                        {j.stakeholder_ids.map((id) => memberName(members.data, id)).join(", ")}
                      </dd>
                    </>
                  ) : null}
                  {workspace?.client_id && atLeast(org.role, "viewer") ? (
                    <>
                      <dt>Client</dt>
                      <dd>
                        <a href={href(org.id, "clients", workspace.client_id)}>Client record</a>
                      </dd>
                    </>
                  ) : null}
                  {j.description ? (
                    <>
                      <dt>Description</dt>
                      <dd className="bz-pre">{j.description}</dd>
                    </>
                  ) : null}
                </dl>
                <Section title="Project">
                  <ProjectPanel org={org} job={j} editable={editable} />
                </Section>
                <Section
                  title="Reviews"
                  actions={
                    editable && j.project_id ? (
                      <Button onPress={() => setStarting(true)}>Start review</Button>
                    ) : null
                  }
                >
                  <Load query={reviews}>
                    {(page) => (
                      <ul className="bz-grants">
                        {page.items.map((r) => (
                          <li key={r.id}>
                            <span>
                              <a href={href(org.id, "reviews", r.id)}>{r.title}</a>
                              <small>
                                Round {r.round} · {REVIEW_STATUS[r.status]}
                              </small>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Load>
                </Section>
                <Section
                  title="Deliveries"
                  actions={
                    editable ? (
                      <Button onPress={() => setDelivering(true)}>New delivery</Button>
                    ) : null
                  }
                >
                  <ul className="bz-grants">
                    {mine.map((d) => (
                      <li key={d.id}>
                        <span>
                          <a href={href(org.id, "deliveries", d.id)}>{d.title}</a>
                          <small>{d.status === "sent" ? "Sent" : "Not sent"}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                </Section>
              </aside>
            </div>
            {editing ? (
              <EditJob
                org={org}
                job={j}
                members={members.data ?? []}
                onClose={() => setEditing(false)}
              />
            ) : null}
            <Suspense fallback={null}>
              {starting && j.project_id ? (
                <StartReview
                  org={org}
                  projectId={j.project_id}
                  jobId={j.id}
                  defaultTitle={j.title}
                  onClose={() => setStarting(false)}
                  onStarted={(id) => go(org.id, "reviews", id)}
                />
              ) : null}
              {delivering ? (
                <NewDelivery org={org} job={j} onClose={() => setDelivering(false)} />
              ) : null}
            </Suspense>
          </Page>
        );
      }}
    </Load>
  );
}
