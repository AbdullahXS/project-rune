/** Projects deleted from this device: back again, or gone for good. */
import { useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import type { ProjectSummary } from "../../platform/types.ts";
import { dropLeftover } from "../../store/leftover.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";

export const KEPT_DAYS = 30;
const DAY = 86_400_000;
const daysLeft = (at: string, now: number) =>
  Math.ceil((Date.parse(at) + KEPT_DAYS * DAY - now) / DAY);

async function removeForGood(id: string) {
  await getPlatform().projects.remove(id);
  dropLeftover(id);
}

/** Lets go of those whose time is over. The others, last deleted first. */
export async function emptyOld(now = Date.now()): Promise<ProjectSummary[]> {
  const kept: ProjectSummary[] = [];
  for (const project of await getPlatform().projects.deleted()) {
    if (daysLeft(project.deletedAt ?? "", now) <= 0) await removeForGood(project.id);
    else kept.push(project);
  }
  return kept.sort((a, b) => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? ""));
}

export function DeletedProjects({
  projects,
  now = Date.now(),
  onClose,
  onChanged,
}: {
  projects: readonly ProjectSummary[];
  now?: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [asked, setAsked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: Promise<void>) => {
    setError(null);
    await work.catch((e) => setError(reportError(e, "deleted projects").message));
    setAsked(null);
    onChanged();
  };
  return (
    <Dialog title="Recently deleted" isOpen onOpenChange={(open) => !open && onClose()}>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {projects.length === 0 ? <p>Nothing here.</p> : null}
      <ul className="deleted-projects">
        {projects.map(({ id, name, deletedAt = "" }) => {
          const days = daysLeft(deletedAt, now);
          return (
            <li key={id}>
              <p>
                <strong>{name}</strong>
                <span>{`${days} ${days === 1 ? "day" : "days"} left`}</span>
              </p>
              {asked === id ? (
                <Button
                  variant="danger"
                  aria-label={`Yes, delete for good: ${name}`}
                  onPress={() => void run(removeForGood(id))}
                >
                  Yes, delete for good
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  aria-label={`Delete for good: ${name}`}
                  onPress={() => setAsked(id)}
                >
                  Delete for good
                </Button>
              )}
              <Button
                aria-label={`Bring back ${name}`}
                onPress={() => void run(getPlatform().projects.setDeleted(id, null))}
              >
                Bring back
              </Button>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
