/** Change it once: every delivered file whose design says something else now, and new versions. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import type { OutdatedFile } from "../../api/production.ts";
import { Button, MenuItem } from "../../ui/primitives.tsx";
import { keys, production, unwrap, useAction, useOrgProjects } from "../query.ts";
import { href } from "../route.ts";
import { Empty, Load, More, Notice, Select, Tools } from "../ui.tsx";
import { Changes, sentTo } from "./parts.tsx";
import { Renew } from "./Renew.tsx";

export const useOutdated = (orgId: string, projectId = "", enabled = true) =>
  useQuery({
    queryKey: keys.of(orgId, "delivery", "outdated", projectId),
    queryFn: () =>
      unwrap(
        production.deliveries.outdated(orgId, projectId ? { project_id: projectId } : undefined),
      ),
    enabled,
    // The server compares for a few seconds at a time and says what is left.
    refetchInterval: (q) => (q.state.data?.unchecked ? 1500 : false),
  });

function Row({
  org,
  file,
  chosen,
  onChoose,
  onIntended,
}: {
  org: Org;
  file: OutdatedFile;
  chosen: boolean;
  onChoose: (chosen: boolean) => void;
  onIntended: () => void;
}) {
  return (
    <tr>
      <td className="bz-cell-check">
        <input
          type="checkbox"
          aria-label={`Choose ${file.name}, ${file.title}`}
          checked={chosen}
          disabled={!file.remakable}
          onChange={(e) => onChoose(e.target.checked)}
        />
      </td>
      <td>
        <span className="bz-primary">{file.name}</span>
        <small>
          {[file.format.toUpperCase(), file.project_name].filter(Boolean).join(" · ")}
          {file.remakable ? "" : " · Can't be made again here"}
        </small>
      </td>
      <td>
        <Changes changes={file.changes} />
      </td>
      <td>
        <a href={href(org.id, "deliveries", file.delivery_id)}>{file.title}</a>
        <small>
          {sentTo(file)}
          {file.draft_id ? (
            <>
              {" · "}
              <a href={href(org.id, "deliveries", file.draft_id)}>New version begun</a>
            </>
          ) : null}
        </small>
      </td>
      <td className="bz-cell-actions">
        {file.remakable ? (
          <More label={`More for ${file.name}`}>
            <MenuItem id="keep" onAction={onIntended}>
              Keep as sent
            </MenuItem>
          </More>
        ) : null}
      </td>
    </tr>
  );
}

export function OutOfDate({ org }: { org: Org }) {
  const [project, setProject] = useState("");
  const projects = useOrgProjects(org.id);
  const query = useOutdated(org.id, project);
  const action = useAction(keys.of(org.id, "delivery"));
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [renewing, setRenewing] = useState<OutdatedFile[] | null>(null);

  return (
    <Load query={query}>
      {({ items, total, unchecked }) => {
        // Everything is chosen until somebody takes a file out.
        const able = items.filter((f) => f.remakable);
        const chosen = able.filter((f) => !left.has(f.item_id));
        const leave = (ids: string[], out: boolean) => {
          const next = new Set(left);
          for (const id of ids) out ? next.add(id) : next.delete(id);
          setLeft(next);
        };
        return (
          <>
            <Tools>
              <Select
                hideLabel
                label="Project"
                value={project}
                onChange={setProject}
                options={[
                  { value: "", label: "All projects" },
                  ...(projects.data ?? []).map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
              <Button
                variant="primary"
                aria-label={`Update ${chosen.length} ${chosen.length === 1 ? "file" : "files"}`}
                isDisabled={chosen.length === 0}
                onPress={() => setRenewing(chosen)}
              >
                {chosen.length ? `Update ${chosen.length}…` : "Update…"}
              </Button>
            </Tools>
            {action.error ? <Notice tone="error">{action.error}</Notice> : null}
            {unchecked ? (
              <p className="bz-loading" role="status">
                Comparing {unchecked} more {unchecked === 1 ? "file" : "files"}…
              </p>
            ) : null}
            {items.length === 0 ? (
              unchecked ? null : (
                <Empty title="Everything delivered is up to date" />
              )
            ) : (
              <table className="bz-table bz-outdated">
                <caption className="bz-sr">Delivered files that are out of date</caption>
                <thead>
                  <tr>
                    <th scope="col" className="bz-cell-check">
                      <input
                        type="checkbox"
                        aria-label="Choose all"
                        checked={able.length > 0 && chosen.length === able.length}
                        disabled={able.length === 0}
                        ref={(box) => {
                          if (box)
                            box.indeterminate = chosen.length > 0 && chosen.length < able.length;
                        }}
                        onChange={(e) =>
                          leave(
                            able.map((f) => f.item_id),
                            !e.target.checked,
                          )
                        }
                      />
                    </th>
                    <th scope="col">File</th>
                    <th scope="col">Changed since</th>
                    <th scope="col">Sent with</th>
                    <th scope="col">
                      <span className="bz-sr">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((f) => (
                    <Row
                      key={f.item_id}
                      org={org}
                      file={f}
                      chosen={f.remakable && !left.has(f.item_id)}
                      onChoose={(on) => leave([f.item_id], !on)}
                      onIntended={() =>
                        void action.run(() =>
                          production.deliveries.intended(org.id, f.delivery_id, f.item_id, true),
                        )
                      }
                    />
                  ))}
                </tbody>
              </table>
            )}
            {total > items.length ? (
              <p className="hint">
                The {items.length} latest of {total}
              </p>
            ) : null}
            {renewing ? (
              <Renew org={org} files={renewing} onClose={() => setRenewing(null)} />
            ) : null}
          </>
        );
      }}
    </Load>
  );
}
