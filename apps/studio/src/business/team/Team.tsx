import { useState } from "react";
import type { Member, Org, Role } from "../../api/endpoints.ts";
import { useSession } from "../../sync/hooks.ts";
import { Button } from "../../ui/primitives.tsx";
import type { SectionProps } from "../nav.ts";
import { assignableRoles, atLeast, canManageMember, ROLE_LABEL } from "../permissions.ts";
import { endpoints, keys, useAction, useMembers } from "../query.ts";
import { ConfirmDialog, Load, Notice, Page, Section, Select } from "../ui.tsx";
import { Invitations, InviteDialog } from "./Invitations.tsx";
import { Teams } from "./Teams.tsx";

function Members({ org }: { org: Org }) {
  const me = useSession().user?.id;
  const members = useMembers(org.id);
  const change = useAction(keys.of(org.id, "members"), keys.orgs);
  const [removing, setRemoving] = useState<Member | null>(null);

  return (
    <>
      {change.error ? <Notice tone="error">{change.error}</Notice> : null}
      <Load query={members}>
        {(list) => (
          <table className="bz-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">
                  <span className="bz-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((m) => {
                const name = m.display_name || m.email;
                const managed = canManageMember(org.role, m.role);
                return (
                  <tr key={m.user_id} data-muted={m.status === "suspended" || undefined}>
                    <td>
                      <span className="bz-primary">
                        {name}
                        {m.user_id === me ? <small> (you)</small> : null}
                      </span>
                      <small>
                        {m.email}
                        {m.status === "suspended" ? " · Suspended" : ""}
                      </small>
                    </td>
                    <td className="bz-cell-control">
                      {managed ? (
                        <Select
                          hideLabel
                          label={`Role of ${name}`}
                          value={m.role}
                          isDisabled={change.busy}
                          onChange={(role) =>
                            void change.run(() =>
                              endpoints.members.update(org.id, m.user_id, { role: role as Role }),
                            )
                          }
                          options={assignableRoles(org.role).map((r) => ({
                            value: r,
                            label: ROLE_LABEL[r],
                          }))}
                        />
                      ) : (
                        ROLE_LABEL[m.role]
                      )}
                    </td>
                    <td className="bz-cell-actions">
                      {managed && m.user_id !== me ? (
                        <>
                          <Button
                            variant="ghost"
                            isDisabled={change.busy}
                            aria-label={`${m.status === "active" ? "Suspend" : "Reactivate"} ${name}`}
                            onPress={() =>
                              void change.run(() =>
                                endpoints.members.update(org.id, m.user_id, {
                                  status: m.status === "active" ? "suspended" : "active",
                                }),
                              )
                            }
                          >
                            {m.status === "active" ? "Suspend" : "Reactivate"}
                          </Button>
                          <Button
                            variant="ghost"
                            className="btn-danger"
                            aria-label={`Remove ${name}`}
                            onPress={() => setRemoving(m)}
                          >
                            Remove
                          </Button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Load>
      {removing ? (
        <ConfirmDialog
          title={`Remove ${removing.display_name || removing.email}?`}
          body={<p>They lose access to {org.name}. What they made stays with the organisation.</p>}
          confirmLabel="Remove"
          onConfirm={async () => {
            await change.run(() => endpoints.members.remove(org.id, removing.user_id));
            return null;
          }}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </>
  );
}

export default function Team({ org }: SectionProps) {
  const [inviting, setInviting] = useState(false);
  const manager = atLeast(org.role, "manager");
  return (
    <Page
      title="Team"
      context="Who can get in, and what they can do."
      actions={
        manager ? (
          <Button variant="primary" onPress={() => setInviting(true)}>
            Invite people
          </Button>
        ) : null
      }
    >
      <Section title="Members">
        <Members org={org} />
      </Section>
      {manager ? (
        <Section title="Pending invitations">
          <Invitations org={org} />
        </Section>
      ) : null}
      <Teams org={org} />
      {inviting ? <InviteDialog org={org} onClose={() => setInviting(false)} /> : null}
    </Page>
  );
}
