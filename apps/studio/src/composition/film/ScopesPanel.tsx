import {
  type Rgb,
  SCOPES,
  type ScopeColours,
  type ScopeKind,
  vectorPlace,
} from "@rune/render/scopes";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { IconButton } from "../../ui/primitives.tsx";
import { useSession } from "../context.tsx";
import { redrawStage, watchFrames } from "./scope-feed.ts";
import type { ScopeAnswer, ScopeJob } from "./scopes.worker.ts";

const NAMES: Record<ScopeKind, string> = {
  waveform: "Waveform",
  parade: "Parade",
  vector: "Vector",
  histogram: "Histogram",
};
const KEY = "rune.scopes";

function stored(): ScopeKind[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "null");
    const kept = SCOPES.filter((k) => Array.isArray(list) && list.includes(k));
    if (kept.length) return kept;
  } catch {
    // The usual ones are fine.
  }
  return ["waveform", "vector"];
}

/** Colours of the interface as numbers, whatever way they are written. */
function colours(at: Element): ScopeColours {
  const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const style = getComputedStyle(at);
  const read = (name: string): Rgb => {
    if (!c) return [128, 128, 128];
    c.fillStyle = style.getPropertyValue(name).trim();
    c.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = c.getImageData(0, 0, 1, 1).data;
    return [r, g, b];
  };
  return {
    text: read("--text"),
    red: read("--danger"),
    green: read("--hue-draw"),
    blue: read("--hue-arrange"),
  };
}

/** The places of the pure colours at three quarters strength, as on every vector scope. */
const TARGETS = (
  [
    ["R", 191, 0, 0],
    ["Y", 191, 191, 0],
    ["G", 0, 191, 0],
    ["C", 0, 191, 191],
    ["B", 0, 0, 191],
    ["M", 191, 0, 191],
  ] as const
).map(([name, r, g, b]) => [name, ...vectorPlace(r, g, b)] as const);

function Lines({ kind }: { kind: ScopeKind }) {
  if (kind === "vector") {
    return (
      <svg className="scope-lines" viewBox="0 0 256 256" aria-hidden="true">
        <circle cx={128} cy={128} r={110} />
        <path d="M128 18V238M18 128H238" />
        {/* Skin of every shade lies along this line. */}
        <path d="M128 128L68 34" className="scope-skin" />
        {TARGETS.map(([name, x, y]) => (
          <g key={name}>
            <rect x={x * 256 - 5} y={y * 256 - 5} width={10} height={10} />
            <text x={x * 256 + 8} y={y * 256 + 4}>
              {name}
            </text>
          </g>
        ))}
      </svg>
    );
  }
  return (
    <svg
      className="scope-lines"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d={
          kind === "histogram"
            ? "M25 0V100M50 0V100M75 0V100"
            : `M0 25H100M0 50H100M0 75H100${kind === "parade" ? "M33.3 0V100M66.6 0V100" : ""}`
        }
      />
    </svg>
  );
}

const percent = (v: number) => (v > 0 && v < 0.001 ? "<0.1%" : `${(v * 100).toFixed(1)}%`);

/** Measures the picture on the stage as it changes and plays. */
export default function ScopesPanel() {
  const session = useSession();
  const [kinds, setKinds] = useState(stored);
  const [ends, setEnds] = useState({ black: 0, white: 0 });
  const root = useRef<HTMLElement>(null);
  const latest = useRef(kinds);
  latest.current = kinds;

  useEffect(() => {
    const worker = new Worker(new URL("./scopes.worker.ts", import.meta.url), { type: "module" });
    let busy = false;
    let missed = false;
    let gone = false;
    worker.onerror = (e) => {
      busy = false;
      reportError(new Error(e.message), "scopes");
    };
    worker.onmessage = ({ data }: MessageEvent<ScopeAnswer>) => {
      busy = false;
      for (const { kind, image } of data.pictures) {
        const canvas = root.current?.querySelector<HTMLCanvasElement>(`canvas[data-kind=${kind}]`);
        if (!canvas) continue;
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext("2d")?.putImageData(image, 0, 0);
        canvas.dataset.ready = "true";
      }
      setEnds({ black: data.black, white: data.white });
      // The last picture is always measured, also when it came while the worker was busy.
      if (missed) {
        missed = false;
        redrawStage();
      }
    };
    const off = watchFrames((canvas) => {
      if (busy) {
        missed = true;
        return;
      }
      if (!root.current) return;
      busy = true;
      const paint = colours(root.current);
      createImageBitmap(canvas).then(
        (picture) => {
          if (gone) return picture.close();
          const job: ScopeJob = { picture, kinds: latest.current, colours: paint };
          worker.postMessage(job, [picture]);
        },
        () => {
          busy = false;
        },
      );
    });
    // Another theme has other colours.
    const theme = new MutationObserver(redrawStage);
    theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => {
      gone = true;
      off();
      theme.disconnect();
      worker.terminate();
    };
  }, []);

  const toggle = (kind: ScopeKind) => {
    const next = SCOPES.filter((k) => (k === kind) !== kinds.includes(k));
    if (!next.length) return;
    setKinds(next);
    latest.current = next;
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // A convenience only.
    }
    redrawStage();
  };

  return (
    <section ref={root} className="scopes" aria-label="Scopes">
      <div className="scopes-head">
        {SCOPES.map((kind) => (
          <button
            key={kind}
            type="button"
            className="btn btn-small"
            aria-pressed={kinds.includes(kind)}
            onClick={() => toggle(kind)}
          >
            {NAMES[kind]}
          </button>
        ))}
        <IconButton
          icon={X}
          label="Close scopes"
          onPress={() => session.view.getState().set({ scopes: false })}
        />
      </div>
      <div className="scopes-list">
        {kinds.map((kind) => (
          <div key={kind} className="scope" data-kind={kind}>
            <canvas data-kind={kind} role="img" aria-label={NAMES[kind]} />
            <Lines kind={kind} />
          </div>
        ))}
      </div>
      <p className="scopes-ends">
        <span>{`Clipped black ${percent(ends.black)}`}</span>
        <span>{`Clipped white ${percent(ends.white)}`}</span>
      </p>
    </section>
  );
}
