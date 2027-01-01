/** "Save to library": files of a project or of My assets for the whole organisation. */
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { reportError } from "../../engine/errors.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { atLeast, editableWorkspaces, everywhere } from "../permissions.ts";
import { endpoints, keys, queryClient, unwrap, useWorkspaces } from "../query.ts";
import { Load, Select } from "../ui.tsx";
import { folderOptions } from "./organise.tsx";
import { useOrgs } from "./ResourcePicker.tsx";
import "../business.css";
import "./library.css";

export interface Outgoing {
  name: string;
  tags: readonly string[];
  license?: string;
  sourceUrl?: string;
  /** Read only when it is sent. Null when it is not on this device. */
  file: () => Promise<File | null>;
}

function Into({
  org,
  files,
  onClose,
}: {
  org: Org;
  files: readonly Outgoing[];
  onClose: () => void;
}) {
  const workspaces = useWorkspaces(org.id);
  const folders = useQuery({
    queryKey: keys.of(org.id, "folders"),
    queryFn: () => unwrap(endpoints.folders.list(org.id)),
  });
  const everyone = atLeast(org.role, "creator");
  const own = editableWorkspaces(workspaces.data ?? []);
  const [where, setWhere] = useState<string | null>(null);
  const [sent, setSent] = useState<{ done: number; twins: number; problems: string[] } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const places = [
    ...(everyone ? [{ value: ":", label: everywhere() }] : []),
    ...(everyone
      ? folderOptions((folders.data ?? []).filter((f) => !f.workspace_id)).map((f) => ({
          value: `:${f.value}`,
          label: `${everywhere()} / ${f.label}`,
        }))
      : []),
    ...own.flatMap((w) => [
      { value: `${w.id}:`, label: w.name },
      ...folderOptions((folders.data ?? []).filter((f) => f.workspace_id === w.id)).map((f) => ({
        value: `${w.id}:${f.value}`,
        label: `${w.name} / ${f.label}`,
      })),
    ]),
  ];
  const place = where ?? places[0]?.value ?? "";

  const send = async () => {
    setBusy(true);
    const [workspace, folder] = place.split(":");
    const state = { done: 0, twins: 0, problems: [] as string[] };
    for (const item of files) {
      try {
        const file = await item.file();
        if (!file) state.problems.push(`${item.name} is not on this device.`);
        else {
          const r = await endpoints.resources.upload(org.id, file, {
            name: item.name,
            workspace_id: workspace || null,
            folder_id: folder || null,
            tags: [...item.tags],
            ...(item.license && { license: item.license }),
            ...(item.sourceUrl && { source_url: item.sourceUrl }),
          });
          if (!r.ok) state.problems.push(`${item.name}: ${errorMessage(r.error)}`);
          else {
            state.done++;
            if (r.data.duplicate_of.length > 0) state.twins++;
          }
        }
      } catch (error) {
        state.problems.push(`${item.name}: ${reportError(error, "save to library").message}`);
      }
      setSent({ ...state });
    }
    await queryClient.invalidateQueries({ queryKey: keys.of(org.id, "resources") });
    setBusy(false);
  };

  if (workspaces.data && places.length === 0) {
    return <p>You may look at this library, but not add to it.</p>;
  }
  const finished = sent !== null && !busy;
  return (
    <>
      {finished ? null : (
        <Select
          label="Where"
          value={place}
          onChange={setWhere}
          options={places}
          isDisabled={busy}
        />
      )}
      {sent ? (
        <p role="status">
          {busy
            ? `Sending ${sent.done + sent.problems.length + 1} of ${files.length}`
            : `${sent.done} of ${files.length} saved${sent.twins ? `, ${sent.twins} of them were there already` : ""}`}
        </p>
      ) : null}
      {sent?.problems.map((p) => (
        <p key={p} className="field-error" role="alert">
          {p}
        </p>
      ))}
      <div className="dialog-actions">
        <Button onPress={onClose}>{finished ? "Done" : "Cancel"}</Button>
        {finished ? null : (
          <Button variant="primary" isDisabled={busy || !place} onPress={() => void send()}>
            Save
          </Button>
        )}
      </div>
    </>
  );
}

function Body({ files, onClose }: { files: readonly Outgoing[]; onClose: () => void }) {
  const { signedIn, orgs, chosen, setChosen } = useOrgs();
  return (
    <Dialog
      title={files.length === 1 ? "Save to library" : `Save ${files.length} files to library`}
      isOpen
      onOpenChange={(open) => !open && onClose()}
    >
      {!signedIn ? (
        <p>Sign in to use an organisation's library.</p>
      ) : (
        <Load query={orgs}>
          {(list) => {
            const org = list.find((o) => o.id === chosen) ?? list[0];
            if (!org) return <p>You aren't in an organisation yet.</p>;
            return (
              <div className="bz-form">
                {list.length > 1 ? (
                  <Select
                    label="Organisation"
                    value={org.id}
                    onChange={setChosen}
                    options={list.map((o) => ({ value: o.id, label: o.name }))}
                  />
                ) : null}
                <Into key={org.id} org={org} files={files} onClose={onClose} />
              </div>
            );
          }}
        </Load>
      )}
    </Dialog>
  );
}

export default function SaveToLibrary(props: { files: readonly Outgoing[]; onClose: () => void }) {
  return (
    <QueryClientProvider client={queryClient}>
      <Body {...props} />
    </QueryClientProvider>
  );
}
