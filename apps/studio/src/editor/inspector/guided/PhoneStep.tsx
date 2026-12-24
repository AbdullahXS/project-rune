/** What changes on a phone. Everything else stays as it is on a large screen. */
import type { Operation, StyleKey, StyleProps } from "@rune/document";
import { Monitor, Smartphone } from "lucide-react";
import { Button } from "../../../ui/primitives.tsx";
import { SliderField } from "../../controls/index.tsx";
import { useEditor, useEditorStore } from "../../store-context.tsx";
import { ElementPreview } from "../ElementPreview.tsx";
import { layoutKind } from "../layout-commands.ts";
import { Differences } from "../panels/Differences.tsx";
import { sameValues } from "../states/state-model.ts";
import { useStyleCtx } from "../style-context.tsx";
import { mergedStyle } from "../style-target.ts";
import { Custom, useSend } from "./parts.tsx";

interface Change {
  id: string;
  label: string;
  look: StyleProps;
}

export function PhoneStep() {
  const ctx = useStyleCtx();
  const store = useEditorStore();
  const viewport = useEditor((s) => s.viewport);
  const send = useSend();
  const { node, nodes } = ctx;
  const mobile = (id = node) => (id.style.mobile ?? {}) as Record<string, unknown>;
  const wide = mergedStyle({ ...node.style, mobile: {} }, "mobile");
  const kind = layoutKind(wide.display, wide.flexDirection);
  const words = nodes.every((n) => ["text", "heading", "button", "link"].includes(n.type));
  const letters = nodes.every((n) => n.type === "text" || n.type === "heading");
  const pads = (["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"] as const).map(
    (k) => [k, Number.parseFloat(ctx.effective(k) ?? "") || 0] as const,
  );
  const changes: Change[] = [
    ...(kind === "row" && nodes.every((n) => n.children.length > 1)
      ? [{ id: "stack", label: "One below the other", look: { flexDirection: "column" as const } }]
      : kind === "grid"
        ? [{ id: "stack", label: "One column", look: { gridColumns: 1 } }]
        : []),
    ...(nodes.every((n) => !["root", "section"].includes(n.type))
      ? [{ id: "full", label: "Full width", look: { width: "100%" } as StyleProps }]
      : []),
    ...(letters
      ? [{ id: "centre", label: "Centred", look: { textAlign: "center" as const } }]
      : kind === "none"
        ? []
        : [{ id: "centre", label: "Centred", look: { alignItems: "center" as const } }]),
  ];
  const write = (set: StyleProps, unset: StyleKey[], label: string, key?: string) =>
    send(
      nodes.map((n): Operation => {
        const gone = unset.filter((k) => Object.hasOwn(n.style.mobile ?? {}, k));
        return {
          type: "node.updateStyle",
          params: { nodeId: n.id, target: "mobile", set, ...(gone.length > 0 && { unset: gone }) },
        };
      }),
      label,
      key && `phone:${nodes.map((n) => n.id).join()}:${key}`,
    );
  const wears = (look: StyleProps) =>
    nodes.every((n) => Object.entries(look).every(([k, v]) => sameValues(mobile(n)[k], v)));
  const hidden = wears({ display: "none" });
  const from = Number.parseFloat(ctx.effective("fontSize") ?? "") || 16;
  const base = typeof wide.fontSize === "number" ? wide.fontSize : from;
  const size = typeof mobile().fontSize === "number" ? (mobile().fontSize as number) : base;
  const most = Math.max(1, ...pads.map(([, v]) => v));
  const tight = mobile()[pads.find(([, v]) => v === most)?.[0] ?? "paddingTop"];
  const share = typeof tight === "number" ? Math.round((tight / most) * 100) : 100;
  const on = viewport === "mobile";
  return (
    <>
      <Button onPress={() => store.getState().setViewport(on ? "desktop" : "mobile")}>
        {on ? <Monitor size={14} aria-hidden /> : <Smartphone size={14} aria-hidden />}
        {on ? "Back to the large screen" : "Show on phone"}
      </Button>
      {words ? (
        <SliderField
          label="Text size on phone"
          value={Math.round(size)}
          min={10}
          max={Math.max(24, Math.round(base * 1.25), Math.round(size))}
          step={1}
          format={(v) => (v === Math.round(base) ? "Same" : `${v} px`)}
          onChange={(v) =>
            v === Math.round(base)
              ? write({}, ["fontSize"], "Text size on phone", "size")
              : write({ fontSize: v }, [], "Text size on phone", "size")
          }
        />
      ) : null}
      {!letters && !on && pads.some(([, v]) => v > 0) ? (
        <SliderField
          label="Space inside on phone"
          value={share}
          min={0}
          max={150}
          step={5}
          format={(v) => (v === 100 ? "Same" : v < 100 ? "Tighter" : "Wider")}
          onChange={(v) =>
            v === 100
              ? write(
                  {},
                  pads.map(([k]) => k),
                  "Space on phone",
                  "space",
                )
              : write(
                  Object.fromEntries(pads.map(([k, n]) => [k, Math.round((n * v) / 100)])),
                  [],
                  "Space on phone",
                  "space",
                )
          }
        />
      ) : null}
      <fieldset className="gd-grid gd-plain" aria-label="Changes on phone">
        {changes.map((c) => (
          <button
            key={c.id}
            type="button"
            className="st-cell"
            aria-pressed={wears(c.look)}
            onClick={() =>
              wears(c.look)
                ? write({}, Object.keys(c.look) as StyleKey[], c.label)
                : write(c.look, [], c.label)
            }
          >
            <ElementPreview nodeId={node.id} look={c.look} height={64} />
            <span>{c.label}</span>
          </button>
        ))}
      </fieldset>
      <button
        type="button"
        className="gd-chip"
        aria-pressed={hidden}
        onClick={() =>
          hidden
            ? write({}, ["display"], "Show on phone")
            : write({ display: "none" }, [], "Hide on phone")
        }
      >
        Hide on phone
      </button>
      {nodes.some((n) => Object.keys(n.style.mobile ?? {}).length > 0) ? (
        <Custom step="phone">
          <Differences target="mobile" />
        </Custom>
      ) : null}
    </>
  );
}
