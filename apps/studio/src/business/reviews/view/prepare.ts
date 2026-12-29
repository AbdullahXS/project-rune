/** Draws what a client sees of a review and hands it to the server, which checks and keeps it. */
import { outputPages, type RuneDocument } from "@rune/document";
import { api } from "../../../api/client.ts";
import type { ApiResult } from "../../../api/errors.ts";
import { errorMessage } from "../../../api/messages.ts";
import { sendInPieces } from "../../../api/pieces.ts";
import { reportError } from "../../../engine/errors.ts";
import { production } from "../../query.ts";
import type { Step } from "../films.ts";

/** Something the person can act on, in words for them. */
class Told extends Error {}

interface Ask {
  orgId: string;
  signal: AbortSignal;
  onStep?: (step: Step) => void;
}

const WHAT = "the pages";

function got<T>(answer: ApiResult<T>): T {
  if (!answer.ok) throw new Told(errorMessage(answer.error));
  return answer.data;
}

async function send(ask: Ask, projectId: string, stored: unknown, pageIds: string[] | null) {
  const { orgId, signal, onStep } = ask;
  const step = (doing: Step["doing"], done: number) => onStep?.({ name: WHAT, doing, done });
  step("making", 0);
  const [{ withFiles }, { drawView, packView }] = await Promise.all([
    import("../../deliveries/render.ts"),
    import("./make-view.ts"),
  ]);
  const doc: RuneDocument = await withFiles(projectId, stored);
  const all = outputPages(doc);
  const drawn = await drawView(doc, pageIds ? all.filter((id) => pageIds.includes(id)) : all, {
    signal,
    onProgress: (done) => step("making", done),
  });
  const packed = await packView(drawn);
  step("sending", 0);
  return got(
    await sendInPieces(api.http, orgId, packed, "review", {
      signal,
      onProgress: (done) => step("sending", done),
    }),
  );
}

async function told<T>(ask: Ask, run: () => Promise<T>): Promise<T | { problem: string }> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Told) return { problem: error.message };
    if (ask.signal.aborted) return { problem: "Stopped." };
    return { problem: reportError(error, "a client's view of a review").message };
  }
}

/** For a review or a round about to be opened. `pageIds`: null for every page. */
export const makeView = (ask: Ask & { projectId: string; pageIds: string[] | null }) =>
  told(ask, async (): Promise<{ id: string }> => {
    const project = got(await api.projects.get(ask.projectId));
    const upload_id = await send(ask, ask.projectId, project.document, ask.pageIds);
    const { revision } = project;
    return got(
      await production.reviews.addView(ask.orgId, {
        upload_id,
        project_id: ask.projectId,
        revision,
      }),
    );
  });

/** For a review that is open already and has none, from the design it froze. */
export const makeMissingView = (ask: Ask & { review: { id: string; project_id: string } }) =>
  told(ask, async (): Promise<{ id: string }> => {
    const { id, project_id } = ask.review;
    const { document } = got(await production.reviews.document(ask.orgId, id));
    const upload_id = await send(ask, project_id, document, null);
    const added = await production.reviews.addView(ask.orgId, { upload_id, review_id: id });
    // Somebody else of the team was faster.
    if (!added.ok && added.error.code === "client_view_exists") return { id };
    return got(added);
  });
