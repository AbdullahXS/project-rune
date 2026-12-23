import type { Composition, LayerOf, RuneDocument } from "@rune/document";
import { Plus, Spline, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { IconButton, Menu, MenuItem, Segmented } from "../../ui/primitives.tsx";
import { useSession, useView } from "../context.tsx";
import { setOp } from "../edits.ts";
import { layerBox } from "../layer-box.ts";
import { layerProps } from "../properties.ts";
import { type PathShape, removeTextPath, setTextPath, textPath } from "../type-edits.ts";
import { NumberField } from "../ValueFields.tsx";
import { PaintSwitches } from "./PaintSwitches.tsx";
import { Line, PropLine, Section, Select, Toggle } from "./parts.tsx";

const PATHS: [PathShape, string][] = [
  ["circle", "Circle"],
  ["wave", "Wave"],
  ["line", "Line"],
];

/** Puts the text on a path, or edits and removes the one it is on. */
function PathControls({ layer }: { layer: LayerOf<"text"> }) {
  const session = useSession();
  const pathEdit = useView((s) => s.pathEdit);
  const [busy, setBusy] = useState(false);
  const editing = pathEdit?.layerId === layer.id && pathEdit.path === "props.path";
  const edit = (on: boolean) =>
    session.view.getState().set({
      pathEdit: on ? { layerId: layer.id, path: "props.path" } : null,
      point: null,
    });

  const put = async (shape: PathShape) => {
    setBusy(true);
    const box = await layerBox(session, layer.id);
    setBusy(false);
    const now = session.comp();
    if (!now.layers[layer.id]) return;
    const path = textPath(shape, box.width, layer.props.size.v, now);
    if (!session.run(setTextPath(now, layer.id, path), "Text on a path")) edit(true);
  };

  if (!layer.props.path) {
    return (
      <Line label="Path">
        <Menu
          trigger={
            <RacButton
              className="btn btn-small ci-add"
              aria-label="Put text on a path"
              isDisabled={Boolean(layer.locked) || busy}
            >
              <Plus size={12} aria-hidden />
              Add
            </RacButton>
          }
        >
          {PATHS.map(([id, label]) => (
            <MenuItem key={id} id={id} onAction={() => void put(id)}>
              {label}
            </MenuItem>
          ))}
        </Menu>
      </Line>
    );
  }
  return (
    <>
      <Line label="Path">
        <IconButton
          icon={Spline}
          label="Edit path on stage"
          aria-pressed={editing}
          isDisabled={Boolean(layer.locked)}
          onPress={() => edit(!editing)}
        />
        <IconButton
          icon={Trash2}
          label="Remove path"
          isDisabled={Boolean(layer.locked)}
          onPress={() => {
            if (editing) edit(false);
            session.run(removeTextPath(session.comp(), layer.id), "Remove text path");
          }}
        />
      </Line>
      {layerProps(layer)
        .filter((p) => p.path === "props.pathOffset")
        .map((p) => (
          <PropLine key={p.path} layerId={layer.id} prop={p} />
        ))}
    </>
  );
}

export function TextSection({
  doc,
  comp,
  layer,
}: {
  doc: RuneDocument;
  comp: Composition;
  layer: LayerOf<"text">;
}) {
  const session = useSession();
  const set = (path: string, value: unknown, label: string) =>
    session.run([setOp(comp, layer.id, path, value)], label);
  const p = layer.props;
  const fonts = Object.entries(doc.dna.font);
  const rows = layerProps(layer).filter(
    (q) => q.group === "Text" && q.path !== "props.path" && q.path !== "props.pathOffset",
  );
  return (
    <Section label="Text" title="Text">
      <textarea
        key={`${layer.id}:${p.text}`}
        className="input ci-text"
        aria-label="Text"
        defaultValue={p.text}
        rows={3}
        maxLength={10000}
        readOnly={layer.locked}
        onBlur={(e) => {
          if (e.target.value !== p.text) set("props.text", e.target.value, "Edit text");
        }}
      />
      <Select
        label="Font"
        value={p.font.token}
        options={fonts.map(([key, f]) => [`font.${key}`, `${f.family} (${key})`] as const)}
        onChange={(token) => set("props.font", { token }, "Font")}
        disabled={layer.locked}
      />
      <Select
        label="Weight"
        value={String(p.weight)}
        options={[100, 200, 300, 400, 500, 600, 700, 800, 900].map(
          (w) => [String(w), String(w)] as const,
        )}
        onChange={(w) => set("props.weight", Number(w), "Weight")}
        disabled={layer.locked}
      />
      {rows.map((q) => (
        <PropLine key={q.path} layerId={layer.id} prop={q} />
      ))}
      <Line label="Align">
        <Segmented<"left" | "center" | "right">
          label="Text alignment"
          value={p.align}
          onChange={(v) => set("props.align", v, "Align text")}
          options={[
            { id: "left", label: "Left" },
            { id: "center", label: "Centre" },
            { id: "right", label: "Right" },
          ]}
        />
      </Line>
      <Line label="Italic">
        <Toggle
          label="Italic"
          value={Boolean(p.italic)}
          onChange={(v) => set("props.italic", v || undefined, "Italic")}
          disabled={layer.locked}
        />
      </Line>
      <Line label="Wrap">
        <Toggle
          label="Wrap text"
          value={p.width !== undefined}
          onChange={(v) =>
            set("props.width", v ? Math.round(comp.width * 0.6) : undefined, "Wrap text")
          }
          disabled={layer.locked}
        />
        {p.width !== undefined ? (
          <NumberField
            label="Wrap width"
            value={p.width}
            min={1}
            max={100000}
            unit="px"
            onValue={(v, edit) =>
              edit.apply([setOp(comp, layer.id, "props.width", v)], `${layer.id}:width`)
            }
          />
        ) : null}
      </Line>
      <PathControls layer={layer} />
      <PaintSwitches comp={comp} layer={layer} />
    </Section>
  );
}
