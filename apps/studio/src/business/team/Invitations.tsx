import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { InvitationCreated, Level, Org, Role } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { Button, Dialog, TextField } from "../../ui/primitives.tsx";
import {
  assignableRoles,
  atLeast,
  editableWorkspaces,
  LEVEL_LABEL,
  ROLE_HELP,
  ROLE_LABEL,
  ROLE_RANK,
} from "../permissions.ts";
import { endpoints, keys, unwrap, useAction, useCapabilities, useWorkspaces } from "../query.ts";
import { Check, Empty, FormDialog, formatDate, Load, Notice, Select } from "../ui.tsx";

/** The link a person opens to accept; the token stays in the fragment, out of server logs. */
export const invitationLink = (token: string) =>
  `${window.location.origin}${window.location.pathname}#/invite?token=${encodeURIComponent(token)}`;

/** Shown once: the server keeps only a hash of the token, so it cannot be shown again. */
function CreatedDialog({ made, onClose }: { made: InvitationCreated; onClose: () => void }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const link = made.token ? invitationLink(made.token) : null;
  return (
    <Dialog title="Invitation created" isOpen onOpenChange={(open) => !open && onClose()}>
      {link ? (
        <>
          <p>
            This server doesn't send email. Send this link to <strong>{made.email}</strong>{" "}
            yourself. It is shown only now, works once, and expires {formatDate(made.expires_at)}.
          </p>
          <input
            className="input bz-link"
            readOnly
            aria-label="Invitation link"
            value={link}
            onFocus={(e) => e.currentTarget.select()}
          />
          {copied === "no" ? (
            <p className="hint">Copying was blocked. Select the link and copy it yourself.</p>
          ) : null}
        </>
      ) : (
        <p>
          {made.email_queued
            ? `An invitation email to ${made.email} is queued for delivery. It expires ${formatDate(made.expires_at)}.`
            : "The invitation was saved, but no email could be queued. Revoke it and try again later."}
        </p>
      )}
      <div className="dialog-actions">
        <Button onPress={onClose}>Done</Button>
        {link ? (
          <Button
            variant="primary"
            onPress={() =>
              navigator.clipboard.writeText(link).then(
                () => setCopied("yes"),
                () => setCopied("no"),
              )
            }
          >
            {copied === "yes" ? "Copied" : "Copy link"}
          </Button>
        ) : null}
      </div>
    </Dialog>
  );
}

export function InviteDialog({ org, onClose }: { org: Org; onClose: () => void }) {
  const client = useQueryClient();
  const workspaces = useWorkspaces(org.id);
  const capabilities = useCapabilities();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>(atLeast(org.role, "creator") ? "creator" : "viewer");
  const [chosen, setChosen] = useState<string[]>([]);
  const [level, setLevel] = useState<Level>("view");
  const [made, setMade] = useState<InvitationCreated | null>(null);

  if (made) return <CreatedDialog made={made} onClose={onClose} />;

  const grantable = editableWorkspaces(workspaces.data ?? []);
  // Managers and above already reach every workspace.
  const showGrants = ROLE_RANK[role] < ROLE_RANK.manager;

  return (
    <FormDialog
      title="Invite people"
      submitLabel="Create invitation"
      // The created invitation replaces this form instead of closing it.
      onClose={onClose}
      canSubmit={email.includes("@")}
      onSubmit={async () => {
        const r = await endpoints.invitations.create(org.id, {
          email: email.trim(),
          role,
          workspace_ids: showGrants ? chosen : [],
          workspace_level: level,
        });
        if (!r.ok) return errorMessage(r.error);
        await client.invalidateQueries({ queryKey: keys.of(org.id, "invitations") });
        setMade(r.data);
        return "";
      }}
    >
      <TextField
        label="Email address"
        type="email"
        value={email}
        onChange={setEmail}
        autoFocus
        autoComplete="off"
      />
      <Select
        label="Role"
        value={role}
        onChange={(v) => setRole(v as Role)}
        options={assignableRoles(org.role).map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
      />
      <p className="field-hint">{ROLE_HELP[role]}</p>
      {showGrants && grantable.length > 0 ? (
        <fieldset className="bz-fieldset">
          <legend>Share these workspaces</legend>
          <div className="bz-checks">
            {grantable.map((w) => (
              <Check
                key={w.id}
                label={w.name}
                checked={chosen.includes(w.id)}
                onChange={(on) =>
                  setChosen((c) => (on ? [...c, w.id] : c.filter((id) => id !== w.id)))
                }
              />
            ))}
          </div>
          {chosen.length > 0 ? (
            <Select
              label="Access to them"
              value={level}
              onChange={(v) => setLevel(v as Level)}
              options={Object.entries(LEVEL_LABEL).map(([value, label]) => ({ value, label }))}
            />
          ) : null}
        </fieldset>
      ) : null}
      {role === "guest" && chosen.length === 0 ? (
        <Notice>A guest sees nothing until a workspace is shared with them.</Notice>
      ) : null}
      {capabilities.data && !capabilities.data.email ? (
        <p className="field-hint">
          This server doesn't send email: you'll get a link to pass on yourself.
        </p>
      ) : null}
    </FormDialog>
  );
}

export function Invitations({ org }: { org: Org }) {
  const query = useQuery({
    queryKey: keys.of(org.id, "invitations"),
    queryFn: () => unwrap(endpoints.invitations.list(org.id)),
  });
  const revoke = useAction(keys.of(org.id, "invitations"));
  return (
    <>
      {revoke.error ? <Notice tone="error">{revoke.error}</Notice> : null}
      <Load query={query}>
        {(all) => {
          const open = all.filter((i) => i.status === "pending" || i.status === "expired");
          if (open.length === 0)
            return (
              <Empty title="No invitations waiting">
                Use "Invite people" to add a colleague, or a client as a guest.
              </Empty>
            );
          return (
            <table className="bz-table">
              <thead>
                <tr>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">
                    <span className="bz-sr">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {open.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <span className="bz-primary">{i.email}</span>
                      <small>
                        {i.status === "expired" ? "Expired " : "Expires "}
                        {formatDate(i.expires_at)}
                      </small>
                    </td>
                    <td>{ROLE_LABEL[i.role]}</td>
                    <td className="bz-cell-actions">
                      {ROLE_RANK[i.role] <= ROLE_RANK[org.role] ? (
                        <Button
                          variant="ghost"
                          className="btn-danger"
                          aria-label={`Revoke the invitation for ${i.email}`}
                          isDisabled={revoke.busy}
                          onPress={() =>
                            void revoke.run(() => endpoints.invitations.revoke(org.id, i.id))
                          }
                        >
                          Revoke
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        }}
      </Load>
    </>
  );
}
