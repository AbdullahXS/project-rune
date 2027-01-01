import type { CaptionCue, Composition, RuneDocument } from "@rune/document";
import { decodeSubtitles, MAX_SUBTITLE_BYTES, readSubtitles, SubtitleError } from "@rune/motion";
import { Combine, Plus, Scissors, Trash2 } from "lucide-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { IconButton, Menu, MenuItem, Segmented } from "../../ui/primitives.tsx";
import { seek } from "../actions.ts";
import { useSession, useStillTime, useView } from "../context.tsx";
import { setOp } from "../edits.ts";
import { Line, Section, Select, Toggle } from "../inspector/parts.tsx";
import type { Session } from "../session.ts";
import { parseTimecode, timecode } from "../timeline-math.ts";
import { ColorField, NumberField } from "../ValueFields.tsx";
import { saveSubtitles } from "./caption-actions.ts";
import {
  addCue,
  CAPTION_LOOKS,
  type CaptionLayer,
  joinCue,
  lookOps,
  putCues,
  readingSpeed,
  removeCue,
  splitCue,
  TOO_FAST,
  trimCue,
  writeCue,
  zero,
} from "./captions.ts";

const ROW = 76;

const layerNow = (s: Session, id: string) => {
  const layer = s.comp().layers[id];
  return layer?.type === "captions" ? layer : null;
};

/** Replaces the subtitles of a layer with those of a file, as one step. */
export async function importSubtitles(s: Session, layerId: string, file: File): Promise<string> {
  if (file.size > MAX_SUBTITLE_BYTES) return "The file is larger than 8 MB";
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { cues, skipped } = readSubtitles(decodeSubtitles(bytes));
    const layer = layerNow(s, layerId);
    if (!layer) return "";
    const error = s.run(putCues(s.comp(), layer, cues), "Import subtitles");
    if (error) return error;
    s.view.getState().set({ cue: 0 });
    return skipped ? `${skipped} damaged subtitles were left out` : "";
  } catch (error) {
    if (error instanceof SubtitleError) return error.message;
    throw error;
  }
}

function Time({
  label,
  t,
  fps,
  onTime,
}: {
  label: string;
  t: number;
  fps: number;
  onTime(t: number): void;
}) {
  return (
    <input
      key={t}
      className="input cue-time"
      aria-label={label}
      defaultValue={timecode(t, fps)}
      autoComplete="off"
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      onBlur={(e) => {
        const next = parseTimecode(e.target.value, fps);
        e.target.value = timecode(t, fps);
        if (next !== null && Math.abs(next - t) > 1e-6) onTime(next);
      }}
    />
  );
}

function CueRow({
  comp,
  layer,
  cue,
  index,
  active,
}: {
  comp: Composition;
  layer: CaptionLayer;
  cue: CaptionCue;
  index: number;
  active: boolean;
}) {
  const session = useSession();
  const number = index + 1;
  const base = zero(layer);
  const speed = readingSpeed(cue);
  const put = (cues: readonly CaptionCue[] | null, label: string) => {
    if (cues) session.run(putCues(comp, layer, cues), label);
  };
  const text = useRef<HTMLTextAreaElement>(null);
  const write = () => {
    const now = layerNow(session, layer.id);
    const value = text.current?.value;
    if (!now || value === undefined || now.props.cues[index]?.text === value) return;
    put(writeCue(now, index, value), "Edit subtitle");
  };
  // Leaving by keyboard, or the row scrolling away, must not lose what was typed.
  const latest = useRef(write);
  latest.current = write;
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.currentTarget.value = cue.text;
      e.currentTarget.blur();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      write();
      const next = layer.props.cues[index + 1];
      if (!next) return;
      session.view.getState().set({ cue: index + 1 });
      seek(session, next.start + base);
    }
  };
  return (
    <div className="cue" data-active={active || undefined} style={{ top: index * ROW }}>
      <div className="cue-head">
        <span className="cue-number">{number}</span>
        <Time
          label={`Subtitle ${number} start`}
          t={cue.start + base}
          fps={comp.fps}
          onTime={(t) => put(trimCue(comp, layer, index, "start", t), "Subtitle time")}
        />
        <Time
          label={`Subtitle ${number} end`}
          t={cue.end + base}
          fps={comp.fps}
          onTime={(t) => put(trimCue(comp, layer, index, "end", t), "Subtitle time")}
        />
        {speed > TOO_FAST ? (
          <span className="cue-fast" title="Characters a second">
            {`${Math.round(speed)}/s, too fast`}
          </span>
        ) : null}
      </div>
      <textarea
        ref={text}
        key={cue.text}
        className="input cue-text"
        aria-label={`Subtitle ${number}`}
        rows={2}
        maxLength={2000}
        defaultValue={cue.text}
        readOnly={layer.locked}
        onFocus={() => {
          session.view.getState().set({ cue: index });
          const { time, playing } = session.view.getState();
          if (!playing && (time < cue.start + base || time >= cue.end + base)) {
            seek(session, cue.start + base);
          }
        }}
        onKeyDown={onKey}
        onBlur={() => latest.current()}
      />
    </div>
  );
}

function CueList({ comp, layer }: { comp: Composition; layer: CaptionLayer }) {
  const session = useSession();
  const picked = useView((s) => s.cue);
  const list = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const { cues } = layer.props;
  const height = Math.min(4.5, Math.max(1, cues.length)) * ROW;
  // The picked subtitle comes into view, and its text takes the keyboard when it is new and empty.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || picked === null || !cues[picked]) return;
    const at = picked * ROW;
    if (at < el.scrollTop || at + ROW > el.scrollTop + el.clientHeight) {
      el.scrollTop = Math.max(0, at - ROW);
      setTop(el.scrollTop);
    }
  }, [picked, cues]);
  useEffect(() => {
    if (picked === null || cues[picked]?.text !== "") return;
    list.current
      ?.querySelector<HTMLTextAreaElement>(`[aria-label="Subtitle ${picked + 1}"]`)
      ?.focus();
  }, [picked, cues]);
  const first = Math.max(0, Math.floor(top / ROW) - 2);
  const shown = cues.slice(first, first + Math.ceil(height / ROW) + 5);
  if (!cues.length) return null;
  return (
    <div
      ref={list}
      className="cue-list"
      style={{ height }}
      onScroll={(e) => setTop(e.currentTarget.scrollTop)}
    >
      <div style={{ height: cues.length * ROW }}>
        {shown.map((cue, i) => (
          <CueRow
            // biome-ignore lint/suspicious/noArrayIndexKey: a subtitle is known by its number
            key={first + i}
            comp={comp}
            layer={layer}
            cue={cue}
            index={first + i}
            active={picked === first + i}
          />
        ))}
      </div>
      <span className="sr-only">{`${session.comp().name}: ${cues.length} subtitles`}</span>
    </div>
  );
}

export function CaptionsSection({
  doc,
  comp,
  layer,
}: {
  doc: RuneDocument;
  comp: Composition;
  layer: CaptionLayer;
}) {
  const session = useSession();
  const time = useStillTime();
  const picked = useView((s) => s.cue);
  const file = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState("");
  const p = layer.props;
  const locked = Boolean(layer.locked);
  const cue = picked === null ? undefined : p.cues[picked];
  const free = useMemo(() => addCue(comp, layer, time), [comp, layer, time]);
  const cut = cue && picked !== null ? splitCue(comp, layer, picked, time) : null;
  const joined = picked === null ? null : joinCue(layer, picked);
  const set = (path: string, value: unknown, label: string) =>
    session.run([setOp(comp, layer.id, path, value)], label);
  const put = (cues: readonly CaptionCue[], label: string, next: number | null) => {
    if (!session.run(putCues(comp, layer, cues), label)) session.view.getState().set({ cue: next });
  };
  const save = (format: "srt" | "vtt") =>
    saveSubtitles(session.editor.getState().doc, comp, layer, format);
  const number = (
    label: string,
    path: string,
    value: number,
    range: { min: number; max: number; step?: number; unit?: string },
  ) => (
    <Line label={label}>
      <NumberField
        label={`Subtitle ${label.toLowerCase()}`}
        value={value}
        disabled={locked}
        {...range}
        onValue={(v, edit) => edit.apply([setOp(comp, layer.id, path, v)], `${layer.id}:${path}`)}
      />
    </Line>
  );
  const colour = (label: string, path: string, value: string | { token: string }) => (
    <Line label={label}>
      <ColorField
        label={`Subtitle ${label.toLowerCase()}`}
        value={value}
        onValue={(v, edit) => edit.apply([setOp(comp, layer.id, path, v)], `${layer.id}:${path}`)}
      />
    </Line>
  );
  return (
    <>
      <Section label="Subtitles" title="Subtitles">
        <div className="cue-tools">
          <IconButton
            icon={Plus}
            label="Add subtitle"
            isDisabled={locked || !free}
            onPress={() => free && put(free.cues, "Add subtitle", free.index)}
          />
          <IconButton
            icon={Scissors}
            label="Split subtitle"
            isDisabled={locked || !cut}
            onPress={() => cut && put(cut, "Split subtitle", picked)}
          />
          <IconButton
            icon={Combine}
            label="Join with next"
            isDisabled={locked || !joined}
            onPress={() => joined && put(joined, "Join subtitles", picked)}
          />
          <IconButton
            icon={Trash2}
            label="Delete subtitle"
            isDisabled={locked || !cue}
            onPress={() =>
              cue && picked !== null && put(removeCue(layer, picked), "Delete subtitle", null)
            }
          />
          <span className="spacer" />
          <RacButton
            className="btn btn-small"
            isDisabled={locked}
            onPress={() => file.current?.click()}
          >
            Import
          </RacButton>
          <Menu
            trigger={
              <RacButton className="btn btn-small" isDisabled={!p.cues.length}>
                Save as
              </RacButton>
            }
          >
            <MenuItem id="srt" onAction={() => void save("srt")}>
              SubRip (.srt)
            </MenuItem>
            <MenuItem id="vtt" onAction={() => void save("vtt")}>
              WebVTT (.vtt)
            </MenuItem>
          </Menu>
          <input
            ref={file}
            type="file"
            accept=".srt,.vtt,text/vtt,application/x-subrip"
            aria-label="Subtitle file"
            hidden
            onChange={(e) => {
              const [chosen] = e.target.files ?? [];
              e.target.value = "";
              if (chosen) void importSubtitles(session, layer.id, chosen).then(setNote);
            }}
          />
        </div>
        {note ? (
          <p className="field-error" role="alert">
            {note}
          </p>
        ) : null}
        <CueList comp={comp} layer={layer} />
        <Line label="In the picture">
          <Toggle
            label="In the picture"
            value={p.burn}
            onChange={(v) => set("props.burn", v, "Subtitles in the picture")}
            disabled={locked}
          />
        </Line>
        <Line label="Language">
          <input
            key={p.language}
            className="input"
            aria-label="Subtitle language"
            placeholder="en"
            defaultValue={p.language}
            maxLength={20}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            onBlur={(e) => {
              const value = e.target.value.trim();
              if (value === (p.language ?? "")) return;
              if (set("props.language", value || undefined, "Subtitle language")) {
                e.target.value = p.language ?? "";
              }
            }}
          />
        </Line>
      </Section>
      <Section label="Subtitle style" title="Style">
        <Line label="Look">
          <Menu
            trigger={
              <RacButton className="btn btn-small" isDisabled={locked}>
                Choose
              </RacButton>
            }
          >
            {Object.entries(CAPTION_LOOKS).map(([id, look]) => (
              <MenuItem
                key={id}
                id={id}
                onAction={() => session.run(lookOps(comp, layer, id), "Subtitle look")}
              >
                {look.label}
              </MenuItem>
            ))}
          </Menu>
        </Line>
        <Select
          label="Font"
          name="Subtitle font"
          value={p.font.token}
          options={Object.entries(doc.dna.font).map(
            ([key, f]) => [`font.${key}`, `${f.family} (${key})`] as const,
          )}
          onChange={(token) => set("props.font", { token }, "Font")}
          disabled={locked}
        />
        <Select
          label="Weight"
          name="Subtitle weight"
          value={String(p.weight)}
          options={[300, 400, 500, 600, 700, 800, 900].map((w) => [String(w), String(w)] as const)}
          onChange={(w) => set("props.weight", Number(w), "Weight")}
          disabled={locked}
        />
        {number("Size", "props.size", p.size, { min: 1, max: 2000, unit: "px" })}
        {number("Line height", "props.leading", p.leading, { min: 0.5, max: 4, step: 0.05 })}
        {number("Width", "props.width", p.width, { min: 1, max: 100000, unit: "px" })}
        <Line label="Align">
          <Segmented<"left" | "center" | "right">
            label="Subtitle alignment"
            value={p.align}
            onChange={(v) => set("props.align", v, "Align subtitles")}
            options={[
              { id: "left", label: "Left" },
              { id: "center", label: "Centre" },
              { id: "right", label: "Right" },
            ]}
          />
        </Line>
        <Line label="Italic">
          <Toggle
            label="Subtitle italic"
            value={Boolean(p.italic)}
            onChange={(v) => set("props.italic", v || undefined, "Italic")}
            disabled={locked}
          />
        </Line>
        {colour("Colour", "props.fill", p.fill)}
        <Line label="Outline">
          <Toggle
            label="Subtitle outline"
            value={Boolean(p.outline)}
            onChange={(v) =>
              set(
                "props.outline",
                v ? { color: "#000000", width: Math.max(1, Math.round(p.size / 10)) } : undefined,
                "Outline",
              )
            }
            disabled={locked}
          />
        </Line>
        {p.outline ? (
          <>
            {colour("Outline colour", "props.outline.color", p.outline.color)}
            {number("Outline width", "props.outline.width", p.outline.width, {
              min: 0,
              max: 200,
              unit: "px",
            })}
          </>
        ) : null}
        <Line label="Plate">
          <Toggle
            label="Subtitle plate"
            value={Boolean(p.plate)}
            onChange={(v) =>
              set("props.plate", v ? CAPTION_LOOKS.plate?.props(p.size).plate : undefined, "Plate")
            }
            disabled={locked}
          />
        </Line>
        {p.plate ? (
          <>
            {colour("Plate colour", "props.plate.color", p.plate.color)}
            {number("Plate padding", "props.plate.padding", p.plate.padding, {
              min: 0,
              max: 1000,
              unit: "px",
            })}
            {number("Plate corners", "props.plate.radius", p.plate.radius, {
              min: 0,
              max: 1000,
              unit: "px",
            })}
          </>
        ) : null}
      </Section>
    </>
  );
}
