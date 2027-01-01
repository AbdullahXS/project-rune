/** Charts: the table on the left, the chart itself, its settings on the right. */
import {
  CHART_NAMES,
  checkChart,
  csvOf,
  describeChart,
  drawChart,
  isBar,
  isRound,
  shapesOf,
  sourceLine,
  suggestChart,
  tableOf,
} from "@rune/charts";
import {
  CHART_LIMITS,
  CHART_TYPES,
  type Chart,
  type ChartType,
  sequentialIds,
} from "@rune/document";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Sheet } from "../../create/CreatePanel.tsx";
import { keep } from "../../create/place.ts";
import { svgUrl } from "../../create/svg.ts";
import { run } from "../../editor/commands.ts";
import { SliderField } from "../../editor/controls/index.tsx";
import "../../editor/controls/controls.css";
import { useTableFile } from "../../editor/editorial/SheetDialog.tsx";
import { centrePlacement, insertNode } from "../../editor/insert.ts";
import { useEditor, useEditorStore } from "../../editor/store-context.tsx";
import { reportError } from "../../engine/errors.ts";
import { saveExport } from "../../exports/save.ts";
import { Button } from "../../ui/primitives.tsx";
import { Check, Choice, Notes, NumberInput, Pair, TextInput } from "../fields.tsx";
import { type Letters, loadLetters } from "../lettering.ts";
import { takeAsked } from "../open.ts";
import { DataGrid, lessColumn, lessRow, withColumn, withRow } from "./DataGrid.tsx";
import {
  changedCells,
  colourNames,
  freshChart,
  mended,
  projectLook,
  resolver,
  setColour,
  sourceOf,
  today,
  updateOps,
} from "./model.ts";

const LEGENDS = [
  ["top", "Above"],
  ["right", "Right"],
  ["bottom", "Below"],
  ["beside", "At the marks"],
  ["none", "None"],
] as const;

export default function ChartPanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const dna = useEditor((s) => s.doc.dna);
  const resolve = useMemo(() => resolver(dna), [dna]);
  const [editing] = useState(() => {
    const id = takeAsked("chart")?.assetId;
    const asset = id ? store.getState().doc.assets[id] : undefined;
    return asset?.kind === "vector" && asset.chart ? { ...asset, chart: asset.chart } : null;
  });
  const [chart, setChart] = useState<Chart>(() =>
    editing ? mended(editing.chart, dna) : freshChart(store.getState().doc),
  );
  const [letters, setLetters] = useState<Letters | null>(null);
  const [spot, setSpot] = useState({ row: 0, column: 1 });
  const [message, setMessage] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState({
    name: chart.source?.name ?? "",
    url: chart.source?.url ?? "",
    date: chart.source?.date ?? "",
  });
  const set = (next: Partial<Chart>) => setChart((old) => ({ ...old, ...next }));
  /** An empty value takes the field away: absent means automatic. */
  const optional = <K extends keyof Chart>(key: K, value: Chart[K] | undefined | "") =>
    setChart((old) => {
      const { [key]: _, ...rest } = old;
      return (value === undefined || value === "" ? rest : { ...rest, [key]: value }) as Chart;
    });

  // Web typefaces come in parts, so the characters in use decide what is loaded.
  const characters = useMemo(() => {
    const { table, title, xTitle, yTitle, prefix, suffix } = chart;
    const rows = table.rows.map((r) => r.label);
    const words = [table.columns, rows, title, xTitle, yTitle, sourceLine(chart)];
    const text = `${words.flat().join("")}${prefix ?? ""}${suffix ?? ""}Other0123456789.,−%KMB…\u202F`;
    return [...new Set(text)].sort().join("");
  }, [chart]);
  useEffect(() => {
    let live = true;
    loadLetters(store.getState().doc, chart.font, characters).then(
      (made) => live && setLetters(made),
      (error: Error) => live && setMessage([error.message]),
    );
    return () => {
      live = false;
    };
  }, [store, chart.font, characters]);

  const shown = useDeferredValue(chart);
  const picture = useMemo(
    () =>
      letters
        ? svgUrl(drawChart(shown, letters.write, resolve, sequentialIds("p")), resolve)
        : null,
    [shown, letters, resolve],
  );
  const kinds = useMemo(
    () =>
      CHART_TYPES.map((type): [ChartType, string] => {
        const small: Chart = {
          ...freshChart(store.getState().doc),
          type,
          width: 140,
          height: 120,
          legend: "none",
          grid: false,
          patterns: false,
          marker: type === "scatter" ? 8 : 0,
          lineWidth: 5,
        };
        if (type === "scatter") {
          small.table = {
            columns: ["", ""],
            rows: [1, 2, 3, 4].map((x) => ({ label: `${x}`, values: [[2, 5, 3, 7][x - 1] ?? 0] })),
          };
        }
        const blank = () => ({ d: "", width: 0 });
        return [type, svgUrl(drawChart(small, blank, resolve, sequentialIds("k")), resolve)];
      }),
    [store, resolve],
  );
  const changedByHand = useMemo(
    () =>
      Boolean(
        editing &&
          letters &&
          shapesOf(editing) !== shapesOf(drawChart(editing.chart, letters.write, resolve)),
      ),
    [editing, letters, resolve],
  );

  const fit = useMemo(() => suggestChart(shown.table), [shown.table]);
  const fits = Object.entries(fit.set).every(
    ([key, value]) => (chart[key as keyof Chart] ?? false) === value,
  );
  const round = isRound(chart);
  const bars = isBar(chart);
  const file = useTableFile((cells) => {
    const read = tableOf(cells);
    if (!read) return setMessage(["The file holds no table."]);
    setMessage(read.notes);
    // A new table gets the chart that fits it; the kind stays one click away.
    set({ table: read.table, ...(editing ? {} : suggestChart(read.table).set) });
  });
  const notes = [
    ...(file.problem ? [file.problem] : []),
    ...message,
    ...checkChart(shown, resolve),
    ...(letters && !letters.own
      ? ["The project's typeface cannot be read here. Geist is used."]
      : []),
    ...(letters?.missing.size
      ? [`No typeface has a shape for: ${[...letters.missing].slice(0, 8).join(" ")}`]
      : []),
    ...(changedByHand
      ? ["Update draws the chart again. Changes made to its shapes are lost."]
      : []),
  ];

  const typeSource = (change: Partial<typeof typed>) => {
    const next = { ...typed, ...change };
    setTyped(next);
    optional("source", sourceOf(next).source);
  };
  /** Only ever on this button: a chart never changes by itself. */
  const refresh = async () => {
    const url = chart.source?.url;
    if (!url) return;
    setBusy(true);
    setMessage([]);
    try {
      const { addressOf, tableFrom } = await import("../../stock/link/link.ts");
      const read = tableOf(await tableFrom(addressOf(url)));
      if (!read) return setMessage(["The address holds no table."]);
      const changed = changedCells(chart.table, read.table);
      set({ table: read.table });
      typeSource({ date: today() });
      setMessage([
        ...read.notes,
        changed
          ? `${changed} ${changed === 1 ? "cell" : "cells"} changed.`
          : "Nothing has changed.",
      ]);
    } catch (error) {
      setMessage([reportError(error, "chart source").message]);
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    saveExport(
      new Blob(["\uFEFF", csvOf(chart.table)], { type: "text/csv" }),
      `${(chart.title || "chart").replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "chart"}.csv`,
      { doc: store.getState().doc },
    );

  const make = () => (letters ? drawChart(chart, letters.write, resolve) : null);
  const place = () => {
    const asset = make();
    if (!asset) return;
    const at = centrePlacement(store, "rectangle", undefined);
    const centre = { x: at.at.x + 80 - chart.width / 2, y: at.at.y + 60 - chart.height / 2 };
    const size = { w: chart.width, h: chart.height };
    const label = describeChart(chart);
    if (insertNode(store, "rectangle", { ...at, at: centre, size }, { vector: asset, label })) {
      onClose();
    } else setMessage(["It could not be put there."]);
  };
  const update = () => {
    const asset = make();
    if (asset && editing && run(store, updateOps(store, editing, asset), "Update chart")) onClose();
  };

  return (
    <Sheet title="Chart" onClose={onClose}>
      <div className="studio">
        <section className="st-side" aria-label="Data and kind">
          <fieldset className="st-kinds" aria-label="Kind of chart">
            {kinds.map(([type, url]) => (
              <button
                key={type}
                type="button"
                className="st-kind"
                aria-pressed={type === chart.type}
                onClick={() => set({ type })}
              >
                <img src={url} alt="" />
                {CHART_NAMES[type]}
              </button>
            ))}
          </fieldset>
          <Button isDisabled={fits} onPress={() => set(fit.set)}>
            Fit to the data: {CHART_NAMES[fit.set.type]}, {fit.why}
          </Button>
          <h3>Data</h3>
          <DataGrid
            table={chart.table}
            across={chart.type === "scatter"}
            onChange={(table) => set({ table })}
            onSpot={setSpot}
          />
          <div className="st-row">
            <Button
              isDisabled={chart.table.rows.length >= CHART_LIMITS.rows}
              onPress={() => set({ table: withRow(chart.table) })}
            >
              Add row
            </Button>
            <Button
              isDisabled={chart.table.columns.length > CHART_LIMITS.series}
              onPress={() => set({ table: withColumn(chart.table) })}
            >
              Add series
            </Button>
            <Button
              isDisabled={spot.row < 0 || spot.row >= chart.table.rows.length}
              onPress={() => set({ table: lessRow(chart.table, spot.row) })}
            >
              Delete row
            </Button>
            <Button
              isDisabled={
                spot.column < 1 ||
                chart.table.columns.length < 3 ||
                spot.column >= chart.table.columns.length
              }
              onPress={() => set({ table: lessColumn(chart.table, spot.column) })}
            >
              Delete series
            </Button>
          </div>
          <div className="st-row">
            <Button onPress={() => void file.open()}>Open table</Button>
            <Button onPress={() => void save()}>Save CSV</Button>
          </div>
          {file.dialog}
          <h3>Source</h3>
          <TextInput
            label="Written under the chart"
            value={typed.name}
            onChange={(name) => typeSource({ name })}
          />
          <TextInput
            label="Address of the table"
            value={typed.url}
            onChange={(url) => typeSource({ url })}
          />
          {sourceOf(typed).wrong ? (
            <p className="field-error" role="alert">
              Use an address that starts with https.
            </p>
          ) : null}
          <label className="st-field">
            <span className="st-label">Date of the numbers</span>
            <input
              className="input"
              type="date"
              value={typed.date}
              onChange={(e) => typeSource({ date: e.target.value })}
            />
          </label>
          {chart.source?.url ? (
            <Button isDisabled={busy} onPress={() => void refresh()}>
              {busy ? "Fetching" : "Get the numbers again"}
            </Button>
          ) : null}
        </section>

        <div className="st-stage">
          <figure className="st-picture">
            {picture ? <img src={picture} alt={describeChart(shown)} /> : null}
          </figure>
        </div>

        <aside className="st-end" aria-label="Settings">
          <div className="st-side">
            <TextInput
              label="Title"
              value={chart.title ?? ""}
              onChange={(v) => optional("title", v)}
            />
            <Pair>
              <NumberInput
                label="Width"
                unit="px"
                min={120}
                max={4000}
                value={chart.width}
                onChange={(v) => v && set({ width: v })}
              />
              <NumberInput
                label="Height"
                unit="px"
                min={120}
                max={4000}
                value={chart.height}
                onChange={(v) => v && set({ height: v })}
              />
            </Pair>
            <Choice
              label="Names of the series"
              value={chart.legend}
              options={LEGENDS.filter(
                ([id]) => id !== "beside" || !(bars || chart.type === "scatter"),
              )}
              onChange={(legend) => set({ legend })}
            />

            <h3>Look</h3>
            {bars ? (
              <>
                <Check
                  label="Sideways"
                  value={chart.horizontal ?? false}
                  onChange={(horizontal) => set({ horizontal })}
                />
                <SliderField
                  label="Bar width"
                  value={Math.round((chart.bar ?? 0.7) * 100)}
                  min={10}
                  max={100}
                  format={(v) => `${v}%`}
                  onChange={(v) => set({ bar: v / 100 })}
                />
                <SliderField
                  label="Rounding"
                  value={chart.radius ?? 0}
                  min={0}
                  max={40}
                  onChange={(radius) => set({ radius })}
                />
              </>
            ) : null}
            {chart.type === "area" ? (
              <Check
                label="Stacked"
                value={chart.stack ?? false}
                onChange={(stack) => set({ stack })}
              />
            ) : null}
            {chart.type === "stacked-bar" || (chart.type === "area" && chart.stack) ? (
              <Check
                label="Add up to 100%"
                value={chart.share ?? false}
                onChange={(share) => set({ share })}
              />
            ) : null}
            {chart.type === "line" || chart.type === "area" ? (
              <>
                <Check
                  label="Smooth"
                  value={chart.smooth ?? false}
                  onChange={(smooth) => set({ smooth })}
                />
                <SliderField
                  label="Line"
                  value={chart.lineWidth ?? 2}
                  min={0.5}
                  max={12}
                  step={0.5}
                  onChange={(lineWidth) => set({ lineWidth })}
                />
              </>
            ) : null}
            {chart.type === "line" || chart.type === "area" || chart.type === "scatter" ? (
              <SliderField
                label="Points"
                value={chart.marker ?? (chart.type === "scatter" ? 5 : 4)}
                min={0}
                max={24}
                onChange={(marker) => set({ marker })}
              />
            ) : null}
            {chart.type === "donut" ? (
              <SliderField
                label="Hole"
                value={Math.round((chart.hole ?? 0.6) * 100)}
                min={10}
                max={90}
                format={(v) => `${v}%`}
                onChange={(v) => set({ hole: v / 100 })}
              />
            ) : null}
            <Check
              label={round ? "Values instead of percent" : "Values at the marks"}
              value={chart.values ?? false}
              onChange={(values) => set({ values })}
            />
            <Check
              label="Patterns beside colour"
              value={chart.patterns ?? false}
              onChange={(patterns) => set({ patterns })}
            />
            <SliderField
              label="Text size"
              value={chart.textSize}
              min={6}
              max={48}
              onChange={(textSize) => set({ textSize })}
            />
            {Object.keys(dna.font).length > 0 ? (
              <Choice
                label="Typeface"
                value={chart.font ?? ""}
                options={[
                  ["", "Geist"],
                  ...Object.entries(dna.font).map(
                    ([key, f]) => [key, `${f.family} (${key})`] as const,
                  ),
                ]}
                onChange={(font) => optional("font", font)}
              />
            ) : null}

            <h3>Colours</h3>
            {colourNames(chart).map((name, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the place in the table is the identity
              <label className="st-colour" key={i}>
                <input
                  type="color"
                  value={resolve(chart.colors[i % chart.colors.length] as string).toLowerCase()}
                  onChange={(e) => setChart(setColour(chart, i, e.target.value))}
                />
                <span>{name}</span>
              </label>
            ))}
            <Button onPress={() => set(projectLook(dna))}>Project colours</Button>
            <Check
              label="Paint the ground"
              value={chart.filled ?? false}
              onChange={(filled) => set({ filled })}
            />

            <h3>{round ? "Numbers" : "Axes and numbers"}</h3>
            {round ? null : (
              <>
                <TextInput
                  label={bars && chart.horizontal ? "Name of the rows" : "Name across"}
                  value={chart.xTitle ?? ""}
                  onChange={(v) => optional("xTitle", v)}
                />
                <TextInput
                  label="Name of the values"
                  value={chart.yTitle ?? ""}
                  onChange={(v) => optional("yTitle", v)}
                />
                <Check label="Grid" value={chart.grid ?? true} onChange={(grid) => set({ grid })} />
                <Pair>
                  <NumberInput
                    label="From"
                    placeholder="Auto"
                    value={chart.min}
                    min={-1e15}
                    max={1e15}
                    onChange={(v) => optional("min", v)}
                  />
                  <NumberInput
                    label="To"
                    placeholder="Auto"
                    value={chart.max}
                    min={-1e15}
                    max={1e15}
                    onChange={(v) => optional("max", v)}
                  />
                </Pair>
              </>
            )}
            <Pair>
              <TextInput
                label="Before"
                max={8}
                value={chart.prefix ?? ""}
                onChange={(v) => optional("prefix", v)}
              />
              <TextInput
                label="After"
                max={8}
                value={chart.suffix ?? ""}
                onChange={(v) => optional("suffix", v)}
              />
              <Choice
                label="Thousands"
                value={chart.separator ?? "comma"}
                options={[
                  ["comma", "1,234.5"],
                  ["point", "1.234,5"],
                  ["space", "1 234,5"],
                  ["none", "1234.5"],
                ]}
                onChange={(separator) => set({ separator })}
              />
              <NumberInput
                label="Decimals"
                placeholder="Auto"
                min={0}
                max={6}
                value={chart.decimals}
                onChange={(v) => optional("decimals", v === undefined ? v : Math.round(v))}
              />
            </Pair>
          </div>
          <div className="st-actions">
            <Notes list={notes} />
            {editing ? (
              <Button variant="primary" isDisabled={!letters} onPress={update}>
                Update
              </Button>
            ) : null}
            <div className="st-row">
              <Button
                variant={editing ? "default" : "primary"}
                isDisabled={!letters}
                onPress={place}
              >
                Place
              </Button>
              <Button
                isDisabled={!letters}
                onPress={() => {
                  const asset = make();
                  if (asset && keep(store, asset)) onClose();
                }}
              >
                Keep in Assets
              </Button>
            </div>
          </div>
        </aside>
      </div>
    </Sheet>
  );
}
