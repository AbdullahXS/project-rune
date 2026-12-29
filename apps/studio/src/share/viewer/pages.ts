/**
 * What a viewer draws: pages that cannot run anything. The team sees them made from the project;
 * somebody outside gets them ready-made, with nothing in them that is not shown (ADR-0043).
 */

/** Website pages have no fixed size; they are reviewed at one desktop width so pins stay put. */
export const REVIEW_WIDTH = 1280;

export interface DesignPage {
  id: string;
  name: string;
  width: number;
  height: number;
  /** A frame of that size. Otherwise the page is as long as its content. */
  fixed: boolean;
}

export interface Design {
  pages: DesignPage[];
  html: (pageId: string) => string;
}

/** A design with the object URLs it needs. `close` gives them back. */
export interface Opened {
  design: Design;
  close: () => void;
}

export interface ClientPage extends DesignPage {
  dir: "" | "ltr" | "rtl";
  /** Classes of its body. */
  root: string;
  fonts: { family: string; weights: number[] }[];
  css: string;
  /** Its files are named `rune:…`. */
  html: string;
}

const POLICY = [
  "default-src 'none'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com data: blob:",
  "img-src data: blob:",
].join("; ");

export const frameHtml = (page: {
  fonts: string | null;
  css: string;
  root: string;
  dir?: string | undefined;
  lang?: string | undefined;
  html: string;
}): string =>
  [
    `<!doctype html><html${page.lang ? ` lang="${page.lang}"` : ""}><head><meta charset='utf-8'>`,
    `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
    page.fonts ? `<link rel="stylesheet" href="${page.fonts.replaceAll("&", "&amp;")}">` : "",
    `<style>${page.css}`,
    "\nhtml{height:auto;overflow:hidden}body{min-height:0;margin:0}</style></head>",
    `<body class="${page.root}"${page.dir ? ` dir="${page.dir}"` : ""}>${page.html}</body></html>`,
  ].join("");

/** The same address the compiler makes, which is not part of the client's page. */
export function fontsHref(fonts: ClientPage["fonts"]): string | null {
  if (fonts.length === 0) return null;
  const families = [...fonts]
    .sort((a, b) => (a.family < b.family ? -1 : 1))
    .map((f) => {
      const weights = [...new Set(f.weights)].sort((a, b) => a - b);
      return `family=${f.family.replaceAll(" ", "+")}:wght@${weights.join(";")}`;
    });
  return `https://fonts.googleapis.com/css2?${families.join("&")}&display=swap`;
}

const NAMED = /rune:(f\d{1,5}\.[a-z0-9]{2,5})/g;

export async function openPages(
  pages: readonly ClientPage[],
  fetchFile: (name: string) => Promise<Blob | null>,
): Promise<Opened> {
  const names = new Set(
    pages.flatMap((p) => [...`${p.html}${p.css}`.matchAll(NAMED)].map((m) => m[1] as string)),
  );
  const urls = new Map<string, string>();
  await Promise.all(
    [...names].map(async (name) => {
      const file = await fetchFile(name).catch(() => null);
      if (file) urls.set(name, URL.createObjectURL(file));
    }),
  );
  const filled = (text: string) => text.replaceAll(NAMED, (_, name) => urls.get(name) ?? "data:,");
  return {
    design: {
      pages: pages.map(({ id, name, width, height, fixed }) => ({
        id,
        name,
        width,
        height,
        fixed,
      })),
      html: (id) => {
        const page = pages.find((p) => p.id === id);
        if (!page) return "";
        const { fonts, css, root, dir, html } = page;
        return frameHtml({
          fonts: fontsHref(fonts),
          css: filled(css),
          root,
          dir,
          html: filled(html),
        });
      },
    },
    close: () => {
      for (const url of urls.values()) URL.revokeObjectURL(url);
    },
  };
}
