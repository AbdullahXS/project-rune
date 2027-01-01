import { Check, Download, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DialogTrigger, Popover, Dialog as RacDialog } from "react-aria-components";
import { createRoot } from "react-dom/client";
import { create } from "zustand";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { chooseFile } from "./file.ts";
import { dismiss, enqueue, type Job, saveAgain, useExports } from "./queue.ts";
import "./export.css";

const percent = (job: Job) => Math.floor((job.done / Math.max(1e-9, job.total)) * 100);

/** Only once enough is done for it to be more than a guess. */
export function timeLeft(job: Pick<Job, "done" | "total" | "since">, now: number): string | null {
  const share = job.done / job.total;
  const passed = (now - job.since) / 1000;
  if (!(share > 0.02 && share < 1) || passed < 4) return null;
  const left = (passed / share) * (1 - share);
  if (left < 50) return `${Math.max(5, Math.ceil(left / 5) * 5)} s left`;
  if (left < 3300) return `${Math.ceil(left / 60)} min left`;
  return `${(left / 3600).toFixed(1)} h left`;
}

/** One line for the whole list: what is being made, or what needs to be looked at. */
export function summary(jobs: readonly Job[]): string | null {
  const now = jobs.find((j) => j.state === "working");
  const waiting = jobs.filter((j) => j.state === "waiting").length;
  if (now) return `${percent(now)} %${waiting ? ` · ${waiting} more` : ""}`;
  if (waiting) return "Waiting";
  if (jobs.some((j) => j.state === "failed")) return "Not saved";
  return jobs.length ? "Saved" : null;
}

function Ring({ share }: { share: number }) {
  return (
    <svg className="ex-ring" viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r="6.25" pathLength={1} />
      <circle cx="8" cy="8" r="6.25" pathLength={1} strokeDasharray={`${share} 1`} />
    </svg>
  );
}

function SoFar({ picture }: { picture: ImageBitmap }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    el.width = picture.width;
    el.height = picture.height;
    el.getContext("2d")?.drawImage(picture, 0, 0);
  }, [picture]);
  return <canvas ref={canvas} className="comp-rays" role="img" aria-label="Picture so far" />;
}

function Row({ job }: { job: Job }) {
  const { order, state } = job;
  const again = state === "done" ? saveAgain(job.id) : undefined;
  const retry = async () => {
    const file = await chooseFile(order.name, {
      doc: order.doc,
      parts: [order.compositionId],
    });
    if (!file) return;
    dismiss(job.id);
    enqueue(order, file);
  };
  return (
    <li className="ex-row" data-state={state}>
      <div className="ex-name">
        <span title={order.name}>{order.name}</span>
        {state === "failed" ? (
          <p className="field-error">{job.message}</p>
        ) : (
          <small>
            {state === "waiting"
              ? "Waiting"
              : state === "done"
                ? "Saved"
                : [`${percent(job)} %`, timeLeft(job, performance.now())]
                    .filter(Boolean)
                    .join(" · ")}
          </small>
        )}
        {state === "working" ? (
          <progress aria-label={`Export of ${order.name}`} value={job.done} max={job.total} />
        ) : null}
        {job.picture && state === "working" ? <SoFar picture={job.picture} /> : null}
      </div>
      {state === "failed" ? (
        <IconButton icon={RotateCcw} label="Try again" onPress={() => void retry()} />
      ) : null}
      {again ? (
        <IconButton icon={Download} label="Download again" onPress={() => void again()} />
      ) : null}
      <IconButton
        icon={X}
        label={state === "working" || state === "waiting" ? "Cancel export" : "Remove"}
        onPress={() => dismiss(job.id)}
      />
    </li>
  );
}

/** Progress in the toolbar, and the list of exports behind it. Not there while there are none. */
export function ExportsButton() {
  const jobs = useExports((s) => s.jobs);
  const [open, setOpen] = useState(false);
  const text = summary(jobs);
  const now = jobs.find((j) => j.state === "working");
  const failed = jobs.find((j) => j.state === "failed");
  const ended = jobs.find((j) => j.state === "done");
  useEffect(() => {
    if (!text) setOpen(false);
  }, [text]);
  return (
    <>
      <span className="sr-only" role="status">
        {ended ? `Saved: ${ended.order.name}` : ""}
      </span>
      <span className="sr-only" role="alert">
        {failed ? `${failed.order.name} was not saved. ${failed.message}` : ""}
      </span>
      {text ? (
        <DialogTrigger isOpen={open} onOpenChange={setOpen}>
          <Button
            variant="ghost"
            className="ex-button"
            aria-label={`Exports: ${text}`}
            data-failed={failed && !now ? "" : undefined}
          >
            {now ? (
              <Ring share={now.done / now.total} />
            ) : failed ? (
              <TriangleAlert size={15} strokeWidth={1.5} aria-hidden />
            ) : (
              <Check size={15} strokeWidth={1.5} aria-hidden />
            )}
            <span>{text}</span>
          </Button>
          <Popover className="pop ex-pop" placement="bottom end" offset={6}>
            <RacDialog className="pop-body" aria-label="Exports">
              <ul className="ex-list">
                {jobs.map((job) => (
                  <Row key={job.id} job={job} />
                ))}
              </ul>
            </RacDialog>
          </Popover>
        </DialogTrigger>
      ) : null}
    </>
  );
}

/** A composition is open, whose own toolbar shows the exports. */
const useDocked = create<{ docks: number }>(() => ({ docks: 0 }));
export function useDock() {
  useEffect(() => {
    useDocked.setState((s) => ({ docks: s.docks + 1 }));
    return () => useDocked.setState((s) => ({ docks: s.docks - 1 }));
  }, []);
}

function Floating() {
  const docks = useDocked((s) => s.docks);
  const any = useExports((s) => s.jobs.length > 0);
  if (docks || !any) return null;
  return (
    <div className="ex-float">
      <ExportsButton />
    </div>
  );
}

let shown = false;
/** Everywhere else they are in the corner. Mounted with the first export, beside the app itself. */
export function showExports(): void {
  if (shown) return;
  shown = true;
  const host = document.createElement("div");
  document.body.append(host);
  createRoot(host).render(<Floating />);
}
