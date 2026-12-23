import { compileNodeCss, nodeClass } from "@rune/compiler";
import { applyOverride, type InstanceOverride, type RuneNode } from "@rune/document";
import {
  type ElementType,
  memo,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
} from "react";
import { useEditor } from "../store-context.tsx";
import { CanvasEnvContext } from "./env.ts";
import { VectorSvg } from "./VectorSvg.tsx";

interface Instance {
  id: string;
  overrides: Record<string, InstanceOverride> | undefined;
  /** Components already being rendered, so a cycle cannot recurse forever. */
  seen: readonly string[];
}

function useNodeCss(node: RuneNode | undefined) {
  const env = useContext(CanvasEnvContext)!;
  const breakpoints = useEditor((s) => s.doc.settings.breakpoints);
  const id = node?.id;
  const bg = node ? Object.values(node.style).map((t) => t?.backgroundAsset?.assetId) : undefined;
  const bgUrls = bg?.map((a) => (a ? env.urls.get(a) : "")).join("|") ?? "";
  useLayoutEffect(() => (id ? env.styles.acquire(id) : undefined), [env.styles, id]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: bgUrls stands for the URL map entries used
  useLayoutEffect(() => {
    if (!node) return;
    // Hidden nodes are not rendered at all, and an instance may show one again.
    const { hidden: _hidden, ...shown } = node;
    env.styles.set(
      node.id,
      compileNodeCss(shown as RuneNode, { breakpoints, assetUrl: (a) => env.urls.get(a) }),
    );
  }, [node, breakpoints, bgUrls, env.styles]);
}

const Placeholder = ({ children }: { children: ReactNode }) => (
  <span className="rune-placeholder">{children}</span>
);

function Children({ node, instance }: { node: RuneNode; instance?: Instance | undefined }) {
  return node.children.map((id) => <NodeView key={id} id={id} instance={instance} />);
}

/**
 * Renders one Rune node as semantic HTML. Each node subscribes to itself only, so an edit
 * re-renders just the nodes it changed. All text goes through React text nodes.
 */
export const NodeView = memo(function NodeView({
  id,
  instance,
  isInstanceRoot,
}: {
  id: string;
  instance?: Instance | undefined;
  isInstanceRoot?: boolean;
}): ReactNode {
  const stored = useEditor((s) => s.doc.nodes[id]);
  useNodeCss(stored);
  if (!stored) return null;
  const node = instance ? applyOverride(stored, instance.overrides?.[id]) : stored;
  if (node.hidden) return null;

  // Inside an instance, clicks select the instance; `data-rune-inner` names the component node.
  const attrs: Record<string, string> = instance
    ? isInstanceRoot
      ? {
          className: `${nodeClass(id)} ${nodeClass(instance.id)}`,
          "data-rune-id": instance.id,
          "data-rune-inner": id,
        }
      : { className: nodeClass(id), "data-rune-inner": id }
    : { className: nodeClass(id), "data-rune-id": id };
  return <Element node={node} instance={instance} attrs={attrs} />;
});

function Element({
  node,
  instance,
  attrs,
}: {
  node: RuneNode;
  instance?: Instance | undefined;
  attrs: Record<string, string>;
}): ReactNode {
  const label = node.a11y?.label;
  const common = { ...attrs, ...(label ? { "aria-label": label } : {}) };
  switch (node.type) {
    case "root":
      return <Children node={node} />;
    case "section":
    case "frame": {
      const Tag: ElementType = node.props.tag ?? (node.type === "section" ? "section" : "div");
      return (
        <Tag {...common}>
          <Children node={node} instance={instance} />
        </Tag>
      );
    }
    case "heading": {
      const Tag = `h${node.props.level}` as ElementType;
      return <Tag {...common}>{node.props.text}</Tag>;
    }
    case "text": {
      const Tag: ElementType = node.props.tag ?? "p";
      return <Tag {...common}>{node.props.text}</Tag>;
    }
    case "button":
      return node.props.href ? (
        <a {...common} href={node.props.href}>
          {node.props.label}
        </a>
      ) : (
        <button {...common} type="button">
          {node.props.label}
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
      return <VectorView node={node} attrs={attrs} />;
    case "divider":
      return <hr {...common} />;
    case "instance":
      return <InstanceView node={node} seen={instance?.seen ?? []} />;
  }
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
  const alt = node.a11y?.decorative ? "" : (node.a11y?.alt ?? node.a11y?.label ?? "");
  if (!url || asset?.kind !== "image") {
    return (
      <div {...attrs} role="img" aria-label={alt || "No image"}>
        <Placeholder>{assetId ? "Image unavailable" : "No image"}</Placeholder>
      </div>
    );
  }
  return (
    <img
      {...attrs}
      src={url}
      alt={alt}
      width={asset.storage.width}
      height={asset.storage.height}
      draggable={false}
    />
  );
}

function VectorView({
  node,
  attrs,
}: {
  node: Extract<RuneNode, { type: "vector" | "icon" }>;
  attrs: Record<string, string>;
}) {
  const { assetId } = node.props;
  const asset = useEditor((s) => (assetId ? s.doc.assets[assetId] : undefined));
  const label = node.a11y?.decorative ? undefined : (node.a11y?.label ?? node.a11y?.alt);
  return (
    <div
      {...attrs}
      data-rune-vector=""
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {asset?.kind === "vector" ? <VectorSvg asset={asset} /> : <Placeholder>No shape</Placeholder>}
    </div>
  );
}

function InstanceView({
  node,
  seen,
}: {
  node: Extract<RuneNode, { type: "instance" }>;
  seen: readonly string[];
}) {
  const { componentId, overrides } = node.props;
  const component = useEditor((s) => s.doc.components?.[componentId]);
  const instance = useMemo<Instance>(
    () => ({ id: node.id, overrides, seen: [...seen, componentId] }),
    [node.id, overrides, seen, componentId],
  );
  if (!component || seen.includes(componentId)) return null;
  return <NodeView id={component.rootId} instance={instance} isInstanceRoot />;
}
