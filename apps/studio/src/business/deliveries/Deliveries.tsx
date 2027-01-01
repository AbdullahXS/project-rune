/** Deliveries: assemble approved files, send them, and see what the recipient did. */

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { localChosen } from "../../api/local.ts";
import { errorMessage } from "../../api/messages.ts";
import type { DeliveryDetail } from "../../api/production.ts";
import { useLive } from "../../sync/presence.ts";
import { Button, Dialog, MenuItem, Segmented, TextField } from "../../ui/primitives.tsx";
import { FirstWorkspace } from "../clients/Workspaces.tsx";
import { useIntegrations } from "../integrations/Connections.tsx";
import type { SectionProps } from "../nav.ts";
import { IssuedLinks, saveBlob } from "../parts.tsx";
import { atLeast, editableWorkspaces } from "../permissions.ts";
import {
  endpoints,
  keys,
  production,
  unwrap,
  useAction,
  useMembers,
  useWorkspaces,
} from "../query.ts";
import { go, href } from "../route.ts";
import {
  Check,
  ConfirmDialog,
  Empty,
  Failed,
  FormDialog,
  formatBytes,
  formatDate,
  Load,
  Loading,
  More,
  Notice,
  Page,
  Section,
  Select,
  Tools,
} from "../ui.tsx";
import { canEdit, memberName, parsePeople } from "../work.ts";
import AddFiles from "./AddFiles.tsx";
import { Contains } from "./Contains.tsx";
import { DeliveredFiles } from "./Files.tsx";
import { LicenceNote, openLicences, SendingAnyway } from "./Licences.tsx";
import { MakeAgain } from "./MakeAgain.tsx";
import NewDelivery from "./NewDelivery.tsx";
import { OutOfDate } from "./OutOfDate.tsx";
import { Sharing } from "./Sharing.tsx";
import { Thumb } from "./Thumb.tsx";
import { WhichFile } from "./WhichFile.tsx";

export const STATUS = { draft: "Draft", ready: "Ready to send", sent: "Sent" } as const;

import { type Manifest, readManifest } from "./manifest.ts";

const approval = (status: string | null) =>
  status === "approved"
    ? "Approved"
    : status === "changed"
      ? "Changed since approval"
      : "Not approved";

/** How a sent file stands against the design now. */
function Standing({
  item,
  onIntended,
}: {
  item: DeliveryDetail["items"][number];
  onIntended: ((intended: boolean) => void) | undefined;
}) {
  if (item.state === "replaced") return <small>Replaced</small>;
  if (item.state !== "changed") return null;
  return (
    <small>
      <strong>{item.intended ? "Kept as sent" : "Out of date"}</strong>
      {item.intended
        ? null
        : item.changes.slice(0, 3).map((c, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a list that is only read
            <span key={n}>
              {" · "}
              {c.from_value} → {c.to_value ?? "removed"}
            </span>
          ))}
      {!item.intended && item.changes.length > 3 ? ` · ${item.changes.length - 3} more` : null}
      {onIntended ? (
        <Button
          variant="ghost"
          aria-label={`${item.intended ? "Show changes of" : "Intended:"} ${item.name}`}
          onPress={() => onIntended(!item.intended)}
        >
          {item.intended ? "Undo" : "Intended"}
        </Button>
      ) : null}
    </small>
  );
}

function ManifestView({ manifest }: { manifest: Manifest }) {
  return (
    <>
      <p className="hint">
        From {manifest.from}
        {manifest.client ? ` for ${manifest.client}` : ""}.
      </p>
      <div className="bz-scroll">
        <table className="bz-table">
          <thead>
            <tr>
              <th scope="col">File name</th>
              <th scope="col">Format</th>
              <th scope="col">Dimensions</th>
              <th scope="col">Project</th>
              <th scope="col">Approval</th>
              <th scope="col">Delivered</th>
            </tr>
          </thead>
          <tbody>
            {manifest.files.map((f) => (
              <tr key={f.path}>
                <td>{f.path}</td>
                <td>{f.format.toUpperCase()}</td>
                <td>{f.width && f.height ? `${f.width} × ${f.height}` : null}</td>
                <td>{f.project}</td>
                <td>
                  {approval(f.approval_status)}
                  {f.approved_round ? ` (round ${f.approved_round})` : ""}
                </td>
                <td>{formatDate(manifest.delivered_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SendDialog({
  org,
  delivery,
  onClose,
  onSent,
}: {
  org: Org;
  delivery: DeliveryDetail;
  onClose: () => void;
  onSent: (links: { who: string; token: string; emailed: boolean }[]) => void;
}) {
  const [who, setWho] = useState("");
  const [reason, setReason] = useState("");
  const [days, setDays] = useState("30");
  const [oldLinks, setOldLinks] = useState(true);
  const action = useAction(keys.org(org.id));
  const unapproved = delivery.items.filter((i) => i.approval_status !== "approved");
  const manager = atLeast(org.role, "manager");
  const asks = unapproved.length > 0 || openLicences(delivery.items).length > 0;
  const { people, bad } = parsePeople(who);
  // Nobody else can open a link to this computer: there the files are handed over by hand.
  const links = !localChosen();
  if (unapproved.length && !manager)
    return (
      <Dialog title="Approval needed" isOpen onOpenChange={(o) => !o && onClose()}>
        <p>
          {unapproved.length} {unapproved.length === 1 ? "file is" : "files are"} not approved. A
          manager can send anyway, with a reason.
        </p>
        <div className="dialog-actions">
          <Button onPress={onClose}>Close</Button>
        </div>
      </Dialog>
    );
  return (
    <FormDialog
      title={links ? "Send delivery" : "Mark as sent"}
      submitLabel={
        !links
          ? asks
            ? "Mark as sent anyway"
            : "Mark as sent"
          : unapproved.length
            ? "Send unapproved work"
            : asks
              ? "Send anyway"
              : "Send"
      }
      danger={asks}
      onClose={onClose}
      canSubmit={bad.length === 0 && (!asks || reason.trim().length > 0)}
      onSubmit={async () => {
        const r = await production.deliveries.send(org.id, delivery.id, {
          recipients: people,
          override_reason: reason.trim(),
          link_expires_in_days: Number(days),
          old_links: oldLinks,
        });
        if (!r.ok) return errorMessage(r.error);
        await action.run(async () => r);
        onSent(
          r.data.links.map((l) => ({
            who: l.recipient_email,
            token: l.token,
            emailed: l.email_queued,
          })),
        );
        return null;
      }}
    >
      <SendingAnyway
        items={delivery.items}
        unapproved={unapproved.length}
        reason={reason}
        onReason={setReason}
      />
      {asks ? null : <p>Every file is approved. A sent delivery can't be changed.</p>}
      {links ? (
        <>
          <TextField
            label="Recipients (Name <email>, one per line)"
            multiline
            value={who}
            onChange={setWho}
          />
          {bad.length ? (
            <p className="field-error">Not an email address: {bad.join(", ")}</p>
          ) : null}
          <Select
            label="Links work for"
            value={days}
            onChange={setDays}
            options={["7", "14", "30", "90"].map((d) => ({ value: d, label: `${d} days` }))}
          />
          {delivery.replaces_id ? (
            <Check label="Old links open this version" checked={oldLinks} onChange={setOldLinks} />
          ) : null}
        </>
      ) : (
        <p>Then download all files here and hand them over yourself.</p>
      )}
    </FormDialog>
  );
}

/** What the reason was given for. */
const sentAnyway = (d: DeliveryDetail) =>
  d.items.every((i) => i.approval_status === "approved")
    ? "Sent with open licences"
    : "Sent without full approval";

const EVENT: Record<string, string> = {
  created: "Created",
  sent: "Sent",
  downloaded: "Downloaded",
  archive_downloaded: "Downloaded everything",
  received: "Confirmed receipt",
  receipt: "Confirmed receipt",
  override: "Sent without full approval",
  licences: "Sent with open licences",
};

function DeliveryPage({ org, deliveryId }: { org: Org; deliveryId: string }) {
  const workspaces = useWorkspaces(org.id);
  const members = useMembers(org.id);
  const key = keys.of(org.id, "delivery", deliveryId);
  const live = useLive();
  const delivery = useQuery({
    queryKey: key,
    queryFn: () => unwrap(production.deliveries.get(org.id, deliveryId)),
    // The download bundle is packed by the worker after sending.
    refetchInterval: (q) =>
      !live && q.state.data?.status === "sent" && !q.state.data.archive_ready ? 2000 : false,
  });
  const action = useAction(key, keys.of(org.id, "deliveries"));
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [exported, setExported] = useState(false);
  const connections = useIntegrations(org.id, atLeast(org.role, "admin"));
  const s3 = connections.data?.some((c) => c.kind === "s3_export" && c.enabled);
  const [links, setLinks] = useState<{ who: string; token: string; emailed: boolean }[] | null>(
    null,
  );

  return (
    <Load query={delivery}>
      {(d) => {
        const manifest = readManifest(d.manifest);
        const manage = canEdit(workspaces.data, d.workspace_id);
        const sent = d.status === "sent";
        const projects = [...new Set(d.items.flatMap((i) => (i.project_id ? [i.project_id] : [])))];
        return (
          <Page
            title={d.title}
            back={{ href: href(org.id, "deliveries"), label: "Deliveries" }}
            context={
              <>
                {STATUS[d.status]}
                {d.sent_at ? ` ${formatDate(d.sent_at)}` : ""}
                {d.job_id ? (
                  <>
                    {" · "}
                    <a href={href(org.id, "production", d.job_id)}>Job</a>
                  </>
                ) : null}
              </>
            }
            actions={
              <>
                {manage && !sent ? (
                  <>
                    <More label="More">
                      <MenuItem id="delete" onAction={() => setRemoving(true)}>
                        Delete
                      </MenuItem>
                    </More>
                    <Button
                      isDisabled={action.busy || d.items.length === 0}
                      variant={d.status === "draft" ? "primary" : "default"}
                      onPress={() =>
                        void action.run(() => production.deliveries.ready(org.id, d.id))
                      }
                    >
                      Mark ready
                    </Button>
                    {d.status === "ready" ? (
                      <Button variant="primary" onPress={() => setSending(true)}>
                        {localChosen() ? "Mark as sent…" : "Send…"}
                      </Button>
                    ) : null}
                  </>
                ) : null}
                {sent && manage && d.items.some((i) => i.remakable) ? (
                  <MakeAgain org={org} delivery={d} />
                ) : null}
                {sent && manage && !d.replaced_by ? (
                  <Button
                    isDisabled={action.busy}
                    onPress={async () => {
                      const made = await action.run(() =>
                        production.deliveries.create(org.id, {
                          title: d.title,
                          message: d.message,
                          workspace_id: d.workspace_id,
                          job_id: d.job_id,
                          naming_pattern: d.naming_pattern,
                          folder_pattern: d.folder_pattern,
                          replaces_id: d.id,
                        }),
                      );
                      if (made) go(org.id, "deliveries", made.data.id);
                    }}
                  >
                    New version
                  </Button>
                ) : null}
                {sent && s3 ? (
                  <Button
                    isDisabled={action.busy || !d.archive_ready}
                    onPress={async () => {
                      const queued = await action.run(() =>
                        endpoints.integrations.exportDelivery(org.id, d.id),
                      );
                      if (queued) setExported(true);
                    }}
                  >
                    Copy to S3
                  </Button>
                ) : null}
                {sent ? (
                  <Button
                    isDisabled={!d.archive_ready}
                    onPress={async () => {
                      const got = await production.deliveries.archive(org.id, d.id);
                      if (got.ok) await saveBlob(got.data, `${d.title}.zip`);
                      else await action.run(async () => got);
                    }}
                  >
                    {d.archive_ready ? "Download all" : "Packing…"}
                  </Button>
                ) : null}
              </>
            }
          >
            <div className="bz-cols">
              <div>
                {action.error ? <Notice tone="error">{action.error}</Notice> : null}
                {exported ? <Notice>Queued for S3.</Notice> : null}
                {d.replaced_by ? (
                  <Notice>
                    Replaced on {formatDate(d.replaced_by.sent_at)} by{" "}
                    <a href={href(org.id, "deliveries", d.replaced_by.id)}>{d.replaced_by.title}</a>
                  </Notice>
                ) : null}
                {d.override_reason ? (
                  <Notice tone="error">
                    {sentAnyway(d)}: {d.override_reason}
                  </Notice>
                ) : null}
                {d.message ? <p className="bz-pre">{d.message}</p> : null}
                {d.missing.length ? (
                  <Notice>
                    Still to be made again: {d.missing.map((m) => m.name).join(", ")}.{" "}
                    <a href={href(org.id, "deliveries", "outdated")}>Continue</a>
                  </Notice>
                ) : null}
                <Section title={`Files (${d.items.length})`}>
                  {d.items.length === 0 ? (
                    <p className="hint">No files</p>
                  ) : (
                    <ul className="bz-grants">
                      {d.items.map((i) => (
                        <li key={i.id}>
                          <Thumb orgId={org.id} deliveryId={d.id} item={i} />
                          <span>
                            {d.status === "draft" ? i.name : i.path || i.name}
                            <small>
                              {i.format.toUpperCase()}
                              {i.width && i.height ? ` · ${i.width} × ${i.height}` : ""} ·{" "}
                              {formatBytes(i.bytes)} · {approval(i.approval_status)}
                            </small>
                            <Standing
                              item={i}
                              onIntended={
                                manage
                                  ? (intended) =>
                                      void action.run(() =>
                                        production.deliveries.intended(
                                          org.id,
                                          d.id,
                                          i.id,
                                          intended,
                                        ),
                                      )
                                  : undefined
                              }
                            />
                            {sent ? <LicenceNote item={i} /> : null}
                            <Contains item={i} />
                          </span>
                          <Button
                            variant="ghost"
                            aria-label={`Download ${i.name}`}
                            onPress={async () => {
                              const got = await production.deliveries.item(org.id, d.id, i.id);
                              if (got.ok) await saveBlob(got.data, `${i.name}.${i.format}`);
                            }}
                          >
                            Download
                          </Button>
                          {manage && !sent ? (
                            <Button
                              variant="ghost"
                              aria-label={`Remove ${i.name}`}
                              onPress={() =>
                                void action.run(() =>
                                  production.deliveries.removeItem(org.id, d.id, i.id),
                                )
                              }
                            >
                              Remove
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                  {projects.map((id) => (
                    <ProjectRef key={id} org={org} projectId={id} />
                  ))}
                </Section>
                {manifest ? (
                  <Section title="Manifest">
                    <ManifestView manifest={manifest} />
                  </Section>
                ) : null}
                <Section title="Record">
                  {d.events.length === 0 ? (
                    <p className="hint">Nothing yet</p>
                  ) : (
                    <ul className="bz-feed">
                      {d.events.map((e, n) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: an append-only log
                        <li key={n}>
                          <span>
                            {EVENT[e.kind] ?? e.kind}
                            {" by "}
                            {e.user_id
                              ? memberName(members.data, e.user_id)
                              : `${e.actor_name || e.actor_email || "a visitor"} (unverified)`}
                            {e.item_id
                              ? `: ${d.items.find((i) => i.id === e.item_id)?.name ?? "a file"}`
                              : ""}
                          </span>
                          <time dateTime={e.created_at}>
                            {new Date(e.created_at).toLocaleString()}
                          </time>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
              </div>
              <aside className="bz-pane" aria-label="Files and links">
                {manage && !sent ? (
                  <Section title="Add files">
                    <AddFiles org={org} delivery={d} />
                  </Section>
                ) : null}
                {sent && manage && !localChosen() ? (
                  <Section title="Client links">
                    <Sharing org={org} target={{ kind: "delivery", id: d.id }} />
                  </Section>
                ) : null}
              </aside>
            </div>
            {sending ? (
              <SendDialog
                org={org}
                delivery={d}
                onClose={() => setSending(false)}
                onSent={(made) => {
                  if (made.length) setLinks(made);
                }}
              />
            ) : null}
            {links ? <IssuedLinks links={links} onClose={() => setLinks(null)} /> : null}
            {removing ? (
              <ConfirmDialog
                title={`Delete ${d.title}?`}
                body={<p>The draft and its files are removed.</p>}
                confirmLabel="Delete delivery"
                onConfirm={async () => {
                  const done = await action.run(() => production.deliveries.remove(org.id, d.id));
                  if (done) go(org.id, "deliveries");
                  return null;
                }}
                onClose={() => setRemoving(false)}
              />
            ) : null}
          </Page>
        );
      }}
    </Load>
  );
}

function ProjectRef({ org, projectId }: { org: Org; projectId: string }) {
  const reviews = useQuery({
    queryKey: keys.of(org.id, "reviews", { project_id: projectId }),
    queryFn: () => unwrap(production.reviews.list(org.id, { project_id: projectId })),
  });
  const latest = reviews.data?.items.toSorted((a, b) => b.round - a.round)[0];
  return latest ? (
    <p className="hint">
      Source review: <a href={href(org.id, "reviews", latest.id)}>{latest.title}</a>
    </p>
  ) : null;
}

function DeliveryList({ org }: { org: Org }) {
  const workspaces = useWorkspaces(org.id);
  const [status, setStatus] = useState("");
  const [creating, setCreating] = useState(false);
  const [finding, setFinding] = useState(false);
  const may = editableWorkspaces(workspaces.data ?? []).length > 0;
  const query = useInfiniteQuery({
    queryKey: keys.of(org.id, "deliveries", "list", status),
    queryFn: ({ pageParam }) =>
      unwrap(
        production.deliveries.list(org.id, {
          ...(status && { status: status as keyof typeof STATUS }),
          ...(pageParam && { cursor: pageParam }),
        }),
      ),
    initialPageParam: "",
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
  const items = query.data?.pages.flatMap((p) => p.items);
  return (
    <Page
      title="Deliveries"
      views={<Views org={org} view="list" />}
      actions={
        <>
          <Button onPress={() => setFinding(true)}>Which file?</Button>
          {may ? (
            <Button variant="primary" onPress={() => setCreating(true)}>
              New delivery
            </Button>
          ) : null}
        </>
      }
    >
      <Tools>
        <Select
          hideLabel
          label="Delivery status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "", label: "All deliveries" },
            ...Object.entries(STATUS).map(([value, label]) => ({ value, label })),
          ]}
        />
      </Tools>
      {!items ? (
        query.error ? (
          <Failed error={query.error} retry={() => void query.refetch()} />
        ) : (
          <Loading />
        )
      ) : items.length === 0 ? (
        <Empty title="No deliveries yet" action={<FirstWorkspace org={org} />} />
      ) : (
        <table className="bz-table">
          <thead>
            <tr>
              <th scope="col">Delivery</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((d) => (
              <tr key={d.id}>
                <td>
                  <a className="bz-primary" href={href(org.id, "deliveries", d.id)}>
                    {d.title}
                  </a>
                  <small>
                    {workspaces.data?.find((w) => w.id === d.workspace_id)?.name} ·{" "}
                    {formatDate(d.created_at)}
                  </small>
                </td>
                <td>{STATUS[d.status]}</td>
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
      {creating ? <NewDelivery org={org} onClose={() => setCreating(false)} /> : null}
      {finding ? <WhichFile org={org} onClose={() => setFinding(false)} /> : null}
    </Page>
  );
}

const VIEWS = [
  { id: "list", label: "Deliveries" },
  { id: "files", label: "Files" },
  { id: "outdated", label: "Out of date" },
] as const;
type View = (typeof VIEWS)[number]["id"];

function Views({ org, view }: { org: Org; view: View }) {
  return (
    <Segmented
      label="Show"
      value={view}
      onChange={(v) => (v === "list" ? go(org.id, "deliveries") : go(org.id, "deliveries", v))}
      options={[...VIEWS]}
    />
  );
}

export default function Deliveries({ org, id }: SectionProps) {
  if (id === "files" || id === "outdated")
    return (
      <Page title="Deliveries" views={<Views org={org} view={id} />}>
        {id === "files" ? <DeliveredFiles org={org} /> : <OutOfDate org={org} />}
      </Page>
    );
  return id ? <DeliveryPage key={id} org={org} deliveryId={id} /> : <DeliveryList org={org} />;
}
