/** New versions of sent files: make them, look at before and after, then send all in one go. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { DeliveryDetail, OutdatedFile } from "../../api/production.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { IssuedLinks } from "../parts.tsx";
import { atLeast } from "../permissions.ts";
import { keys, production, unwrap } from "../query.ts";
import { href } from "../route.ts";
import { Check, Loading, Notice } from "../ui.tsx";
import { type Area, changedBetween } from "./changed-areas.ts";
import { jobOfSource } from "./formats.ts";
import { openLicences, SendingAnyway } from "./Licences.tsx";
import { type Made, makeFiles, plan, someNames, type Tools, todoOf } from "./renew.ts";
import { sendFile } from "./send.ts";

const PICTURES = new Set(["png", "jpg", "webp", "svg", "gif", "avif"]);

async function studioTools(orgId: string): Promise<Tools> {
  const { renderFile, withFiles } = await import("./render.ts");
  return {
    source: (delivery, item) => production.deliveries.source(orgId, delivery, item, true),
    open: withFiles,
    render: (doc, source) => renderFile(doc, jobOfSource(source)),
    add: (todo, { file, preview }, source) =>
      sendFile(
        orgId,
        todo.draftId,
        file,
        { name: source.name, renews_item_id: todo.itemId, revision: source.revision },
        preview,
      ),
  };
}

function Picture({ blob, alt, areas }: { blob: Blob | undefined; alt: string; areas: Area[] }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [blob]);
  if (!url) return <Loading />;
  const share = (n: number) => `${n * 100}%`;
  return (
    <div className="bz-proof">
      <div>
        <img src={url} alt={alt} />
        {areas.map((a) => (
          <span
            key={`${a.x} ${a.y}`}
            className="bz-changed"
            aria-hidden
            style={{
              left: share(a.x),
              top: share(a.y),
              width: share(a.width),
              height: share(a.height),
            }}
          />
        ))}
      </div>
    </div>
  );
}

function Pair({ org, made, file }: { org: Org; made: Made; file: OutdatedFile | undefined }) {
  const visual = file !== undefined && PICTURES.has(file.format);
  const old = useQuery({
    queryKey: keys.of(org.id, "sent-file", made.oldItem),
    queryFn: () => unwrap(production.deliveries.item(org.id, made.oldDelivery, made.oldItem)),
    enabled: visual,
    staleTime: Number.POSITIVE_INFINITY, // what was sent never changes
  });
  const now = made.file ?? undefined;
  const areas = useQuery({
    queryKey: keys.of(org.id, "changed-areas", made.oldItem, made.draftId),
    queryFn: () => changedBetween(old.data as Blob, now as Blob),
    enabled: visual && old.data !== undefined && now !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
  });
  if (!visual) return null;
  return (
    <div className="bz-pair">
      <figure>
        {old.error ? (
          <p>The sent file didn't load</p>
        ) : (
          <Picture blob={old.data} alt={`${made.name} as sent`} areas={areas.data ?? []} />
        )}
        <figcaption>Sent</figcaption>
      </figure>
      <figure>
        <Picture blob={now} alt={`${made.name}, new version`} areas={areas.data ?? []} />
        <figcaption>New</figcaption>
      </figure>
    </div>
  );
}

type Links = { who: string; token: string; emailed: boolean }[];

export function Renew({
  org,
  files,
  onClose,
}: {
  org: Org;
  files: OutdatedFile[];
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [progress, setProgress] = useState("Starting…");
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DeliveryDetail[]>([]);
  const [made, setMade] = useState<Made[] | null>(null);
  const [reason, setReason] = useState("");
  const [emailAll, setEmailAll] = useState(true);
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<Links | null>(null);
  const [sent, setSent] = useState<number | null>(null);

  const reload = async (ids: string[]) => {
    const fresh = await Promise.all(ids.map((id) => unwrap(production.deliveries.get(org.id, id))));
    setDrafts(fresh);
    return fresh;
  };

  const begin = async () => {
    try {
      const { start, drafts: begun } = plan(files);
      const opened = await reload(begun);
      const created = start.length
        ? await unwrap(production.deliveries.reissue(org.id, start))
        : [];
      const all = [...opened, ...created];
      setDrafts(all);
      const todos = todoOf(all);
      const results = await makeFiles(todos, await studioTools(org.id), (done) =>
        setProgress(`File ${Math.min(done + 1, todos.length)} of ${todos.length}`),
      );
      await reload(all.map((d) => d.id));
      setMade(results);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The new versions couldn't be made.");
    }
  };

  // Once, also where React runs effects twice: each run would begin another set of drafts.
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    void begin();
  });

  const close = () => {
    void client.invalidateQueries({ queryKey: keys.org(org.id) });
    onClose();
  };

  const leaveOut = async (m: Made) => {
    setBusy(true);
    setError(null);
    const r = await production.deliveries.leaveOut(org.id, m.draftId, m.oldItem);
    if (r.ok) {
      setMade((list) => list?.filter((x) => x !== m) ?? null);
      setDrafts((list) => list.map((d) => (d.id === r.data.id ? r.data : d)));
    } else setError(errorMessage(r.error));
    setBusy(false);
  };

  const send = async () => {
    setBusy(true);
    setError(null);
    const r = await production.deliveries.sendTogether(org.id, {
      delivery_ids: ready.map((d) => d.id),
      override_reason: reason.trim(),
      same_recipients: emailAll,
    });
    setBusy(false);
    if (!r.ok) return setError(errorMessage(r.error));
    await client.invalidateQueries({ queryKey: keys.org(org.id) });
    setSent(r.data.length);
    const issued = r.data.flatMap((d) =>
      d.links.map((l) => ({ who: l.recipient_email, token: l.token, emailed: l.email_queued })),
    );
    if (issued.length) setLinks(issued);
  };

  const failed = made?.filter((m) => m.problem) ?? [];
  // A draft whose last new file was left out has nothing new to say.
  const ready = drafts.filter((d) => made?.some((m) => m.draftId === d.id));
  const unapproved = ready.flatMap((d) => d.items.filter((i) => i.approval_status !== "approved"));
  const unchanged = ready.flatMap((d) => d.items.filter((i) => i.carried));
  const manager = atLeast(org.role, "manager");
  const asks = unapproved.length > 0 || openLicences(ready.flatMap((d) => d.items)).length > 0;
  const people = new Map(
    files
      .filter((f) => ready.some((d) => d.replaces_id === f.delivery_id))
      .flatMap((f) => f.recipients.map((p) => [p.email, p.name || p.email])),
  );

  if (links) return <IssuedLinks links={links} onClose={close} />;
  if (sent !== null)
    return (
      <Dialog title="Sent" isOpen onOpenChange={(o) => !o && close()}>
        <p>Old links open the new {sent === 1 ? "version" : "versions"}.</p>
        <div className="dialog-actions">
          <Button variant="primary" onPress={close}>
            Done
          </Button>
        </div>
      </Dialog>
    );
  return (
    <Dialog
      title="New versions"
      isOpen
      wide={made !== null}
      isDismissable={made !== null || error !== null}
      onOpenChange={(o) => !o && !busy && close()}
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {made === null ? (
        error ? null : (
          <Loading label={progress} />
        )
      ) : made.length === 0 ? (
        <p>Nothing left to send</p>
      ) : (
        <ul className="bz-renewed">
          {made.map((m) => (
            <li key={m.oldItem}>
              <div className="bz-item-head">
                <span className="bz-primary">{m.name}</span>
                <Button
                  variant="ghost"
                  isDisabled={busy}
                  aria-label={`Leave out ${m.name}`}
                  onPress={() => void leaveOut(m)}
                >
                  Leave out
                </Button>
              </div>
              {m.problem ? (
                <Notice tone="error">{m.problem}</Notice>
              ) : (
                <Pair org={org} made={m} file={files.find((f) => f.item_id === m.oldItem)} />
              )}
            </li>
          ))}
        </ul>
      )}
      {ready.length && unchanged.length ? (
        <p className="hint">Goes along unchanged: {someNames(unchanged.map((i) => i.name))}</p>
      ) : null}
      {ready.length && unapproved.length ? (
        manager ? (
          <p className="hint">Not approved: {someNames(unapproved.map((i) => i.name))}</p>
        ) : (
          <Notice>
            Not approved yet: {someNames(unapproved.map((i) => i.name))}. The drafts are kept:{" "}
            {ready.map((d) => (
              <a key={d.id} href={href(org.id, "deliveries", d.id)}>
                {d.title}{" "}
              </a>
            ))}
          </Notice>
        )
      ) : null}
      {ready.length && (manager || !unapproved.length) ? (
        <SendingAnyway
          items={ready.flatMap((d) => d.items)}
          unapproved={unapproved.length}
          reason={reason}
          onReason={setReason}
        />
      ) : null}
      {ready.length && people.size ? (
        <Check
          label={`Email ${[...people.values()].join(", ")}`}
          checked={emailAll}
          onChange={setEmailAll}
        />
      ) : null}
      <div className="dialog-actions">
        <Button isDisabled={busy || (made === null && !error)} onPress={close}>
          {made?.length ? "Send later" : "Close"}
        </Button>
        {ready.length ? (
          <Button
            variant="primary"
            isDisabled={
              busy ||
              failed.length > 0 ||
              (unapproved.length > 0 && !manager) ||
              (asks && !reason.trim())
            }
            onPress={() => void send()}
          >
            {busy
              ? "Sending…"
              : `Send ${made?.length} to ${ready.length === 1 ? "1 delivery" : `${ready.length} deliveries`}`}
          </Button>
        ) : null}
      </div>
    </Dialog>
  );
}
