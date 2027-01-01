import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Form } from "react-aria-components";
import type { Org, OrgUpdate } from "../../api/endpoints.ts";
import { localChosen } from "../../api/local.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { keptFor, linksStop } from "../deleted/kept.ts";
import type { SectionProps } from "../nav.ts";
import { atLeast, ROLE_LABEL } from "../permissions.ts";
import { endpoints, keys, production, unwrap, useAction, useCapabilities } from "../query.ts";
import { go } from "../route.ts";
import { ConfirmDialog, Notice, Page, Section, Select } from "../ui.tsx";
import { Archives } from "./Archive.tsx";
import { KIND_OPTIONS } from "./CreateOrg.tsx";
import Plan from "./Plan.tsx";
import { SecurityLog } from "./SecurityLog.tsx";

const PROFILE_FIELDS = [
  { key: "website", label: "Website", max: 500 },
  { key: "contact_email", label: "Contact email, shown to clients", max: 320 },
  { key: "privacy_url", label: "Privacy page, shown to clients (https://…)", max: 500 },
  { key: "industry", label: "Industry", max: 200 },
  { key: "timezone", label: "Time zone", max: 80 },
  { key: "description", label: "About", max: 2000 },
] as const;

function Profile({ org }: { org: Org }) {
  const canEdit = atLeast(org.role, "admin");
  const stored = org.profile as Record<string, string | undefined>;
  const [name, setName] = useState(org.name);
  const [kind, setKind] = useState(org.kind);
  const [profile, setProfile] = useState<Record<string, string>>(() =>
    Object.fromEntries(PROFILE_FIELDS.map((f) => [f.key, stored[f.key] ?? ""])),
  );
  const [saved, setSaved] = useState(false);
  const save = useAction(keys.orgs);
  /** Any change clears "Saved". */
  const edit = (set: (value: string) => void) => (value: string) => {
    setSaved(false);
    set(value);
  };

  if (!canEdit) {
    const filled = PROFILE_FIELDS.filter((f) => stored[f.key]);
    return (
      <dl className="bz-facts">
        <dt>Name</dt>
        <dd>{org.name}</dd>
        <dt>Your role</dt>
        <dd>{ROLE_LABEL[org.role]}</dd>
        {filled.map((f) => (
          <div key={f.key} className="bz-contents">
            <dt>{f.label}</dt>
            <dd>{stored[f.key]}</dd>
          </div>
        ))}
      </dl>
    );
  }

  return (
    <Form
      className="bz-form bz-narrow"
      validationBehavior="aria"
      onSubmit={async (e) => {
        e.preventDefault();
        const body = { name: name.trim(), kind, profile } as OrgUpdate;
        if (await save.run(() => endpoints.orgs.update(org.id, body))) setSaved(true);
      }}
    >
      {save.error ? <Notice tone="error">{save.error}</Notice> : null}
      <TextField label="Name" value={name} onChange={edit(setName)} maxLength={200} />
      <Select label="Kind" value={kind} onChange={edit(setKind)} options={KIND_OPTIONS} />
      {PROFILE_FIELDS.map((f) => (
        <TextField
          key={f.key}
          label={f.label}
          maxLength={f.max}
          multiline={f.key === "description"}
          value={profile[f.key] ?? ""}
          onChange={(value) => {
            setSaved(false);
            setProfile((p) => ({ ...p, [f.key]: value }));
          }}
        />
      ))}
      <div className="bz-row">
        <Button variant="primary" type="submit" isDisabled={save.busy || !name.trim()}>
          Save changes
        </Button>
        {saved ? (
          <span className="hint" role="status">
            Saved.
          </span>
        ) : null}
      </div>
    </Form>
  );
}

export default function Settings({ org }: SectionProps) {
  const [dialog, setDialog] = useState<"leave" | "delete" | null>(null);
  const leave = useAction(keys.orgs);
  const capabilities = useCapabilities();
  const links = useQuery({
    queryKey: keys.of(org.id, "client-links"),
    queryFn: () => unwrap(production.takeouts.clientLinks(org.id)),
    enabled: dialog === "delete",
  });

  const run = async (kind: "leave" | "delete") => {
    const done = await leave.run(() =>
      kind === "leave" ? endpoints.orgs.leave(org.id) : endpoints.orgs.remove(org.id),
    );
    if (done) {
      go();
      return null;
    }
    return "refused";
  };

  return (
    <Page title="Settings">
      <div className="bz-tiles">
        <Section title="Profile">
          <Profile org={org} />
        </Section>
        <Plan org={org} />
        {org.role === "owner" ? (
          <Section title="Take everything out">
            <Archives org={org} />
          </Section>
        ) : null}
        <Section title={localChosen() ? "Delete" : "Leave or delete"}>
          {leave.error ? <Notice tone="error">{leave.error}</Notice> : null}
          {localChosen() ? null : (
            <div className="bz-danger">
              <p>
                Leaving removes your access to everything in {org.name}. Projects and files you made
                stay with the organisation.
              </p>
              <Button variant="danger" onPress={() => setDialog("leave")}>
                Leave organisation
              </Button>
            </div>
          )}
          {org.role === "owner" ? (
            <div className="bz-danger">
              <p>
                Deleting removes the organisation for everyone in it, with its clients, workspaces
                and library.
              </p>
              <Button variant="danger" onPress={() => setDialog("delete")}>
                Delete organisation
              </Button>
            </div>
          ) : null}
        </Section>
        {org.role === "owner" ? <SecurityLog org={org} /> : null}
      </div>
      {dialog ? (
        <ConfirmDialog
          title={dialog === "leave" ? `Leave ${org.name}?` : `Delete ${org.name}?`}
          body={
            dialog === "leave" ? (
              <p>You'll need a new invitation to come back.</p>
            ) : (
              <div className="bz-words">
                <p>
                  Nobody will be able to open anything in it.{" "}
                  {linksStop(links.data?.working, false)}{" "}
                  {keptFor(capabilities.data?.deleted_keep_days)} You find that in your account.
                </p>
                <h3>Take a copy first</h3>
                <Archives org={org} removable={false} />
              </div>
            )
          }
          confirmLabel={dialog === "leave" ? "Leave" : "Delete organisation"}
          {...(dialog === "delete" && { typeToConfirm: org.name })}
          onConfirm={async () => {
            // The page shows the server's reason (for example: you are the last owner).
            await run(dialog);
            return null;
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </Page>
  );
}
