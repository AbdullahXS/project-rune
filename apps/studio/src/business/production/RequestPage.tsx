import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { useSession } from "../../sync/hooks.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { saveBlob } from "../parts.tsx";
import { keys, production, unwrap, useAction, useWorkspaces } from "../query.ts";
import { go, href } from "../route.ts";
import { FormDialog, formatBytes, Load, Notice, Page, Section } from "../ui.tsx";
import { canEdit, isStaff, PRIORITY_LABEL, shortDay } from "../work.ts";
import { BriefPanel } from "./brief.tsx";
import { REQUEST_STATUS } from "./Requests.tsx";

export default function RequestPage({ org, requestId }: { org: Org; requestId: string }) {
  const userId = useSession().user?.id;
  const workspaces = useWorkspaces(org.id);
  const request = useQuery({
    queryKey: keys.of(org.id, "request", requestId),
    queryFn: () => unwrap(production.requests.get(org.id, requestId)),
  });
  const brief = useQuery({
    queryKey: keys.of(org.id, "request", requestId, "brief"),
    queryFn: () => unwrap(production.requests.brief(org.id, requestId)),
  });
  const files = useQuery({
    queryKey: keys.of(org.id, "request", requestId, "files"),
    queryFn: () => unwrap(production.requests.attachments(org.id, requestId)),
  });
  const action = useAction(keys.org(org.id));
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  return (
    <Load query={request}>
      {(r) => {
        const open = r.status === "submitted";
        const author = r.created_by === userId;
        const triage = isStaff(org) && canEdit(workspaces.data, r.workspace_id);
        const editable = open && (author || triage);
        return (
          <Page
            title={r.title}
            back={{ href: href(org.id, "production", "requests"), label: "Requests" }}
            context={REQUEST_STATUS[r.status]}
            actions={
              open ? (
                <>
                  {author || triage ? (
                    <Button
                      variant="ghost"
                      onPress={() =>
                        void action.run(() => production.requests.withdraw(org.id, r.id))
                      }
                    >
                      Withdraw
                    </Button>
                  ) : null}
                  {triage ? (
                    <>
                      <Button onPress={() => setDeclining(true)}>Decline</Button>
                      <Button
                        variant="primary"
                        isDisabled={action.busy}
                        onPress={async () => {
                          const made = await action.run(() =>
                            production.requests.accept(org.id, r.id),
                          );
                          if (made) go(org.id, "production", made.data.id);
                        }}
                      >
                        Accept
                      </Button>
                    </>
                  ) : null}
                </>
              ) : r.job_id && isStaff(org) ? (
                <a className="btn" href={href(org.id, "production", r.job_id)}>
                  Open the job
                </a>
              ) : null
            }
          >
            {action.error ? <Notice tone="error">{action.error}</Notice> : null}
            {r.status === "declined" ? <Notice>Declined: {r.decline_reason}</Notice> : null}
            <dl className="bz-facts">
              <dt>Workspace</dt>
              <dd>{workspaces.data?.find((w) => w.id === r.workspace_id)?.name}</dd>
              {r.category ? (
                <>
                  <dt>Category</dt>
                  <dd>{r.category}</dd>
                </>
              ) : null}
              <dt>Priority</dt>
              <dd>{PRIORITY_LABEL[r.priority]}</dd>
              {r.wanted_by ? (
                <>
                  <dt>Wanted by</dt>
                  <dd>{shortDay(r.wanted_by)}</dd>
                </>
              ) : null}
              {r.description ? (
                <>
                  <dt>Details</dt>
                  <dd className="bz-pre">{r.description}</dd>
                </>
              ) : null}
            </dl>
            <Load query={brief}>
              {(b) => (
                <BriefPanel
                  value={b.content}
                  editable={editable}
                  onSave={async (content) => {
                    const saved = await production.requests.putBrief(org.id, r.id, content);
                    if (!saved.ok) return errorMessage(saved.error);
                    await brief.refetch();
                    return null;
                  }}
                />
              )}
            </Load>
            <Section
              title="Attachments"
              actions={
                editable ? (
                  <Button onPress={() => picker.current?.click()}>Attach a file</Button>
                ) : null
              }
            >
              <input
                ref={picker}
                type="file"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) await action.run(() => production.requests.attach(org.id, r.id, file));
                }}
              />
              <Load query={files}>
                {(list) =>
                  list.length === 0 ? (
                    <p className="hint">No files attached.</p>
                  ) : (
                    <ul className="bz-grants">
                      {list.map((f) => (
                        <li key={f.id}>
                          <span>
                            {f.filename}
                            <small>{formatBytes(f.bytes)}</small>
                          </span>
                          <Button
                            variant="ghost"
                            aria-label={`Download ${f.filename}`}
                            onPress={async () => {
                              const got = await production.requests.attachment(org.id, r.id, f.id);
                              if (got.ok) await saveBlob(got.data, f.filename);
                            }}
                          >
                            Download
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )
                }
              </Load>
            </Section>
            {declining ? (
              <FormDialog
                title={`Decline “${r.title}”`}
                submitLabel="Decline request"
                danger
                onClose={() => setDeclining(false)}
                canSubmit={Boolean(reason.trim())}
                onSubmit={async () => {
                  const res = await production.requests.decline(org.id, r.id, reason.trim());
                  if (!res.ok) return errorMessage(res.error);
                  await action.run(async () => res);
                  return null;
                }}
              >
                <TextField
                  label="Reason (the requester sees it)"
                  multiline
                  value={reason}
                  onChange={setReason}
                  autoFocus
                  maxLength={2000}
                />
              </FormDialog>
            ) : null}
          </Page>
        );
      }}
    </Load>
  );
}
