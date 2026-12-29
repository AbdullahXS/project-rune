import {
  buttonIconClass,
  compileMotion,
  compileNodeCss,
  FORM_CLASS,
  type Inherited,
  inheritedDirection,
  initialNode,
  isGenerated,
  madeOf,
  modeDeclarations,
  nodeClass,
  pictureGeometry,
  resolveDirection,
} from "@rune/compiler";
import {
  applyOverride,
  conditionsOf,
  type Form,
  type InstanceOverride,
  type RuneNode,
  styleAssetIds,
} from "@rune/document";
import {
  type ElementType,
  memo,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
} from "react";
import { MadeView } from "../editorial/MadeView.tsx";
import { useShown } from "../editorial/shown.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { RichText } from "../text/rich-view.tsx";
import { CanvasEnvContext } from "./env.ts";
import { VectorSvg } from "./VectorSvg.tsx";

/** Mirrors the compiler's button: an optional icon before or after the label. */
function ButtonContent({ node }: { node: Extract<RuneNode, { type: "button" }> }): ReactNode {
  const { icon, label } = node.props;
  const asset = useEditor((s) => (icon ? s.doc.assets[icon.assetId] : undefined));
  if (asset?.kind !== "vector") return label;
  const mark = (
    <span className={buttonIconClass(node.props)} aria-hidden="true">
      <VectorSvg asset={asset} />
    </span>
  );
  return icon?.side === "end" ? (
    <>
      {label}
      {mark}
    </>
  ) : (
    <>
      {mark}
      {label}
    </>
  );
}

interface Instance {
  id: string;
  overrides: Record<string, InstanceOverride> | undefined;
  /** What it puts into slots of the component, and the instance around that. */
  slots: ReadonlyMap<string, readonly string[]>;
  outer: Instance | undefined;
  /** Components already being rendered, so a cycle cannot recurse forever. */
  seen: readonly string[];
}

/** Set on a component root: the instance nodes whose classes it also carries. */
interface Host {
  classes: string;
  label: string | undefined;
  /** The instance to select, when it sits directly on the page. */
  selectId: string | null;
  /** Those instance nodes, innermost first. */
  ids: readonly string[];
}

/** The declarations of the node's modes. Only nodes with modes follow the design system. */
function useModes(node: RuneNode | undefined): string {
  const store = useEditorStore();
  const own = node?.modes !== undefined;
  const dna = useEditor((s) => (own ? s.doc.dna : undefined));
  const groups = useEditor((s) => (own ? s.doc.modeGroups : undefined));
  const root = useEditor((s) =>
    own && node.type === "instance"
      ? s.doc.nodes[s.doc.components?.[node.props.componentId]?.rootId ?? ""]?.style
      : undefined,
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: these stand for the parts of the document used
  return useMemo(
    () => (own ? modeDeclarations(store.getState().doc, node).join(";") : ""),
    [node, own, dna, groups, root, store],
  );
}

/** The first values of the variables that a node shows or asks for, as a key to compare. */
const boundValues = (
  doc: { variables?: Record<string, { value: unknown }> | undefined },
  node: RuneNode,
) => {
  if (!node.bind) return "";
  const ids = conditionsOf(node).flatMap((c) => c.tests.map((t) => t.variable));
  if (node.bind.text) ids.push(node.bind.text);
  return JSON.stringify(ids.map((id) => doc.variables?.[id]?.value));
};

function useNodeCss(node: RuneNode | undefined) {
  const env = useContext(CanvasEnvContext)!;
  const breakpoints = useEditor((s) => s.doc.settings.breakpoints);
  const intensity = useEditor((s) => s.doc.dna.motion.intensity);
  const store = useEditorStore();
  const modes = useModes(node);
  const id = node?.id;
  const bg = node ? Object.values(node.style).flatMap(styleAssetIds) : undefined;
  const bgUrls = bg?.map((a) => (a ? env.urls.get(a) : "")).join("|") ?? "";
  useLayoutEffect(() => (id ? env.styles.acquire(id) : undefined), [env.styles, id]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: bgUrls stands for the URL map entries used
  useLayoutEffect(() => {
    if (!node) return;
    // Hidden nodes are not rendered at all, and an instance may show one again.
    const { hidden: _hidden, ...shown } = node;
    const css = compileNodeCss(shown as RuneNode, {
      breakpoints,
      modes: () => (modes ? [modes] : []),
      assetUrl: (a) => env.urls.get(a),
      node: (nodeId) => store.getState().doc.nodes[nodeId],
      assetSize: (a) => {
        const asset = store.getState().doc.assets[a];
        return asset?.kind === "image" ? asset.storage : undefined;
      },
    });
    // The canvas has no scripts, so this is hover motion only.
    const motion = node.motion
      ? compileMotion(store.getState().doc, [node.id], { mode: "canvas" }).css
      : "";
    env.styles.set(node.id, motion ? `${css}\n${motion}` : css);
  }, [node, breakpoints, intensity, bgUrls, modes, env.styles]);
}

/** Same box the compiler's renderer draws for an image or shape with nothing to show. */
const PLACEHOLDER: React.CSSProperties = {
  display: "grid",
  placeItems: "center",
  minHeight: 96,
  background: "#e9ebef",
  color: "#7a808c",
  font: "12px system-ui, sans-serif",
  border: "1px dashed #b7bcc6",
};

function Children({ node, instance }: { node: RuneNode; instance?: Instance | undefined }) {
  const filled = instance?.slots.get(node.id);
  return (filled ?? node.children).map((id) => (
    <NodeView key={id} id={id} instance={filled ? instance?.outer : instance} />
  ));
}

/**
 * Renders one Rune node as semantic HTML. Each node subscribes to itself only, so an edit
 * re-renders just the nodes it changed. All text goes through React text nodes.
 */
export const NodeView = memo(function NodeView({
  id,
  instance,
  host,
}: {
  id: string;
  instance?: Instance | undefined;
  host?: Host | undefined;
}): ReactNode {
  const stored = useShown(({ doc }) => doc.nodes[id]);
  const generated = isGenerated(stored);
  useNodeCss(generated ? undefined : stored);
  const store = useEditorStore();
  useEditor((s) => (stored?.bind ? boundValues(s.doc, stored) : ""));
  const around = useShown(({ doc }) => (stored ? inheritedDirection(doc, stored) : undefined));
  if (!stored) return null;
  if (generated) return <MadeView id={id} />;
  const node = initialNode(
    store.getState().doc,
    instance ? applyOverride(stored, instance.overrides?.[id]) : stored,
  );
  if (node.hidden) return null;
  if (node.type === "instance") return <InstanceView node={node} scope={instance} host={host} />;

  // Markup matches the compiler's renderer: inside an instance, nodes carry `data-rune-part`
  // and only the component root can be selected, as the instance.
  const made = madeOf(node);
  const own = [nodeClass(id), ...(made?.classes ?? [])].join(" ");
  const attrs: Record<string, string> = {
    ...made?.attrs,
    className: host ? `${own} ${host.classes}` : own,
  };
  if (host?.selectId) attrs["data-rune-id"] = host.selectId;
  if (instance) {
    if (!host?.selectId) attrs["data-rune-part"] = id;
    else attrs["data-rune-inner"] = id;
  } else attrs["data-rune-id"] = id;
  const label = host?.label ?? node.a11y?.label;
  const { dir } = resolveDirection(node, around);
  if (dir && !attrs.dir) attrs.dir = dir;
  return <Element node={node} instance={instance} attrs={attrs} label={label} around={around} />;
});

function Element({
  node,
  instance,
  attrs,
  label,
  around,
}: {
  node: RuneNode;
  instance?: Instance | undefined;
  attrs: Record<string, string>;
  label: string | undefined;
  around: Inherited;
}): ReactNode {
  const common = { ...attrs, ...(label ? { "aria-label": label } : {}) };
  switch (node.type) {
    case "root":
      return <Children node={node} />;
    case "section":
    case "frame": {
      if (node.type === "frame" && node.props.form) {
        return <FormPreview form={node.props.form} attrs={common} />;
      }
      const Tag: ElementType = node.props.tag ?? (node.type === "section" ? "section" : "div");
      return (
        <Tag {...common}>
          <Children node={node} instance={instance} />
        </Tag>
      );
    }
    case "heading":
    case "text":
      return <RichText node={node} attrs={common} around={around} />;
    case "button":
      return node.props.href && !node.props.disabled ? (
        <a {...common} href={node.props.href}>
          <ButtonContent node={node} />
        </a>
      ) : (
        <button
          {...common}
          type="button"
          {...(node.props.disabled ? { "aria-disabled": true } : {})}
        >
          <ButtonContent node={node} />
        </button>
      );
    case "link":
      return (
        <a
          {...common}
          href={node.props.href}
          rel="noopener noreferrer"
          {...(node.props.newTab ? { target: "_blank" } : {})}
        >
          {node.props.text}
        </a>
      );
    case "image":
      return <ImageView node={node} attrs={attrs} />;
    case "vector":
    case "icon":
      return <VectorView node={node} attrs={attrs} label={label} />;
    case "divider":
      return <hr {...common} />;
    case "instance":
      return null;
  }
}

/** Mirrors the compiler's preview: fields that take nothing until the page is published. */
function FormPreview({ form, attrs }: { form: Form; attrs: Record<string, string> }) {
  return (
    <div {...attrs} className={`${attrs.className} ${FORM_CLASS}`}>
      {form.fields.map((f) => {
        const control =
          f.kind === "long" ? (
            <textarea disabled />
          ) : (
            <input type={f.kind === "check" ? "checkbox" : f.kind} disabled />
          );
        return (
          // biome-ignore lint/a11y/noLabelWithoutControl: the control is `control`, inside it
          <label key={f.id} className={f.kind === "check" ? "rfc" : undefined}>
            {f.kind === "check" ? control : null}
            <span>{f.label}</span>
            {f.kind === "check" ? null : control}
          </label>
        );
      })}
      <button type="button" disabled>
        {form.button}
      </button>
    </div>
  );
}

function ImageView({
  node,
  attrs,
}: {
  node: Extract<RuneNode, { type: "image" }>;
  attrs: Record<string, string>;
}) {
  const env = useContext(CanvasEnvContext)!;
  const { assetId } = node.props;
  const asset = useEditor((s) => (assetId ? s.doc.assets[assetId] : undefined));
  const url = assetId ? env.urls.get(assetId) : undefined;
  const alt = node.a11y?.decorative ? "" : (node.a11y?.alt ?? "");
  if (!url || asset?.kind !== "image") {
    return (
      <div {...attrs} role="img" aria-label={alt} style={PLACEHOLDER}>
        {assetId ? "Image" : "No image"}
      </div>
    );
  }
  const picture = pictureGeometry(node.props, asset.storage);
  const image = (
    <img
      {...(picture ? {} : attrs)}
      src={url}
      alt={alt}
      width={asset.storage.width}
      height={asset.storage.height}
      decoding="async"
      draggable={false}
    />
  );
  if (!picture) return image;
  // Mirrors the compiler: the class goes on a frame around the cropped or turned picture.
  return (
    <span {...attrs}>
      <span className="rp-v">
        <span className="rp-t">{image}</span>
      </span>
    </span>
  );
}

function VectorView({
  node,
  attrs,
  label,
}: {
  node: Extract<RuneNode, { type: "vector" | "icon" }>;
  attrs: Record<string, string>;
  label: string | undefined;
}) {
  const { assetId } = node.props;
  const asset = useEditor((s) => (assetId ? s.doc.assets[assetId] : undefined));
  const named = label && !node.a11y?.decorative;
  const className = `${attrs.className} rv${node.type === "icon" ? " ri" : ""}`;
  const shared = {
    ...attrs,
    className,
    ...(named ? { role: "img", "aria-label": label } : {}),
  };
  if (asset?.kind === "vector") {
    return (
      <div {...shared}>
        <VectorSvg asset={asset} width={node.style.base.width} height={node.style.base.height} />
      </div>
    );
  }
  return (
    <div {...shared} style={{ ...PLACEHOLDER, minHeight: 48, minWidth: 48 }}>
      {node.type}
    </div>
  );
}

function InstanceView({
  node,
  scope,
  host,
}: {
  node: Extract<RuneNode, { type: "instance" }>;
  scope: Instance | undefined;
  host: Host | undefined;
}) {
  const { componentId, overrides } = node.props;
  const component = useEditor((s) => s.doc.components?.[componentId]);
  const seen = scope?.seen;
  // An element that goes from one slot to another leaves the list of children as it was.
  const filling = useEditor((s) =>
    node.children.map((id) => `${s.doc.nodes[id]?.fills}:${id}`).join(" "),
  );
  const instance = useMemo<Instance>(() => {
    const slots = new Map<string, string[]>();
    for (const [slot = "", id = ""] of filling.split(" ").map((f) => f.split(":"))) {
      if (id) slots.set(slot, [...(slots.get(slot) ?? []), id]);
    }
    return {
      id: node.id,
      overrides,
      slots,
      outer: scope,
      seen: [...(seen ?? []), componentId],
    };
  }, [node.id, overrides, filling, scope, seen, componentId]);
  const own = nodeClass(node.id);
  const label = node.a11y?.label;
  const classes = host ? `${own} ${host.classes}` : own;
  const selectId = scope ? (host?.selectId ?? null) : node.id;
  const env = useContext(CanvasEnvContext)!;
  const outer = host?.ids;
  const ids = useMemo(() => [node.id, ...(outer ?? [])], [node.id, outer]);
  const next = useMemo<Host>(
    () => ({ classes, label, selectId, ids }),
    [classes, label, selectId, ids],
  );
  // Another component brings its own styles, which must not beat those of the place it goes to.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the component is what matters
  useLayoutEffect(() => {
    for (const id of ids) env.styles.raise(id);
  }, [ids, componentId, env.styles]);
  if (!component || seen?.includes(componentId)) return null;
  return <NodeView id={component.rootId} instance={instance} host={next} />;
}
