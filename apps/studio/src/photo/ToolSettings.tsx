/** What the tool in hand can be told. */
import { BLEND_MODES, BRUSHES, type Brush, TEXTURES } from "@rune/raster/settings";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { IconAction, NumberField, PanelSection, Row } from "../editor/controls/index.tsx";
import { parseNumber } from "../editor/inspector/units.ts";
import { Button, Segmented, TextField } from "../ui/primitives.tsx";
import { Actions, Choice, InkField, Slide, Switch } from "./fields.tsx";
import { usePhotoSession, useView } from "./session.ts";
import {
  type BrushTool,
  isBrushTool,
  type Options,
  SELECT_TOOLS,
  saveBrushes,
  savedBrushes,
  toolInfo,
} from "./tools.ts";
import { changeFree, changeMode, cropFor, endTransform, levelled } from "./transforming.ts";

export const blendName = (b: string) => {
  const words = b === "add" ? "linear dodge" : b.replaceAll("-", " ").replace("color", "colour");
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function ToolSettings({ onDone }: { onDone: () => void }) {
  const tool = useView((v) => v.tool);
  const info = toolInfo(tool);
  if (tool === "hand" || tool === "zoom" || tool === "move" || tool === "text") return null;
  return (
    <PanelSection id={`photo-tool-${tool}`} title={info.label}>
      {isBrushTool(tool) ? <BrushSettings tool={tool} /> : null}
      {SELECT_TOOLS.includes(tool) ? <SelectSettings /> : null}
      {tool === "transform" ? <TransformSettings onDone={onDone} /> : null}
      {tool === "crop" ? <CropSettings onDone={onDone} /> : null}
      {tool === "gradient" ? <GradientSettings /> : null}
      {tool === "bucket" ? <BucketSettings /> : null}
      {tool === "redeye" ? <RedEyeSettings /> : null}
      {tool === "picker" ? <Picked /> : null}
    </PanelSection>
  );
}

function useOptions(): [Options, (patch: Partial<Options>) => void] {
  const session = usePhotoSession();
  return [useView((v) => v.options), session.setOptions];
}
function Picked() {
  const front = useView((v) => v.front);
  return <output className="ph-value">{front}</output>;
}

function BrushSettings({ tool }: { tool: BrushTool }) {
  const session = usePhotoSession();
  const brush = useView((v) => v.brushes[tool]);
  const [o, setO] = useOptions();
  const set = session.setBrush;
  const share = (key: keyof Brush, label: string, neutral = 0) => (
    <Slide
      name={key}
      label={label}
      value={brush[key] as number}
      by={100}
      min={0}
      max={100}
      unit="%"
      neutral={neutral}
      onChange={(v) => set({ [key]: v })}
    />
  );
  const paints = tool === "brush" || tool === "eraser";
  return (
    <>
      {paints ? <Presets brush={brush} onPick={(b) => set(b)} /> : null}
      <Slide
        name="size"
        label="Size"
        value={brush.size}
        min={1}
        max={1000}
        unit=" px"
        neutral={1}
        onChange={(size) => set({ size })}
      />
      {share("hardness", "Hardness")}
      {tool === "smudge" ? (
        <Slide
          name="strength"
          label="Strength"
          value={o.strength}
          by={100}
          min={1}
          max={100}
          unit="%"
          onChange={(strength) => setO({ strength })}
        />
      ) : tool === "dodge" || tool === "burn" ? (
        <>
          <Slide
            name="exposure"
            label="Exposure"
            value={o.exposure}
            by={100}
            min={1}
            max={100}
            unit="%"
            onChange={(exposure) => setO({ exposure })}
          />
          <Segmented
            label="Range"
            value={o.range}
            onChange={(range) => setO({ range })}
            options={[
              { id: "shadows", label: "Shadows" },
              { id: "midtones", label: "Midtones" },
              { id: "highlights", label: "Highlights" },
            ]}
          />
        </>
      ) : tool === "spot" || tool === "heal" ? null : (
        <>
          {share("opacity", "Opacity")}
          {share("flow", "Flow")}
        </>
      )}
      {tool === "clone" || tool === "heal" ? (
        <Switch label="Aligned" isOn={o.aligned} onChange={(aligned) => setO({ aligned })} />
      ) : null}
      {tool === "clone" || tool === "heal" || tool === "spot" || tool === "smudge" ? (
        <Switch label="Use all layers" isOn={o.all} onChange={(all) => setO({ all })} />
      ) : null}
      {tool === "brush" ? (
        <>
          <Choice
            label="Blend"
            value={brush.blend}
            options={BLEND_MODES.map((id) => ({ id: id as string, label: blendName(id) }))}
            onChange={(blend) => set({ blend })}
          />
          <Switch
            label="Keep clear parts clear"
            isOn={o.lockAlpha}
            onChange={(lockAlpha) => setO({ lockAlpha })}
          />
        </>
      ) : null}
      <details className="ph-more">
        <summary>Shape and pen</summary>
        <Slide
          name="spacing"
          label="Spacing"
          value={brush.spacing}
          by={100}
          min={1}
          max={200}
          unit="%"
          neutral={12}
          onChange={(spacing) => set({ spacing })}
        />
        <Slide
          name="angle"
          label="Angle"
          value={brush.angle}
          min={-180}
          max={180}
          unit="°"
          onChange={(angle) => set({ angle })}
        />
        <Slide
          name="roundness"
          label="Roundness"
          value={brush.roundness}
          by={100}
          min={5}
          max={100}
          unit="%"
          neutral={100}
          onChange={(roundness) => set({ roundness })}
        />
        {share("smoothing", "Smoothing")}
        <Choice
          label="Texture"
          value={brush.texture}
          options={TEXTURES.map((id) => ({ id, label: title(id) }))}
          onChange={(texture) => set({ texture })}
        />
        {brush.texture === "none" ? null : share("textureDepth", "Depth")}
        <Slide
          name="scatter"
          label="Scatter"
          value={brush.scatter}
          by={100}
          min={0}
          max={400}
          unit="%"
          onChange={(scatter) => set({ scatter })}
        />
        <Slide
          name="count"
          label="Dabs"
          value={brush.count}
          min={1}
          max={8}
          neutral={1}
          onChange={(count) => set({ count: Math.round(count) })}
        />
        {share("sizeJitter", "Size jitter")}
        {share("angleJitter", "Angle jitter")}
        {share("flowJitter", "Flow jitter")}
        <Switch
          label="Pressure sets size"
          isOn={brush.pressureSize}
          onChange={(pressureSize) => set({ pressureSize })}
        />
        <Switch
          label="Pressure sets opacity"
          isOn={brush.pressureOpacity}
          onChange={(pressureOpacity) => set({ pressureOpacity })}
        />
        <Switch
          label="Follow the pen's tilt"
          isOn={brush.tilt}
          onChange={(tilt) => set({ tilt })}
        />
      </details>
    </>
  );
}

function Presets({ brush, onPick }: { brush: Brush; onPick: (b: Brush) => void }) {
  const session = usePhotoSession();
  const [own, setOwn] = useState(savedBrushes);
  const [naming, setNaming] = useState<string | null>(null);
  const all = [...BRUSHES, ...own];
  const keep = (list: Brush[]) => {
    if (saveBrushes(list)) setOwn(list);
    else
      void session.attempt(
        Promise.reject(new Error("There is no room on this device to save it.")),
      );
  };
  const save = () => {
    const name = naming?.trim().slice(0, 60);
    if (!name) return;
    const made = { ...brush, name };
    keep([...own.filter((b) => b.name !== name), made]);
    onPick(made);
    setNaming(null);
  };
  const mine = own.some((b) => b.name === brush.name);
  return (
    <>
      <div className="ph-preset">
        <Choice
          label="Brush"
          value={brush.name}
          options={all.map((b) => ({ id: b.name, label: b.name }))}
          onChange={(name) => {
            const found = [...own, ...BRUSHES].find((b) => b.name === name);
            if (found) onPick(found);
          }}
        />
        <IconAction label="Save this brush" icon={Plus} onPress={() => setNaming("My brush")} />
        {mine ? (
          <IconAction
            label="Delete this brush"
            icon={Trash2}
            onPress={() => {
              keep(own.filter((b) => b.name !== brush.name));
              onPick({ ...(BRUSHES[0] as Brush) });
            }}
          />
        ) : null}
      </div>
      {naming === null ? null : (
        <form
          className="ph-name"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <TextField label="Brush name" value={naming} onChange={setNaming} autoFocus />
          <Actions>
            <Button onPress={() => setNaming(null)}>Cancel</Button>
            <Button variant="primary" type="submit">
              Save
            </Button>
          </Actions>
        </form>
      )}
    </>
  );
}

function SelectSettings() {
  const session = usePhotoSession();
  const tool = useView((v) => v.tool);
  const [o, setO] = useOptions();
  const byColour = tool === "wand" || tool === "range";
  return (
    <>
      <Segmented
        label="Selection"
        value={o.how}
        onChange={(how) => setO({ how })}
        options={[
          { id: "replace", label: "New" },
          { id: "add", label: "Add", title: "Shift" },
          { id: "subtract", label: "Take", title: "Alt" },
          { id: "intersect", label: "Both", title: "Shift and Alt" },
        ]}
      />
      {byColour ? (
        <>
          <Slide
            name="tolerance"
            label="Tolerance"
            value={o.tolerance}
            min={0}
            max={255}
            neutral={32}
            onChange={(tolerance) => setO({ tolerance })}
          />
          {tool === "wand" ? (
            <Switch
              label="Only what touches"
              isOn={o.contiguous}
              onChange={(contiguous) => setO({ contiguous })}
            />
          ) : null}
          <Switch label="Use all layers" isOn={o.all} onChange={(all) => setO({ all })} />
        </>
      ) : null}
      <Slide
        name="feather"
        label="Soft edge"
        value={o.feather}
        min={0}
        max={100}
        unit=" px"
        onChange={(feather) => setO({ feather })}
      />
      <Actions>
        <Button onPress={() => session.client.send("selectSubject")}>Select subject</Button>
      </Actions>
    </>
  );
}

const number = (value: number, min: number, max: number, onCommit: (v: number) => void) => ({
  value,
  toText: (v: number) => String(Math.round(v * 100) / 100),
  parse: (text: string) => parseNumber(text, { min, max }),
  onCommit: (v: number | undefined) => {
    if (v !== undefined) onCommit(v);
  },
});

function TransformSettings({ onDone }: { onDone: () => void }) {
  const session = usePhotoSession();
  const t = useView((v) => v.transforming);
  if (!t) return null;
  const { free, from } = t;
  return (
    <>
      <Segmented
        label="Kind of transform"
        value={t.mode}
        onChange={(mode) => changeMode(session, mode)}
        options={[
          { id: "free", label: "Free" },
          { id: "perspective", label: "Perspective" },
          { id: "warp", label: "Warp" },
        ]}
      />
      {t.mode === "free" ? (
        <>
          <Row label="Position">
            <NumberField
              label="Left"
              prefix="X"
              unit="px"
              {...number(free.cx - (from.width * free.sx) / 2, -100000, 100000, (v) =>
                changeFree(session, { cx: v + (from.width * free.sx) / 2 }),
              )}
            />
            <NumberField
              label="Top"
              prefix="Y"
              unit="px"
              {...number(free.cy - (from.height * free.sy) / 2, -100000, 100000, (v) =>
                changeFree(session, { cy: v + (from.height * free.sy) / 2 }),
              )}
            />
          </Row>
          <Row label="Size">
            <NumberField
              label="Width"
              prefix="W"
              unit="%"
              {...number(free.sx * 100, -2000, 2000, (v) => {
                if (v) changeFree(session, { sx: v / 100 });
              })}
            />
            <NumberField
              label="Height"
              prefix="H"
              unit="%"
              {...number(free.sy * 100, -2000, 2000, (v) => {
                if (v) changeFree(session, { sy: v / 100 });
              })}
            />
          </Row>
          <Slide
            name="turn"
            label="Turn"
            value={free.angle}
            min={-180}
            max={180}
            step={0.1}
            unit="°"
            onChange={(angle) => changeFree(session, { angle })}
          />
        </>
      ) : null}
      <Actions>
        <Button
          onPress={() => {
            void session.attempt(endTransform(session, false));
            onDone();
          }}
        >
          Cancel
        </Button>
        <Button
          variant="primary"
          onPress={() => {
            void session.attempt(endTransform(session, true));
            onDone();
          }}
        >
          Apply
        </Button>
      </Actions>
    </>
  );
}

const RATIOS: { id: string; label: string; value: number | null }[] = [
  { id: "any", label: "Any", value: null },
  { id: "1:1", label: "1:1", value: 1 },
  { id: "5:4", label: "5:4", value: 5 / 4 },
  { id: "4:3", label: "4:3", value: 4 / 3 },
  { id: "3:2", label: "3:2", value: 3 / 2 },
  { id: "16:9", label: "16:9", value: 16 / 9 },
  { id: "2:1", label: "2:1", value: 2 },
  { id: "4:5", label: "4:5", value: 4 / 5 },
  { id: "3:4", label: "3:4", value: 3 / 4 },
  { id: "2:3", label: "2:3", value: 2 / 3 },
  { id: "9:16", label: "9:16", value: 9 / 16 },
];

function CropSettings({ onDone }: { onDone: () => void }) {
  const session = usePhotoSession();
  const c = useView((v) => v.cropping);
  const photo = useView((v) => v.photo);
  const [o, setO] = useOptions();
  if (!c || !photo) return null;
  const { width, height } = photo;
  const own = { id: "own", label: "As it is", value: width / height };
  const ratios = [...RATIOS.slice(0, 1), own, ...RATIOS.slice(1)];
  const now = ratios.find((r) => r.value === o.ratio)?.id ?? "any";
  const set = (rect: typeof c.rect, angle = c.angle) =>
    session.view.setState({ cropping: { rect, angle } });
  const frame = (ratio: number | null, angle: number) =>
    angle ? levelled(width, height, ratio ?? width / height, angle) : cropFor(width, height, ratio);
  return (
    <>
      <Choice
        label="Shape"
        value={now}
        options={ratios}
        onChange={(id) => {
          const ratio = ratios.find((r) => r.id === id)?.value ?? null;
          setO({ ratio });
          set(frame(ratio, c.angle));
        }}
      />
      <Row label="Size">
        <NumberField
          label="Width"
          prefix="W"
          unit="px"
          {...number(c.rect.width, 1, 16384, (v) =>
            set({
              ...c.rect,
              width: Math.round(v),
              ...(o.ratio && { height: Math.max(1, Math.round(v / o.ratio)) }),
            }),
          )}
        />
        <NumberField
          label="Height"
          prefix="H"
          unit="px"
          {...number(c.rect.height, 1, 16384, (v) =>
            set({
              ...c.rect,
              height: Math.round(v),
              ...(o.ratio && { width: Math.max(1, Math.round(v * o.ratio)) }),
            }),
          )}
        />
      </Row>
      <Slide
        name="straighten"
        label="Straighten"
        value={c.angle}
        min={-45}
        max={45}
        step={0.1}
        unit="°"
        onChange={(angle) => set(frame(o.ratio, angle), angle)}
      />
      <Switch label="Delete what is cut off" isOn={o.drop} onChange={(drop) => setO({ drop })} />
      <Actions>
        <Button onPress={onDone}>Cancel</Button>
        <Button
          variant="primary"
          onPress={() => {
            session.client.send("crop", c.rect, c.angle, o.drop);
            onDone();
          }}
        >
          Apply
        </Button>
      </Actions>
    </>
  );
}

function GradientSettings() {
  const [o, setO] = useOptions();
  return (
    <>
      <Choice
        label="Shape"
        value={o.shape}
        options={[
          { id: "linear", label: "Linear" },
          { id: "radial", label: "Radial" },
          { id: "angle", label: "Around" },
          { id: "reflected", label: "Mirrored" },
        ]}
        onChange={(shape) => setO({ shape })}
      />
      <Segmented
        label="Colours"
        value={o.gradient}
        onChange={(gradient) => setO({ gradient })}
        options={[
          { id: "two", label: "Two colours" },
          { id: "clear", label: "To clear" },
          { id: "own", label: "Own" },
        ]}
      />
      {o.gradient === "own" ? (
        <Stops
          stops={o.stops}
          onChange={(stops) => setO({ stops: stops.map((s) => ({ alpha: 1, ...s })) })}
        />
      ) : null}
      <Fill />
    </>
  );
}
function Fill() {
  const [o, setO] = useOptions();
  return (
    <>
      <Slide
        name="fill-opacity"
        label="Opacity"
        value={o.opacity}
        by={100}
        min={1}
        max={100}
        unit="%"
        neutral={0}
        onChange={(opacity) => setO({ opacity })}
      />
      <Switch
        label="Keep clear parts clear"
        isOn={o.lockAlpha}
        onChange={(lockAlpha) => setO({ lockAlpha })}
      />
    </>
  );
}

export function Stops({
  stops,
  onChange,
}: {
  stops: readonly { at: number; color: string }[];
  onChange: (stops: { at: number; color: string }[], key?: string) => void;
}) {
  const ordered = [...stops].sort((a, b) => a.at - b.at);
  const css = ordered.map((s) => `${s.color} ${s.at * 100}%`).join(", ");
  const patch = (i: number, p: Partial<{ at: number; color: string }>, key?: string) =>
    onChange(
      stops.map((s, n) => (n === i ? { ...s, ...p } : s)),
      key,
    );
  return (
    <div className="ph-stops">
      <div className="ph-ramp" style={{ background: `linear-gradient(90deg, ${css})` }} />
      {stops.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a stop has no name but its place
        <div key={i} className="ph-stop">
          <InkField
            label={`Colour ${i + 1}`}
            value={s.color}
            onChange={(color) => patch(i, { color })}
          />
          <Slide
            name={`stop-${i}`}
            label={`Place ${i + 1}`}
            value={s.at}
            by={100}
            min={0}
            max={100}
            unit="%"
            onChange={(at, key) => patch(i, { at }, key)}
          />
          <IconAction
            label={`Remove colour ${i + 1}`}
            icon={Trash2}
            isDisabled={stops.length < 3}
            onPress={() => onChange(stops.filter((_, n) => n !== i))}
          />
        </div>
      ))}
      <Actions>
        <Button
          isDisabled={stops.length > 15}
          onPress={() => onChange([...stops, { at: 0.5, color: "#808080" }])}
        >
          Add colour
        </Button>
      </Actions>
    </div>
  );
}

function BucketSettings() {
  const [o, setO] = useOptions();
  return (
    <>
      <Slide
        name="tolerance"
        label="Tolerance"
        value={o.tolerance}
        min={0}
        max={255}
        neutral={32}
        onChange={(tolerance) => setO({ tolerance })}
      />
      <Switch
        label="Only what touches"
        isOn={o.contiguous}
        onChange={(contiguous) => setO({ contiguous })}
      />
      <Switch label="Use all layers" isOn={o.all} onChange={(all) => setO({ all })} />
      <Fill />
    </>
  );
}
function RedEyeSettings() {
  const [o, setO] = useOptions();
  return (
    <>
      <Slide
        name="red-size"
        label="Size"
        value={o.redSize}
        min={4}
        max={400}
        unit=" px"
        neutral={4}
        onChange={(redSize) => setO({ redSize })}
      />
      <Slide
        name="darken"
        label="Darken"
        value={o.darken}
        by={100}
        min={0}
        max={100}
        unit="%"
        onChange={(darken) => setO({ darken })}
      />
    </>
  );
}
