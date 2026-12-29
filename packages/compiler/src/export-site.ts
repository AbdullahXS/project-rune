import {
  inLanguage,
  languagePath,
  languagesOf,
  type Page,
  publishedPages,
  type RuneDocument,
  type RuneNode,
  sayings,
  startPage,
} from "@rune/document";
import { type ElementNode, element, serializeElement } from "@rune/graphics";
import { compileStylesheet, nodeClass, pageNodeIds } from "./document-css.ts";
import { composeDocument } from "./editorial/compose.ts";
import { collectAssets, type ExportAsset, type ExportFiles } from "./export-assets.ts";
import { usedAxes } from "./font-axes.ts";
import { googleFontsHref } from "./fonts.ts";
import {
  hasScreenMoves,
  interactionScript,
  isInteractive,
  overlaysOf,
} from "./interactive/live.ts";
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
  // The page it begins with claims index.html first: the starting screen, or else the home page.
  const first = doc.settings.prototype?.startPageId && startPage(doc);
  const rank = (id: string) => (id === first ? 0 : doc.pages[id]?.slug === "" ? 1 : 2);
  const order = publishedPages(doc).sort((a, b) => rank(a) - rank(b));
  for (const id of order) {
    const slug = id === first ? "index" : doc.pages[id]?.slug || (first ? "home" : "index");
    let name = `${slug}.html`;
    for (let i = 2; used.has(name); i++) name = `${slug}-${i}.html`;
    used.add(name);
    out.set(id, name);
  }
  return out;
}

/** File names in every language: `about.html`, and `de.html` and `de-about.html` in German. */
export function siteFileNames(doc: RuneDocument): Map<string, Map<string, string>> {
  const own = pageFileNames(doc);
  const out = new Map([[doc.meta.lang, own]]);
  const used = new Set(own.values());
  for (const lang of languagesOf(doc).slice(1)) {
    const tag = lang.toLowerCase();
    const names = new Map<string, string>();
    for (const [id, name] of own) {
      const plain = name === "index.html" ? tag : `${tag}-${name.slice(0, -".html".length)}`;
      let next = `${plain}.html`;
      for (let i = 2; used.has(next); i++) next = `${plain}-${i}.html`;
      used.add(next);
      names.set(id, next);
    }
    out.set(lang, names);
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
  const fonts = enabled ? googleFontsHref(doc.dna, usedAxes(doc)) : null;
  if (!fonts) return [];
  return [
    element("link", { rel: "preconnect", href: "https://fonts.googleapis.com" }),
    element("link", { rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: "" }),
    element("link", { rel: "stylesheet", href: fonts }),
  ];
}

export const minifyCss = (css: string): string => css.replace(/\n+/g, "").replace(/;\}/g, "}");

export function exportSite(source: RuneDocument, options: ExportSiteOptions = {}): ExportResult {
  const files: ExportFiles = new Map();
  const warnings: string[] = [];
  const main = composeDocument(source);
  const paths = collectAssets(
    main,
    pageNodeIds(main, main.pageOrder),
    options.assets,
    "",
    files,
    warnings,
  );
  const languages = languagesOf(source);
  const names = siteFileNames(main);
  const base = normalizeBaseUrl(options.baseUrl, warnings);
  const address = (name: string) => `${base}${name === "index.html" ? "" : name}`;
  const nl = options.minify ? "" : "\n";
  const urls: string[] = [];

  for (const lang of languages) {
    const doc = lang === main.meta.lang ? main : composeDocument(inLanguage(source, lang));
    const nodeIds = pageNodeIds(doc, doc.pageOrder);
    const assetUrl = (id: string) => paths.get(id);
    const own = names.get(lang) as Map<string, string>;
    const at = (l: string) =>
      siteHref(doc, (id, suffix) => `${names.get(l)?.get(id)}${suffix}`, warnings);
    const href = (link: string) => {
      // The design itself knows all languages; one of its translations does not.
      const other = languagePath(source, link);
      return other ? at(other.lang)(other.href) : at(lang)(link);
    };
    const missing =
      lang === main.meta.lang
        ? 0
        : sayings(source, lang).filter((s) => s.state === "missing").length;
    if (missing > 0) {
      warnings.push(
        missing === 1
          ? `1 text is not translated into "${lang}"`
          : `${missing} texts are not translated into "${lang}"`,
      );
    }
    const motion = compileMotion(doc, nodeIds, { mode: "export" });
    const pages = publishedPages(doc);
    if (nodeIds.some((id) => isForm(doc.nodes[id]))) {
      warnings.push("A contact form only sends on a published page");
    }
    const compiled = compileStylesheet(doc, doc.pageOrder, {
      mode: "export",
      assetUrl,
      bodySelector: (rootId) => `body.${nodeClass(rootId)}`,
      overlays: doc.pageOrder.filter((id) => !pages.includes(id)),
      live: "site",
    });
    const css = options.minify ? minifyCss(compiled) : compiled;
    // Lines and tables may be set otherwise in another language; mostly they are not.
    const sheet =
      !files.has("styles.css") || files.get("styles.css") === css
        ? "styles.css"
        : `styles-${lang.toLowerCase()}.css`;
    files.set(sheet, css);

    const moves = hasScreenMoves(doc);
    for (const pageId of pages) {
      const page = doc.pages[pageId] as Page;
      const fileName = own.get(pageId) as string;
      const rendered = renderPage(doc, pageId, {
        mode: "export",
        assetUrl,
        href,
        classes: motion.classes,
        live: true,
      });
      const title = pageTitle(doc, page);
      const description = page.seo?.description ?? doc.meta.seo?.description;
      const url = base ? address(fileName) : null;
      if (url) urls.push(url);
      const image = assetUrl(page.seo?.ogImage ?? doc.meta.seo?.ogImage ?? "");
      const meta = (key: "name" | "property", name: string, content: string) =>
        element("meta", { [key]: name, content });
      if (image && !base) warnings.push("Social images need a site address to work when shared");
      const shown = [pageId, ...overlaysOf(doc, pageId)];
      const needsScript = pageNodeIds(doc, shown).some((id) => motion.classes.has(id));
      if (needsScript) files.set("motion.js", MOTION_SCRIPT);
      const interactive = moves || isInteractive(doc, shown);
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
        ...(languages.length > 1
          ? languages.map((l) => {
              const name = names.get(l)?.get(pageId) as string;
              return element("link", {
                rel: "alternate",
                hreflang: l,
                href: base ? address(name) : name,
              });
            })
          : []),
        ...fontLinks(doc, options.googleFonts !== false),
        element("link", { rel: "stylesheet", href: sheet }),
      ].map(serializeElement);
      // Runs before the first paint, so entrance targets never flash.
      if (needsScript) head.push('<script src="motion.js"></script>');
      // A transition has to be ready before the page is first drawn.
      if (interactive) head.push(`<script src="interactions.js"${moves ? "" : " defer"}></script>`);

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
  }

  if (base) {
    const list = urls.map((url) => `<url><loc>${url}</loc></url>`).join("");
    files.set(
      "sitemap.xml",
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${list.replaceAll("&", "&amp;")}</urlset>\n`,
    );
  }
  return { files, warnings: [...new Set(warnings)] };
}
