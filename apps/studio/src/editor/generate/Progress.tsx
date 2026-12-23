import { Button } from "../../ui/primitives.tsx";
import type { Job } from "./protocol.ts";
import type { JobState } from "./use-job.ts";

/** What a running job shows: a bar, how far it is and a way to stop it. */
export function Progress<T extends Job["type"]>({
  job,
  of,
}: {
  job: JobState<T>;
  of?: number | undefined;
}) {
  if (job.failed) {
    return (
      <p className="gen-note" role="alert">
        That did not work. The error log has the details.
      </p>
    );
  }
  if (!job.busy) return null;
  return (
    <div className="gen-progress">
      <progress aria-label="Designing" {...(of && job.done ? { value: job.done, max: of } : {})} />
      <Button variant="ghost" onPress={job.cancel}>
        Stop
      </Button>
    </div>
  );
}
