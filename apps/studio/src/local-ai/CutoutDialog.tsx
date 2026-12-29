/**
 * Cutting out a picture: find the subject, click on things, or paint by hand. The brush needs no
 * model, so the tool is complete without one.
 */
import type { ImageAsset } from "@rune/document";
import type { Matte } from "@rune/local-ai";
import { Brush, Eraser, MousePointerClick, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Amount } from "../editor/vector/Amount.tsx";
import { canCompile } from "../platform/compiled.ts";
import { useTouchSurface } from "../touch/use-surface.ts";
import { Button, Dialog, IconButton, Segmented } from "../ui/primitives.tsx";
import { useJob } from "./ai.ts";
import { between, type Dab, fileOf, matteOf, play, replay, type Step } from "./cut.ts";
import { ModelsDialog, useModels } from "./ModelsDialog.tsx";
import { Progress } from "./Progress.tsx";
import "./local-ai.css";

type Tool = "click" | "keep" | "erase";
/** Clicking asks a model; the brush needs none. */
const TOOLS = [
  { id: "click", label: "Click", icon: MousePointerClick },
  { id: "keep", label: "Keep", icon: Brush },
  { id: "erase", label: "Erase", icon: Eraser },
] as const;
/** Longest side of the view, in pixels of the screen. */
const VIEW = 1100;

export function CutoutDialog({
  source,
  mask,
  onDone,
  onClose,
}: {
  source: ImageAsset;
  /** The mask the picture has now. */
  mask: ImageAsset["storage"] | undefined;
  /** Null when the whole picture is to be kept. */
  onDone: (mask: OffscreenCanvas | null) => Promise<void>;
  onClose: () => void;
}) {
  const able = canCompile();
  const { width, height } = source.storage;
  const scale = Math.min(1, VIEW / Math.max(width, height));
  const view = useRef<HTMLCanvasElement>(null);
  const picture = useRef<{ file: Blob; small: ImageBitmap } | null>(null);
  const cut = useRef<OffscreenCanvasRenderingContext2D | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [tool, setTool] = useState<Tool>(able ? "click" : "erase");
  const [size, setSize] = useState(Math.max(4, Math.round(Math.max(width, height) / 20)));
  const [shown, setShown] = useState<"cut" | "both">("both");
  const [choices, setChoices] = useState<{ mattes: Matte[]; at: number; how: "add" | "take" }>();
  const [cursor, setCursor] = useState<Dab | null>(null);
  const [saving, setSaving] = useState(false);
  const stroke = useRef<Dab[] | null>(null);
  const job = useJob();
  const here = useModels();
  const { setProblem } = job;

  const draw = useCallback(() => {
    const canvas = view.current;
    const context = canvas?.getContext("2d");
    const now = picture.current;
    if (!canvas || !context || !now || !cut.current) return;
    const { width: w, height: h } = canvas;
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, w, h);
    context.drawImage(cut.current.canvas, 0, 0, w, h);
    context.globalCompositeOperation = "source-in";
    context.drawImage(now.small, 0, 0, w, h);
    if (shown === "both") {
      // What goes is still there, darker and tinted, so that it can be clicked.
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "rgb(120 0 30 / 0.62)";
      context.fillRect(0, 0, w, h);
      context.drawImage(now.small, 0, 0, w, h);
    }
    context.globalCompositeOperation = "source-over";
  }, [shown]);

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const file = await fileOf(source.storage);
        const small = await createImageBitmap(file, {
          resizeWidth: Math.max(1, Math.round(width * scale)),
          resizeHeight: Math.max(1, Math.round(height * scale)),
          resizeQuality: "high",
        });
        const old = mask ? await matteOf(await fileOf(mask), width, height) : null;
        if (gone) return;
        picture.current = { file, small };
        cut.current = new OffscreenCanvas(width, height).getContext("2d", {
          willReadFrequently: false,
        });
        setSteps(old ? [{ kind: "matte", matte: old, how: "set" }] : []);
      } catch {
        if (!gone) setProblem("This picture could not be read.");
      }
    })();
    return () => {
      gone = true;
      picture.current?.small.close();
      picture.current = null;
    };
  }, [source, mask, width, height, scale, setProblem]);

  useEffect(() => {
    if (!cut.current) return;
    replay(cut.current, steps);
    draw();
  }, [steps, draw]);

  /** Before anything is chosen: adding starts from nothing, taking away from the whole. */
  const start = (adding: boolean): Step[] =>
    steps.length ? steps : [{ kind: adding ? "none" : "all" }];
  const kind = here?.has("anything") ? "anything" : here?.has("people") ? "people" : "anything";

  const subject = async (what: "anything" | "people") => {
    const file = picture.current?.file;
    if (!file) return;
    const out = await job.run("subject", { picture: file, kind: what }, "Finding the subject");
    if (!out) return;
    setChoices(undefined);
    setSteps((s) => [...s, { kind: "matte", matte: out.matte, how: "set" }]);
  };

  const click = async (at: Dab, take: boolean) => {
    const file = picture.current?.file;
    if (!file || job.working) return;
    const out = await job.run(
      "pick",
      {
        picture: file,
        key: source.storage.sha256,
        points: [{ x: at.x / width, y: at.y / height, add: true }],
      },
      "Looking",
    );
    const matte = out?.mattes[out.best];
    if (!out || !matte) return;
    const how = take ? "take" : "add";
    setSteps([...start(!take), { kind: "matte", matte, how }]);
    setChoices({ mattes: out.mattes, at: out.best, how });
  };
  /** The same click meant a smaller or larger thing. */
  const other = (by: number) => {
    if (!choices) return;
    const at = choices.at + by;
    const matte = choices.mattes[at];
    if (!matte) return;
    setSteps((s) => [...s.slice(0, -1), { kind: "matte", matte, how: choices.how }]);
    setChoices({ ...choices, at });
  };

  const point = (e: { clientX: number; clientY: number; currentTarget: Element }): Dab => {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / box.width) * width,
      y: ((e.clientY - box.top) / box.height) * height,
    };
  };
  const paint = (dabs: Dab[], keep: boolean) => {
    if (!cut.current) return;
    play(cut.current, { kind: "stroke", keep, size, dabs });
    draw();
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const at = point(e);
    if (tool === "click") return void click(at, e.altKey);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!steps.length && cut.current) play(cut.current, { kind: tool === "keep" ? "none" : "all" });
    stroke.current = [at];
    paint([at], tool === "keep");
  };
  const move = (e: React.PointerEvent) => {
    const at = point(e);
    setCursor(at);
    if (!stroke.current) return;
    const dabs = between(stroke.current.at(-1), at, size);
    stroke.current.push(...dabs);
    paint(dabs, tool === "keep");
  };
  const up = () => {
    const dabs = stroke.current;
    stroke.current = null;
    if (!dabs) return;
    setChoices(undefined);
    setSteps([...start(tool === "keep"), { kind: "stroke", keep: tool === "keep", size, dabs }]);
  };
  /** Without a mouse: arrows move the mark, Enter uses the tool there. */
  const key = (e: React.KeyboardEvent) => {
    const far = Math.max(width, height) / (e.shiftKey ? 10 : 50);
    const by = {
      ArrowLeft: [-far, 0],
      ArrowRight: [far, 0],
      ArrowUp: [0, -far],
      ArrowDown: [0, far],
    }[e.key];
    const now = cursor ?? { x: width / 2, y: height / 2 };
    if (by) {
      e.preventDefault();
      setCursor({
        x: Math.max(0, Math.min(width, now.x + (by[0] as number))),
        y: Math.max(0, Math.min(height, now.y + (by[1] as number))),
      });
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (tool === "click") return void click(now, e.altKey);
      setChoices(undefined);
      setSteps([
        ...start(tool === "keep"),
        { kind: "stroke", keep: tool === "keep", size, dabs: [now] },
      ]);
    }
  };

  /** Two fingers bring the picture nearer; the dialog itself stays. */
  const stage = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState({ k: 1, x: 0, y: 0 });
  const held = useRef(near);
  useTouchSurface(stage, {
    view: {
      start: () => {
        held.current = near;
      },
      move: ({ k, from, at }) => {
        const r = (stage.current as HTMLDivElement).getBoundingClientRect();
        const middle = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        const was = held.current;
        const next = Math.max(1, Math.min(12, was.k * k));
        const by = next / was.k;
        setNear(
          next === 1
            ? { k: 1, x: 0, y: 0 }
            : {
                k: next,
                x: at.x - middle.x - (from.x - middle.x - was.x) * by,
                y: at.y - middle.y - (from.y - middle.y - was.y) * by,
              },
        );
      },
    },
    undo: () => undo(),
    draws: () => tool !== "click",
  });

  const undo = () => {
    setChoices(undefined);
    // The step that only set the ground goes with the first real one.
    setSteps((s) =>
      s.length === 2 && (s[0]?.kind === "none" || s[0]?.kind === "all") ? [] : s.slice(0, -1),
    );
  };
  const done = async () => {
    setSaving(true);
    try {
      await onDone(steps.length && cut.current ? cut.current.canvas : null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog title="Cut out" isOpen wide onOpenChange={(open) => !open && onClose()}>
        <div className="lai-cut">
          <div className="lai-cut-tools">
            <Segmented
              label="Tool"
              value={tool}
              onChange={setTool}
              options={TOOLS.filter((t) => able || t.id !== "click")}
            />
            {able ? (
              <Button isDisabled={job.working !== null} onPress={() => void subject(kind)}>
                Find subject
              </Button>
            ) : null}
            {able && here?.has("anything") && here.has("people") ? (
              <Button isDisabled={job.working !== null} onPress={() => void subject("people")}>
                Find people
              </Button>
            ) : null}
            <Button
              isDisabled={!steps.length}
              onPress={() => {
                setChoices(undefined);
                setSteps((s) => [...s, { kind: "invert" }]);
              }}
            >
              Swap
            </Button>
            <IconButton icon={Undo2} label="Undo" isDisabled={!steps.length} onPress={undo} />
            <Segmented
              label="View"
              value={shown}
              onChange={setShown}
              options={[
                { id: "both", label: "Both" },
                { id: "cut", label: "Result" },
              ]}
            />
          </div>
          <div ref={stage} className="lai-stage" data-tool={tool}>
            {/* biome-ignore lint/a11y/useSemanticElements: a drawing surface with keys of its own */}
            <div
              className="lai-canvas"
              role="application"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: it takes keys
              tabIndex={0}
              aria-label={
                tool === "click"
                  ? "Picture. Click a thing to keep it, with Alt to take it away. Arrow keys and Enter work too."
                  : "Picture. Paint to change the cut-out. Arrow keys and Enter work too."
              }
              style={
                {
                  aspectRatio: `${width} / ${height}`,
                  "--shape": width / height,
                  ...(near.k > 1 && {
                    transform: `translate(${near.x}px, ${near.y}px) scale(${near.k})`,
                  }),
                } as React.CSSProperties
              }
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              onPointerLeave={() => !stroke.current && setCursor(null)}
              onKeyDown={key}
            >
              <canvas
                ref={view}
                width={Math.max(1, Math.round(width * scale))}
                height={Math.max(1, Math.round(height * scale))}
              />
              {cursor ? (
                <span
                  className="lai-cursor"
                  aria-hidden
                  style={{
                    left: `${(cursor.x / width) * 100}%`,
                    top: `${(cursor.y / height) * 100}%`,
                    width: tool === "click" ? 12 : `${(size / width) * 100}%`,
                  }}
                />
              ) : null}
            </div>
          </div>
          <div className="lai-cut-foot">
            {job.working ? (
              <Progress working={job.working} onCancel={job.cancel} />
            ) : tool !== "click" ? (
              <Amount
                label="Brush size"
                value={size}
                min={2}
                max={Math.round(Math.max(width, height) / 3)}
                unit="px"
                onChange={setSize}
              />
            ) : choices && choices.mattes.length > 1 ? (
              <>
                <Button isDisabled={choices.at === 0} onPress={() => other(-1)}>
                  Smaller part
                </Button>
                <Button
                  isDisabled={choices.at === choices.mattes.length - 1}
                  onPress={() => other(1)}
                >
                  Larger part
                </Button>
              </>
            ) : null}
          </div>
          {job.problem ? (
            <p role="alert" className="field-error">
              {job.problem}
            </p>
          ) : null}
        </div>
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button
            variant="primary"
            isDisabled={saving || job.working !== null}
            onPress={() => void done()}
          >
            {saving ? "Cutting out…" : "Cut out"}
          </Button>
        </div>
      </Dialog>
      {job.needs ? <ModelsDialog wanted={job.needs} onClose={job.settled} /> : null}
    </>
  );
}
