/** Packaging: kind and sizes on the left, the flat shape and the folded box, lines on the right. */
import {
  artBoxes,
  boundsOf,
  checkDieline,
  type Dieline,
  dieline,
  dielineAsset,
  dielineOf,
  hiddenLayers,
  KINDS,
  type Kind,
  LAYERS,
  type LayerId,
  leastSheet,
  nest,
  SHEETS,
  sizesOf,
  type Values,
  valuesOf,
} from "@rune/dielines";
import { type Operation, sequentialIds } from "@rune/document";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Sheet } from "../../create/CreatePanel.tsx";
import { imageAsset } from "../../create/place.ts";
import { svgUrl } from "../../create/svg.ts";
import { run } from "../../editor/commands.ts";
import { SliderField } from "../../editor/controls/index.tsx";
import "../../editor/controls/controls.css";
import { viewRootId } from "../../editor/selection.ts";
import { useEditorStore } from "../../editor/store-context.tsx";
import { reportError } from "../../engine/errors.ts";
import { saveExport } from "../../exports/save.ts";
import { Button, Segmented } from "../../ui/primitives.tsx";
import { Check, Choice, Notes, NumberInput, Pair } from "../fields.tsx";
import { takeAsked } from "../open.ts";
import { type Pictures, picturesOf } from "./art.ts";
import { newPageOps, placedBox, placeOps, updateOps } from "./model.ts";
import { Preview } from "./Preview.tsx";
import { buildScene, type FaceArt, START } from "./scene.ts";
import { sheetSvg } from "./sheet.ts";
import "./pack.css";

type Shown = "flat" | "both" | "folded" | "sheet";
type SheetId = keyof typeof SHEETS;
const none = () => undefined;

export default function PackPanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const [editing] = useState(() => {
    const asked = takeAsked("packaging");
    const { doc } = store.getState();
    const asset = asked ? doc.assets[asked.assetId] : undefined;
    const was = asset?.kind === "vector" ? dielineOf(asset.recipe) : null;
    if (asset?.kind !== "vector" || !was || !asked) return null;
    return { asset, was, placed: placedBox(doc, asset.id, asked.nodeId) };
  });
  const [kind, setKind] = useState<Kind>(editing?.was.kind ?? (KINDS[0] as Kind));
  const [values, setValues] = useState<Values>(editing?.was.values ?? valuesOf(KINDS[0] as Kind));
  const [hidden, setHidden] = useState<ReadonlySet<LayerId>>(
    editing ? hiddenLayers(editing.asset) : new Set(),
  );
  const [look, setLook] = useState(START);
  const [shown, setShown] = useState<Shown>("both");
  const [pictures, setPictures] = useState<Pictures | null>(null);
  const [message, setMessage] = useState("");
  const [film, setFilm] = useState(true);
  const [busy, setBusy] = useState(false);
  const [withArt, setWithArt] = useState(true);
  const [press, setPress] = useState<{ id: SheetId; margin: number; gap: number; grain: boolean }>({
    id: "b1",
    margin: 10,
    gap: 2,
    grain: true,
  });

  const made = useMemo(() => dieline(kind, values), [kind, values]);
  const calm = useDeferredValue(made);
  const calmLook = useDeferredValue(look);
  const picture = useMemo(
    () => svgUrl(dielineAsset(calm, hidden, sequentialIds("p")), none),
    [calm, hidden],
  );
  const sheet = { ...press, ...SHEETS[press.id] };
  const calmSheet = useDeferredValue(press);
  const nested = useMemo(() => {
    if (shown !== "sheet") return null;
    const on = { ...calmSheet, ...SHEETS[calmSheet.id] };
    const result = nest(calm, on);
    return {
      result,
      svg: sheetSvg(calm, hidden, on, result),
      needs: result.copies.length ? null : leastSheet(calm, on.margin),
    };
  }, [shown, calm, hidden, calmSheet]);

  // The artwork is read from the page once; new sizes stretch it until the box is updated.
  const blank = editing?.placed ? null : calm;
  useEffect(() => {
    const control = new AbortController();
    const { signal } = control;
    const { doc } = store.getState();
    const from = editing?.placed ? { doc, placed: editing.placed } : null;
    picturesOf(blank ?? (editing?.was as Dieline), from, 1600, signal).then(
      (next) => {
        if (!signal.aborted) setPictures(next);
      },
      (error) => {
        if (!signal.aborted) setMessage(reportError(error, "box preview").message);
      },
    );
    return () => control.abort();
  }, [store, editing, blank]);

  /** Sizes with the same name go along to the other kind. */
  const choose = (next: Kind, more: Values = {}) => {
    setKind(next);
    setValues(valuesOf(next, { ...values, ...more }));
  };
  const set = (key: string, value: number | string | undefined) => {
    if (value !== undefined) setValues({ ...values, [key]: value });
  };

  const newPage = () => {
    const plan = newPageOps(store.getState().doc, made, hidden);
    if (!plan) return setMessage("The flat shape is too large for a page.");
    if (!run(store, plan.ops, `Add ${kind.label}`)) return;
    store.getState().setActivePage(plan.pageId);
    onClose();
  };
  const place = () => {
    const state = store.getState();
    const root = state.doc.nodes[viewRootId(state)];
    const parent =
      root?.type === "root"
        ? root.children.find((id) => state.doc.nodes[id]?.type === "section")
        : root?.id;
    if (!parent) return newPage();
    const ops: Operation[] = [];
    const { position } = state.doc.nodes[parent]?.style.base ?? {};
    if (position === undefined || position === "static") {
      ops.push({
        type: "node.updateStyle",
        params: { nodeId: parent, target: "base", set: { position: "relative" } },
      });
    }
    const plan = placeOps(made, hidden, parent, { x: 0, y: 0 });
    if (!run(store, [...ops, ...plan.ops], `Add ${kind.label}`)) return;
    store.getState().select(plan.nodeId);
    onClose();
  };
  const update = () => {
    if (!editing) return;
    const ops = updateOps(store.getState().doc, editing.asset, editing.was, made, hidden);
    if (run(store, ops, "Update box")) onClose();
  };
  const saveSheet = () => {
    if (!nested || nested.needs) return;
    const file = new Blob([nested.svg], { type: "image/svg+xml" });
    void saveExport(file, `${kind.label} on ${press.id.toUpperCase()}.svg`, {
      doc: store.getState().doc,
    });
  };

  // The artwork lies on a box of the stored sizes; for others there is none yet.
  const artwork =
    editing?.placed?.pageId && JSON.stringify(made.values) === JSON.stringify(editing.was.values)
      ? editing.placed
      : null;
  const savePress = async () => {
    if (!nested || nested.needs) return;
    setBusy(true);
    setMessage("");
    try {
      const { pressPdf } = await import("./press.ts");
      const { bytes, notes: said } = await pressPdf({
        dieline: made,
        hidden,
        sheet,
        nest: nest(made, sheet),
        title: kind.label,
        ...(artwork && withArt && { art: { doc: store.getState().doc, placed: artwork } }),
      });
      const file = new Blob([bytes as BlobPart], { type: "application/pdf" });
      await saveExport(file, `${kind.label} on ${press.id.toUpperCase()}.pdf`, {
        doc: store.getState().doc,
      });
      if (said.length) setMessage(said.join(". "));
    } catch (error) {
      setMessage(reportError(error, "press sheet").message);
    } finally {
      setBusy(false);
    }
  };

  const folds = made.net.panels.some((p) => p.hinge && p.angle !== 0);
  /** The folded box as a composition of the project, with the artwork as it is now. */
  const intoScene = async () => {
    setBusy(true);
    setMessage("");
    try {
      const { doc } = store.getState();
      const from = editing?.placed ? { doc, placed: editing.placed } : null;
      const { faces } = await picturesOf(from && editing ? editing.was : made, from, 3000);
      const ops: Operation[] = [];
      const art = new Map<string, FaceArt>();
      for (const panel of made.net.panels) {
        const face = faces.get(panel.id);
        if (!face) continue;
        const keep = async (blob: Blob, name: string) => {
          const asset = await imageAsset(blob, name, face);
          ops.push({ type: "asset.add", params: { asset } });
          return asset.id;
        };
        const name = `${kind.label} ${panel.name}`;
        const picture = await keep(face.picture, name);
        const mask = face.mask && (await keep(face.mask, `${name} shape`));
        art.set(panel.id, { picture, ...(mask && { mask }) });
      }
      const view = { width: 1920, height: 1080, ...(film && folds && { film: 4 }) };
      const built = buildScene(made, art, { ...look, share: 1 }, view);
      for (const asset of built.assets) ops.push({ type: "asset.add", params: { asset } });
      ops.push(
        { type: "scene.add", params: { scene: built.scene } },
        { type: "composition.add", params: { composition: built.composition } },
      );
      if (run(store, ops, "Add box in 3D")) {
        onClose();
        store.getState().openComposition(built.composition.id);
      }
    } catch (error) {
      setMessage(reportError(error, "box in 3D").message);
    } finally {
      setBusy(false);
    }
  };

  const notes = [...(message ? [message] : []), ...checkDieline(calm)];
  const mm = (v: number) => `${Math.round(v * 10) / 10}`;
  const { frame } = calm;

  return (
    <Sheet title="Packaging" onClose={onClose}>
      <div className="studio">
        <section className="st-side" aria-label="Kind and sizes">
          <fieldset className="st-kinds" aria-label="Kind of packaging">
            {KINDS.map((k) => (
              <KindButton
                key={k.id}
                kind={k}
                pressed={k.id === kind.id}
                onPress={() => choose(k)}
              />
            ))}
          </fieldset>
          <Choice
            label="Common sizes"
            value=""
            options={[["", "Choose…"], ...kind.presets.map((p) => [p.label, p.label] as const)]}
            onChange={(name) => {
              const preset = kind.presets.find((p) => p.label === name);
              if (preset) choose(kind, preset.values);
            }}
          />
          <h3>Sizes</h3>
          <Pair>
            {sizesOf(kind).map((s) => (
              <NumberInput
                key={s.key}
                label={s.label}
                unit="mm"
                min={s.min}
                max={s.max}
                step={s.step}
                value={values[s.key] as number}
                onChange={(v) => set(s.key, v)}
              />
            ))}
          </Pair>
          {kind.choices.map((c) => (
            <Choice
              key={c.key}
              label={c.label}
              value={values[c.key] as string}
              options={c.options}
              onChange={(v) => set(c.key, v)}
            />
          ))}
        </section>

        <div className="st-stage">
          <Segmented<Shown>
            label="View"
            value={shown}
            onChange={setShown}
            options={[
              { id: "both", label: "Both" },
              { id: "flat", label: "Flat" },
              { id: "folded", label: "Folded" },
              { id: "sheet", label: "On a sheet" },
            ]}
          />
          <div className="pk-views" data-shown={shown}>
            {shown === "flat" || shown === "both" ? (
              <figure className="st-picture" aria-label="Flat shape">
                <svg
                  viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}
                  aria-hidden="true"
                >
                  <image href={picture} {...frame} />
                  {artBoxes(calm).map(({ panel }) => {
                    const box = boundsOf(panel.outline);
                    const size = Math.min(
                      frame.width / 45,
                      box.height * 0.4,
                      (box.width / panel.name.length) * 1.6,
                    );
                    return (
                      <text
                        key={panel.id}
                        x={box.x + box.width / 2}
                        y={box.y + box.height / 2}
                        fontSize={size}
                        textAnchor="middle"
                        dominantBaseline="middle"
                      >
                        {panel.name}
                      </text>
                    );
                  })}
                </svg>
              </figure>
            ) : null}
            {shown === "folded" || shown === "both" ? (
              <Preview
                dieline={calm}
                pictures={pictures}
                look={calmLook}
                onTurn={(dx, dy) =>
                  setLook((old) => ({
                    ...old,
                    turn: ((((old.turn + dx + 180) % 360) + 360) % 360) - 180,
                    lift: Math.min(85, Math.max(-60, old.lift + dy)),
                  }))
                }
              />
            ) : null}
            {nested ? (
              <figure className="st-picture pk-sheet">
                <img
                  src={`data:image/svg+xml,${encodeURIComponent(nested.svg)}`}
                  alt={`${nested.result.copies.length} copies on the sheet`}
                />
              </figure>
            ) : null}
          </div>
          {folds && (shown === "folded" || shown === "both") ? (
            <SliderField
              label="Folded"
              value={Math.round(look.share * 100)}
              min={0}
              max={100}
              format={(v) => `${v}%`}
              onChange={(v) => setLook((old) => ({ ...old, share: v / 100 }))}
            />
          ) : null}
        </div>

        <aside className="st-end" aria-label="Lines and result">
          <div className="st-side">
            {nested ? (
              <>
                <h3>Sheet</h3>
                <p className="pk-size" role="status">
                  {nested.needs
                    ? `This box does not fit the sheet, it needs at least ${nested.needs.width} × ${nested.needs.height} mm.`
                    : `${nested.result.copies.length} on a sheet, ${Math.round(nested.result.used * 100)}% used`}
                </p>
                <Choice
                  label="Size"
                  value={press.id}
                  options={(Object.keys(SHEETS) as SheetId[]).map(
                    (id) => [id, SHEETS[id].label] as const,
                  )}
                  onChange={(id) => setPress({ ...press, id })}
                />
                <Pair>
                  <NumberInput
                    label="Edge"
                    unit="mm"
                    min={0}
                    max={50}
                    value={press.margin}
                    onChange={(margin) => margin !== undefined && setPress({ ...press, margin })}
                  />
                  <NumberInput
                    label="Gap"
                    unit="mm"
                    min={0}
                    max={50}
                    value={press.gap}
                    onChange={(gap) => gap !== undefined && setPress({ ...press, gap })}
                  />
                </Pair>
                <Check
                  label="Keep the grain direction"
                  value={press.grain}
                  onChange={(grain) => setPress({ ...press, grain })}
                />
                {artwork ? (
                  <Check label="With the artwork" value={withArt} onChange={setWithArt} />
                ) : null}
                <div className="st-row">
                  <Button
                    isDisabled={busy || nested.needs !== null}
                    onPress={() => void savePress()}
                  >
                    Save sheet as PDF
                  </Button>
                  <Button isDisabled={nested.needs !== null} onPress={saveSheet}>
                    Save sheet as SVG
                  </Button>
                </div>
              </>
            ) : null}
            <h3>Lines</h3>
            {(["cut", "fold", "glue", "bleed"] as LayerId[]).map((id) => (
              <div className="pk-line" key={id} data-line={id}>
                <Check
                  label={LAYERS[id].name}
                  value={!hidden.has(id)}
                  onChange={(on) => {
                    const next = new Set(hidden);
                    if (on) next.delete(id);
                    else next.add(id);
                    setHidden(next);
                  }}
                />
                <span aria-hidden />
              </div>
            ))}
            <h3>Flat size</h3>
            <p className="pk-size">
              {mm(frame.width)} × {mm(frame.height)} mm with bleed
            </p>
            <h3>3D</h3>
            <label className="st-colour">
              <input
                type="color"
                value={look.board}
                onChange={(e) => {
                  const board = e.target.value;
                  setLook((old) => ({ ...old, board }));
                }}
              />
              <span>Board colour</span>
            </label>
            {folds ? <Check label="Folds itself" value={film} onChange={setFilm} /> : null}
            <Button isDisabled={busy} onPress={() => void intoScene()}>
              Make a 3D composition
            </Button>
          </div>
          <div className="st-actions">
            <Notes list={notes} />
            {editing ? (
              <Button variant="primary" onPress={update}>
                Update
              </Button>
            ) : null}
            <div className="st-row">
              <Button variant={editing ? "default" : "primary"} onPress={newPage}>
                New page
              </Button>
              <Button onPress={place}>Place here</Button>
            </div>
          </div>
        </aside>
      </div>
    </Sheet>
  );
}

function KindButton({
  kind,
  pressed,
  onPress,
}: {
  kind: Kind;
  pressed: boolean;
  onPress: () => void;
}) {
  const url = useMemo(() => {
    const asset = dielineAsset(
      dieline(kind, { bleed: 0 }),
      new Set(["bleed", "glue"]),
      sequentialIds("k"),
    );
    // Hairlines would vanish at this size.
    for (const node of Object.values(asset.nodes)) {
      if (node.type === "group") continue;
      if (node.strokeWidth) node.strokeWidth = Math.min(20, asset.viewBox[2] / 50);
      delete node.strokeDash;
    }
    return svgUrl(asset, none);
  }, [kind]);
  return (
    <button type="button" className="st-kind" aria-pressed={pressed} onClick={onPress}>
      <img src={url} alt="" />
      {kind.label}
    </button>
  );
}
