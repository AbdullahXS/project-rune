import { useState } from "react";
import type { Client, Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { TextField } from "../../ui/primitives.tsx";
import { endpoints, keys, useAction } from "../query.ts";
import { go } from "../route.ts";
import { FormDialog } from "../ui.tsx";

export function ClientDialog({
  org,
  client,
  onClose,
}: {
  org: Org;
  client: Client | null;
  onClose: () => void;
}) {
  const [name, setName] = useState(client?.name ?? "");
  const [contactName, setContactName] = useState(client?.contact_name ?? "");
  const [contactEmail, setContactEmail] = useState(client?.contact_email ?? "");
  const [notes, setNotes] = useState(client?.notes ?? "");
  const save = useAction(keys.of(org.id, "clients"));
  return (
    <FormDialog
      title={client ? "Edit client" : "New client"}
      submitLabel={client ? "Save" : "Create client"}
      onClose={onClose}
      canSubmit={Boolean(name.trim())}
      onSubmit={async () => {
        const body = {
          name: name.trim(),
          contact_name: contactName.trim(),
          contact_email: contactEmail.trim(),
          notes,
        };
        const r = client
          ? await endpoints.clients.update(org.id, client.id, body)
          : await endpoints.clients.create(org.id, body);
        if (!r.ok) return errorMessage(r.error);
        await save.run(async () => r);
        if (!client) go(org.id, "clients", r.data.id);
        return null;
      }}
    >
      <TextField label="Name" value={name} onChange={setName} autoFocus maxLength={200} />
      <TextField
        label="Contact name"
        value={contactName}
        onChange={setContactName}
        maxLength={200}
      />
      <TextField
        label="Contact email"
        type="email"
        value={contactEmail}
        onChange={setContactEmail}
        maxLength={320}
      />
      <TextField label="Notes" value={notes} onChange={setNotes} multiline maxLength={10000} />
    </FormDialog>
  );
}
