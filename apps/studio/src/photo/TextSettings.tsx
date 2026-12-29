/** The words of a text layer and how they look. */
import type { TextSpec } from "@rune/raster/settings";
import { useEffect, useMemo, useRef, useState } from "react";
import { NumberField, PanelSection, PopoverButton, Row } from "../editor/controls/index.tsx";
import { cssFamily } from "../editor/dna/fonts-loader.ts";
import { parseNumber } from "../editor/inspector/units.ts";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { loadFamily } from "../editor/text/font-preview.ts";
import {
  type Family,
  fontGroups,
  nearestWeight,
  recentFonts,
  rememberFont,
  weightName,
} from "../editor/text/fonts.ts";
import { Segmented, type SegmentOption } from "../ui/primitives.tsx";
import { useDraft } from "./draft.ts";
import { Choice, InkField, Slide, Switch } from "./fields.tsx";
import type { LayerInfo } from "./protocol.ts";
import { gestureKey, usePhotoSession, useView } from "./session.ts";
import { changeText, familyNamed, sharpen } from "./text.ts";

const ALIGN: SegmentOption<TextSpec["align"]>[] = [
  { id: "left", label: "Left" },
  { id: "centre", label: "Centre" },
  { id: "right", label: "Right" },
];

function Fonts({ value, onPick }: { value: Family; onPick: (family: Family) => void }) {
  const doc = useEditor((s) => s.doc);
  const [search, setSearch] = useState("");
  const [recent] = useState(recentFonts);
  const groups = useMemo(() => fontGroups(doc, recent, search, null), [doc, recent, search]);
  return (
    <>
      <div className="tx-search">
        <input
          // biome-ignore lint/a11y/noAutofocus: opening the list is the wish to search it
          autoFocus
          className="input input-search"
          aria-label="Search fonts"
          placeholder="Search"
          value={search}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="tx-families">
        {groups.map((g) => (
          <fieldset key={g.id} className="ph-fonts">
            <legend className="tx-group">{g.label}</legend>
            {g.families.map((f) => (
              <FontRow
                key={`${f.source}:${f.family}`}
                family={f}
                isOn={f.family === value.family && f.source === value.source}
                onPick={() => onPick(f)}
              />
            ))}
          </fieldset>
        ))}
        {groups.length === 0 ? <p className="tx-none">No fonts</p> : null}
      </div>
    </>
  );
}
function FontRow({ family, isOn, onPick }: { family: Family; isOn: boolean; onPick: () => void }) {
  const row = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = row.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      loadFamily(family);
      watch.disconnect();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [family]);
  return (
    <button ref={row} type="button" className="tx-family" aria-pressed={isOn} onClick={onPick}>
      <span style={{ fontFamily: cssFamily(family.family, family.fallback) }}>{family.family}</span>
    </button>
  );
}

export function TextSettings({ layer }: { layer: LayerInfo }) {
  const session = usePhotoSession();
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const { id, words } = layer;
  const spec = words?.text;
  const { now, change } = useDraft(id, spec);
  const [key, setKey] = useState(() => gestureKey("text"));
  const area = useRef<HTMLTextAreaElement>(null);
  const waiting = useView((v) => v.writing);
  useEffect(() => {
    if (waiting !== id) return;
    session.view.setState({ writing: null });
    area.current?.focus();
    area.current?.select();
  }, [waiting, id, session]);
  if (!words || !now) return null;
  const { family, exact } = familyNamed(doc, now.family);
  const set = (patch: Partial<TextSpec>, step = key) => {
    // From the first change on it is set in a font that is here.
    const next = { ...now, family: family.family, ...patch };
    void session.attempt(
      change(next, () =>
        changeText(session, store.getState().doc, id, next, words.matrix, `${id}:${step}`),
      ),
    );
  };
  const once = (patch: Partial<TextSpec>) => set(patch, gestureKey("text"));
  return (
    <PanelSection id="photo-text" title="Text">
      <textarea
        ref={area}
        className="input ph-words"
        aria-label="Text"
        rows={3}
        maxLength={10_000}
        value={now.text}
        onChange={(e) => set({ text: e.target.value })}
        onBlur={() => setKey(gestureKey("text"))}
      />
      <PopoverButton
        label="Font"
        shows={family.family}
        width={280}
        button={
          <span style={{ fontFamily: cssFamily(family.family, family.fallback) }}>
            {family.family}
          </span>
        }
      >
        <Fonts
          value={family}
          onPick={(f) => {
            rememberFont(f);
            once({ family: f.family, weight: nearestWeight(f.weights, now.weight) });
          }}
        />
      </PopoverButton>
      {exact ? null : (
        <p className="ph-value">{`${now.family} is not here. Changes are set in ${family.family}.`}</p>
      )}
      <Row>
        <NumberField
          label="Size"
          prefix="Size"
          unit="px"
          value={now.size}
          toText={(v) => String(Math.round(v * 10) / 10)}
          parse={(text) => parseNumber(text, { min: 1, max: 4000 })}
          onCommit={(size) => size !== undefined && once({ size })}
        />
      </Row>
      <div className="ph-choice">
        <span aria-hidden>Colour</span>
        <InkField label="Text colour" value={now.color} onChange={(color) => once({ color })} />
      </div>
      <Choice
        label="Weight"
        value={String(nearestWeight(family.weights, now.weight))}
        options={family.weights.map((w) => ({ id: String(w), label: weightName(w) }))}
        onChange={(w) => once({ weight: Number(w) })}
      />
      <Switch label="Italic" isOn={now.italic} onChange={(italic) => once({ italic })} />
      <Segmented
        label="Align"
        options={ALIGN}
        value={now.align}
        onChange={(align) => once({ align })}
      />
      <Slide
        name={`leading-${id}`}
        label="Line height"
        value={now.leading}
        by={100}
        min={50}
        max={300}
        unit="%"
        neutral={120}
        onChange={(leading, k) => set({ leading }, k)}
      />
      <Slide
        name={`spacing-${id}`}
        label="Letter spacing"
        value={now.spacing}
        by={0.1}
        min={-20}
        max={100}
        unit="%"
        onChange={(spacing, k) => set({ spacing: Math.round(spacing) }, k)}
      />
    </PanelSection>
  );
}

/** Text layers that were stretched are drawn anew, whichever way that happened. */
export function useSharpText() {
  const session = usePhotoSession();
  const store = useEditorStore();
  useEffect(() => {
    let last: unknown;
    return session.view.subscribe(({ photo }) => {
      if (!photo || photo.busy) return;
      const l = photo.layers.find((one) => one.words?.rough);
      if (!l?.words) return;
      const now = `${photo.history.at}:${l.id}:${l.words.matrix.join()}`;
      if (now === last) return;
      last = now;
      const { text, matrix } = l.words;
      void sharpen(session, store.getState().doc, l.id, text, matrix).catch(() => {});
    });
  }, [session, store]);
}
