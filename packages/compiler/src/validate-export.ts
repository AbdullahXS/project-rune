import type { ExportFiles } from "./export-assets.ts";

export interface ExportProblem {
  file: string;
  message: string;
}

const VOID = new Set(["area", "base", "br", "col", "hr", "img", "input", "link", "meta", "source"]);

/** Resolve a relative reference against the referring file. Null when it escapes the root. */
function resolve(from: string, ref: string): string | null {
  const parts = ref.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of ref.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.pop() === undefined) return null;
    } else parts.push(part);
  }
  return parts.join("/");
}

const decode = (s: string) => s.replaceAll("&amp;", "&");

function htmlProblems(text: string): string[] {
  const out: string[] = [];
  const stack: string[] = [];
  const body = text.replace(/<!doctype html>/i, "");
  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s"'<>/=]+(?:="[^"<>]*")?)*)\s*(\/?)>|</g;
  for (const match of body.matchAll(tag)) {
    const [all, closing, name, , selfClosing] = match;
    if (all === "<") {
      out.push("Malformed markup");
      break;
    }
    const lower = (name as string).toLowerCase();
    if (closing) {
      if (stack.pop() !== lower) {
        out.push(`Unbalanced </${lower}>`);
        break;
      }
    } else if (!selfClosing && !VOID.has(lower)) stack.push(lower);
  }
  if (out.length === 0 && stack.length > 0) out.push(`Unclosed <${stack.at(-1)}>`);
  if (/<[^>]*\son[a-z]+=/i.test(text)) out.push("Inline event handler");
  if (/<[^>]*(?:href|src)="\s*javascript:/i.test(text)) out.push("javascript: URL");
  return out;
}

/** Structural checks on exported files: no editor attributes, no dangling references, sound HTML. */
export function validateExport(files: ExportFiles): { ok: boolean; problems: ExportProblem[] } {
  const problems: ExportProblem[] = [];
  // Vite serves `public/` from the root.
  const exists = (path: string | null) =>
    path !== null && (files.has(path) || files.has(`public/${path}`));
  for (const [file, content] of files) {
    if (typeof content !== "string") continue;
    const add = (message: string) => problems.push({ file, message });
    if (/data-rune-/.test(content)) add("Editor attributes were left in the export");
    const refs: string[] = [];
    // Paths in a public stylesheet or in components resolve from the site root.
    let from = file.startsWith("public/") ? file.slice("public/".length) : file;
    if (file.endsWith(".html")) {
      for (const message of htmlProblems(content)) add(message);
      for (const tag of content.matchAll(/<[a-z][^>]*>/gi)) {
        for (const m of tag[0].matchAll(/\s(?:href|src)="([^"]*)"/g)) refs.push(decode(m[1] ?? ""));
      }
    } else if (file.endsWith(".css")) {
      for (const m of content.matchAll(/url\("([^"]*)"\)/g)) refs.push(m[1] ?? "");
    } else if (file.endsWith(".tsx") || file.endsWith(".ts")) {
      for (const m of content.matchAll(/\bfrom "(\.[^"]+)"/g)) {
        if (!exists(resolve(file, m[1] ?? ""))) add(`Missing module ${m[1]}`);
      }
      for (const m of content.matchAll(/["'](\.\/assets\/[^"']+)["']/g)) refs.push(m[1] ?? "");
      from = "index.html";
    }
    for (const ref of refs) {
      // External, in-page and site-route references are not files in the export.
      if (ref === "" || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref)) continue;
      const path = ref.split(/[?#]/)[0] as string;
      // A site path left in HTML points at a page that does not exist.
      if (!exists(resolve(from, path))) add(`Missing file ${ref}`);
    }
  }
  return { ok: problems.length === 0, problems };
}
