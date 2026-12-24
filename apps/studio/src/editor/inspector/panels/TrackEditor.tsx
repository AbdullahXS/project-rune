/** Columns or rows drawn in proportion: drag a line, press a track, add another. */
import { Plus, Trash2 } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import { IconAction, NumberField, PopoverButton } from "../../controls/index.tsx";
import { useStyleCtx } from "../style-context.tsx";
import {
  columnsOf,
  dragLine,
  EQUAL,
  MAX_TRACKS,
  parseTrack,
  share,
  type Track,
  type Tracks,
  trackText,
  writeColumns,
} from "../track-model.ts";

const PRESETS = [
  { id: "1fr", label: "1fr", hint: "Share", value: { fr: 1 } },
  { id: "2fr", label: "2fr", hint: "Share", value: { fr: 2 } },
  { id: "auto", label: "auto", hint: "Content", value: "auto" },
  { id: "240", label: "240", hint: "Fixed", value: 240 },
] as const satisfies readonly { id: string; label: string; hint: string; value: Track }[];

export function TrackEditor({ axis }: { axis: "columns" | "rows" }) {
  const ctx = useStyleCtx();
  const bar = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const read = (key: "gridColumns" | "gridTemplateColumns" | "gridTemplateRows") =>
    ctx.resolve(key).value as never;
  const tracks: Tracks =
    axis === "columns"
      ? columnsOf({
          gridColumns: read("gridColumns"),
          gridTemplateColumns: read("gridTemplateColumns"),
        })
      : (read("gridTemplateRows") ?? []);
  const name = axis === "columns" ? "Column" : "Row";
  const write = (next: Tracks) => {
    if (axis === "columns") {
      const { set, unset } = writeColumns(next);
      setError(ctx.apply({ set, unset }, "Columns", "columns"));
    } else if (next.length === 0) {
      setError(ctx.apply({ unset: ["gridTemplateRows"] }, "Rows", "rows"));
    } else setError(ctx.apply({ set: { gridTemplateRows: next } }, "Rows", "rows"));
  };
  const drag = (at: number) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    const cells = [...(bar.current?.querySelectorAll<HTMLElement>(".tk-cell") ?? [])];
    const sizes = cells.map((c) => c.getBoundingClientRect().width);
    const from = e.clientX;
    const start = tracks;
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => write(dragLine(start, sizes, at, ev.clientX - from));
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  };
  return (
    <fieldset className="tk" aria-label={`${name}s`}>
      <span className="ct-caption">{name}s</span>
      <div className="tk-line">
        <div className="tk-bar" ref={bar}>
          {tracks.length === 0 ? <span className="tk-auto">Automatic</span> : null}
          {tracks.map((track, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: a track is its place in the list
              key={i}
              className="tk-cell"
              style={{ flexGrow: share(track) ?? 1 }}
            >
              <PopoverButton
                label={`${name} ${i + 1}: ${trackText(track)}`}
                className="tk-open"
                width={200}
                button={trackText(track).replace("px", "")}
              >
                <div className="tk-edit">
                  <NumberField<Track>
                    label={`${name} ${i + 1} size`}
                    caption={false}
                    value={track}
                    toText={trackText}
                    parse={parseTrack}
                    step={(t, d, s) => {
                      const now = parseTrack(t);
                      if (!now.ok || typeof now.value === "string") return null;
                      const fr = share(now.value);
                      if (fr !== null) {
                        return { ok: true, value: { fr: Math.max(1, Math.round(fr) + d) } };
                      }
                      return typeof now.value === "number"
                        ? { ok: true, value: Math.max(0, now.value + d * (s ? 10 : 1)) }
                        : null;
                    }}
                    presets={PRESETS}
                    onCommit={(v) => v && write(tracks.map((t, n) => (n === i ? v : t)))}
                  />
                  <IconAction
                    label={`Remove ${name.toLowerCase()} ${i + 1}`}
                    icon={Trash2}
                    isDisabled={axis === "columns" && tracks.length === 1}
                    onPress={() => write(tracks.filter((_, n) => n !== i))}
                  />
                </div>
              </PopoverButton>
              {i < tracks.length - 1 ? (
                <button
                  type="button"
                  className="tk-handle"
                  aria-label={`Resize ${name.toLowerCase()}s ${i + 1} and ${i + 2}`}
                  onPointerDown={drag(i)}
                  onKeyDown={(e) => {
                    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                    if (by === 0) return;
                    e.preventDefault();
                    const cells = [
                      ...(bar.current?.querySelectorAll<HTMLElement>(".tk-cell") ?? []),
                    ];
                    const sizes = cells.map((c) => c.getBoundingClientRect().width);
                    write(dragLine(tracks, sizes, i, by * (e.shiftKey ? 24 : 8)));
                  }}
                />
              ) : null}
            </div>
          ))}
        </div>
        <IconAction
          label={`Add ${name.toLowerCase()}`}
          icon={Plus}
          isDisabled={tracks.length >= MAX_TRACKS}
          onPress={() => write([...tracks, axis === "rows" ? "auto" : EQUAL])}
        />
      </div>
      {error ? (
        <p className="ct-error" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
