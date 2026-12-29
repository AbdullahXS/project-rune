/**
 * Builder for fixed-size frames (app screens and artboards): collects vector assets, reusable
 * components and pages, then commits them as ordinary document operations.
 */
import {
  commit,
  createDocument,
  createId,
  type IdFactory,
  type ImageAsset,
  type InstanceOverride,
  type NodeSpec,
  type Operation,
  type Overlay,
  type RuneDocument,
  type StyleProps,
  type VectorAsset,
} from "@rune/document";
import { iconAsset } from "@rune/graphics";
import { contrastRatio } from "@rune/presets";
import { type Art, artAsset, type Ink } from "./art.ts";
import { type PictureKey, pictureAsset } from "./picture-asset.ts";
import { buildDNA, nearestWeight, type Theme } from "./theme.ts";

export const token = (ink: Ink) => ({ token: `color.${ink}` });

type Tag = "div" | "ul" | "li" | "article" | "figure" | "nav" | "aside";
export type FontKey = "display" | "body" | "mono";

export interface TextOptions {
  size: number;
  weight?: number;
  ink?: Ink;
  font?: FontKey;
  /** Line height as a multiple of the size. */
  lh?: number;
  /** Letter spacing in em. */
  ls?: number;
  align?: "left" | "center" | "right";
  upper?: boolean;
  italic?: boolean;
  nowrap?: boolean;
  style?: StyleProps;
  name?: string;
}

export interface ButtonOptions {
  icon?: string;
  side?: "start" | "end";
  /** Label shown to assistive technology when the button has only an icon. */
  aria?: string;
  href?: string | undefined;
  fill?: Ink | "none";
  ink?: Ink;
  line?: Ink;
  size?: number;
  weight?: number;
  height?: number;
  padX?: number;
  radius?: number;
  style?: StyleProps;
  variant?: "primary" | "secondary" | "ghost";
}

export interface Placement extends StyleProps {}

interface ComponentDef {
  id: string;
  name: string;
  spec: NodeSpec;
  parts: Record<string, string>;
}

export interface PagePlan {
  name: string;
  slug: string;
  width: number;
  height: number;
  position?: { x: number; y: number } | undefined;
  /** Given where something leads to it before the document is there. */
  id?: string | undefined;
  /** Opens over the other pages. */
  overlay?: Overlay | undefined;
  /** Sections of the page, usually one. */
  sections: NodeSpec[];
}

const pad = (v: number) => ({ paddingTop: v, paddingRight: v, paddingBottom: v, paddingLeft: v });
export const padding = (y: number, x = y): StyleProps => ({
  paddingTop: y,
  paddingRight: x,
  paddingBottom: y,
  paddingLeft: x,
});

export class Scene {
  readonly ids: IdFactory;
  readonly theme: Theme;
  private assets = new Map<string, VectorAsset | ImageAsset>();
  private components = new Map<string, ComponentDef>();

  constructor(theme: Theme, ids: IdFactory = createId) {
    this.theme = theme;
    this.ids = ids;
  }

  hex(ink: Ink): string {
    return this.theme.colors[ink];
  }

  /** The first colour that reads on `on` at the wanted contrast. */
  readable(on: Ink, prefer: Ink = "text", min = 4.5): Ink {
    const bg = this.hex(on);
    const candidates: Ink[] = [prefer, "text", "bg", "onAccent", "surface"];
    const hit = candidates.find((c) => contrastRatio(this.hex(c), bg) >= min);
    if (hit) return hit;
    return candidates.reduce((best, c) =>
      contrastRatio(this.hex(c), bg) > contrastRatio(this.hex(best), bg) ? c : best,
    );
  }

  // ── assets ──────────────────────────────────────────────────────────────────

  private asset(key: string, make: () => VectorAsset | ImageAsset): string {
    let found = this.assets.get(key);
    if (!found) {
      found = make();
      this.assets.set(key, found);
    }
    return found.id;
  }

  iconId(name: string, ink: Ink, stroke = 2): string {
    return this.asset(`icon:${name}:${ink}:${stroke}`, () =>
      iconAsset(name, { ids: this.ids, stroke: token(ink), strokeWidth: stroke }),
    );
  }

  artId(art: Art): string {
    return this.asset(`art:${JSON.stringify(art)}`, () => artAsset(art, this.ids));
  }

  /** A photograph or plate that comes with Rune (`pictures.ts`). */
  pictureId(key: PictureKey): string {
    return this.asset(`picture:${key}`, () => pictureAsset(key, this.ids));
  }

  // ── nodes ───────────────────────────────────────────────────────────────────

  box(name: string, style: StyleProps, children: NodeSpec[] = [], tag?: Tag): NodeSpec {
    return {
      type: "frame",
      name,
      ...(tag && { props: { tag } }),
      style: { base: style },
      children,
    };
  }

  row(name: string, gap: number, children: NodeSpec[], style: StyleProps = {}): NodeSpec {
    return this.box(
      name,
      { display: "flex", flexDirection: "row", alignItems: "center", gap, ...style },
      children,
    );
  }

  col(name: string, gap: number, children: NodeSpec[], style: StyleProps = {}): NodeSpec {
    return this.box(name, { display: "flex", flexDirection: "column", gap, ...style }, children);
  }

  grid(name: string, cols: number, gap: number, children: NodeSpec[], style: StyleProps = {}) {
    return this.box(name, { display: "grid", gridColumns: cols, gap, ...style }, children);
  }

  card(name: string, children: NodeSpec[], style: StyleProps = {}, gap = 12): NodeSpec {
    return this.col(name, gap, children, {
      backgroundColor: token("surface"),
      borderRadius: this.theme.radius,
      ...pad(16),
      ...style,
    });
  }

  private type(o: TextOptions): StyleProps {
    const font = this.theme.fonts[o.font ?? "body"];
    return {
      fontFamily: { token: `font.${o.font ?? "body"}` },
      fontSize: Math.min(400, Math.max(6, Math.round(o.size * 10) / 10)),
      fontWeight: nearestWeight(o.weight ?? 400, font),
      lineHeight: o.lh ?? (o.size >= 40 ? 1.08 : o.size >= 22 ? 1.2 : 1.4),
      color: token(o.ink ?? "text"),
      ...(o.ls !== undefined && { letterSpacing: o.ls }),
      ...(o.align && { textAlign: o.align }),
      ...(o.upper && { textTransform: "uppercase" as const }),
      ...(o.italic && { fontStyle: "italic" as const }),
      ...(o.nowrap && { whiteSpace: "nowrap" as const }),
      ...o.style,
    };
  }

  text(content: string, options: TextOptions): NodeSpec {
    return {
      type: "text",
      ...(options.name && { name: options.name }),
      props: { text: content },
      style: { base: this.type(options) },
    };
  }

  heading(content: string, level: 1 | 2 | 3, options: TextOptions): NodeSpec {
    return {
      type: "heading",
      ...(options.name && { name: options.name }),
      props: { text: content, level },
      style: { base: this.type({ font: "display", weight: 700, ...options }) },
    };
  }

  button(label: string, o: ButtonOptions = {}): NodeSpec {
    const fill = o.fill ?? "accent";
    const ink = o.ink ?? (fill === "none" ? "text" : this.readable(fill, "onAccent"));
    const font = this.theme.fonts.body;
    const height = o.height ?? 48;
    return {
      type: "button",
      name: label || o.aria || "Button",
      ...(o.aria && { a11y: { label: o.aria } }),
      props: {
        label,
        ...(o.href !== undefined && { href: o.href }),
        variant: o.variant ?? (fill === "none" ? "ghost" : "primary"),
        ...(o.icon && { icon: { assetId: this.iconId(o.icon, ink), side: o.side ?? "start" } }),
      },
      style: {
        base: {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: height,
          paddingLeft: o.padX ?? (label ? 20 : 0),
          paddingRight: o.padX ?? (label ? 20 : 0),
          paddingTop: 0,
          paddingBottom: 0,
          ...(!label && { width: height, height }),
          borderWidth: o.line ? 1 : 0,
          borderStyle: o.line ? "solid" : "none",
          ...(o.line && { borderColor: token(o.line) }),
          borderRadius: o.radius ?? this.theme.radius,
          backgroundColor: fill === "none" ? "transparent" : token(fill),
          color: token(ink),
          fontFamily: { token: "font.body" },
          fontSize: o.size ?? 15,
          fontWeight: nearestWeight(o.weight ?? 600, font),
          lineHeight: 1.2,
          ...o.style,
        },
      },
    };
  }

  icon(name: string, size = 24, ink: Ink = "text", style: StyleProps = {}): NodeSpec {
    return {
      type: "icon",
      name: `Icon ${name}`,
      a11y: { decorative: true },
      props: { assetId: this.iconId(name, ink) },
      style: { base: { width: size, height: size, flexShrink: 0, ...style } },
    };
  }

  /** An icon on a tinted tile. */
  badge(name: string, size = 44, fill: Ink = "bg", ink: Ink = "accent", radius?: number) {
    return this.box(
      `Badge ${name}`,
      {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: radius ?? Math.round(size * 0.3),
        backgroundColor: token(fill),
      },
      [this.icon(name, Math.round(size * 0.48), ink)],
    );
  }

  vec(art: Art, width: number | string, height: number | string, style: StyleProps = {}): NodeSpec {
    return {
      type: "vector",
      name: art.name,
      a11y: { decorative: true },
      props: { assetId: this.artId(art) },
      style: { base: { width, height, flexShrink: 0, ...style } },
    };
  }

  divider(ink: Ink = "border"): NodeSpec {
    return {
      type: "divider",
      style: {
        base: {
          width: "100%",
          marginTop: 0,
          marginBottom: 0,
          borderWidth: 0,
          borderTopWidth: 1,
          borderTopStyle: "solid",
          borderTopColor: token(ink),
        },
      },
    };
  }

  // ── components ──────────────────────────────────────────────────────────────

  /**
   * Declares a reusable component once. `part` names a node inside it, so each instance can
   * override that node's text, link or picture.
   */
  define(name: string, build: (part: (key: string, spec: NodeSpec) => NodeSpec) => NodeSpec) {
    if (this.components.has(name)) return;
    const parts: Record<string, string> = {};
    const spec = build((key, node) => {
      const id = node.id ?? this.ids("n");
      parts[key] = id;
      return { ...node, id };
    });
    this.components.set(name, {
      id: this.ids("c"),
      name,
      spec: { ...spec, id: spec.id ?? this.ids("n"), name },
      parts,
    });
  }

  use(
    name: string,
    overrides: Record<string, InstanceOverride> = {},
    placement: Placement = {},
  ): NodeSpec {
    const def = this.components.get(name);
    if (!def) throw new Error(`Component "${name}" is not defined`);
    const byNode: Record<string, InstanceOverride> = {};
    for (const [key, override] of Object.entries(overrides)) {
      const id = def.parts[key];
      if (!id) throw new Error(`Component "${name}" has no part "${key}"`);
      byNode[id] = override;
    }
    return {
      type: "instance",
      name,
      props: {
        componentId: def.id,
        ...(Object.keys(byNode).length > 0 && { overrides: byNode }),
      },
      style: { base: placement },
    };
  }

  // ── assembly ────────────────────────────────────────────────────────────────

  document(
    meta: {
      name: string;
      kind: "ui" | "graphic";
      now?: string | undefined;
      /** The screen it is played on. */
      device?: { width: number; height: number } | undefined;
    },
    pages: readonly PagePlan[],
  ): RuneDocument {
    const base = createDocument({
      name: meta.name,
      kind: meta.kind,
      ids: this.ids,
      dna: buildDNA(this.theme),
      ...(meta.now !== undefined && { now: meta.now }),
    });
    const ops: Operation[] = [];
    for (const asset of this.assets.values()) {
      ops.push({ type: "asset.add", params: { asset } });
    }
    if (meta.device) {
      ops.push({ type: "settings.update", params: { prototype: { device: meta.device } } });
    }
    const roots: string[] = [];
    pages.forEach((plan, i) => {
      const artboard = { width: plan.width, height: plan.height };
      const position = plan.position && { position: plan.position };
      if (i === 0) {
        const pageId = base.pageOrder[0] as string;
        roots.push(base.pages[pageId]!.rootId);
        ops.push({
          type: "page.update",
          params: { pageId, name: plan.name, slug: plan.slug, artboard, ...position },
        });
      } else {
        const pageId = plan.id ?? this.ids("p");
        const rootId = this.ids("n");
        roots.push(rootId);
        ops.push({
          type: "page.add",
          params: { pageId, rootId, name: plan.name, slug: plan.slug, artboard, ...position },
        });
      }
    });

    // Component masters are built in a scratch section, turned into components, then removed.
    if (this.components.size > 0) {
      const scratch = this.ids("n");
      ops.push({
        type: "node.insert",
        params: { parentId: roots[0], node: { id: scratch, type: "section" } },
      });
      for (const def of this.components.values()) {
        const instanceId = this.ids("n");
        ops.push(
          { type: "node.insert", params: { parentId: scratch, node: def.spec } },
          {
            type: "component.create",
            params: { nodeId: def.spec.id, name: def.name, componentId: def.id, instanceId },
          },
        );
      }
      ops.push({ type: "node.delete", params: { nodeId: scratch } });
    }

    // Overlays first: what opens one is only valid once it is there.
    for (const { id: pageId, overlay } of pages) {
      if (pageId && overlay) ops.push({ type: "page.setOverlay", params: { pageId, overlay } });
    }

    pages.forEach((plan, i) => {
      for (const node of plan.sections) {
        ops.push({ type: "node.insert", params: { parentId: roots[i], node } });
      }
    });

    const result = commit(base, ops, { actor: "user", ids: this.ids, maxOps: 10_000 });
    if (!result.ok) {
      const { code, message, opType } = result.error;
      throw new Error(`Template failed at ${opType}: ${code} ${message}`);
    }
    return result.doc;
  }
}
