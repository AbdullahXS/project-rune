/** The preflight of the dialog: every finding leads to its elements, some can be put right. */
import { createId, type RuneDocument } from "@rune/document";
import { useEffect, useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { Button } from "../../ui/primitives.tsx";
import { componentOf, pageOf } from "../quality/model.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { type Fact, type Finding, preflight } from "./preflight.ts";
import { DEFAULT_PRINT, type PrintSettings } from "./print-settings.ts";
import type { ExportSettings } from "./settings.ts";

const FORMATS = ["print", "pdf", "tiff", "pptx", "email"] as const;

export function PreflightList({
  settings,
  profile,
  onChange,
  onShow,
}: {
  /** With only the pages that will be exported. */
  settings: ExportSettings;
  profile: Uint8Array | undefined;
  onChange: (patch: Partial<ExportSettings>) => void;
  onShow: (nodeIds: string[], doc: RuneDocument) => void;
}) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const format = FORMATS.find((f) => f === settings.format);
  const print: PrintSettings = settings.print ?? DEFAULT_PRINT;
  const pages = settings.pageIds.join();
  const { viewportWidth } = settings;
  const [measured, setMeasured] = useState<{
    facts: Fact[];
    missingFonts: Set<string>;
  } | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);

  useEffect(() => {
    setMeasured(null);
    if (!format || !pages) return;
    const abort = new AbortController();
    // Waits for the choices to settle before laying pages out.
    const timer = setTimeout(async () => {
      try {
        const { measureFacts } = await import("./measure-facts.ts");
        const found = await measureFacts(doc, pages.split(","), viewportWidth, abort.signal);
        if (!abort.signal.aborted) setMeasured(found);
      } catch {
        // A page that cannot be laid out is reported by the export itself.
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [doc, format, pages, viewportWidth]);

  useEffect(() => {
    let current = true;
    if (!measured || !format) return setFindings([]);
    (async () => {
      const convert =
        profile && print.colour === "cmyk"
          ? (await import("@rune/print")).parseIcc(profile).convert
          : undefined;
      if (current) {
        const { facts, missingFonts } = measured;
        setFindings(preflight(facts, { format, print, convert, missingFonts }));
      }
    })().catch(() => undefined);
    return () => {
      current = false;
    };
  }, [measured, format, print, profile]);

  const fix = (finding: Finding) => {
    const { fix } = finding;
    if (!fix) return;
    if (fix.type === "print") return onChange({ print: { ...print, ...fix.patch } });
    // One undo step for all of them.
    store.getState().dispatch(
      finding.nodeIds.map((nodeId) => ({
        type: "node.updateStyle" as const,
        params: { nodeId, target: "base" as const, set: fix.set },
      })),
      { label: fix.label, coalesceKey: createId("n") },
    );
  };

  if (!findings.length) return null;
  return (
    <section className="xp-check" aria-label="Preflight">
      <h3>Before you send it</h3>
      <ul>
        {findings.map((finding) => (
          <li key={finding.id + finding.label} title={finding.detail}>
            <RacButton
              className="xp-lost"
              aria-label={`Show ${finding.label}, ${finding.nodeIds.length}`}
              onPress={() => onShow(finding.nodeIds, doc)}
            >
              {finding.label} <small>{finding.nodeIds.length}</small>
            </RacButton>
            {finding.fix ? <Button onPress={() => fix(finding)}>{finding.fix.label}</Button> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Opens the page or component of the first element and selects those beside it. */
export function showElements(
  store: ReturnType<typeof useEditorStore>,
  doc: RuneDocument,
  nodeIds: readonly string[],
) {
  const [first] = nodeIds;
  if (!first) return;
  const component = componentOf(doc, first);
  const pageId = pageOf(doc, first);
  if (component) store.getState().editComponent(component);
  else if (pageId) store.getState().setActivePage(pageId);
  // One place at a time: the elements that are there with the first one.
  store
    .getState()
    .selectMany(
      nodeIds.filter((id) =>
        component ? componentOf(doc, id) === component : pageOf(doc, id) === pageId,
      ),
    );
}
