import { useState } from "react";
import { Form } from "react-aria-components";
import type { OrgCreate } from "../../api/endpoints.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { endpoints, keys, useAction } from "../query.ts";
import { go } from "../route.ts";
import { Notice, Page, Select } from "../ui.tsx";

export const KIND_OPTIONS = [
  { value: "business", label: "Business" },
  { value: "agency", label: "Agency" },
  { value: "department", label: "Department" },
];

export default function CreateOrg({ first }: { first: boolean }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("business");
  const create = useAction(keys.orgs);

  const submit = async () => {
    if (!name.trim()) return;
    const body = { name: name.trim(), kind: kind as NonNullable<OrgCreate["kind"]> };
    const made = await create.run(() => endpoints.orgs.create(body));
    if (made) go(made.data.id, "home");
  };

  return (
    <Page
      title={first ? "Set up your organisation" : "New organisation"}
      context="An organisation holds clients, workspaces, shared files and the people who work on them. You become its owner."
    >
      <Form
        className="bz-form bz-narrow"
        validationBehavior="aria"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {create.error ? <Notice tone="error">{create.error}</Notice> : null}
        <TextField label="Name" value={name} onChange={setName} autoFocus maxLength={200} />
        <Select label="Kind" value={kind} onChange={setKind} options={KIND_OPTIONS} />
        <div className="bz-row">
          <Button variant="primary" type="submit" isDisabled={create.busy || !name.trim()}>
            {create.busy ? "Creating…" : "Create organisation"}
          </Button>
        </div>
        <p className="hint">
          Invited to one that already exists? Open the invitation link you were sent instead.
        </p>
      </Form>
    </Page>
  );
}
