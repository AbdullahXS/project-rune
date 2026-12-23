/**
 * Pick a file from an organisation library. Self-contained (own query provider and styles), so it
 * can be mounted anywhere outside the business area, such as an editor extension point.
 */
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Resource } from "../../api/endpoints.ts";
import { useSession } from "../../sync/hooks.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { endpoints, keys, queryClient, unwrap } from "../query.ts";
import { Empty, Load, Select } from "../ui.tsx";
import { isAssetKind } from "./as-asset.ts";
import { ResourceGrid, useResourceSearch } from "./ResourceGrid.tsx";
import "../business.css";

interface PickerProps {
  onPick: (resource: Resource, orgId: string) => void;
  onClose: () => void;
}

function Files({ orgId, onPick }: { orgId: string; onPick: PickerProps["onPick"] }) {
  const [text, setText] = useState("");
  const search = useResourceSearch(orgId, text.trim() ? { q: text.trim() } : {});
  const [refused, setRefused] = useState(false);
  return (
    <>
      <input
        type="search"
        className="input"
        aria-label="Search files"
        placeholder="Search the library"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {refused ? <p className="field-error">Pick an image or a font.</p> : null}
      <div className="bz-picker-files">
        <ResourceGrid
          orgId={orgId}
          search={search}
          view="grid"
          selected={null}
          onOpen={(r) => (isAssetKind(r) ? onPick(r, orgId) : setRefused(true))}
          empty={<Empty title="Nothing here">Upload files under Resources first.</Empty>}
        />
      </div>
    </>
  );
}

function Picker({ onPick, onClose }: PickerProps) {
  const session = useSession();
  const [chosen, setChosen] = useState(() => localStorage.getItem("rune.business.org") ?? "");
  const orgs = useQuery({
    queryKey: [...keys.orgs, session.user?.id ?? ""],
    queryFn: () => unwrap(endpoints.orgs.list()),
    enabled: session.status === "signedIn",
  });
  return (
    <Dialog title="Add from the library" isOpen onOpenChange={(o) => !o && onClose()} wide>
      {session.status !== "signedIn" ? (
        <p>Sign in to use an organisation's library.</p>
      ) : (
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
      )}
      <div className="dialog-actions">
        <Button onPress={onClose}>Cancel</Button>
      </div>
    </Dialog>
  );
}

export default function ResourcePicker(props: PickerProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <Picker {...props} />
    </QueryClientProvider>
  );
}
