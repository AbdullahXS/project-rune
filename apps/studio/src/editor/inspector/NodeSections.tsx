import {
  applyOverride,
  type InstanceOverride,
  type Operation,
  type RuneDocument,
  type RuneNode,
} from "@rune/document";
import { Accessibility, ChevronDown, Hash, Image as ImageIcon, Upload } from "lucide-react";
import { useState } from "react";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { IMAGE_ACCEPT, importImage } from "../../features/assets/import.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button } from "../../ui/primitives.tsx";
import { detach, run as runCommand } from "../commands.ts";
import { IconAction } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { LinkField } from "./LinkField.tsx";
import { SwitchRow, WordField } from "./words.tsx";

type Of<T extends RuneNode["type"]> = Extract<RuneNode, { type: T }>;

function useRun() {
  const store = useEditorStore();
  return (ops: Operation[], label: string, coalesceKey?: string): string | null => {
    const r = store.getState().dispatch(ops, { label, ...(coalesceKey && { coalesceKey }) });
    return r.ok ? null : r.error.message;
  };
}

/** Picks a project image, or uploads a new one. */
function ImagePicker({
  label,
  value,
  emptyLabel,
  onPick,
}: {
  label: string;
  value: string;
  emptyLabel: string;
  onPick: (assetId: string | null) => void;
}) {
  const store = useEditorStore();
  const assets = useEditor((s) => s.doc.assets);
  const [error, setError] = useState<string | null>(null);
  const upload = async () => {
    const file = await getPlatform().files.open(IMAGE_ACCEPT);
    if (!file) return;
    const result = await importImage(file);
    if (!result.ok) return setError(result.message);
    const added = store
      .getState()
      .dispatch([{ type: "asset.add", params: { asset: result.asset } }], { label: "Add asset" });
    if (!added.ok) return setError(added.error.message);
    setError(null);
    onPick(result.asset.id);
  };
  const urls = useAssetUrls(assets);
  const url = value ? urls.get(value) : undefined;
  return (
    <div className="pic-field">
      <span className="pic-thumb" aria-hidden>
        {url ? <img src={url} alt="" /> : <ImageIcon size={18} strokeWidth={1.5} />}
      </span>
      <select
        className="pic-name"
        aria-label={label}
        value={value}
        onChange={(e) => onPick(e.target.value || null)}
      >
        <option value="">{emptyLabel}</option>
        {Object.values(assets)
          .filter((a) => a.kind === "image")
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
      </select>
      <ChevronDown className="pic-more" size={12} aria-hidden />
      <IconAction
        label={`Upload ${label.toLowerCase()}`}
        icon={Upload}
        onPress={() => void upload()}
      />
      {error ? (
        <p className="ct-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ImageFields({ node }: { node: Of<"image"> }) {
  const run = useRun();
  const decorative = node.a11y?.decorative ?? false;
  const a11y = (patch: Record<string, unknown>, label: string) =>
    run(
      [{ type: "node.updateA11y", params: { nodeId: node.id, a11y: patch } }],
      label,
      `alt:${node.id}`,
    );
  return (
    <>
      <ImagePicker
        label="Image"
        emptyLabel="No image"
        value={node.props.assetId ?? ""}
        onPick={(assetId) =>
          run(
            [{ type: "node.updateProps", params: { nodeId: node.id, props: { assetId } } }],
            "Change image",
          )
        }
      />
      {decorative ? null : (
        <WordField
          key={`${node.id}-alt`}
          label="Alt text"
          icon={Accessibility}
          placeholder="Describe the picture"
          multiline
          value={node.a11y?.alt ?? ""}
          apply={(alt) => a11y({ alt }, "Edit alt text")}
        />
      )}
      <SwitchRow
        label="Decorative"
        isOn={decorative}
        onChange={(on) => a11y({ decorative: on }, "Mark image decorative")}
      />
    </>
  );
}

/** Accessible name and in-page anchor. */
export function NamingFields({ node }: { node: RuneNode }) {
  const run = useRun();
  return (
    <>
      {node.type === "section" || node.type === "frame" ? (
        <WordField
          key={`${node.id}-anchor`}
          label="Anchor"
          icon={Hash}
          value={node.anchor ?? ""}
          apply={(v) =>
            run(
              [{ type: "node.setAnchor", params: { nodeId: node.id, anchor: v || null } }],
              "Set anchor",
              `anchor:${node.id}`,
            )
          }
        />
      ) : null}
      {["section", "frame", "vector", "icon", "instance"].includes(node.type) ? (
        <WordField
          key={`${node.id}-label`}
          label="Accessible label"
          icon={Accessibility}
          placeholder="Name for screen readers"
          value={node.a11y?.label ?? ""}
          apply={(label) =>
            run(
              [{ type: "node.updateA11y", params: { nodeId: node.id, a11y: { label } } }],
              "Edit label",
              `label:${node.id}`,
            )
          }
        />
      ) : null}
    </>
  );
}

const OVERRIDABLE = new Set(["text", "heading", "link", "button", "image"]);

/** The component's nodes an instance can change, in document order. */
export function overridableNodes(doc: RuneDocument, rootId: string): RuneNode[] {
  const out: RuneNode[] = [];
  const walk = (id: string) => {
    const node = doc.nodes[id];
    if (!node) return;
    if (OVERRIDABLE.has(node.type)) out.push(node);
    node.children.forEach(walk);
  };
  walk(rootId);
  return out;
}

export function InstanceFields({ node }: { node: Of<"instance"> }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const run = useRun();
  const component = doc.components?.[node.props.componentId];
  if (!component) return <p className="hint">This component no longer exists.</p>;
  const overrides = node.props.overrides ?? {};

  /** `undefined` removes that override. */
  const set = (partId: string, key: keyof InstanceOverride, value: unknown) => {
    const next: Record<string, unknown> = { ...overrides[partId], [key]: value };
    if (value === undefined) delete next[key];
    const all: Record<string, unknown> = { ...overrides, [partId]: next };
    if (Object.keys(next).length === 0) delete all[partId];
    return run(
      [{ type: "node.updateProps", params: { nodeId: node.id, props: { overrides: all } } }],
      "Change instance",
      `override:${node.id}:${partId}:${key}`,
    );
  };

  return (
    <>
      <p className="hint">Instance of {component.name}</p>
      <div className="row">
        <Button onPress={() => store.getState().editComponent(component.id)}>Edit component</Button>
        <Button onPress={() => detach(store, node.id)}>Detach</Button>
        {Object.keys(overrides).length > 0 ? (
          <Button
            onPress={() =>
              runCommand(
                store,
                [{ type: "node.updateProps", params: { nodeId: node.id, unset: ["overrides"] } }],
                "Reset instance",
              )
            }
          >
            Reset all
          </Button>
        ) : null}
      </div>
      {overridableNodes(doc, component.rootId).map((part, i) => {
        const shown = applyOverride(part, overrides[part.id]);
        const name = part.name ?? `${part.type} ${i + 1}`;
        const own = overrides[part.id] ?? {};
        const reset = (key: keyof InstanceOverride, what: string) =>
          own[key] === undefined ? null : (
            <Button
              aria-label={`Reset ${name} ${what}`}
              onPress={() => set(part.id, key, undefined)}
            >
              Reset {what}
            </Button>
          );
        return (
          <fieldset key={part.id} className="instance-part">
            <legend>{name}</legend>
            {shown.type === "text" || shown.type === "heading" || shown.type === "link" ? (
              <WordField
                label={`${name} text`}
                multiline={shown.type !== "link"}
                value={shown.props.text}
                apply={(v) => set(part.id, "text", v)}
              />
            ) : null}
            {shown.type === "button" ? (
              <WordField
                label={`${name} label`}
                value={shown.props.label}
                apply={(v) => set(part.id, "text", v)}
              />
            ) : null}
            {shown.type === "link" || shown.type === "button" ? (
              <LinkField
                label={`${name} link`}
                value={own.href ?? ""}
                placeholder={(part as Of<"link">).props.href ?? ""}
                apply={(v) => set(part.id, "href", v || undefined)}
              />
            ) : null}
            {shown.type === "image" ? (
              <ImagePicker
                label={`${name} image`}
                emptyLabel="Same as component"
                value={own.assetId ?? ""}
                onPick={(assetId) => set(part.id, "assetId", assetId ?? undefined)}
              />
            ) : null}
            <SwitchRow
              label={`Show ${name}`}
              isOn={!shown.hidden}
              onChange={(on) => set(part.id, "hidden", on === !part.hidden ? undefined : !on)}
            />
            <div className="row">
              {reset("text", "text")}
              {reset("href", "link")}
              {reset("assetId", "image")}
              {reset("hidden", "visibility")}
            </div>
          </fieldset>
        );
      })}
    </>
  );
}
