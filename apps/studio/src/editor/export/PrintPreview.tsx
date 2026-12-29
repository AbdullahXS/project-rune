/** The page as the press will print it: its colours on the chosen paper, and its real size. */
import { outputPages } from "@rune/document";
import { fromPt, pxToPt } from "@rune/print";
import { useEffect, useMemo, useRef, useState } from "react";
import { Sheet } from "../../create/CreatePanel.tsx";
import { reportError } from "../../engine/errors.ts";
import { Check, Choice, NumberInput } from "../../studios/fields.tsx";
import { Button, Segmented } from "../../ui/primitives.tsx";
import { SliderField } from "../controls/index.tsx";
import { useEditor } from "../store-context.tsx";
import { lookOf, proofOf, setPrintLook, usePrintLook } from "./print-look.ts";
import { DEFAULT_PRINT } from "./print-settings.ts";
import { drawPage } from "./raster.ts";
import { CARD, measured, pixelsPerMm } from "./true-size.ts";
import { useProfile } from "./use-profile.ts";
import "../controls/controls.css";
import "./print-preview.css";

const MAX_SIDE = 5000;

export default function PrintPreview({ onClose }: { onClose: () => void }) {
  const doc = useEditor((s) => s.doc);
  const open = useEditor((s) => s.activePageId);
  const pages = useMemo(() => outputPages(doc), [doc]);
  const [pageId, setPageId] = useState(() =>
    open && pages.includes(open) ? open : (pages[0] ?? ""),
  );
  const [ppi, setPpi] = useState(DEFAULT_PRINT.ppi);
  const [size, setSize] = useState<"fit" | "real">("fit");
  const [measuring, setMeasuring] = useState(false);
  const [scale, setScale] = useState(pixelsPerMm);
  const look = usePrintLook();
  const { profile, error, load } = useProfile();
  const { on, asPaper, mark, picker } = look;

  const [page, setPage] = useState<{ canvas: HTMLCanvasElement; k: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [lost, setLost] = useState<number | null>(null);
  const target = useRef<HTMLCanvasElement>(null);

  // One design pixel in pixels of the window.
  const zoom = (25.4 / ppi) * scale.value;
  const wanted = size === "real" ? zoom * window.devicePixelRatio : 2;
  useEffect(() => {
    if (!pageId) return;
    const stop = new AbortController();
    const artboard = doc.pages[pageId]?.artboard;
    const side = Math.max(artboard?.width ?? 1440, artboard?.height ?? 1440);
    const k = Math.min(wanted, MAX_SIDE / side);
    setProblem(null);
    drawPage(doc, pageId, { scale: k, background: "#ffffff", signal: stop.signal }).then(
      ({ canvas }) => !stop.signal.aborted && setPage({ canvas, k }),
      (e) => !stop.signal.aborted && setProblem(reportError(e, "print preview").message),
    );
    return () => stop.abort();
  }, [doc, pageId, wanted]);

  useEffect(() => {
    const out = target.current;
    if (!page || !out) return;
    const stop = new AbortController();
    const show = async () => {
      const made = await lookOf({ on, profile }, asPaper);
      if (!made) throw new Error("This profile does not say what its inks look like.");
      const table = await proofOf(made, mark, stop.signal);
      const { width, height } = page.canvas;
      const pixels = page.canvas.getContext("2d")!.getImageData(0, 0, width, height);
      const marked = table.run(pixels.data);
      if (stop.signal.aborted) return;
      out.width = width;
      out.height = height;
      out.getContext("2d")!.putImageData(pixels, 0, 0);
      out.dataset.drawn = `${on} ${pageId}`;
      setLost(mark ? marked / (width * height) : null);
      setProblem(null);
    };
    show().catch((e) => {
      if (!stop.signal.aborted) setProblem(reportError(e, "print preview").message);
    });
    return () => stop.abort();
  }, [page, on, profile, asPaper, mark, pageId]);

  const drawn = page && { width: page.canvas.width / page.k, height: page.canvas.height / page.k };
  const paper = drawn
    ? [drawn.width, drawn.height].map((px) => fromPt(pxToPt(px, ppi), "mm").toFixed(1)).join(" × ")
    : "";
  return (
    <Sheet title="Print preview" onClose={onClose}>
      <div className="studio pp">
        <div className="st-stage pp-stage" data-size={size}>
          {measuring ? (
            <div
              className="pp-card"
              role="img"
              aria-label="Outline of a bank card"
              style={{
                width: CARD.width * scale.value,
                height: CARD.height * scale.value,
                borderRadius: CARD.radius * scale.value,
              }}
            />
          ) : (
            <canvas
              ref={target}
              role="img"
              aria-label={`${doc.pages[pageId]?.name ?? "Page"} as printed`}
              style={
                size === "real" && drawn
                  ? { width: drawn.width * zoom, height: drawn.height * zoom }
                  : undefined
              }
            />
          )}
        </div>
        <aside className="st-end" aria-label="Settings">
          <div className="st-side">
            {problem || error ? (
              <p className="field-error" role="alert">
                {problem ?? error}
              </p>
            ) : null}
            {pages.length > 1 ? (
              <Choice
                label="Page"
                value={pageId}
                options={pages.map((id) => [id, doc.pages[id]?.name ?? id] as const)}
                onChange={setPageId}
              />
            ) : null}
            <h3>Colour</h3>
            <Choice
              label="Printed on"
              value={on}
              options={[
                ["coated", "Coated paper"],
                ["uncoated", "Uncoated paper"],
                ...(profile ? [["profile", profile.name] as const] : []),
              ]}
              onChange={(next) => setPrintLook({ on: next })}
            />
            <label className="st-field">
              <span className="st-label">Printer's ICC profile</span>
              <input
                type="file"
                accept=".icc,.icm"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setPrintLook({ on: "coated" });
                  void load(file).then((ok) => ok && setPrintLook({ on: "profile" }));
                }}
              />
            </label>
            <Check
              label="Tone of the paper"
              value={asPaper}
              onChange={(next) => setPrintLook({ asPaper: next })}
            />
            <Check
              label="Mark what cannot be printed"
              value={mark}
              onChange={(next) => setPrintLook({ mark: next })}
            />
            {lost !== null ? (
              <output className="pp-lost">
                {lost === 0
                  ? "Every colour can be printed."
                  : `${lost < 0.01 ? "Less than 1" : Math.round(lost * 100)}% of the page changes clearly.`}
              </output>
            ) : null}
            <Check
              label="Nearest printable colour in the picker"
              value={picker ?? true}
              onChange={(next) => setPrintLook({ picker: next })}
            />
            <h3>Size</h3>
            <Segmented
              label="Size"
              value={size}
              onChange={(next) => {
                setMeasuring(false);
                setSize(next);
              }}
              options={[
                { id: "fit", label: "Fit" },
                { id: "real", label: "Real size" },
              ]}
            />
            <NumberInput
              label="Pixels per inch"
              value={ppi}
              min={36}
              max={2400}
              onChange={(v) => v && setPpi(v)}
            />
            <output className="pp-lost">{paper} mm</output>
            {size === "real" ? (
              measuring ? (
                <>
                  <SliderField
                    label="As wide as a bank card"
                    value={Math.round(CARD.width * scale.value)}
                    min={120}
                    max={900}
                    format={(v) => `${v} px`}
                    onChange={(px) => setScale({ value: px / CARD.width, measured: true })}
                  />
                  <Button
                    variant="primary"
                    onPress={() => {
                      measured(scale.value);
                      setScale(pixelsPerMm());
                      setMeasuring(false);
                    }}
                  >
                    Done
                  </Button>
                </>
              ) : (
                <>
                  {scale.measured ? null : (
                    <p className="pp-lost">This screen has not been measured yet.</p>
                  )}
                  <Button onPress={() => setMeasuring(true)}>Measure the screen</Button>
                </>
              )
            ) : null}
          </div>
        </aside>
      </div>
    </Sheet>
  );
}
