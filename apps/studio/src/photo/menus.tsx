/** The menus in the photo editor's top bar. */
import {
  ADJUST_NAMES,
  type AdjustType,
  EFFECT_TYPES,
  FILTER_NAMES,
  type FilterType,
  neutral,
  newFilter,
  parseCube,
} from "@rune/raster/settings";
import { useState } from "react";
import { NumberField, Row } from "../editor/controls/index.tsx";
import { parseNumber } from "../editor/inspector/units.ts";
import { IMAGE_ACCEPT } from "../features/assets/import.ts";
import { getPlatform } from "../platform/index.ts";
import { Button, Dialog, Menu, MenuItem } from "../ui/primitives.tsx";
import { Actions, Slide, Switch } from "./fields.tsx";
import type { Jobs, SaveKind } from "./protocol.ts";
import { gestureKey, type Session, useActive, usePhotoSession, useView } from "./session.ts";

const Trigger = ({ children }: { children: string }) => <Button variant="ghost">{children}</Button>;
type Ask =
  "picture-size" | "canvas-size" | "grow" | "shrink" | "feather" | "smooth" | "refine" | null;

export function Menus({
  name,
  onNotes,
  onOpened,
}: {
  name: string;
  onNotes: (notes: string[]) => void;
  /** What opening a Photoshop file kept, changed and dropped. */
  onOpened: (report: ReturnType<Jobs["openPsd"]>) => void;
}) {
  const session = usePhotoSession();
  const { client } = session;
  const photo = useView((v) => v.photo);
  const layer = useActive();
  const [ask, setAsk] = useState<Ask>(null);
  if (!photo) return null;
  const { active, selected } = photo;
  const list = photo.layers.filter((l) => l.parent === (layer?.parent ?? null));
  const below = layer && list[list.indexOf(layer) + 1];

  const save = (kind: SaveKind, ending: string) =>
    void session.attempt(
      (async () => {
        const { file, notes } = await client.job("save", kind);
        if (notes.length) onNotes(notes);
        await getPlatform().files.save(file, `${name}.${ending}`);
      })(),
    );
  const place = () =>
    void session.attempt(
      (async () => {
        const file = await getPlatform().files.open(IMAGE_ACCEPT);
        if (file) await client.job("placeFile", file, file.name.replace(/\.[^.]+$/, ""));
      })(),
    );
  const psd = () =>
    void session.attempt(
      (async () => {
        const file = await getPlatform().files.open([".psd", "image/vnd.adobe.photoshop"]);
        if (!file) return;
        if (file.size > 1024 * 1024 * 1024) throw new Error("This file is larger than 1 GB.");
        const report = await client.job("openPsd", file);
        if (report.changes.length) onOpened(report);
      })(),
    );
  const table = () =>
    void session.attempt(
      (async () => {
        const file = await getPlatform().files.open([".cube"]);
        if (!file) return;
        if (file.size > 12_000_000) throw new Error("This lookup table is too large.");
        const made = parseCube(await file.text(), file.name.replace(/\.[^.]+$/, ""));
        if ("error" in made) throw new Error(made.error);
        await client.call("addAdjust", made);
      })(),
    );
  const isEffectType = (type: string) => (EFFECT_TYPES as readonly string[]).includes(type);
  const filter = (type: FilterType) => {
    if (layer?.kind !== "pixels") {
      void session.attempt(
        Promise.reject(
          new Error(`${isEffectType(type) ? "Effects" : "Filters"} need a picture layer.`),
        ),
      );
      return;
    }
    client.send(
      "setFilters",
      active,
      [...(layer.filters ?? []), newFilter(type)],
      FILTER_NAMES[type],
    );
  };
  const adjusts = Object.keys(ADJUST_NAMES).filter((t) => t !== "lut") as Exclude<
    AdjustType,
    "lut"
  >[];
  return (
    <>
      <Menu trigger={<Trigger>Picture</Trigger>}>
        <MenuItem id="place" onAction={place}>
          Place picture…
        </MenuItem>
        <MenuItem id="psd" onAction={psd}>
          Open PSD…
        </MenuItem>
        <MenuItem id="save-psd" onAction={() => save("psd", "psd")}>
          Save as PSD…
        </MenuItem>
        <MenuItem id="save-png" onAction={() => save("image/png", "png")}>
          Save as PNG…
        </MenuItem>
        <MenuItem id="save-png16" onAction={() => save("png16", "png")}>
          Save as PNG, 16 bits…
        </MenuItem>
        <MenuItem id="save-jpeg" onAction={() => save("image/jpeg", "jpg")}>
          Save as JPEG…
        </MenuItem>
        <MenuItem id="size" onAction={() => setAsk("picture-size")}>
          Picture size…
        </MenuItem>
        <MenuItem id="canvas" onAction={() => setAsk("canvas-size")}>
          Canvas size…
        </MenuItem>
        <MenuItem id="left" onAction={() => client.send("turn", "left")}>
          Turn left
        </MenuItem>
        <MenuItem id="right" onAction={() => client.send("turn", "right")}>
          Turn right
        </MenuItem>
        <MenuItem id="across" onAction={() => client.send("turn", "across")}>
          Mirror
        </MenuItem>
        <MenuItem id="down" onAction={() => client.send("turn", "down")}>
          Turn upside down
        </MenuItem>
        <MenuItem id="again" onAction={() => void session.attempt(client.job("startAgain"))}>
          Back to the original
        </MenuItem>
      </Menu>
      <Menu trigger={<Trigger>Layer</Trigger>}>
        <MenuItem id="copy" hint="Ctrl+J" onAction={() => client.send("layerFromSelection")}>
          {selected ? "Layer from selection" : "Duplicate"}
        </MenuItem>
        {EFFECT_TYPES.map((type) => (
          <MenuItem key={type} id={type} onAction={() => filter(type)}>
            {FILTER_NAMES[type]}
          </MenuItem>
        ))}
        <MenuItem
          id="nest"
          isDisabled={!layer || layer.kind === "adjust"}
          onAction={() => client.send("nest", active)}
        >
          Nest
        </MenuItem>
        <MenuItem id="stamp" onAction={() => client.send("layerFromSelection", true)}>
          Layer from everything seen
        </MenuItem>
        <MenuItem id="group" hint="Ctrl+G" onAction={() => client.send("group", [active])}>
          Group
        </MenuItem>
        <MenuItem
          id="ungroup"
          isDisabled={layer?.kind !== "group"}
          onAction={() => client.send("ungroup", active)}
        >
          Ungroup
        </MenuItem>
        <MenuItem
          id="merge"
          hint="Ctrl+E"
          isDisabled={!below}
          onAction={() => client.send("mergeDown", active)}
        >
          Merge down
        </MenuItem>
        <MenuItem id="flatten" onAction={() => client.send("flatten")}>
          Flatten
        </MenuItem>
        <MenuItem id="fill" hint="Alt+Del" onAction={() => fillFront(session)}>
          Fill with colour
        </MenuItem>
        <MenuItem id="clear" hint="Del" onAction={() => client.send("clear")}>
          Clear
        </MenuItem>
        <MenuItem
          id="content"
          hint="Shift+Del"
          isDisabled={!selected}
          onAction={() => client.send("contentFill")}
        >
          Fill from surroundings
        </MenuItem>
      </Menu>
      <Menu trigger={<Trigger>Select</Trigger>}>
        <MenuItem id="all" hint="Ctrl+A" onAction={() => client.send("selectAll")}>
          All
        </MenuItem>
        <MenuItem
          id="none"
          hint="Ctrl+D"
          isDisabled={!selected}
          onAction={() => client.send("selectNone")}
        >
          Nothing
        </MenuItem>
        <MenuItem id="inverse" hint="Ctrl+Shift+I" onAction={() => client.send("selectInverse")}>
          Invert
        </MenuItem>
        <MenuItem id="subject" onAction={() => client.send("selectSubject")}>
          Subject
        </MenuItem>
        <MenuItem
          id="layer"
          isDisabled={layer?.kind !== "pixels"}
          onAction={() => client.send("selectLayer", active, "pixels", { how: "replace" })}
        >
          What is on this layer
        </MenuItem>
        {(["grow", "shrink", "feather", "smooth"] as const).map((id) => (
          <MenuItem key={id} id={id} isDisabled={!selected} onAction={() => setAsk(id)}>
            {`${CHANGES[id]}…`}
          </MenuItem>
        ))}
        <MenuItem id="refine" isDisabled={!selected} onAction={() => setAsk("refine")}>
          Refine edge…
        </MenuItem>
        <MenuItem
          id="mask"
          isDisabled={!selected || Boolean(layer?.mask)}
          onAction={() => client.send("addMask", "selection")}
        >
          Make a mask
        </MenuItem>
      </Menu>
      <Menu trigger={<Trigger>Adjust</Trigger>}>
        {adjusts.map((type) => (
          <MenuItem key={type} id={type} onAction={() => client.send("addAdjust", neutral(type))}>
            {ADJUST_NAMES[type]}
          </MenuItem>
        ))}
        <MenuItem id="lut" onAction={table}>
          Lookup table (.cube)…
        </MenuItem>
      </Menu>
      <Menu trigger={<Trigger>Filter</Trigger>}>
        {(Object.keys(FILTER_NAMES) as FilterType[])
          .filter((t) => !isEffectType(t))
          .map((type) => (
            <MenuItem key={type} id={type} onAction={() => filter(type)}>
              {FILTER_NAMES[type]}
            </MenuItem>
          ))}
      </Menu>
      {ask === "picture-size" || ask === "canvas-size" ? (
        <SizeDialog kind={ask} onClose={() => setAsk(null)} />
      ) : ask === "refine" ? (
        <RefineDialog onClose={() => setAsk(null)} />
      ) : ask ? (
        <ChangeDialog how={ask} onClose={() => setAsk(null)} />
      ) : null}
    </>
  );
}
const CHANGES = { grow: "Grow", shrink: "Shrink", feather: "Soften", smooth: "Smooth" } as const;
export const fillFront = (session: Session) =>
  session.client.send("fill", session.view.getState().front);

const whole = (value: number, onCommit: (v: number) => void) => ({
  value,
  toText: (v: number) => String(v),
  parse: (text: string) => parseNumber(text, { min: 1, max: 16384, int: true }),
  onCommit: (v: number | undefined) => {
    if (v !== undefined) onCommit(Math.round(v));
  },
});

function SizeDialog({
  kind,
  onClose,
}: {
  kind: "picture-size" | "canvas-size";
  onClose: () => void;
}) {
  const session = usePhotoSession();
  const photo = useView((v) => v.photo) as NonNullable<ReturnType<typeof usePhoto>>;
  const [size, setSize] = useState({ width: photo.width, height: photo.height });
  const [keep, setKeep] = useState(kind === "picture-size");
  const [anchor, setAnchor] = useState({ x: 0.5, y: 0.5 });
  const ratio = photo.width / photo.height;
  const set = (p: Partial<typeof size>) =>
    setSize(
      keep
        ? p.width
          ? { width: p.width, height: Math.max(1, Math.round(p.width / ratio)) }
          : {
              height: p.height as number,
              width: Math.max(1, Math.round((p.height as number) * ratio)),
            }
        : { ...size, ...p },
    );
  const apply = async () => {
    const { client } = session;
    const work =
      kind === "picture-size"
        ? client.call("imageSize", size.width, size.height)
        : client.call("canvasSize", size.width, size.height, anchor);
    if (await session.attempt(work)) onClose();
  };
  const places = [0, 0.5, 1];
  const words = { 0: "top", 0.5: "middle", 1: "bottom" } as Record<number, string>;
  const sides = { 0: "left", 0.5: "centre", 1: "right" } as Record<number, string>;
  return (
    <Dialog
      title={kind === "picture-size" ? "Picture size" : "Canvas size"}
      isOpen
      onOpenChange={(open) => !open && onClose()}
    >
      <Row>
        <NumberField
          label="Width"
          prefix="W"
          unit="px"
          {...whole(size.width, (width) => set({ width }))}
        />
        <NumberField
          label="Height"
          prefix="H"
          unit="px"
          {...whole(size.height, (height) => set({ height }))}
        />
      </Row>
      <Switch label="Keep proportions" isOn={keep} onChange={setKeep} />
      {kind === "canvas-size" ? (
        <fieldset className="ph-anchor">
          <legend>Where the picture stays</legend>
          {places.flatMap((y) =>
            places.map((x) => (
              <button
                key={`${x}:${y}`}
                type="button"
                aria-label={`${words[y]} ${sides[x]}`}
                aria-pressed={anchor.x === x && anchor.y === y}
                onClick={() => setAnchor({ x, y })}
              />
            )),
          )}
        </fieldset>
      ) : null}
      <Actions>
        <Button onPress={onClose}>Cancel</Button>
        <Button variant="primary" onPress={() => void apply()}>
          Apply
        </Button>
      </Actions>
    </Dialog>
  );
}
const usePhoto = () => useView((v) => v.photo);

function ChangeDialog({ how, onClose }: { how: keyof typeof CHANGES; onClose: () => void }) {
  const session = usePhotoSession();
  const [by, setBy] = useState(5);
  return (
    <Dialog title={CHANGES[how]} isOpen onOpenChange={(open) => !open && onClose()}>
      <Slide
        name="change"
        label="By"
        value={by}
        min={1}
        max={200}
        unit=" px"
        neutral={1}
        onChange={setBy}
      />
      <Actions>
        <Button onPress={onClose}>Cancel</Button>
        <Button
          variant="primary"
          onPress={() => {
            void session.attempt(session.client.call("changeSelection", how, by));
            onClose();
          }}
        >
          Apply
        </Button>
      </Actions>
    </Dialog>
  );
}

function RefineDialog({ onClose }: { onClose: () => void }) {
  const session = usePhotoSession();
  const [key] = useState(() => gestureKey("refine"));
  const [o, setO] = useState({ radius: 4, smooth: 0, feather: 0, contrast: 0, shift: 0 });
  const [changed, setChanged] = useState(false);
  const set = (p: Partial<typeof o>) => {
    const next = { ...o, ...p };
    setO(next);
    setChanged(true);
    session.client.live("refine", "refineSelection", next, key);
  };
  const finish = async (keep: boolean) => {
    await session.client.rest();
    if (!keep && changed) session.client.send("undo");
    onClose();
  };
  return (
    <aside className="ph-float" aria-label="Refine edge">
      <h3>Refine edge</h3>
      <Slide
        name="radius"
        label="Edge width"
        value={o.radius}
        min={0}
        max={60}
        unit=" px"
        onChange={(radius) => set({ radius })}
      />
      <Slide
        name="smooth"
        label="Smooth"
        value={o.smooth}
        min={0}
        max={40}
        unit=" px"
        onChange={(smooth) => set({ smooth })}
      />
      <Slide
        name="feather"
        label="Soft edge"
        value={o.feather}
        min={0}
        max={60}
        step={0.5}
        unit=" px"
        onChange={(feather) => set({ feather })}
      />
      <Slide
        name="contrast"
        label="Contrast"
        value={o.contrast}
        by={100}
        min={0}
        max={100}
        unit="%"
        onChange={(contrast) => set({ contrast })}
      />
      <Slide
        name="shift"
        label="Move edge"
        value={o.shift}
        by={100}
        min={-100}
        max={100}
        unit="%"
        onChange={(shift) => set({ shift })}
      />
      <Actions>
        <Button onPress={() => void finish(false)}>Cancel</Button>
        <Button
          variant="primary"
          onPress={() => {
            if (!changed) set({});
            void finish(true);
          }}
        >
          Done
        </Button>
      </Actions>
    </aside>
  );
}
