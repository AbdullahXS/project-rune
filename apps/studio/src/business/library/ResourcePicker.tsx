/**
 * Pick a file from an organisation library. Self-contained (own query provider and styles), so it
 * can be mounted anywhere outside the business area, such as an editor extension point.
 */
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Resource, ResourceKind } from "../../api/endpoints.ts";
import { useSession } from "../../sync/hooks.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { endpoints, keys, queryClient, unwrap } from "../query.ts";
import { Empty, Load, Select } from "../ui.tsx";
import { isAssetKind } from "./as-asset.ts";
import { folderOptions, KINDS } from "./organise.tsx";
import { ResourceGrid, useResourceSearch } from "./ResourceGrid.tsx";
import "../business.css";
import "./library.css";

interface PickerProps {
  onPick: (resource: Resource, orgId: string) => void;
  onClose: () => void;
}

function Files({ orgId, onPick }: { orgId: string; onPick: PickerProps["onPick"] }) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  /** `f:` a folder, `c:` a collection. */
  const [place, setPlace] = useState("");
  const [tag, setTag] = useState("");
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const folders = useQuery({
    queryKey: keys.of(orgId, "folders"),
    queryFn: () => unwrap(endpoints.folders.list(orgId)),
  });
  const collections = useQuery({
    queryKey: keys.of(orgId, "collections"),
    queryFn: () => unwrap(endpoints.collections.list(orgId)),
  });
  const id = place.slice(2);
  const search = useResourceSearch(orgId, {
    ...(query && { q: query }),
    ...(kind && { kind: kind as ResourceKind }),
    ...(tag && { tag: [tag] }),
    ...(place.startsWith("f:") && { folder_id: id }),
    ...(place.startsWith("c:") && { collection_id: id }),
  });
  const items = search.data?.pages.flatMap((p) => p.items) ?? [];
  const tags = [...new Set([...(tag ? [tag] : []), ...items.flatMap((r) => r.tags)])].slice(0, 12);
  return (
    <>
      <div className="lib-tools">
        <input
          type="search"
          className="input"
          aria-label="Search files"
          placeholder="Search the library"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Select hideLabel label="Type" value={kind} onChange={setKind} options={KINDS} />
        <Select
          hideLabel
          label="Folder or collection"
          value={place}
          onChange={setPlace}
          options={[
            { value: "", label: "Everywhere" },
            ...folderOptions(folders.data ?? []).map((f) => ({
              value: `f:${f.value}`,
              label: f.label,
              group: "Folders",
            })),
            ...(collections.data ?? []).map((c) => ({
              value: `c:${c.id}`,
              label: c.name,
              group: "Collections",
            })),
          ]}
        />
      </div>
      {tags.length > 0 ? (
        <div className="lib-tags">
          {tags.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={t === tag}
              onClick={() => setTag(t === tag ? "" : t)}
            >
              {t}
            </button>
          ))}
        </div>
      ) : null}
      {refused ? (
        <p className="field-error" role="alert">
          This kind of file stays in the library.
        </p>
      ) : null}
      <div className="bz-picker-files">
        <ResourceGrid
          orgId={orgId}
          search={search}
          view="grid"
          selected={null}
          onOpen={(r) => (isAssetKind(r) ? onPick(r, orgId) : setRefused(true))}
          empty={
            query || kind || place || tag ? (
              <Empty title="Nothing matches" />
            ) : (
              <Empty title="Nothing here">Upload files under Resources first.</Empty>
            )
          }
        />
      </div>
    </>
  );
}

/** The organisation that was used last, for one who is in several. */
export function useOrgs() {
  const session = useSession();
  const [chosen, setChosen] = useState(() => localStorage.getItem("rune.business.org") ?? "");
  const orgs = useQuery({
    queryKey: [...keys.orgs, session.user?.id ?? ""],
    queryFn: () => unwrap(endpoints.orgs.list()),
    enabled: session.status === "signedIn",
  });
  return { signedIn: session.status === "signedIn", orgs, chosen, setChosen };
}

/** The library of the chosen organisation, for a place that is already there. */
function Shelf({ onPick }: Pick<PickerProps, "onPick">) {
  const { signedIn, orgs, chosen, setChosen } = useOrgs();
  if (!signedIn) return <p>Sign in to use an organisation's library.</p>;
  return (
    <Load query={orgs}>
      {(list) => {
        const org = list.find((o) => o.id === chosen) ?? list[0];
        if (!org) return <p>You aren't in an organisation yet.</p>;
        return (
          <div className="bz-form bz-picker">
            {list.length > 1 ? (
              <Select
                label="Organisation"
                value={org.id}
                onChange={setChosen}
                options={list.map((o) => ({ value: o.id, label: o.name }))}
              />
            ) : null}
            <Files key={org.id} orgId={org.id} onPick={onPick} />
          </div>
        );
      }}
    </Load>
  );
}

export function LibraryShelf(props: Pick<PickerProps, "onPick">) {
  return (
    <QueryClientProvider client={queryClient}>
      <Shelf {...props} />
    </QueryClientProvider>
  );
}

export default function ResourcePicker({ onPick, onClose }: PickerProps) {
  return (
    <Dialog title="Add from the library" isOpen onOpenChange={(o) => !o && onClose()} wide>
      <LibraryShelf onPick={onPick} />
      <div className="dialog-actions">
        <Button onPress={onClose}>Cancel</Button>
      </div>
    </Dialog>
  );
}
