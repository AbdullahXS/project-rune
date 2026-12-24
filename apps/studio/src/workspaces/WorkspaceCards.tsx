/** The kinds of work as cards, for a home without projects. */
import { GROUPS, WORKSPACES, type WorkspaceId } from "./registry.ts";
import { WorkspaceMark } from "./WorkspaceMark.tsx";

export function WorkspaceCards({ onPick }: { onPick: (id: WorkspaceId) => void }) {
  return (
    <div className="ws-groups">
      {GROUPS.map((group) => (
        <section key={group.id} aria-label={group.label}>
          <h2>{group.label}</h2>
          {WORKSPACES.filter((w) => w.group === group.id).map((w) => (
            <button key={w.id} type="button" className="ws-card" onClick={() => onPick(w.id)}>
              <WorkspaceMark id={w.id} size={48} />
              <span>
                <strong>{w.label}</strong>
                <small>{w.about}</small>
              </span>
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}
