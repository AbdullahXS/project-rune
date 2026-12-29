/** The folded box, drawn by the same engine as 3D scenes. Drag or use the arrow keys to turn it. */
import type { Dieline } from "@rune/dielines";
import { createDocument, type RuneDocument, sequentialIds } from "@rune/document";
import type { Renderer } from "@rune/render";
import { useEffect, useRef, useState } from "react";
import { loadEngine } from "../../composition/engine.ts";
import { reportError } from "../../engine/errors.ts";
import type { Pictures } from "./art.ts";
import { buildScene, type FaceArt, type Look } from "./scene.ts";

interface Frame {
  doc: RuneDocument;
  compositionId: string;
}

const known = new WeakMap<Blob, string>();
let count = 0;
/** The renderer keeps pictures by id, so another picture needs another one. */
function idOf(blob: Blob): string {
  let id = known.get(blob);
  if (!id) {
    id = `a_preview${String(++count).padStart(8, "0")}`;
    known.set(blob, id);
  }
  return id;
}

const STEPS: Record<string, [number, number]> = {
  ArrowLeft: [-10, 0],
  ArrowRight: [10, 0],
  ArrowUp: [0, -10],
  ArrowDown: [0, 10],
};

export function Preview({
  dieline,
  pictures,
  look,
  onTurn,
}: {
  dieline: Dieline;
  pictures: Pictures | null;
  look: Look;
  onTurn: (dx: number, dy: number) => void;
}) {
  const host = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [problem, setProblem] = useState("");
  const blobs = useRef(new Map<string, Blob>());
  const engine = useRef<Renderer | null>(null);
  const wanted = useRef<Frame | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    const parent = host.current?.parentElement;
    if (!parent) return;
    const seen = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect;
      if (box) setSize({ width: Math.round(box.width), height: Math.round(box.height) });
    });
    seen.observe(parent);
    return () => seen.disconnect();
  }, []);

  /** Draws the newest frame; of what arrives meanwhile only the last is drawn after it. */
  const draw = useRef(async () => {
    const renderer = engine.current;
    if (!renderer || busy.current) return;
    busy.current = true;
    try {
      while (wanted.current && engine.current === renderer) {
        const next: Frame = wanted.current;
        wanted.current = null;
        renderer.setDocument(next.doc);
        await renderer.prepare(next.compositionId);
        if (engine.current !== renderer) return;
        renderer.render(next.compositionId, 0, {
          scale: Math.min(2, devicePixelRatio),
          transparent: true,
          sceneSamples: wanted.current ? 4 : 16,
        });
        host.current?.setAttribute("data-drawn", "");
      }
    } catch (error) {
      setProblem(reportError(error, "box preview").message);
    } finally {
      busy.current = false;
    }
  });

  useEffect(() => {
    let gone = false;
    loadEngine()
      .then((made) => {
        if (gone || !host.current) return;
        engine.current = made.createRenderer({
          canvas: host.current,
          assets: {
            image: async (id) => blobs.current.get(id) ?? null,
            font: async () => ({ family: "sans-serif" }),
          },
        });
        engine.current.onRestored = () => void draw.current();
        void draw.current();
      })
      .catch((error) => {
        if (!gone) setProblem(reportError(error, "box preview").message);
      });
    return () => {
      gone = true;
      engine.current?.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    if (size.width < 16 || size.height < 16) return;
    const ids = sequentialIds("box");
    const doc = createDocument({ name: "Preview", ids });
    const art = new Map<string, FaceArt>();
    const assets: RuneDocument["assets"] = {};
    const held = new Map<string, Blob>();
    const keep = (blob: Blob, width: number, height: number) => {
      const id = idOf(blob);
      held.set(id, blob);
      assets[id] = {
        id,
        kind: "image",
        name: "Artwork",
        origin: "generated",
        storage: {
          key: `local/${id}`,
          mime: "image/png",
          bytes: blob.size,
          width,
          height,
          sha256: "0".repeat(64),
        },
      };
      return id;
    };
    for (const [panel, p] of pictures?.faces ?? []) {
      art.set(panel, {
        picture: keep(p.picture, p.width, p.height),
        ...(p.mask && { mask: keep(p.mask, p.width, p.height) }),
      });
    }
    blobs.current = held;
    const built = buildScene(dieline, art, look, size, ids);
    for (const a of built.assets) assets[a.id] = a;
    wanted.current = {
      compositionId: built.composition.id,
      doc: {
        ...doc,
        assets,
        compositions: { [built.composition.id]: built.composition },
        scenes: { [built.scene.id]: built.scene },
      },
    };
    void draw.current();
  }, [dieline, pictures, look, size]);

  const last = useRef({ x: 0, y: 0 });
  return (
    <div className="pk-space">
      <canvas
        ref={host}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: turned with the arrow keys
        tabIndex={0}
        role="img"
        aria-label="Folded box. Turn it with the arrow keys."
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = { x: e.clientX, y: e.clientY };
          e.currentTarget.focus({ preventScroll: true });
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            const { x, y } = last.current;
            last.current = { x: e.clientX, y: e.clientY };
            onTurn((e.clientX - x) * 0.5, (e.clientY - y) * 0.5);
          }
        }}
        onKeyDown={(e) => {
          const step = STEPS[e.key];
          if (!step) return;
          e.preventDefault();
          onTurn(...step);
        }}
      />
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
