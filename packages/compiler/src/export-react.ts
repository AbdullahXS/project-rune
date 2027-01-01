import {
  applyOverride,
  instanceComponents,
  owningComponent,
  type Page,
  publishedPages,
  type RuneComponent,
  type RuneDocument,
  type RuneNode,
  slotContents,
  slotsOf,
} from "@rune/document";
import { type ElementNode, element, serializeElement } from "@rune/graphics";
import { pageDirection } from "./direction.ts";
import { compileStylesheet, nodeClass, pageNodeIds } from "./document-css.ts";
import { composeDocument } from "./editorial/compose.ts";
import { collectAssets, type ExportAsset, type ExportFiles, slugify } from "./export-assets.ts";
import { type ExportResult, fontLinks, pageFileNames, pageTitle, siteHref } from "./export-site.ts";
import { interactionScript, isInteractive, LIVE_ATTRIBUTES } from "./interactive/live.ts";
import { compileMotion } from "./motion.ts";
import { type RenderHooks, type RenderOptions, renderNode, renderPage } from "./render.ts";
import { cssColor, tokenOf } from "./style-css.ts";
import { contentOfText, textChildren } from "./text.ts";

export interface ExportReactOptions {
  assets?: ReadonlyMap<string, ExportAsset> | undefined;
  googleFonts?: boolean | undefined;
}

// ── JSX printing ─────────────────────────────────────────────────────────────

/** Source code to splice in, as opposed to data that must be quoted. */
interface Code {
  code: string;
}
/** Elements handed to a slot, or those that stand there while the property `unless` is not set. */
interface Contents {
  roots: (Jsx | string | Code)[];
  unless?: string;
}
type Jsx = {
  tag: string;
  attrs: Record<string, string | Code | Contents>;
  children: (Jsx | string | Code | Contents)[];
  /** Render only when this expression is true. */
  when?: string;
};

const literal = (s: string) => JSON.stringify(s);

/** Attributes that React wants under another name or as something other than text. */
const REACT_VALUES: Record<string, (value: string) => Code> = {
  hidden: () => ({ code: "true" }),
  disabled: () => ({ code: "true" }),
  tabindex: (value) => ({ code: value }),
  ...Object.fromEntries(
    ["autoplay", "controls", "loop", "muted", "playsinline"].map((name) => [
      name,
      () => ({ code: "true" }),
    ]),
  ),
};

function attrName(name: string): string {
  if (name === "class") return "className";
  if (name === "tabindex") return "tabIndex";
  if (name === "autoplay") return "autoPlay";
  if (name === "playsinline") return "playsInline";
  if (name === "crossorigin") return "crossOrigin";
  if (name === "colspan") return "colSpan";
  if (name === "rowspan") return "rowSpan";
  if (name.startsWith("aria-") || name.startsWith("data-")) return name;
  return name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function styleObject(css: string): string {
  const entries = css.split(";").flatMap((part) => {
    const colon = part.indexOf(":");
    if (colon < 0) return [];
    const key = part
      .slice(0, colon)
      .trim()
      .replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    return [`${literal(key)}: ${literal(part.slice(colon + 1).trim())}`];
  });
  return `{ ${entries.join(", ")} }`;
}

function printContents({ roots, unless }: Contents, indent: string): string {
  const inner = roots.map((c) => print(c, `${indent}  `)).join("\n");
  return `${unless ? `${unless} ?? ` : ""}(\n${indent}<>\n${inner}\n${indent}</>\n${indent})`;
}

function print(node: Jsx | string | Code | Contents, indent: string): string {
  if (typeof node === "string") return `${indent}{${literal(node)}}`;
  if ("code" in node) return `${indent}{${node.code}}`;
  if ("roots" in node) return `${indent}{${printContents(node, indent)}}`;
  const attrs = Object.entries(node.attrs)
    .map(([name, value]) => {
      if (typeof value !== "string" && "roots" in value) {
        return ` ${attrName(name)}={${printContents(value, indent)}}`;
      }
      if (name === "..." && typeof value !== "string") return ` {...${value.code}}`;
      if (typeof value !== "string") return ` ${attrName(name)}={${value.code}}`;
      if (name === "style") return ` style={${styleObject(value)}}`;
      return ` ${attrName(name)}={${literal(value)}}`;
    })
    .join("");
  const inner = node.when ? `${indent}  ` : indent;
  const body =
    node.children.length === 0
      ? `${inner}<${node.tag}${attrs} />`
      : `${inner}<${node.tag}${attrs}>\n${node.children
          .map((c) => print(c, `${inner}  `))
          .join("\n")}\n${inner}</${node.tag}>`;
  return node.when ? `${indent}{${node.when} && (\n${body}\n${indent})}` : body;
}

const toJsx = (el: ElementNode, convert: (child: ElementNode) => Jsx): Jsx => ({
  tag: el.tag,
  attrs: Object.fromEntries(
    Object.entries(el.attrs).map(([name, value]) => [name, REACT_VALUES[name]?.(value) ?? value]),
  ),
  children: el.children.map((c) => (typeof c === "string" ? c : convert(c))),
});

// ── names ────────────────────────────────────────────────────────────────────

const words = (s: string) => s.normalize("NFKD").match(/[A-Za-z0-9]+/g) ?? [];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function unique(candidate: string, used: Set<string>): string {
  let name = candidate;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${candidate}${i}`;
  used.add(name.toLowerCase());
  return name;
}

const pascal = (s: string, fallback: string) => {
  const out = words(s).map(cap).join("").slice(0, 40);
  return /^[A-Z]/.test(out) ? out : `${fallback}${out}`;
};

// ── components ───────────────────────────────────────────────────────────────

interface Prop {
  name: string;
  type: string;
}

interface NodeProps {
  text?: string;
  href?: string;
  src?: string;
  alt?: string;
  content?: string;
  /** What takes the place of a frame's contents. */
  slot?: string;
  hidden?: string;
}

interface ComponentInfo {
  component: RuneComponent;
  name: string;
  props: Prop[];
  byNode: Map<string, NodeProps>;
  /** Some instance is itself clicked or shown on a condition, so the root takes more attributes. */
  live: boolean;
}

function componentNodes(doc: RuneDocument, rootId: string): RuneNode[] {
  const node = doc.nodes[rootId];
  if (!node) return [];
  return [node, ...node.children.flatMap((id) => componentNodes(doc, id))];
}

function describeComponents(doc: RuneDocument): Map<string, ComponentInfo> {
  const out = new Map<string, ComponentInfo>();
  const live = new Set<string>();
  const swapped = new Set<string>();
  // A slot may have stopped being one, and instances still fill it.
  const filled = new Set(Object.values(doc.nodes).flatMap((n) => n.fills ?? []));
  for (const node of Object.values(doc.nodes)) {
    if (node.type !== "instance") continue;
    if (node.interactions || node.bind) for (const id of instanceComponents(node)) live.add(id);
    for (const [part, o] of Object.entries(node.props.overrides ?? {})) {
      if (!o.componentId) continue;
      swapped.add(part);
      const inside = doc.nodes[part];
      if (inside?.interactions || inside?.bind) live.add(o.componentId);
    }
  }
  // Names that would shadow React or a page import.
  const names = new Set(["app", "react", "fragment"]);
  for (const component of Object.values(doc.components ?? {})) {
    const info: ComponentInfo = {
      component,
      name: unique(pascal(component.name, "Component"), names),
      props: [],
      byNode: new Map(),
      live: live.has(component.id),
    };
    const used = new Set<string>();
    const slots = new Map(slotsOf(doc, component.id).map((s) => [s.id, s.name]));
    for (const node of componentNodes(doc, component.rootId)) {
      const parts = words(node.name ?? node.type);
      let stem = parts.map((w, i) => (i === 0 ? w.toLowerCase() : cap(w))).join("");
      if (!/^[a-z]/.test(stem)) stem = `${node.type}${cap(stem)}`;
      stem = unique(stem.slice(0, 40), used);
      const entry: NodeProps = {};
      const add = (key: keyof NodeProps, suffix: string, type: string) => {
        entry[key] = `${stem}${suffix}`;
        info.props.push({ name: `${stem}${suffix}`, type });
      };
      if (node.type === "text" || node.type === "heading") {
        add("text", "Text", needsMarkup(doc, node) ? "ReactNode" : "string");
      }
      if (node.type === "link") add("text", "Text", "string");
      if (node.type === "button") add("text", "Label", "string");
      if (node.type === "link" || node.type === "button") add("href", "Href", "string");
      if (node.type === "image") {
        add("src", "Src", "string");
        add("alt", "Alt", "string");
      }
      if (node.type === "vector" || node.type === "icon" || swapped.has(node.id)) {
        add("content", "Content", "ReactNode");
      }
      if (slots.has(node.id) || filled.has(node.id)) add("slot", "Slot", "ReactNode");
      if (node.id !== component.rootId) add("hidden", "Hidden", "boolean");
      info.byNode.set(node.id, entry);
    }
    out.set(component.id, info);
  }
  return out;
}

/** What a text shows when it is more than one plain string: formatted ranges, lines or a list. */
function richText(
  node: RuneNode,
  text: string | undefined,
  href: (href: string) => string,
): Jsx["children"] | null {
  const shown = text === undefined ? node : applyOverride(node, { text });
  if (shown.type !== "text" && shown.type !== "heading") return null;
  const children = textChildren(contentOfText(shown), {
    color: cssColor,
    font: (value) => tokenOf(value, "font"),
    href,
    marks: false,
  });
  if (children.every((c) => typeof c === "string")) return null;
  const convert = (el: ElementNode): Jsx => toJsx(el, convert);
  return children.map((c) => (typeof c === "string" ? c : convert(c)));
}
const inlineJsx = (children: Jsx["children"]) =>
  `(\n<>\n${children.map((c) => print(c, "  ")).join("\n")}\n</>\n)`;

/** Whether this text, or any instance's version of it, needs more than a string. */
const needsMarkup = (doc: RuneDocument, node: RuneNode): boolean =>
  richText(node, undefined, String) !== null ||
  Object.values(doc.nodes).some((other) => {
    if (other.type !== "instance") return false;
    const text = other.props.overrides?.[node.id]?.text;
    return text !== undefined && richText(node, text, String) !== null;
  });

interface Emitter {
  /** How elements are drawn, in components and on pages alike. */
  options: RenderOptions;
  doc: RuneDocument;
  components: Map<string, ComponentInfo>;
  classes: Map<string, string[]>;
  assetUrl: (id: string) => string | undefined;
  href: (href: string) => string;
  /** How many vectors were inlined at call sites, to keep their ids apart. */
  inlined: number;
}

/** `<Card className="r-…" titleText={…} />` for one instance node. */
function componentCall(
  emit: Emitter,
  node: Extract<RuneNode, { type: "instance" }>,
  imports: Set<string>,
  /** The component it is used in. An anchor would repeat with every use, so none is passed on. */
  inside: ComponentInfo | null,
): Jsx | null {
  const info = emit.components.get(node.props.componentId);
  if (!info || node.props.overrides?.[info.component.rootId]?.hidden) return null;
  imports.add(info.name);
  const host = [nodeClass(node.id), ...(emit.classes.get(node.id) ?? [])].join(" ");
  const attrs: Jsx["attrs"] = { class: host };
  if (node.anchor && !inside) attrs.id = node.anchor;
  if (info.live && (node.interactions || node.bind)) {
    attrs.root = { code: liveRoot(emit, node) };
  }
  for (const [target, o] of Object.entries(node.props.overrides ?? {})) {
    const props = info.byNode.get(target);
    if (!props) continue;
    if (o.text !== undefined && props.text) {
      const part = emit.doc.nodes[target];
      const rich = part && richText(part, o.text, emit.href);
      attrs[props.text] = rich ? { code: inlineJsx(rich) } : o.text;
    }
    if (o.href !== undefined && props.href) attrs[props.href] = emit.href(o.href);
    if (o.hidden !== undefined && props.hidden) attrs[props.hidden] = { code: String(o.hidden) };
    const part = o.componentId === undefined ? undefined : emit.doc.nodes[target];
    if (part?.type === "instance" && props.content) {
      const other = applyOverride(part, o) as typeof part;
      const call = componentCall(emit, other, imports, inside);
      attrs[props.content] = { code: call ? `(\n${print(call, "  ")}\n)` : "<></>" };
    }
    if (o.assetId !== undefined) {
      if (props.src) {
        const url = emit.assetUrl(o.assetId);
        if (url) attrs[props.src] = url;
      }
      const asset = emit.doc.assets[o.assetId];
      if (props.content && asset?.kind === "vector") {
        attrs[props.content] = { code: inlineVector(emit, target, o.assetId) };
      }
    }
  }
  for (const [slot, ids] of slotContents(emit.doc, node)) {
    const name = info.byNode.get(slot)?.slot;
    if (!name) continue;
    const options = { ...emit.options, ...(inside && { anchors: false }) };
    const roots = emitTree(
      emit,
      (hooks) => ids.flatMap((id) => renderNode(emit.doc, id, options, hooks) ?? []),
      imports,
      inside,
    );
    attrs[name] = { roots };
  }
  return { tag: info.name, attrs, children: [] };
}

/** What an instance adds to the root of its component so that it can be clicked or hidden. */
function liveRoot(emit: Emitter, node: RuneNode): string {
  const el = renderNode(emit.doc, node.id, { mode: "export", live: true, href: emit.href });
  const entries = LIVE_ATTRIBUTES.flatMap((name) => {
    const value = el?.attrs[name];
    if (value === undefined) return [];
    return [`${literal(attrName(name))}: ${REACT_VALUES[name]?.(value).code ?? literal(value)}`];
  });
  return `{ ${entries.join(", ")} }`;
}

function inlineVector(emit: Emitter, nodeId: string, assetId: string): string {
  const node = emit.doc.nodes[nodeId] as RuneNode;
  const doc = {
    ...emit.doc,
    nodes: {
      ...emit.doc.nodes,
      [nodeId]: { ...node, props: { assetId }, hidden: false } as RuneNode,
    },
  };
  const svg = renderNode(doc, nodeId, { mode: "export" })?.children[0];
  if (!svg || typeof svg === "string") return "null";
  const convert = (el: ElementNode): Jsx => toJsx(el, convert);
  // Each call site is its own copy, so its gradient ids must differ from the others.
  const call = emit.inlined++;
  return `(\n${print(convert(svg), "  ").replace(/rg-/g, `rg-c${call}-`)}\n)`;
}

/** Render a tree to JSX, turning nested instances into component calls. */
function emitTree(
  emit: Emitter,
  render: (hooks: RenderHooks) => ElementNode[],
  imports: Set<string>,
  info: ComponentInfo | null,
): Jsx[] {
  const origin = new Map<ElementNode, RuneNode>();
  const calls = new Map<ElementNode, Jsx>();
  const roots = render({
    includeHidden: info !== null,
    replace: (node) => {
      if (node.type !== "instance") return undefined;
      const call = componentCall(emit, node, imports, info);
      if (!call) return undefined;
      const placeholder = element("div");
      calls.set(placeholder, call);
      return placeholder;
    },
    onElement: (node, el) => origin.set(el, node),
  });
  const convert = (el: ElementNode): Jsx => {
    const node = origin.get(el);
    const jsx = calls.get(el) ?? toJsx(el, convert);
    const props = node && info?.byNode.get(node.id);
    if (!node || !props) return jsx;
    if (props.hidden) jsx.when = `!(${props.hidden} ?? ${node.hidden === true})`;
    if (calls.has(el)) {
      if (!props.content) return jsx;
      const own = print({ ...jsx, when: undefined } as unknown as Jsx, "  ");
      return {
        tag: "Fragment",
        attrs: {},
        children: [{ code: `${props.content} ?? (\n${own}\n)` }],
        ...(jsx.when && { when: jsx.when }),
      };
    }
    const fallback = (name: string, value: string) => ({ code: `${name} ?? ${literal(value)}` });
    if (props.slot) {
      jsx.children = [{ unless: props.slot, roots: jsx.children as Contents["roots"] }];
      return jsx;
    }
    // A button's icon may come before its label.
    const at = el.children.findIndex((child) => typeof child === "string");
    const text = el.children[at];
    if (props.text && richText(node, undefined, emit.href)) {
      jsx.children = [{ code: `${props.text} ?? ${inlineJsx(jsx.children)}` }];
    } else if (props.text && typeof text === "string") {
      jsx.children[at] = fallback(props.text, text);
    }
    if (props.href) {
      const current = el.attrs.href;
      if (current !== undefined) jsx.attrs.href = fallback(props.href, current);
      else {
        // A button without a link becomes one when an instance provides an address.
        jsx.tag = `${props.href} ? "a" : "button"`;
        jsx.attrs.href = { code: props.href };
      }
    }
    if (props.src && props.alt) {
      // A cropped or turned picture keeps its `<img>` two levels down, inside its frame.
      let img = el;
      let target = jsx;
      while (img.tag === "span" && typeof img.children[0] === "object") {
        img = img.children[0];
        target = target.children[0] as Jsx;
      }
      if (img.tag === "img") {
        target.attrs.src = fallback(props.src, img.attrs.src ?? "");
        target.attrs.alt = fallback(props.alt, img.attrs.alt ?? "");
      } else {
        const image = `<img className={${literal(el.attrs.class ?? "")}} src={${props.src}} alt={${props.alt} ?? ""} />`;
        const { when: _when, ...rest } = jsx;
        const empty = print({ ...rest, attrs: { ...jsx.attrs } }, "").trim();
        jsx.tag = "Fragment";
        jsx.attrs = {};
        jsx.children = [{ code: `${props.src} ? ${image} : ${empty}` }];
      }
    }
    if (props.content) {
      const inner = jsx.children.map((c) => print(c, "  ")).join("\n");
      jsx.children = [{ code: `${props.content} ?? (<>\n${inner}\n</>)` }];
    }
    return jsx;
  };
  return roots.map(convert);
}

/** A button that may become a link needs a capitalised tag variable. */
function hoistDynamicTags(jsx: Jsx, declarations: string[]): void {
  if (jsx.tag.includes(" ? ")) {
    const name = `Tag${declarations.length}`;
    declarations.push(`  const ${name} = (${jsx.tag}) as ElementType;`);
    jsx.tag = name;
  }
  const visit = (child: Jsx["children"][number]) => {
    if (typeof child === "string" || "code" in child) return;
    if ("roots" in child) child.roots.forEach(visit);
    else hoistDynamicTags(child, declarations);
  };
  jsx.children.forEach(visit);
  Object.values(jsx.attrs).forEach((value) => {
    if (typeof value !== "string" && "roots" in value) visit(value);
  });
}

function moduleSource(imports: string[], declaration: string, roots: Jsx[]): string {
  const declarations: string[] = [];
  for (const root of roots) hoistDynamicTags(root, declarations);
  let body = roots.map((r) => print(r, "      ")).join("\n");
  // Gradient ids must be unique for every rendered copy of a component.
  const gradients = body.includes('{"rg-');
  if (gradients) {
    body = body
      .replace(/\{"(rg-[\w-]+)"\}/g, "{`$1-${uid}`}")
      .replace(/\{"url\(#(rg-[\w-]+)\)"\}/g, "{`url(#$1-${uid})`}");
    declarations.push('  const uid = useId().replace(/\\W/g, "");');
  }
  const types = [
    ...(declaration.includes("ReactNode") ? ["ReactNode"] : []),
    ...(declarations.some((d) => d.includes("ElementType")) ? ["ElementType"] : []),
  ];
  const lines = [
    ...(body.includes("<Fragment") ? ['import { Fragment } from "react";'] : []),
    ...(gradients ? ['import { useId } from "react";'] : []),
    ...(types.length > 0 ? [`import type { ${types.join(", ")} } from "react";`] : []),
    ...imports,
  ];
  return `${lines.join("\n")}${lines.length ? "\n\n" : ""}${declaration.replace(
    "__BODY__",
    `${declarations.length ? `${declarations.join("\n")}\n` : ""}  return (\n    <>\n${body}\n    </>\n  );`,
  )}`;
}

function componentModule(emit: Emitter, info: ComponentInfo): string {
  const imports = new Set<string>();
  const rootId = info.component.rootId;
  const roots = emitTree(
    emit,
    (hooks) => {
      const el = renderNode(emit.doc, rootId, { ...emit.options, anchors: false }, hooks);
      return el ? [el] : [];
    },
    imports,
    info,
  );
  const root = roots[0];
  if (root) {
    const own = typeof root.attrs.class === "string" ? root.attrs.class : "";
    root.attrs.class = { code: `className ? \`${own} \${className}\` : ${literal(own)}` };
    root.attrs.id = { code: "id" };
    if (info.live) root.attrs["..."] = { code: "root" };
  }
  const names = [
    "id",
    "className",
    ...(info.live ? ["root"] : []),
    ...info.props.map((p) => p.name),
  ];
  const type = [
    `export interface ${info.name}Props {`,
    "  id?: string | undefined;",
    "  className?: string | undefined;",
    ...(info.live
      ? [
          "  /** What makes this one copy react to clicks and variables. */",
          "  root?: Record<string, string | number | boolean> | undefined;",
        ]
      : []),
    ...info.props.map((p) => `  ${p.name}?: ${p.type} | undefined;`),
    "}",
  ].join("\n");
  const declaration = `${type}\n\nexport function ${info.name}({\n  ${names.join(",\n  ")},\n}: ${info.name}Props) {\n__BODY__\n}\n`;
  imports.delete(info.name);
  return moduleSource(
    [...imports].sort().map((n) => `import { ${n} } from "./${n}.tsx";`),
    declaration,
    roots,
  );
}

const MOTION_HOOK = `import { useLayoutEffect } from "react";

/** Plays entrance animations as elements scroll into view. Content stays visible without it. */
export function useReveal(key: string): void {
  useLayoutEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    document.documentElement.classList.add("rm");
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("rm-in");
        observer.unobserve(entry.target);
      }
    });
    for (const el of document.querySelectorAll(".rm-e")) observer.observe(el);
    return () => observer.disconnect();
  }, [key]);
}
`;

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export function exportReact(source: RuneDocument, options: ExportReactOptions = {}): ExportResult {
  const doc = composeDocument(source);
  const files: ExportFiles = new Map();
  const warnings: string[] = [];
  // Components nothing uses are still exported, so they need their styles and assets too.
  const extraRoots = Object.values(doc.components ?? {}).map((c) => c.rootId);
  const nodeIds = pageNodeIds(doc, doc.pageOrder, extraRoots);
  const paths = collectAssets(doc, nodeIds, options.assets, "public/", files, warnings);
  const motion = compileMotion(doc, nodeIds, { mode: "export" });
  const slugs = pageFileNames(doc);
  const route = (id: string) => {
    const file = (slugs.get(id) as string).replace(/\.html$/, "");
    return file === "index" ? "#/" : `#/${file}`;
  };
  const drawing = {
    classes: motion.classes,
    assetUrl: (id: string) => (paths.has(id) ? `./${paths.get(id)}` : undefined),
    href: siteHref(doc, (id, suffix) => `${route(id)}${suffix}`, warnings),
  };
  const emit: Emitter = {
    inlined: 0,
    doc,
    components: describeComponents(doc),
    ...drawing,
    options: { ...drawing, mode: "export", live: true },
  };

  const pages = publishedPages(doc);
  const interactive = isInteractive(doc, doc.pageOrder);
  if (interactive) files.set("public/interactions.js", interactionScript(doc));
  files.set(
    "public/styles.css",
    compileStylesheet(doc, doc.pageOrder, {
      mode: "export",
      extraRoots,
      assetUrl: (id) => paths.get(id),
      // A component's hidden parts can be switched on through props.
      shown: new Set([...emit.components.values()].flatMap((c) => [...c.byNode.keys()])),
      bodySelector: (rootId) => `body.${nodeClass(rootId)}`,
      overlays: doc.pageOrder.filter((id) => !pages.includes(id)),
      live: "site",
    }),
  );
  for (const info of emit.components.values()) {
    files.set(`src/components/${info.name}.tsx`, componentModule(emit, info));
  }

  const pageNames = new Set(["app", "react", "fragment"]);
  const routes: {
    name: string;
    path: string;
    rootClass: string;
    title: string;
    anchors: string[];
    dir: string | undefined;
  }[] = [];
  for (const pageId of pages) {
    const page = doc.pages[pageId] as Page;
    const name = unique(`${pascal(page.name, "Page")}Page`, pageNames);
    const imports = new Set<string>();
    const roots = emitTree(
      emit,
      (hooks) => {
        const { children, overlays } = renderPage(doc, pageId, emit.options, hooks);
        return [...children, ...overlays];
      },
      imports,
      null,
    );
    files.set(
      `src/pages/${name}.tsx`,
      moduleSource(
        [...imports].sort().map((n) => `import { ${n} } from "../components/${n}.tsx";`),
        `export function ${name}() {\n__BODY__\n}\n`,
        roots,
      ),
    );
    routes.push({
      name,
      path: route(pageId),
      rootClass: nodeClass(page.rootId),
      title: pageTitle(doc, page),
      dir: pageDirection(doc, page.rootId),
      anchors: pageNodeIds(doc, [pageId]).flatMap((id) =>
        owningComponent(doc, id) === null ? (doc.nodes[id]?.anchor ?? []) : [],
      ),
    });
  }

  const reveal = motion.needsScript;
  const directed = routes.some((r) => r.dir);
  if (reveal) files.set("src/motion.ts", MOTION_HOOK);
  files.set(
    "src/App.tsx",
    `import { useEffect, useState } from "react";
${reveal ? 'import { useReveal } from "./motion.ts";\n' : ""}${routes
  .map((r) => `import { ${r.name} } from "./pages/${r.name}.tsx";`)
  .join("\n")}

const PAGES = [
${routes
  .map(
    (r) =>
      `  { path: ${literal(r.path)}, title: ${literal(r.title)}, rootClass: ${literal(r.rootClass)}, anchors: ${JSON.stringify(r.anchors)}, ${directed ? `dir: ${literal(r.dir ?? "ltr")}, ` : ""}Page: ${r.name} },`,
  )
  .join("\n")}
] as const;

type Route = (typeof PAGES)[number];

interface Location {
  page: Route;
  anchor: string;
}

/** Page routes look like \`#/pricing\` or \`#/pricing#plans\`; a plain \`#plans\` stays on its page. */
function locate(hash: string, current: Route | null): Location {
  if (hash === "" || hash.startsWith("#/")) {
    const [, path = "#/", anchor = ""] = /^(#\\/[^?#]*)(?:\\?[^#]*)?(?:#(.*))?$/.exec(hash) ?? [];
    return { page: PAGES.find((p) => p.path === path) ?? PAGES[0], anchor };
  }
  const anchor = hash.slice(1);
  const has = (p: Route) => (p.anchors as readonly string[]).includes(anchor);
  return { page: current && has(current) ? current : (PAGES.find(has) ?? current ?? PAGES[0]), anchor };
}

export function App() {
  const [location, setLocation] = useState(() => locate(window.location.hash, null));
  const current = location.page;
  useEffect(() => {
    const onChange = () => {
      // A bare "#" (a placeholder link) has an empty hash but is not a request for the home page.
      if (window.location.hash === "" && window.location.href.endsWith("#")) return;
      setLocation((previous) => locate(window.location.hash, previous.page));
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  useEffect(() => {
    document.title = current.title;
    document.body.className = current.rootClass;
${directed ? "    document.documentElement.dir = current.dir;\n" : ""}  }, [current]);
  useEffect(() => {
    const target = location.anchor ? document.getElementById(location.anchor) : null;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
    // Keep the address shareable: "#plans" becomes "#/pricing#plans" without another event.
    if (location.anchor && !window.location.hash.startsWith("#/")) {
      window.history.replaceState(null, "", \`\${location.page.path}#\${location.anchor}\`);
    }
  }, [location]);
${interactive ? '  useEffect(() => {\n    window.dispatchEvent(new Event("rune:page"));\n  }, [current]);\n' : ""}${reveal ? "  useReveal(current.path);\n" : ""}  const { Page } = current;
  return <Page />;
}
`,
  );
  files.set(
    "src/main.tsx",
    `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
`,
  );

  const head = fontLinks(doc, options.googleFonts !== false)
    .map((el) => `    ${serializeElement(el)}\n`)
    .join("");
  const title = serializeElement(element("title", {}, [doc.meta.name]));
  files.set(
    "index.html",
    `<!doctype html>
<html lang="${doc.meta.lang}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    ${title}
${head}    <link rel="stylesheet" href="/styles.css">${interactive ? '\n    <script src="/interactions.js" defer></script>' : ""}
  </head>
  <body>
    <div id="root" style="display:contents"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
  );
  files.set(
    "package.json",
    json({
      name: slugify(doc.meta.name, "rune-site"),
      private: true,
      type: "module",
      scripts: { dev: "vite", build: "tsc --noEmit && vite build", preview: "vite preview" },
      dependencies: { react: "^19.0.0", "react-dom": "^19.0.0" },
      devDependencies: {
        "@types/react": "^19.0.0",
        "@types/react-dom": "^19.0.0",
        typescript: "^5.9.0",
        vite: "^8.0.0",
      },
    }),
  );
  files.set(
    "tsconfig.json",
    json({
      compilerOptions: {
        target: "es2023",
        lib: ["es2023", "dom", "dom.iterable"],
        module: "esnext",
        moduleResolution: "bundler",
        jsx: "react-jsx",
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        allowImportingTsExtensions: true,
      },
      include: ["src"],
    }),
  );
  files.set(
    "vite.config.ts",
    `import { defineConfig } from "vite";

export default defineConfig({ base: "./" });
`,
  );
  return { files, warnings: [...new Set(warnings)] };
}
