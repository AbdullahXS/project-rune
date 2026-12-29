/** Tools and colours for drawing a frame. */
import { type Frame, fromHex, PALETTES, paletteOf, toHex } from "@rune/sprites";
import { Eraser, PaintBucket, Pencil, Pipette, Redo2, Undo2 } from "lucide-react";
import { useId } from "react";
import { SliderField } from "../../editor/controls/index.tsx";
import { Button, IconButton, Segmented } from "../../ui/primitives.tsx";
import { Check, Choice } from "../fields.tsx";
import type { Drawing, DrawTool } from "./DrawView.tsx";

export interface Palette {
  id: string;
  colours: string[];
  /** Nothing else can be chosen. */
  only: boolean;
}

export function DrawSettings({
  drawing,
  onChange,
  palette,
  onPalette,
  frames,
  onMatch,
  undo,
  redo,
}: {
  drawing: Drawing;
  onChange: (next: Drawing) => void;
  palette: Palette;
  onPalette: (next: Palette) => void;
  frames: readonly Frame[];
  /** Brings all frames to the colours of the palette. */
  onMatch: () => void;
  undo: (() => void) | null;
  redo: (() => void) | null;
}) {
  const id = useId();
  const now = toHex(drawing.colour);
  const set = (next: Partial<Drawing>) => onChange({ ...drawing, ...next });
  const choose = (which: string) => {
    const colours =
      which === "frames"
        ? paletteOf(frames.map((f) => f.pixels))
        : (PALETTES.find((p) => p.id === which)?.colours ?? palette.colours);
    if (colours.length === 0) return;
    onPalette({ ...palette, id: which, colours });
    if (!colours.includes(now)) set({ colour: fromHex(colours[0] as string) });
  };
  return (
    <>
      <div className="st-row">
        <Segmented<DrawTool>
          label="Tool"
          value={drawing.tool}
          onChange={(tool) => set({ tool })}
          iconOnly
          options={[
            { id: "pencil", label: "Pencil", icon: Pencil, title: "Pencil" },
            { id: "eraser", label: "Eraser", icon: Eraser, title: "Eraser" },
            { id: "fill", label: "Fill", icon: PaintBucket, title: "Fill" },
            { id: "pick", label: "Pick a colour", icon: Pipette, title: "Pick a colour" },
          ]}
        />
        <IconButton icon={Undo2} label="Undo drawing" isDisabled={!undo} onPress={() => undo?.()} />
        <IconButton icon={Redo2} label="Redo drawing" isDisabled={!redo} onPress={() => redo?.()} />
      </div>
      <SliderField
        label="Size"
        value={drawing.size}
        min={1}
        max={16}
        onChange={(size) => set({ size })}
      />
      <Check label="Mirror" value={drawing.mirror} onChange={(mirror) => set({ mirror })} />
      <h3>Colours</h3>
      <Choice
        label="Palette"
        value={palette.id}
        options={[
          ...PALETTES.map((p) => [p.id, p.label] as const),
          ["frames", "From the frames"] as const,
        ]}
        onChange={choose}
      />
      <div className="sp-palette" role="radiogroup" aria-label="Colours">
        {palette.colours.map((c) => (
          <label key={c} title={c} style={{ background: c }}>
            <input
              type="radio"
              className="sr-only"
              name={`${id}-c`}
              aria-label={c}
              checked={c === now}
              onChange={() => set({ colour: fromHex(c) })}
            />
          </label>
        ))}
      </div>
      <Check
        label="Only these colours"
        value={palette.only}
        onChange={(only) => {
          onPalette({ ...palette, only });
          if (only && !palette.colours.includes(now)) {
            set({ colour: fromHex(palette.colours[0] ?? "#000000") });
          }
        }}
      />
      {palette.only ? (
        <Button onPress={onMatch}>Match all frames</Button>
      ) : (
        <div className="st-field">
          <label htmlFor={`${id}-own`}>Another colour</label>
          <input
            id={`${id}-own`}
            type="color"
            value={now}
            onChange={(e) => set({ colour: fromHex(e.target.value) })}
          />
        </div>
      )}
    </>
  );
}
