/** Parent page, page numbers and baseline grid of the chosen pages. */
import {
  applyOverride,
  baselineOf,
  createId,
  NUMBER_STYLES,
  type NumberStyle,
  type Operation,
  outputPages,
  pageLabels,
  parentChain,
  parentPages,
  type RuneDocument,
  type RuneNode,
} from "@rune/document";
import { Eye, EyeOff, PencilLine, RotateCcw } from "lucide-react";
import { run } from "../commands.ts";
import { AddAction, IconAction, NumberField, PanelSection, Row } from "../controls/index.tsx";
import { DraftField } from "../inspector/DraftField.tsx";
import { nodeLabel } from "../node-meta.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { newParentPage } from "./commands.ts";
import { Check, Choice, numberInput } from "./parts.tsx";
import "./editorial.css";

const NAMES: Record<NumberStyle, string> = {
  decimal: "1, 2, 3",
  "lower-roman": "i, ii, iii",
  "upper-roman": "I, II, III",
  "upper-alpha": "A, B, C",
};
const START = numberInput({ min: 1, max: 99999, int: true });
const STEP = numberInput({ min: 4, max: 400 });
const FROM = numberInput({ min: 0, max: 2000 });

/** Elements a page gets from its parents: those with words, a picture or a place of their own. */
function lent(doc: RuneDocument, pageId: string): RuneNode[] {
  const out: RuneNode[] = [];
  const visit = (id: string) => {
    const node = doc.nodes[id];
    if (!node || node.hidden) return;
    if (node.type !== "root" && node.type !== "section") out.push(node);
    node.children.forEach(visit);
  };
  for (const id of parentChain(doc, pageId)) visit(doc.pages[id]!.rootId);
  return out.slice(0, 100);
}

export default function PageSection({ pageIds }: { pageIds: readonly string[] }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const gridShown = useEditor((s) => s.layoutGrid);
  const pages = pageIds.flatMap((id) => doc.pages[id] ?? []);
  const first = pages[0];
  if (!first) return null;
  const layout = (params: Record<string, unknown>, label: string, group?: string) =>
    run(
      store,
      pages.map((p): Operation => ({ type: "page.layout", params: { pageId: p.id, ...params } })),
      label,
      group && `${group}:${pageIds.join()}`,
    );
  const parents = parentPages(doc).filter(
    (id) => !pageIds.includes(id) && !parentChain(doc, id).some((p) => pageIds.includes(p)),
  );
  const same = pages.every((p) => p.parent?.pageId === first.parent?.pageId);
  const ordinary = pages.every((p) => p.role !== "parent");
  const single = pages.length === 1 ? first : null;
  const grid = baselineOf(doc, first.id);
  const body = doc.dna.text.body;
  return (
    <>
      <PanelSection
        id="parent"
        title="Parent page"
        actions={
          <AddAction
            label="New parent page"
            onPress={() => {
              const id = newParentPage(store, pageIds);
              if (id) store.getState().setActivePage(id);
            }}
          />
        }
      >
        <Choice
          label="Follows"
          value={same ? (first.parent?.pageId ?? "") : "mixed"}
          options={[
            ...(same ? [] : [{ id: "mixed", label: "Mixed", disabled: true }]),
            { id: "", label: "None" },
            ...parents.map((id) => ({ id, label: doc.pages[id]!.name })),
          ]}
          onChange={(id) => layout({ parent: id || null }, "Parent page")}
        />
        {single?.parent ? <Lent doc={doc} pageId={single.id} /> : null}
      </PanelSection>
      {ordinary && single && (doc.meta.kind !== "website" || single.artboard) ? (
        <PanelSection
          id="numbers"
          title="Page number"
          summary={pageLabels(doc).get(single.id)?.number}
          startOpen={outputPages(doc).length > 1}
        >
          <Check
            label="Start here"
            isOn={single.numbering !== undefined}
            onChange={(on) => layout({ numbering: on ? { start: 1 } : null }, "Page number")}
          />
          {single.numbering ? (
            <Row>
              <NumberField
                label="First number"
                value={single.numbering.start}
                effective="Go on"
                {...START}
                onReset={() => {
                  const { start: _start, ...rest } = single.numbering!;
                  layout({ numbering: rest }, "Page number");
                }}
                onCommit={(start) =>
                  start !== undefined &&
                  layout({ numbering: { ...single.numbering, start } }, "Page number", "number")
                }
              />
              <Choice
                label="Style"
                value={single.numbering.style ?? "decimal"}
                options={NUMBER_STYLES.map((id) => ({ id, label: NAMES[id] }))}
                onChange={(style) =>
                  layout({ numbering: { ...single.numbering, style } }, "Page number")
                }
              />
            </Row>
          ) : null}
        </PanelSection>
      ) : null}
      <PageDirection pageIds={pageIds} />
      <PanelSection id="baseline" title="Baseline grid" startOpen={Boolean(grid)}>
        <Check
          label="Baseline grid"
          isOn={Boolean(grid)}
          onChange={(on) => {
            const step = Math.max(4, Math.round((body?.size ?? 16) * (body?.lineHeight ?? 1.5)));
            layout({ baseline: on ? { start: 0, step } : null }, "Baseline grid");
            if (on && !gridShown) store.getState().toggleLayoutGrid();
          }}
        />
        {grid ? (
          <>
            <Row>
              <NumberField
                label="Distance between lines"
                prefix="Every"
                value={grid.step}
                {...STEP}
                onCommit={(step) =>
                  step !== undefined &&
                  layout({ baseline: { ...grid, step } }, "Baseline grid", "step")
                }
              />
              <NumberField
                label="First line from the top"
                prefix="From"
                value={grid.start}
                {...FROM}
                onCommit={(start) =>
                  start !== undefined &&
                  layout({ baseline: { ...grid, start } }, "Baseline grid", "start")
                }
              />
            </Row>
            <Check
              label="Show grid"
              isOn={gridShown}
              onChange={() => store.getState().toggleLayoutGrid()}
            />
          </>
        ) : null}
      </PanelSection>
    </>
  );
}

/** Which way the whole page runs: columns, lists and tables mirror with it. */
function PageDirection({ pageIds }: { pageIds: readonly string[] }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const roots = pageIds.flatMap((id) => doc.pages[id]?.rootId ?? []);
  const value = useEditor((s) => {
    const all = roots.map((id) => s.doc.nodes[id]?.style.base.direction ?? "");
    return all.every((v) => v === all[0]) ? (all[0] as string) : "mixed";
  });
  const set = (direction: string) =>
    run(
      store,
      roots.map(
        (nodeId): Operation => ({
          type: "node.updateStyle",
          params: {
            nodeId,
            target: "base",
            ...(direction ? { set: { direction } } : { unset: ["direction"] }),
          },
        }),
      ),
      "Page direction",
    );
  return (
    <PanelSection id="direction" title="Writing direction" startOpen={value !== ""}>
      <Choice
        label="Direction"
        value={value}
        options={[
          ...(value === "mixed" ? [{ id: "mixed", label: "Mixed", disabled: true }] : []),
          { id: "", label: "Automatic" },
          { id: "ltr", label: "Left to right" },
          { id: "rtl", label: "Right to left" },
        ]}
        onChange={set}
      />
    </PanelSection>
  );
}

function Lent({ doc, pageId }: { doc: RuneDocument; pageId: string }) {
  const mode = useEditor((s) => s.mode);
  const store = useEditorStore();
  const page = doc.pages[pageId]!;
  const overrides = page.parent?.overrides ?? {};
  const change = (nodeId: string, set: Record<string, unknown> | null, label: string) => {
    const r = store
      .getState()
      .dispatch([{ type: "page.override", params: { pageId, nodeId, set } }], {
        label,
        ...(set?.text !== undefined && { coalesceKey: `parent:${pageId}:${nodeId}` }),
      });
    return r.ok ? null : r.error.message;
  };
  return (
    <ul className="ed-lent" aria-label="From the parent page">
      {lent(doc, pageId).map((original) => {
        const own = overrides[original.id];
        const node = applyOverride(original, own);
        const name = nodeLabel(original, mode);
        const text = node.type === "text" || node.type === "heading" ? node.props.text : null;
        return (
          <li key={original.id} data-changed={own ? "" : undefined}>
            {text !== null && !node.hidden ? (
              <DraftField
                key={original.id}
                label={name}
                value={text}
                apply={(next) => change(original.id, { text: next }, "Change on this page")}
              />
            ) : (
              <span className="ed-lent-name">{name}</span>
            )}
            <span className="ed-lent-tools">
              {own ? (
                <IconAction
                  label={`${name}: follow the parent again`}
                  icon={RotateCcw}
                  onPress={() => change(original.id, null, "Follow parent")}
                />
              ) : null}
              <IconAction
                label={node.hidden ? `Show ${name}` : `Hide ${name} on this page`}
                icon={node.hidden ? EyeOff : Eye}
                onPress={() => change(original.id, { hidden: !node.hidden }, "Hide on this page")}
              />
              {node.hidden ? null : (
                <IconAction
                  label={`Make ${name} this page's own`}
                  icon={PencilLine}
                  onPress={() => {
                    const newId = createId("n");
                    const ok = run(
                      store,
                      [{ type: "page.localise", params: { pageId, nodeId: original.id, newId } }],
                      "Own element",
                    );
                    if (!ok) return;
                    if (store.getState().activePageId !== pageId) {
                      store.getState().setActivePage(pageId);
                    }
                    store.getState().select(newId);
                  }}
                />
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
