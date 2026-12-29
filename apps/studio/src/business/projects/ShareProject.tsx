/** From the editor: put the open project where the team can work in it, and get a link to it. */
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useStore } from "zustand";
import type { Org } from "../../api/endpoints.ts";
import { pathOf } from "../../comments/links.ts";
import { readAgain, talk } from "../../comments/talk.ts";
import { useEditor, useEditorStore } from "../../editor/store-context.tsx";
import { useAuthDialog } from "../../features/auth/auth-dialog-store.ts";
import { useSession } from "../../sync/hooks.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { FirstWorkspace } from "../clients/Workspaces.tsx";
import { editableWorkspaces } from "../permissions.ts";
import { endpoints, keys, queryClient, unwrap, useSite, useWorkspaces } from "../query.ts";
import { FormDialog, Loading, Select } from "../ui.tsx";
import { useWorkspaceOptions } from "./dialogs.tsx";
import "../business.css";

function LinkToIt({ org, onClose }: { org: string; onClose: () => void }) {
  const site = useSite();
  const remoteId = useStore(talk, (s) => s.remoteId) ?? "";
  const people = useStore(talk, (s) => s.talk?.people ?? []);
  const store = useEditorStore();
  // In a film there are no pages to lead to.
  const page = useEditor((s) => (s.compositionId ? undefined : s.doc.pages[s.activePageId]));
  const [here, setHere] = useState(false);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const link = `${site}${pathOf({ org, project: remoteId, page: here ? page?.id : undefined })}`;
  return (
    <Dialog title="Share with your team" isOpen onOpenChange={(o) => !o && onClose()}>
      <div className="bz-form">
        <label className="field">
          <span className="field-label">Link for colleagues</span>
          <input
            className="input bz-link"
            readOnly
            value={link}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
        {page && Object.keys(store.getState().doc.pages).length > 1 ? (
          <label className="bz-check">
            <input
              type="checkbox"
              checked={here}
              onChange={(e) => {
                setHere(e.target.checked);
                setCopied(null);
              }}
            />
            <span>Open at “{page.name}”</span>
          </label>
        ) : null}
        <p className="hint">Can open it: {people.map((p) => p.name).join(", ")}</p>
        {copied === "no" ? (
          <p className="hint">Copying was blocked. Select the link and copy it yourself.</p>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Close</Button>
          <Button
            variant="primary"
            onPress={() =>
              void navigator.clipboard.writeText(link).then(
                () => setCopied("yes"),
                () => setCopied("no"),
              )
            }
          >
            {copied === "yes" ? "Copied" : "Copy link"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function Into({
  orgs,
  org,
  onOrg,
  onClose,
}: {
  orgs: Org[];
  org: Org;
  onOrg: (id: string) => void;
  onClose: () => void;
}) {
  const store = useEditorStore();
  const projectId = useEditor((s) => s.doc.id);
  const workspaces = useWorkspaces(org.id);
  const options = useWorkspaceOptions(org, editableWorkspaces);
  const [chosen, setChosen] = useState("");
  const workspaceId = options.some((o) => o.value === chosen) ? chosen : (options[0]?.value ?? "");
  return (
    <FormDialog
      title="Share with your team"
      submitLabel="Share"
      onClose={onClose}
      canSubmit={Boolean(workspaceId)}
      onSubmit={async () => {
        await store.getState().flush();
        const r = await getSyncEngine().uploadToWorkspace(projectId, org.id, workspaceId);
        if (!r.ok) return r.message;
        void queryClient.invalidateQueries({ queryKey: keys.org(org.id) });
        // One that was in the personal cloud before keeps its number: read who sees it now.
        await readAgain();
        // The link follows in the same window.
        return "";
      }}
    >
      {orgs.length > 1 ? (
        <Select
          label="Organisation"
          value={org.id}
          onChange={onOrg}
          options={orgs.map((o) => ({ value: o.id, label: o.name }))}
        />
      ) : null}
      {options.length > 0 ? (
        <>
          <Select label="Workspace" value={workspaceId} onChange={setChosen} options={options} />
          <p className="field-hint">
            Whoever can edit there works in this project with you. It stops being yours alone, and
            can't be moved back.
          </p>
        </>
      ) : workspaces.data?.length === 0 ? (
        <FirstWorkspace org={org} />
      ) : workspaces.data ? (
        <p>You can't add projects to {org.name}. Ask a manager.</p>
      ) : (
        <Loading />
      )}
    </FormDialog>
  );
}

function Share({ onClose }: { onClose: () => void }) {
  const { status, user } = useSession();
  const signedIn = status === "signedIn";
  const signIn = useAuthDialog((s) => s.show);
  const shared = useStore(talk, (s) => s.talk?.org_id);
  const orgs = useQuery({
    queryKey: [...keys.orgs, user?.id ?? ""],
    queryFn: () => unwrap(endpoints.orgs.list()),
    enabled: signedIn && !shared,
  });
  const [chosen, setChosen] = useState("");
  if (shared) return <LinkToIt org={shared} onClose={onClose} />;
  const org = orgs.data?.find((o) => o.id === chosen) ?? orgs.data?.[0];
  if (org && orgs.data)
    return <Into orgs={orgs.data} org={org} onOrg={setChosen} onClose={onClose} />;
  return (
    <Dialog title="Share with your team" isOpen onOpenChange={(o) => !o && onClose()}>
      {!signedIn ? (
        <Button
          variant="primary"
          onPress={() => {
            onClose();
            signIn("signIn");
          }}
        >
          Sign in
        </Button>
      ) : orgs.error ? (
        <p role="alert">{orgs.error.message}</p>
      ) : orgs.data ? (
        <>
          <p>You belong to no organisation yet.</p>
          <Button variant="primary" onPress={() => (window.location.hash = "#/b/new")}>
            New organisation
          </Button>
        </>
      ) : (
        <Loading />
      )}
    </Dialog>
  );
}

export default function ShareProject({ onClose }: { onClose: () => void }) {
  return (
    <QueryClientProvider client={queryClient}>
      <Share onClose={onClose} />
    </QueryClientProvider>
  );
}
