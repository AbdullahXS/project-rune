import type { RuneDocument } from "@rune/document";
import { X } from "lucide-react";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { Line, Section, Toggle } from "../inspector/parts.tsx";
import type { Session } from "../session.ts";
import { NumberField } from "../ValueFields.tsx";
import * as ramp from "./ramp.ts";
import "./film.css";

/** Reads a clip as it is stored now, changes its speeds and says what went wrong. */
function change(
  s: Session,
  layerId: string,
  label: string,
  make: (doc: RuneDocument, layer: ramp.RampLayer) => ramp.RampResult,
) {
  const layer = s.comp().layers[layerId];
  if (!ramp.canRamp(layer) || layer.locked) return;
  const { ops, problem } = make(s.editor.getState().doc, layer);
  if (problem) s.view.getState().set({ notice: problem });
  else s.run(ops, label);
}

/** Splits, freezes and turns round: also for the menus and keys of the timeline. */
export const speedActions = {
  split: (s: Session, id: string) =>
    change(s, id, "Split speed", (doc, l) =>
      ramp.splitSpeed(doc, s.comp(), l, s.view.getState().time),
    ),
  freeze: (s: Session, id: string) =>
    change(s, id, "Freeze frame", (doc, l) =>
      ramp.freezeAt(doc, s.comp(), l, s.view.getState().time),
    ),
  reverse: (s: Session, id: string) =>
    change(s, id, "Reverse", (doc, l) => ramp.reverse(doc, s.comp(), l)),
  reset: (s: Session, id: string) =>
    change(s, id, "Reset speed", (doc, l) => ramp.resetSpeed(doc, s.comp(), l)),
};

const clock = (t: number) => {
  const tenths = Math.round(t * 10);
  const seconds = (tenths % 600) / 10;
  return `${Math.floor(tenths / 600)}:${seconds.toFixed(1).padStart(4, "0")}`;
};

/** How fast a clip runs: one speed, or several one after another, standing still or backwards. */
export function SpeedSection({
  doc,
  layer,
  heard = false,
}: {
  doc: RuneDocument;
  layer: ramp.RampLayer;
  heard?: boolean;
}) {
  const session = useSession();
  const { list } = ramp.speedsOf(layer);
  const ramped = ramp.isRamped(layer);
  const locked = Boolean(layer.locked);
  const several = list.length > 1;
  const stored = () => session.comp().layers[layer.id] as ramp.RampLayer;
  let at = layer.start;
  return (
    <Section label="Speed" title="Speed">
      {list.map((stretch, i) => {
        const from = at;
        at += stretch.length;
        const still = Math.abs(stretch.speed) < 1e-4;
        const name = still ? "Freeze" : "Speed";
        const label = several ? `${name} from ${clock(from)}` : name;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a stretch is known by its place
          <div key={i} className={several ? "speed-row" : undefined}>
            <Line label={several ? clock(from) : name}>
              {still ? (
                <NumberField
                  label={`${label}, seconds`}
                  value={stretch.length}
                  min={1 / session.comp().fps}
                  max={3600}
                  unit="s"
                  step={0.1}
                  disabled={locked}
                  onValue={(v, edit) =>
                    edit.apply(
                      ramp.setStillLength(doc, session.comp(), stored(), i, v).ops,
                      `${layer.id}:still${i}`,
                    )
                  }
                />
              ) : (
                <NumberField
                  label={label}
                  value={stretch.speed}
                  min={-ramp.FASTEST}
                  max={ramp.FASTEST}
                  scale={100}
                  unit="%"
                  disabled={locked}
                  onValue={(v, edit) =>
                    edit.apply(
                      // One even speed leaves the ends of the clip alone, as trimming does.
                      ramped || v < ramp.SLOWEST
                        ? ramp.setStretchSpeed(doc, session.comp(), stored(), i, v).ops
                        : [setOp(session.comp(), layer.id, "props.speed", v)],
                      `${layer.id}:speed${i}`,
                    )
                  }
                />
              )}
              {still && several ? <span className="speed-kind">Freeze</span> : null}
              {several ? (
                <button
                  type="button"
                  className="ci-remove speed-remove"
                  aria-label={`Remove ${label.toLowerCase()}`}
                  title="Remove"
                  disabled={locked}
                  onClick={() =>
                    change(session, layer.id, "Remove speed", (d, l) =>
                      ramp.removeStretch(d, session.comp(), l, i),
                    )
                  }
                >
                  <X size={12} aria-hidden />
                </button>
              ) : null}
            </Line>
          </div>
        );
      })}
      {several ? (
        <Line label="Smooth">
          <Toggle
            label="Smooth changes of speed"
            value={ramp.isSmooth(layer)}
            disabled={locked}
            onChange={(on) =>
              change(session, layer.id, "Smooth speed", (d, l) =>
                ramp.setSmooth(d, session.comp(), l, on),
              )
            }
          />
        </Line>
      ) : null}
      {heard && layer.type !== "comp" ? (
        <Line label="Keep pitch">
          <Toggle
            label="Keep pitch"
            value={Boolean(layer.props.keepPitch)}
            disabled={locked}
            onChange={(on) =>
              session.run(
                [setOp(session.comp(), layer.id, "props.keepPitch", on || undefined)],
                "Keep pitch",
              )
            }
          />
        </Line>
      ) : null}
      <div className="speed-buttons">
        <button
          type="button"
          className="btn btn-small"
          disabled={locked}
          title="Another speed from the playhead on"
          onClick={() => speedActions.split(session, layer.id)}
        >
          Split
        </button>
        <button
          type="button"
          className="btn btn-small"
          disabled={locked}
          title="Hold the picture under the playhead"
          onClick={() => speedActions.freeze(session, layer.id)}
        >
          Freeze
        </button>
        <button
          type="button"
          className="btn btn-small"
          disabled={locked}
          onClick={() => speedActions.reverse(session, layer.id)}
        >
          Reverse
        </button>
        {ramped ? (
          <button
            type="button"
            className="btn btn-small"
            disabled={locked}
            onClick={() => speedActions.reset(session, layer.id)}
          >
            Reset
          </button>
        ) : null}
      </div>
    </Section>
  );
}
