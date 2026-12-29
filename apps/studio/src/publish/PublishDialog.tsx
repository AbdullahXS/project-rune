/** Puts the open project on the web: publish, settings, earlier versions, unpublish. */
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { ApiResult } from "../api/errors.ts";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { useAuthDialog } from "../features/auth/auth-dialog-store.ts";
import { getPlatform } from "../platform/index.ts";
import { useSession } from "../sync/hooks.ts";
import { getSyncEngine } from "../sync/instance.ts";
import { Button, Dialog, Segmented, TextField } from "../ui/primitives.tsx";
import { type Change, publishing, refusal, type Site, type Status } from "./api.ts";
import { buildSite } from "./build.ts";
import { FORM_WARNING, formWithoutPrivacy } from "./form-privacy.ts";
import { Messages } from "./Messages.tsx";
import { SiteStatus } from "./SiteStatus.tsx";
import { Visits } from "./Visits.tsx";
import "./publish.css";

const STATE: Record<Site["state"], string> = {
  up: "Published",
  unreachable: "Published, server not answering",
  off: "Not published",
  blocked: "Taken down by the operator",
};

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const by = (at: string | null, who: string) => (at ? [when(at), who].filter(Boolean) : []);

type Tab = "site" | "messages" | "visits" | "status";
const TABS: { id: Tab; label: string }[] = [
  { id: "site", label: "Site" },
  { id: "messages", label: "Messages" },
  { id: "visits", label: "Visits" },
  { id: "status", label: "Status" },
];

type Found =
  | { step: "loading" }
  | { step: "unset" }
  | { step: "signIn" }
  | { step: "upload" }
  | { step: "ready"; id: string; status: Status }
  | { step: "failed"; message: string };

export function PublishDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Publish" isOpen onOpenChange={(open) => !open && onClose()}>
      <Publish onClose={onClose} />
    </Dialog>
  );
}

/** Finds out what stands between the project and the web, one thing at a time. */
function Publish({ onClose }: { onClose: () => void }) {
  const projectId = useEditor((s) => s.doc.id);
  const signedIn = useSession().status === "signedIn";
  const signIn = useAuthDialog((s) => s.show);
  const [found, setFound] = useState<Found>({ step: "loading" });
  const [busy, setBusy] = useState(false);

  const find = useCallback(async (): Promise<Found> => {
    const configured = await publishing.configured();
    if (!configured.ok) return { step: "failed", message: refusal(configured.error) };
    if (!configured.data) return { step: "unset" };
    if (!signedIn) return { step: "signIn" };
    const summary = await getPlatform().projects.getSummary(projectId);
    const id = summary?.cloud?.remoteId;
    if (!id) return { step: "upload" };
    const status = await publishing.status(id);
    if (!status.ok) return { step: "failed", message: refusal(status.error) };
    return { step: "ready", id, status: status.data };
  }, [projectId, signedIn]);

  useEffect(() => {
    let cancelled = false;
    void find().then((next) => !cancelled && setFound(next));
    return () => {
      cancelled = true;
    };
  }, [find]);

  const line = (message: string, action?: ReactNode) => (
    <>
      <p role="status">{message}</p>
      <div className="dialog-actions">
        <Button variant="ghost" onPress={onClose}>
          Close
        </Button>
        {action}
      </div>
    </>
  );

  switch (found.step) {
    case "loading":
      return line("Loading…");
    case "unset":
      return line("Not set up");
    case "signIn":
      return line(
        "Signed out",
        <Button variant="primary" onPress={() => signIn("signIn")}>
          Sign in
        </Button>,
      );
    case "upload":
      return line(
        "Only on this device",
        <Button
          variant="primary"
          isDisabled={busy}
          onPress={async () => {
            setBusy(true);
            const r = await getSyncEngine().upload(projectId);
            setFound(r.ok ? await find() : { step: "failed", message: r.message });
            setBusy(false);
          }}
        >
          Upload to cloud
        </Button>,
      );
    case "failed":
      return line(found.message);
    case "ready":
      return <Ready id={found.id} initial={found.status} onClose={onClose} />;
  }
}

function Ready({ id, initial, onClose }: { id: string; initial: Status; onClose: () => void }) {
  const store = useEditorStore();
  const [site, setSite] = useState(initial.site);
  const [name, setName] = useState(initial.site?.name ?? "");
  const [password, setPassword] = useState("");
  const [indexable, setIndexable] = useState(initial.site?.indexable ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  /** The earlier version that waits for a second answer, and to what. */
  const [asked, setAsked] = useState<{ number: number; to: "restore" | "delete" } | null>(null);
  const [tab, setTab] = useState<Tab>("site");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  /** One call at a time; what the server answers is what is shown. An address or password typed
   * but not yet sent stays in its field. */
  const run = async (call: () => Promise<ApiResult<Status>>, sent = false) => {
    const shown = sent ? name : (site?.name ?? "");
    setBusy(true);
    setError(null);
    try {
      const r = await call();
      if (!r.ok) return setError(refusal(r.error));
      setSite(r.data.site);
      setName((typed) => (typed === shown ? (r.data.site?.name ?? "") : typed));
      setIndexable(r.data.site?.indexable ?? false);
      if (sent) setPassword((typed) => (typed === password ? "" : typed));
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) {
        setError(cause instanceof Error ? cause.message : "Publishing failed.");
      }
    } finally {
      setBusy(false);
      setConfirming(false);
      setAsked(null);
    }
  };

  const publish = () =>
    run(async () => {
      controller.current = new AbortController();
      await store.getState().flush();
      const { doc, activePageId } = store.getState();
      const built = await buildSite(doc, activePageId, controller.current.signal);
      setWarnings([...built.warnings, ...(formWithoutPrivacy(doc) ? [FORM_WARNING] : [])]);
      return publishing.publish(id, {
        archive: built.archive,
        home: built.home,
        name: name.trim(),
        password,
        indexable,
      });
    }, true);

  const live = site?.state === "up" || site?.state === "unreachable";
  const old = live && site?.versions.some((v) => v.live && v.before_repair);
  const published = site && site.versions.length > 0;

  const tabs = site ? (
    <Segmented label="Show" value={tab} onChange={setTab} options={TABS} />
  ) : null;

  if (site && tab !== "site") {
    const save = (change: Change) => run(() => publishing.change(id, change));
    return (
      <div className="publish">
        {tabs}
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        {tab === "messages" ? (
          <Messages id={id} onChange={save} />
        ) : tab === "visits" ? (
          <Visits id={id} onChange={save} />
        ) : (
          <SiteStatus id={id} live={live === true} />
        )}
        <div className="dialog-actions">
          <Button variant="ghost" onPress={onClose}>
            Close
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="publish">
      {tabs}
      {site ? (
        <p className="publish-state" role="status" data-state={site.state}>
          <span className="publish-dot" aria-hidden />
          {[
            STATE[site.state],
            ...(live ? by(site.published_at, site.published_by) : []),
            ...(site.state === "off" ? by(site.unpublished_at, site.unpublished_by) : []),
          ].join(" · ")}
        </p>
      ) : null}
      {site?.address && live ? (
        <div className="publish-address">
          <a href={site.address} target="_blank" rel="noopener noreferrer">
            {site.address}
          </a>
          <Button
            variant="ghost"
            onPress={() => void navigator.clipboard.writeText(site.address as string)}
          >
            Copy
          </Button>
        </div>
      ) : null}
      {old ? (
        <p className="publish-note">
          Publish again: this version is from an older Rune. Cropped pictures in it may still
          contain their hidden parts, and photos the places where they were taken.
        </p>
      ) : null}
      {site?.reports ? (
        <p className="field-error">{`Reported ${site.reports === 1 ? "once" : `${site.reports} times`}`}</p>
      ) : null}

      <TextField label="Address" value={name} onChange={setName} placeholder="automatic" />
      <TextField
        label="Password"
        type="password"
        value={password}
        onChange={setPassword}
        placeholder={site?.password ? "unchanged" : "none"}
        autoComplete="new-password"
      />
      {site?.password ? (
        <Button
          variant="ghost"
          isDisabled={busy}
          onPress={() => void run(() => publishing.change(id, { password: "" }))}
        >
          Remove password
        </Button>
      ) : null}
      <label className="publish-check">
        <input
          type="checkbox"
          checked={indexable}
          disabled={busy}
          onChange={(e) => {
            const next = e.target.checked;
            setIndexable(next);
            if (site) void run(() => publishing.change(id, { indexable: next }));
          }}
        />
        Show in search engines
      </label>

      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {warnings.length ? (
        <ul className="publish-warnings">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}

      {published ? (
        <ul className="publish-versions" aria-label="Versions">
          {site.versions.map((v) => (
            <li key={v.number}>
              <span>{[`Version ${v.number}`, ...by(v.created_at, v.created_by)].join(" · ")}</span>
              {v.live ? (
                <small>Live</small>
              ) : (
                <span className="publish-actions">
                  {site.state === "blocked" ? null : (
                    <Button
                      variant="ghost"
                      isDisabled={busy}
                      aria-label={`Restore version ${v.number}`}
                      onPress={() =>
                        v.before_repair
                          ? setAsked({ number: v.number, to: "restore" })
                          : void run(() => publishing.restore(id, v.number))
                      }
                    >
                      Restore
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    isDisabled={busy}
                    aria-label={`Delete version ${v.number}`}
                    onPress={() => setAsked({ number: v.number, to: "delete" })}
                  >
                    Delete
                  </Button>
                </span>
              )}
              {asked?.number === v.number ? (
                <div className="publish-ask" role="alert">
                  <p>
                    {asked.to === "delete"
                      ? "Delete this version? It cannot be restored after that."
                      : "This version is from an older Rune. Cropped pictures in it may still contain their hidden parts, and photos the places where they were taken."}
                  </p>
                  <div className="publish-actions">
                    <Button variant="ghost" isDisabled={busy} onPress={() => setAsked(null)}>
                      Cancel
                    </Button>
                    {asked.to === "delete" ? (
                      <Button
                        variant="danger"
                        isDisabled={busy}
                        onPress={() => void run(() => publishing.removeVersion(id, v.number))}
                      >
                        Delete version
                      </Button>
                    ) : (
                      <>
                        <Button
                          variant="ghost"
                          isDisabled={busy}
                          onPress={() => void run(() => publishing.restore(id, v.number))}
                        >
                          Restore anyway
                        </Button>
                        <Button variant="primary" isDisabled={busy} onPress={() => void publish()}>
                          Publish again instead
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="dialog-actions">
        {live ? (
          <Button
            variant="danger"
            isDisabled={busy}
            onPress={() =>
              confirming ? void run(() => publishing.unpublish(id)) : setConfirming(true)
            }
          >
            {confirming ? "Confirm unpublish" : "Unpublish"}
          </Button>
        ) : null}
        <Button variant="ghost" onPress={onClose}>
          Close
        </Button>
        {site?.state === "blocked" ? null : (
          <Button variant="primary" isDisabled={busy} onPress={() => void publish()}>
            {busy ? "Working…" : published ? "Publish again" : "Publish"}
          </Button>
        )}
      </div>
    </div>
  );
}
