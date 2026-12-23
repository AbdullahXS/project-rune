import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { BriefContent, BriefTemplate, Priority } from "../../api/production.ts";
import { Button, Dialog, TextField } from "../../ui/primitives.tsx";
import { Field } from "../parts.tsx";
import { atLeast } from "../permissions.ts";
import { keys, production, unwrap, useAction, useWorkspaces } from "../query.ts";
import { go, href } from "../route.ts";
import { Empty, Failed, FormDialog, formatDate, Load, Loading, Notice, Select } from "../ui.tsx";
import { PRIORITIES, PRIORITY_LABEL, shortDay } from "../work.ts";
import { BriefFields, cleanBrief, isEmptyBrief } from "./brief.tsx";

export const REQUEST_STATUS = {
  submitted: "Waiting",
  accepted: "Accepted",
  declined: "Declined",
  withdrawn: "Withdrawn",
} as const;

const CATEGORIES = ["Website", "Social", "Print", "Presentation", "Brand", "Product UI", "Video"];

export const useTemplates = (orgId: string) =>
  useQuery({
    queryKey: keys.of(orgId, "templates"),
    queryFn: () => unwrap(production.templates.list(orgId)),
  });

function NewRequest({ org, onClose }: { org: Org; onClose: () => void }) {
  const workspaces = useWorkspaces(org.id);
  const templates = useTemplates(org.id);
  const client = useQueryClient();
  // Raising a request needs comment access or better.
  const options = (workspaces.data ?? []).filter((w) => !w.archived_at && w.level !== "view");
  const [chosen, setChosen] = useState("");
  const workspaceId = chosen || options[0]?.id || "";
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [priority, setPriority] = useState("normal");
  const [wanted, setWanted] = useState("");
  const [description, setDescription] = useState("");
  const [template, setTemplate] = useState("");
  const [brief, setBrief] = useState<BriefContent>({});
  const [files, setFiles] = useState<File[]>([]);
  /** Set once the request exists, so a failed attachment is retried without a second request. */
  const [made, setMade] = useState<string | null>(null);

  return (
    <FormDialog
      title="New request"
      submitLabel={made ? "Upload remaining files" : "Send request"}
      onClose={onClose}
      canSubmit={Boolean(title.trim() && workspaceId)}
      onSubmit={async () => {
        let id = made;
        if (!id) {
          const content = cleanBrief(brief);
          const r = await production.requests.create(org.id, {
            workspace_id: workspaceId,
            title: title.trim(),
            category: category.trim(),
            priority: priority as Priority,
            wanted_by: wanted || null,
            description,
            brief: isEmptyBrief(content) ? null : (content as never),
          });
          if (!r.ok) return errorMessage(r.error);
          id = r.data.id;
          setMade(id);
        }
        let left = files;
        for (const file of files) {
          const up = await production.requests.attach(org.id, id, file);
          if (!up.ok) {
            setFiles(left);
            return `The request was sent, but ${file.name} wasn't attached: ${errorMessage(up.error)}`;
          }
          left = left.filter((f) => f !== file);
        }
        await client.invalidateQueries({ queryKey: keys.org(org.id) });
        go(org.id, "production", `request-${id}`);
        return null;
      }}
    >
      {options.length === 0 && workspaces.data ? (
        <Notice tone="error">You need comment access to a workspace to raise a request.</Notice>
      ) : null}
      <TextField
        label="What do you need?"
        value={title}
        onChange={setTitle}
        autoFocus
        maxLength={200}
      />
      <Select
        label="Workspace"
        value={workspaceId}
        onChange={setChosen}
        options={options.map((w) => ({ value: w.id, label: w.name }))}
      />
      <Field
        label="Category"
        type="text"
        value={category}
        onChange={setCategory}
        list="bz-cats"
        maxLength={80}
      />
      <datalist id="bz-cats">
        {CATEGORIES.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <Select label="Priority" value={priority} onChange={setPriority} options={PRIORITIES} />
      <Field label="Wanted by" value={wanted} onChange={setWanted} />
      <TextField
        label="Details"
        multiline
        value={description}
        onChange={setDescription}
        maxLength={5000}
      />
      {templates.data?.length ? (
        <Select
          label="Brief template"
          value={template}
          onChange={(id) => {
            setTemplate(id);
            const found = templates.data.find((t) => t.id === id);
            if (found) setBrief(found.content);
          }}
          options={[
            { value: "", label: "Start blank" },
            ...templates.data.map((t) => ({ value: t.id, label: t.name })),
          ]}
        />
      ) : null}
      <details className="bz-details">
        <summary>Creative brief</summary>
        <BriefFields value={brief} onChange={setBrief} />
      </details>
      <label className="field">
        <span className="field-label">Attachments</span>
        <input type="file" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />
      </label>
    </FormDialog>
  );
}

function TemplateEditor({
  org,
  item,
  onClose,
}: {
  org: Org;
  item: BriefTemplate | null;
  onClose: () => void;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [brief, setBrief] = useState<BriefContent>(item?.content ?? {});
  const save = useAction(keys.of(org.id, "templates"));
  return (
    <FormDialog
      title={item ? "Edit template" : "New brief template"}
      submitLabel="Save template"
      onClose={onClose}
      canSubmit={Boolean(name.trim())}
      onSubmit={async () => {
        const r = item
          ? await production.templates.update(org.id, item.id, name.trim(), cleanBrief(brief))
          : await production.templates.create(org.id, name.trim(), cleanBrief(brief));
        if (!r.ok) return errorMessage(r.error);
        await save.run(async () => r);
        return null;
      }}
    >
      <TextField label="Template name" value={name} onChange={setName} autoFocus maxLength={200} />
      <BriefFields value={brief} onChange={setBrief} />
    </FormDialog>
  );
}

function Templates({ org, onClose }: { org: Org; onClose: () => void }) {
  const query = useTemplates(org.id);
  const [editing, setEditing] = useState<BriefTemplate | null | undefined>(undefined);
  const action = useAction(keys.of(org.id, "templates"));
  if (editing !== undefined)
    return <TemplateEditor org={org} item={editing} onClose={() => setEditing(undefined)} />;
  return (
    <Dialog title="Brief templates" isOpen onOpenChange={(o) => !o && onClose()}>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <Load query={query}>
        {(list) =>
          list.length === 0 ? (
            <p className="hint">Save the questions you always ask as a template.</p>
          ) : (
            <ul className="bz-grants">
              {list.map((t) => (
                <li key={t.id}>
                  <span>{t.name}</span>
                  <Button
                    variant="ghost"
                    aria-label={`Edit ${t.name}`}
                    onPress={() => setEditing(t)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={`Delete ${t.name}`}
                    onPress={() => void action.run(() => production.templates.remove(org.id, t.id))}
                  >
                    Delete
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </Load>
      <div className="dialog-actions">
        <Button onPress={() => setEditing(null)}>New template</Button>
        <Button variant="primary" onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}

export default function Requests({ org }: { org: Org }) {
  const [status, setStatus] = useState("submitted");
  const [creating, setCreating] = useState(false);
  const [templates, setTemplates] = useState(false);
  const workspaces = useWorkspaces(org.id);
  const mayRaise = (workspaces.data ?? []).some((w) => !w.archived_at && w.level !== "view");
  const query = useInfiniteQuery({
    queryKey: keys.of(org.id, "requests", status),
    queryFn: ({ pageParam }) =>
      unwrap(
        production.requests.list(org.id, {
          ...(status && { status: status as keyof typeof REQUEST_STATUS }),
          ...(pageParam && { cursor: pageParam }),
        }),
      ),
    initialPageParam: "",
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
  const items = query.data?.pages.flatMap((p) => p.items);

  return (
    <>
      <div className="bz-filters">
        <Select
          hideLabel
          label="Request status"
          value={status}
          onChange={setStatus}
          options={[
            ...Object.entries(REQUEST_STATUS).map(([value, label]) => ({ value, label })),
            { value: "", label: "All requests" },
          ]}
        />
        {atLeast(org.role, "creator") ? (
          <Button onPress={() => setTemplates(true)}>Brief templates</Button>
        ) : null}
        {mayRaise ? (
          <Button variant="primary" onPress={() => setCreating(true)}>
            New request
          </Button>
        ) : null}
      </div>
      {!items ? (
        query.error ? (
          <Failed error={query.error} retry={() => void query.refetch()} />
        ) : (
          <Loading />
        )
      ) : items.length === 0 ? (
        <Empty
          title={status === "submitted" ? "Nothing waiting" : "No requests here"}
          action={mayRaise ? <Button onPress={() => setCreating(true)}>New request</Button> : null}
        >
          {mayRaise
            ? "A request describes what is needed; accepting it creates the job."
            : "Requests you are allowed to see appear here."}
        </Empty>
      ) : (
        <table className="bz-table">
          <thead>
            <tr>
              <th scope="col">Request</th>
              <th scope="col" className="bz-wide">
                Wanted by
              </th>
              <th scope="col" className="bz-wide">
                Priority
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <tr key={r.id}>
                <td>
                  <a className="bz-primary" href={href(org.id, "production", `request-${r.id}`)}>
                    {r.title}
                  </a>
                  <small>
                    {[
                      workspaces.data?.find((w) => w.id === r.workspace_id)?.name,
                      r.category,
                      `sent ${formatDate(r.created_at)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </td>
                <td className="bz-wide">{shortDay(r.wanted_by)}</td>
                <td className="bz-wide">{PRIORITY_LABEL[r.priority]}</td>
                <td>{REQUEST_STATUS[r.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {query.hasNextPage ? (
        <div className="bz-more">
          <Button onPress={() => void query.fetchNextPage()}>Load more</Button>
        </div>
      ) : null}
      {creating ? <NewRequest org={org} onClose={() => setCreating(false)} /> : null}
      {templates ? <Templates org={org} onClose={() => setTemplates(false)} /> : null}
    </>
  );
}
