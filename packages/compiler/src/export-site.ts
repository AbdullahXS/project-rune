import { type Page, publishedPages, type RuneDocument, type RuneNode } from "@rune/document";
import { type ElementNode, element, serializeElement } from "@rune/graphics";
import { compileStylesheet, nodeClass, pageNodeIds } from "./document-css.ts";
import { composeDocument } from "./editorial/compose.ts";
import { collectAssets, type ExportAsset, type ExportFiles } from "./export-assets.ts";
import { googleFontsHref } from "./fonts.ts";
import { interactionScript, isInteractive, overlaysOf } from "./interactive/live.ts";
import { compileMotion, MOTION_SCRIPT } from "./motion.ts";
import { renderPage, toHtml } from "./render.ts";

export interface ExportSiteOptions {
  assets?: ReadonlyMap<string, ExportAsset> | undefined;
  minify?: boolean | undefined;
  /** Public address of the site. Enables sitemap.xml, canonical links and absolute social images. */
  baseUrl?: string | undefined;
  /** Link Google Fonts (default true). Uploaded fonts are always bundled. */
  googleFonts?: boolean | undefined;
}

export interface ExportResult {
  files: ExportFiles;
  warnings: string[];
}

const isForm = (node: RuneNode | undefined) => node?.type === "frame" && Boolean(node.props.form);

export function pageFileNames(doc: RuneDocument): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  // The home page claims index.html first.
  const order = publishedPages(doc).sort(
    (a, b) => Number(doc.pages[a]?.slug !== "") - Number(doc.pages[b]?.slug !== ""),
  );
  for (const id of order) {
    const slug = doc.pages[id]?.slug || "index";
    let name = `${slug}.html`;
    for (let i = 2; used.has(name); i++) name = `${slug}-${i}.html`;
    used.add(name);
    out.set(id, name);
  }
  return out;
}

/** Site paths such as `/pricing?x#y` mapped through `target`; everything else is left alone. */
export function siteHref(
  doc: RuneDocument,
  target: (pageId: string, suffix: string) => string,
  warnings: string[],
): (href: string) => string {
  const published = new Set(publishedPages(doc));
  // A parent page has no address of its own.
  const bySlug = new Map(
    Object.values(doc.pages).flatMap((p) => (p.role ? [] : [[p.slug, p.id] as const])),
  );
  return (href) => {
    if (!href.startsWith("/")) return href;
    const [, path = "", suffix = ""] = /^\/([^?#]*)(.*)$/.exec(href) ?? [];
    const id = bySlug.get(path.replace(/\/$/, "").replace(/\.html$/, ""));
    const overlay = id !== undefined && !published.has(id);
    if (id && !overlay) return target(id, suffix);
    const message = overlay
      ? `Link "${href}" leads to an overlay; open it with an interaction instead`
      : `Link "${href}" does not match any page`;
    if (!warnings.includes(message)) warnings.push(message);
    return href;
  };
}

export function normalizeBaseUrl(raw: string | undefined, warnings: string[]): string | null {
  if (!raw) return null;
  if (!/^https?:\/\/[^\s<>"'?#]+$/.test(raw)) {
    warnings.push("The site address is not a plain http(s) URL and was ignored");
    return null;
  }
  return raw.endsWith("/") ? raw : `${raw}/`;
}

export const pageTitle = (doc: RuneDocument, page: Page): string =>
  page.seo?.title ??
  doc.meta.seo?.title ??
  (page.slug === "" ? doc.meta.name : `${page.name} – ${doc.meta.name}`);

export function fontLinks(doc: RuneDocument, enabled: boolean): ElementNode[] {
  const fonts = enabled ? googleFontsHref(doc.dna) : null;
  if (!fonts) return [];
  return [
    element("link", { rel: "preconnect", href: "https://fonts.googleapis.com" }),
    element("link", { rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: "" }),
    element("link", { rel: "stylesheet", href: fonts }),
  ];
}

export const minifyCss = (css: string): string => css.replace(/\n+/g, "").replace(/;\}/g, "}");

export function exportSite(source: RuneDocument, options: ExportSiteOptions = {}): ExportResult {
  const doc = composeDocument(source);
  const files: ExportFiles = new Map();
  const warnings: string[] = [];
  const nodeIds = pageNodeIds(doc, doc.pageOrder);
  const paths = collectAssets(doc, nodeIds, options.assets, "", files, warnings);
  const assetUrl = (id: string) => paths.get(id);
  const names = pageFileNames(doc);
  const base = normalizeBaseUrl(options.baseUrl, warnings);
  const href = siteHref(doc, (id, suffix) => `${names.get(id)}${suffix}`, warnings);
  const motion = compileMotion(doc, nodeIds, { mode: "export" });
  const nl = options.minify ? "" : "\n";

  const pages = publishedPages(doc);
  if (nodeIds.some((id) => isForm(doc.nodes[id]))) {
    warnings.push("A contact form only sends on a published page");
  }
  const css = compileStylesheet(doc, doc.pageOrder, {
    mode: "export",
    assetUrl,
    bodySelector: (rootId) => `body.${nodeClass(rootId)}`,
    overlays: doc.pageOrder.filter((id) => !pages.includes(id)),
    live: "site",
  });
  files.set("styles.css", options.minify ? minifyCss(css) : css);

  for (const pageId of pages) {
    const page = doc.pages[pageId] as Page;
    const fileName = names.get(pageId) as string;
    const rendered = renderPage(doc, pageId, {
      mode: "export",
      assetUrl,
      href,
      classes: motion.classes,
      live: true,
    });
    const title = pageTitle(doc, page);
    const description = page.seo?.description ?? doc.meta.seo?.description;
    const url = base ? `${base}${fileName === "index.html" ? "" : fileName}` : null;
    const image = assetUrl(page.seo?.ogImage ?? doc.meta.seo?.ogImage ?? "");
    const meta = (key: "name" | "property", name: string, content: string) =>
      element("meta", { [key]: name, content });
    if (image && !base) warnings.push("Social images need a site address to work when shared");
    const shown = [pageId, ...overlaysOf(doc, pageId)];
    const needsScript = pageNodeIds(doc, shown).some((id) => motion.classes.has(id));
    if (needsScript) files.set("motion.js", MOTION_SCRIPT);
    const interactive = isInteractive(doc, shown);
    if (interactive) files.set("interactions.js", interactionScript(doc));

    const head = [
      element("meta", { charset: "utf-8" }),
      element("meta", { name: "viewport", content: "width=device-width, initial-scale=1" }),
      element("title", {}, [title]),
      ...(description ? [meta("name", "description", description)] : []),
      meta("property", "og:type", "website"),
      meta("property", "og:title", title),
      ...(description ? [meta("property", "og:description", description)] : []),
      ...(url ? [meta("property", "og:url", url)] : []),
      ...(image ? [meta("property", "og:image", `${base ?? ""}${image}`)] : []),
      ...(url ? [element("link", { rel: "canonical", href: url })] : []),
      ...fontLinks(doc, options.googleFonts !== false),
      element("link", { rel: "stylesheet", href: "styles.css" }),
    ].map(serializeElement);
    // Runs before the first paint, so entrance targets never flash.
    if (needsScript) head.push('<script src="motion.js"></script>');
    if (interactive) head.push('<script src="interactions.js" defer></script>');

    files.set(
      fileName,
      [
        "<!doctype html>",
        `<html lang="${doc.meta.lang}"${rendered.dir ? ` dir="${rendered.dir}"` : ""}>`,
        "<head>",
        ...head,
        "</head>",
        `<body class="${rendered.className}">${toHtml([...rendered.children, ...rendered.overlays])}</body>`,
        "</html>",
        "",
      ].join(nl),
    );
  }

  if (base) {
    const urls = pages.map((id) => {
      const name = names.get(id) as string;
      return `<url><loc>${base}${name === "index.html" ? "" : name}</loc></url>`;
    });
    files.set(
      "sitemap.xml",
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("").replaceAll("&", "&amp;")}</urlset>\n`,
    );
  }
  return { files, warnings: [...new Set(warnings)] };
}
