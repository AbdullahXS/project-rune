import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org, Team } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { atLeast } from "../permissions.ts";
import { endpoints, keys, unwrap, useAction, useMembers } from "../query.ts";
import { ConfirmDialog, Empty, FormDialog, Load, Notice, Section, Select } from "../ui.tsx";

function TeamRow({ org, team, onEdit }: { org: Org; team: Team; onEdit: () => void }) {
  const manager = atLeast(org.role, "manager");
  const key = keys.of(org.id, "teams", team.id);
  const inTeam = useQuery({
    queryKey: key,
    queryFn: () => unwrap(endpoints.teams.members(org.id, team.id)),
  });
  const members = useMembers(org.id, manager);
  const change = useAction(key);
  const taken = new Set(inTeam.data?.map((m) => m.user_id));
  const addable = (members.data ?? []).filter(
    (m) => m.status === "active" && !taken.has(m.user_id),
  );

  return (
    <li className="bz-item">
      <div className="bz-item-head">
        <div>
          <h3>{team.name}</h3>
          <small>{team.department || "No department"}</small>
        </div>
        {manager ? (
          <Button variant="ghost" aria-label={`Edit ${team.name}`} onPress={onEdit}>
            Edit
          </Button>
        ) : null}
      </div>
      {change.error ? <Notice tone="error">{change.error}</Notice> : null}
      <Load query={inTeam}>
        {(list) => (
          <ul className="bz-chips" aria-label={`Members of ${team.name}`}>
            {list.map((m) => (
              <li key={m.user_id}>
                {m.display_name || m.email}
                {manager ? (
                  <button
                    type="button"
                    aria-label={`Remove ${m.display_name || m.email} from ${team.name}`}
                    onClick={() =>
                      void change.run(() =>
                        endpoints.teams.removeMember(org.id, team.id, m.user_id),
                      )
                    }
                  >
                    ×
                  </button>
                ) : null}
              </li>
            ))}
            {list.length === 0 ? <li className="bz-chip-empty">No members yet</li> : null}
          </ul>
        )}
      </Load>
      {manager && addable.length > 0 ? (
        <Select
          hideLabel
          label={`Add a member to ${team.name}`}
          value=""
          onChange={(userId) => {
            if (userId) void change.run(() => endpoints.teams.addMember(org.id, team.id, userId));
          }}
          options={[
            { value: "", label: "Add a member…" },
            ...addable.map((m) => ({ value: m.user_id, label: m.display_name || m.email })),
          ]}
        />
      ) : null}
    </li>
  );
}

function TeamDialog({ org, team, onClose }: { org: Org; team: Team | null; onClose: () => void }) {
  const [name, setName] = useState(team?.name ?? "");
  const [department, setDepartment] = useState(team?.department ?? "");
  const [deleting, setDeleting] = useState(false);
  const save = useAction(keys.of(org.id, "teams"));

  if (team && deleting)
    return (
      <ConfirmDialog
        title={`Delete the team ${team.name}?`}
        body={<p>Its members stay in the organisation.</p>}
        confirmLabel="Delete team"
        onConfirm={async () => {
          await save.run(() => endpoints.teams.remove(org.id, team.id));
          return null;
        }}
        onClose={onClose}
      />
    );

  return (
    <FormDialog
      title={team ? "Edit team" : "New team"}
      submitLabel={team ? "Save" : "Create team"}
      onClose={onClose}
      canSubmit={Boolean(name.trim())}
      onSubmit={async () => {
        const body = { name: name.trim(), department: department.trim() };
        const r = team
          ? await endpoints.teams.update(org.id, team.id, body)
          : await endpoints.teams.create(org.id, body);
        if (!r.ok) return errorMessage(r.error);
        await save.run(async () => r);
        return null;
      }}
    >
      <TextField label="Name" value={name} onChange={setName} autoFocus maxLength={120} />
      <TextField label="Department" value={department} onChange={setDepartment} maxLength={120} />
      {team ? (
        <div>
          <Button variant="ghost" className="btn-danger" onPress={() => setDeleting(true)}>
            Delete this team
          </Button>
        </div>
      ) : null}
    </FormDialog>
  );
}

export function Teams({ org }: { org: Org }) {
  const manager = atLeast(org.role, "manager");
  const teams = useQuery({
    queryKey: keys.of(org.id, "teams"),
    queryFn: () => unwrap(endpoints.teams.list(org.id)),
  });
  // `undefined`: closed. `null`: creating.
  const [editing, setEditing] = useState<Team | null | undefined>(undefined);
  return (
    <Section
      title="Teams and departments"
      actions={manager ? <Button onPress={() => setEditing(null)}>New team</Button> : null}
    >
      <Load query={teams}>
        {(list) =>
          list.length === 0 ? (
            <Empty title="No teams">
              {manager
                ? "Group people by discipline or department so you can see who belongs where."
                : "A manager can group people into teams."}
            </Empty>
          ) : (
            <ul className="bz-list">
              {list.map((t) => (
                <TeamRow key={t.id} org={org} team={t} onEdit={() => setEditing(t)} />
              ))}
            </ul>
          )
        }
      </Load>
      {editing !== undefined ? (
        <TeamDialog org={org} team={editing} onClose={() => setEditing(undefined)} />
      ) : null}
    </Section>
  );
}
