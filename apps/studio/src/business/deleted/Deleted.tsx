/** Recently deleted: what it was, the day it goes, back again, or gone at once. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { localChosen } from "../../api/local.ts";
import { errorMessage } from "../../api/messages.ts";
import type { DeletedItem, DeletedOrganisation } from "../../api/production.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import type { SectionProps } from "../nav.ts";
import { atLeast } from "../permissions.ts";
import { keys, production, unwrap, useAction, useWorkspaces } from "../query.ts";
import {
  ConfirmDialog,
  Empty,
  FormDialog,
  formatDate,
  Load,
  Notice,
  Page,
  Section,
} from "../ui.tsx";
import { eraseDay, linksStop } from "./kept.ts";

/** As many as the server lists. */
const LISTED = 200;
const KIND = { project: "Project", resource: "Library file" } as const;

function EraseDay({ on }: { on: string | null }) {
  const { day, left } = eraseDay(on);
  return (
    <>
      {day}
      {left ? <small>{left}</small> : null}
    </>
  );
}

function Head() {
  return (
    <thead>
      <tr>
        <th scope="col">Name</th>
        <th scope="col" className="bz-wide">
          Deleted
        </th>
        <th scope="col">Erased on</th>
        <th scope="col">
          <span className="bz-sr">Actions</span>
        </th>
      </tr>
    </thead>
  );
}

function Things({
  orgId,
  canErase,
  place,
}: {
  orgId?: string;
  canErase: boolean;
  /** Where something was, in words. */
  place?: (item: DeletedItem) => string;
}) {
  const query = useQuery({
    queryKey: orgId ? keys.of(orgId, "deleted") : ["personal", "deleted"],
    queryFn: () => unwrap(production.deleted.list(orgId)),
  });
  const action = useAction(orgId ? keys.org(orgId) : ["personal"]);
  const [erasing, setErasing] = useState<DeletedItem | null>(null);
  return (
    <>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <Load query={query}>
        {({ items }) =>
          items.length === 0 ? (
            <Empty title="Nothing deleted" />
          ) : (
            <>
              <table className="bz-table">
                <caption className="bz-sr">Recently deleted</caption>
                <Head />
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <span className="bz-primary">{item.name}</span>
                        <small>
                          {[KIND[item.kind], place?.(item)].filter(Boolean).join(" · ")}
                        </small>
                      </td>
                      <td className="bz-wide">{formatDate(item.deleted_at)}</td>
                      <td>
                        <EraseDay on={item.erase_on} />
                      </td>
                      <td className="bz-cell-actions">
                        <Button
                          aria-label={`Restore ${item.name}`}
                          isDisabled={action.busy}
                          onPress={() =>
                            void action.run(() =>
                              production.deleted.restore({ kind: item.kind, id: item.id }),
                            )
                          }
                        >
                          Restore
                        </Button>
                        {canErase ? (
                          <Button
                            variant="ghost"
                            aria-label={`Erase ${item.name} now`}
                            isDisabled={action.busy}
                            onPress={() => setErasing(item)}
                          >
                            Erase now
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {items.length === LISTED ? <p className="hint">The {LISTED} latest</p> : null}
            </>
          )
        }
      </Load>
      {erasing ? (
        <ConfirmDialog
          title={`Erase ${erasing.name} now?`}
          body={
            <p>
              This cannot be undone.
              {orgId ? " Files that were delivered stay with their delivery." : ""}
            </p>
          }
          confirmLabel="Erase"
          onConfirm={async () => {
            const r = await production.deleted.erase({ kind: erasing.kind, id: erasing.id });
            if (!r.ok) return errorMessage(r.error);
            await action.run(async () => r);
            return null;
          }}
          onClose={() => setErasing(null)}
        />
      ) : null}
    </>
  );
}

function Organisations() {
  const [going, setGoing] = useState<readonly string[]>([]);
  const [erasing, setErasing] = useState<DeletedOrganisation | null>(null);
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const query = useQuery({
    queryKey: ["deleted-organisations"],
    queryFn: () => unwrap(production.deleted.organisations()),
    // Erased in the background: it leaves the list when it is really gone.
    refetchInterval: (q) => (q.state.data?.some((o) => going.includes(o.id)) ? 2000 : false),
  });
  const action = useAction(["deleted-organisations"], keys.orgs);
  const close = () => {
    setErasing(null);
    setTyped("");
    setPassword("");
  };
  return (
    <>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <Load query={query}>
        {(list) =>
          list.length === 0 ? (
            <Empty title="Nothing deleted" />
          ) : (
            <table className="bz-table">
              <caption className="bz-sr">Deleted organisations</caption>
              <Head />
              <tbody>
                {list.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <span className="bz-primary">{o.name}</span>
                    </td>
                    <td className="bz-wide">{formatDate(o.deleted_at)}</td>
                    <td>{going.includes(o.id) ? "Erasing…" : <EraseDay on={o.erase_on} />}</td>
                    <td className="bz-cell-actions">
                      {going.includes(o.id) ? null : (
                        <>
                          <Button
                            aria-label={`Restore ${o.name}`}
                            isDisabled={action.busy}
                            onPress={() =>
                              void action.run(() => production.deleted.restoreOrganisation(o.id))
                            }
                          >
                            Restore
                          </Button>
                          {/* On this computer nobody knows a password: there it goes by the day. */}
                          {localChosen() ? null : (
                            <Button
                              variant="ghost"
                              aria-label={`Erase ${o.name} now`}
                              isDisabled={action.busy}
                              onPress={() => setErasing(o)}
                            >
                              Erase now
                            </Button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
      </Load>
      {erasing ? (
        <FormDialog
          title={`Erase ${erasing.name} now?`}
          submitLabel="Erase"
          danger
          canSubmit={typed.trim() === erasing.name.trim() && password.length > 0}
          onSubmit={async () => {
            const r = await production.deleted.eraseOrganisation(erasing.id, password);
            if (!r.ok) return errorMessage(r.error);
            setGoing((ids) => [...ids, erasing.id]);
            await query.refetch();
            return null;
          }}
          onClose={close}
        >
          <p>
            Everything in it goes for good. {linksStop(erasing.client_links, true)} To take a copy
            first, restore it and make an archive in its settings.
          </p>
          <TextField
            label={`Type "${erasing.name}" to confirm`}
            value={typed}
            onChange={setTyped}
            autoFocus
            autoComplete="off"
          />
          <TextField
            label="Your password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
          />
        </FormDialog>
      ) : null}
    </>
  );
}

/** Your own projects, and the organisations you owned: part of the account. */
export function MyDeleted() {
  return (
    <>
      <Section title="Personal projects">
        <Things canErase />
      </Section>
      <Section title="Organisations">
        <Organisations />
      </Section>
    </>
  );
}

export default function Deleted({ org }: SectionProps) {
  const workspaces = useWorkspaces(org.id);
  const names = new Map(workspaces.data?.map((w) => [w.id, w.name]));
  return (
    <Page title="Recently deleted">
      <Things
        orgId={org.id}
        canErase={atLeast(org.role, "manager")}
        place={(item) => names.get(item.workspace_id ?? "") ?? ""}
      />
    </Page>
  );
}
