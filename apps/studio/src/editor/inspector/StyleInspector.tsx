import type { Operation, RuneNode, StyleKey } from "@rune/document";
import { useState } from "react";
import { useEditor, useEditorStore } from "../store-context.tsx";
import "./inspector.css";
import { useEffective } from "./effective.ts";
import {
  LayoutPanel,
  PositionPanel,
  SizeGuided,
  SizePanel,
  SpacingGuided,
  SpacingPanel,
} from "./panels/LayoutPanel.tsx";
import {
  BorderGuided,
  BorderPanel,
  EffectsGuided,
  EffectsPanel,
  FillGuided,
  FillPanel,
} from "./panels/PaintPanel.tsx";
import { TextGuided, TextPanel } from "./panels/TextPanel.tsx";
import { type SectionId, sectionsFor } from "./sections.ts";
import { type StyleChange, StyleContext, type StyleCtx } from "./style-context.tsx";
import { resolveStyleValue, resolveTarget, TARGET_LABEL } from "./style-target.ts";

/** `nodes` holds every selected node when several are edited together; `node` is the primary. */
export function StyleInspector({ node, nodes = [node] }: { node: RuneNode; nodes?: RuneNode[] }) {
  const store = useEditorStore();
  const viewport = useEditor((s) => s.viewport);
  const mode = useEditor((s) => s.mode);
  const dna = useEditor((s) => s.doc.dna);
  const [hover, setHover] = useState(false);
  const target = resolveTarget(viewport, hover);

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
    mixed,
    dna,
    target,
    viewport,
    mode,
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
  return (
    <StyleContext.Provider value={ctx}>
      <div className="si">
        <fieldset className="si-target" aria-label="Style target">
          <div className="si-target-text">
            <span className="si-target-label">Editing</span>
            <strong data-testid="style-target">{TARGET_LABEL[target]}</strong>
            {target === "hover" ? (
              <span className="si-hint">on {TARGET_LABEL[resolveTarget(viewport, false)]}</span>
            ) : null}
          </div>
          <button
            type="button"
            className="si-chip"
            aria-pressed={hover}
            onClick={() => setHover(!hover)}
          >
            Hover
          </button>
        </fieldset>
        {mode === "guided" ? (
          <section className="panel-section" aria-label="Look">
            {has("typography") ? <TextGuided /> : null}
            {has("fill") ? <FillGuided /> : null}
            {has("spacing") ? <SpacingGuided /> : null}
            {has("border") ? <BorderGuided /> : null}
            {has("effects") ? <EffectsGuided /> : null}
            {has("size") ? <SizeGuided /> : null}
          </section>
        ) : (
          <>
            {has("typography") ? <TextPanel /> : null}
            {has("layout") ? <LayoutPanel /> : null}
            {has("size") ? <SizePanel node={node} /> : null}
            {has("spacing") ? <SpacingPanel /> : null}
            {has("fill") ? <FillPanel /> : null}
            {has("border") ? <BorderPanel /> : null}
            {has("effects") ? <EffectsPanel /> : null}
            {has("position") ? <PositionPanel /> : null}
          </>
        )}
      </div>
    </StyleContext.Provider>
  );
}
