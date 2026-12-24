import type { Operation, RuneNode, StyleKey, StyleState } from "@rune/document";
import { lazy, type ReactNode, Suspense, useCallback, useMemo, useState } from "react";
import { Region } from "../../engine/Region.tsx";
import { SectionOrder } from "../../workspaces/SectionOrder.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import "./inspector.css";
import "./inspector-shell.css";
import { useEffective } from "./effective.ts";
import { useStateOnCanvas } from "./live-element.ts";
import { ArrangePanel } from "./panels/ArrangePanel.tsx";
import { LayoutPanel } from "./panels/LayoutPanel.tsx";
import { BorderPanel, EffectsPanel, FillPanel } from "./panels/PaintPanel.tsx";
import { StatesPanel } from "./panels/StatesPanel.tsx";
import { TextPanel } from "./panels/TextPanel.tsx";
import { type SectionId, sectionsFor } from "./sections.ts";
import { type StyleChange, StyleContext, type StyleCtx } from "./style-context.tsx";
import { resolveStyleValue, resolveTarget } from "./style-target.ts";
import { TargetBar } from "./TargetBar.tsx";

const GuidedPanel = lazy(() =>
  import("./guided/GuidedPanel.tsx").then((m) => ({ default: m.GuidedPanel })),
);

/**
 * `nodes` holds every selected node when several are edited together; `node` is the primary.
 * `picture` sits after Arrange, `shape`, `motion` and `children` after everything about the look.
 * Guided puts the first three into its steps.
 */
export function StyleInspector({
  node,
  nodes: given,
  picture,
  shape,
  motion,
  children,
}: {
  node: RuneNode;
  nodes?: RuneNode[];
  picture?: ReactNode;
  shape?: ReactNode;
  motion?: ReactNode;
  children?: ReactNode;
}) {
  const nodes = useMemo(() => given ?? [node], [given, node]);
  const store = useEditorStore();
  const viewport = useEditor((s) => s.viewport);
  const mode = useEditor((s) => s.mode);
  const dna = useEditor((s) => s.doc.dna);
  const [state, setState] = useState<StyleState | null>(null);
  const editState = useCallback((next: StyleState | null) => setState(next), []);
  const target = resolveTarget(viewport, state);
  useStateOnCanvas(nodes, state);

  const effective = useEffective(node.id);
  const states = (key: StyleKey) =>
    nodes.map((n) => resolveStyleValue(n.style, key, target, viewport));
  const mixed = (key: StyleKey) => {
    if (nodes.length < 2) return false;
    const [first, ...rest] = states(key).map((s) => JSON.stringify([s.state, s.value]));
    return rest.some((s) => s !== first);
  };
  const ctx: StyleCtx = {
    node,
    nodes,
    mixed,
    dna,
    target,
    viewport,
    mode,
    state,
    editState,
    effective: (key) => (mixed(key) ? "Mixed" : effective(key)),
    resolve: (key) =>
      mixed(key)
        ? { state: "set", value: undefined, source: target }
        : resolveStyleValue(node.style, key, target, viewport),
    apply(change: StyleChange, label: string, group: string) {
      const ops: Operation[] = nodes.map((n) => ({
        type: "node.updateStyle",
        params: {
          nodeId: n.id,
          target,
          ...(change.set && { set: change.set }),
          ...(change.unset && { unset: change.unset }),
        },
      }));
      const r = store.getState().dispatch(ops, {
        label,
        coalesceKey: `style:${nodes.map((n) => n.id).join(",")}:${target}:${group}`,
      });
      return r.ok ? null : r.error.message;
    },
  };

  // Only what applies to every selected node.
  const has = (id: SectionId) => nodes.every((n) => sectionsFor(n.type).includes(id));
  const isRoot = nodes.some((n) => n.type === "root");
  return (
    <StyleContext.Provider value={ctx}>
      <div className="si" data-mode={mode}>
        <TargetBar />
        {mode === "guided" ? (
          <Region name="Guided">
            <Suspense fallback={null}>
              <GuidedPanel picture={picture} shape={shape} />
            </Suspense>
          </Region>
        ) : (
          <>
            {/* What is selected comes before what the project is for. */}
            {picture}
            <SectionOrder>
              {isRoot ? null : (
                <Region name="Arrange">
                  <ArrangePanel />
                </Region>
              )}
              {has("size") ? (
                <Region name="Layout">
                  <LayoutPanel />
                </Region>
              ) : null}
              {has("typography") ? (
                <Region name="Text">
                  <TextPanel />
                </Region>
              ) : null}
              {has("fill") ? (
                <Region name="Fill">
                  <FillPanel />
                </Region>
              ) : null}
              {has("border") ? (
                <Region name="Stroke">
                  <BorderPanel />
                </Region>
              ) : null}
              {has("effects") ? (
                <Region name="Effects">
                  <EffectsPanel />
                </Region>
              ) : null}
              <Region name="States">
                <StatesPanel />
              </Region>
            </SectionOrder>
            {shape}
            {motion}
          </>
        )}
        {children}
      </div>
    </StyleContext.Provider>
  );
}
