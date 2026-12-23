/** Design work off the main thread, in steps, so a job that is no longer wanted stops early. */
import { adaptSteps, versionsOf } from "@rune/engine/frames";
import { alike, generateSteps, signature } from "@rune/engine/generate";
import { applyStyle } from "@rune/engine/styles";
import type { FromWorker, Job, Results, ToWorker } from "./protocol.ts";

const cancelled = new Set<number>();
const post = (message: FromWorker) => self.postMessage(message);

/** Lets a cancellation arrive. A timer would be slowed down in a background tab. */
const pause = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });

function steps(job: Job): Generator<number, Results[Job["type"]]> | Results[Job["type"]] {
  if (job.type === "generate") return generateSteps(job.request);
  if (job.type === "versions") return others(job);
  if (job.type === "adapt") return adaptSteps(job.doc, job.pageId, job);
  const { operations, preview } = applyStyle(job.doc, job.choice);
  return { operations, preview };
}

/** Other arrangements: one that repeats the frame as it is would be no other version. */
function* others(job: Extract<Job, { type: "versions" }>) {
  const request = { ...versionsOf(job.doc, job.pageId, job.seed), count: 9 };
  const found = yield* generateSteps(request);
  const own = signature({ ...job.doc, pageOrder: [job.pageId] });
  return found.filter((c) => alike(signature(c.doc), own) < 0.75).slice(0, 8);
}

async function run(id: number, job: Job) {
  try {
    await pause();
    if (cancelled.has(id)) return;
    const work = steps(job);
    if (!("next" in work)) return post({ id, result: work });
    for (let step = work.next(); ; step = work.next()) {
      if (step.done) return post({ id, result: step.value });
      post({ id, done: step.value });
      await pause();
      if (cancelled.has(id)) return;
    }
  } catch (error) {
    post({ id, error: error instanceof Error ? error.message : String(error) });
  }
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  if ("cancel" in event.data) cancelled.add(event.data.id);
  else void run(event.data.id, event.data.job);
};
