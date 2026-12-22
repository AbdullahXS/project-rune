import { createId, type IdFactory } from "./ids.ts";
import type { VisualDNA } from "./schema/dna.ts";
import { CURRENT_SCHEMA_VERSION, type RuneDocument } from "./schema/document.ts";
import type { RuneNode } from "./schema/nodes.ts";

/** Neutral, accessible starting identity. AI generation replaces it with a project-specific DNA. */
export function defaultDNA(): VisualDNA {
  return {
    color: {
      bg: { value: "#FFFFFF", role: "bg" },
      surface: { value: "#F4F5F7", role: "surface" },
      text: { value: "#101217", role: "text" },
      muted: { value: "#5A6270", role: "muted" },
      accent: { value: "#3D5AFE", role: "accent" },
      onAccent: { value: "#FFFFFF", role: "on-accent" },
      border: { value: "#E2E5EA", role: "border" },
    },
    space: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48, xxxl: 64, huge: 96 },
    radius: { none: 0, sm: 6, md: 10, lg: 16, full: 9999 },
    shadow: {
      sm: [{ x: 0, y: 1, blur: 2, spread: 0, color: "#1012170F" }],
      md: [{ x: 0, y: 4, blur: 12, spread: 0, color: "#1012171A" }],
      lg: [{ x: 0, y: 12, blur: 32, spread: -4, color: "#10121726" }],
    },
    font: {
      display: { family: "Inter", source: "google", weights: [600, 700], fallback: "sans-serif" },
      body: { family: "Inter", source: "google", weights: [400, 500, 600], fallback: "sans-serif" },
      mono: { family: "JetBrains Mono", source: "google", weights: [400], fallback: "monospace" },
    },
    text: {
      display: { font: "display", size: 64, lineHeight: 1.05, weight: 700, letterSpacing: -0.02 },
      h1: { font: "display", size: 48, lineHeight: 1.1, weight: 700, letterSpacing: -0.015 },
      h2: { font: "display", size: 36, lineHeight: 1.15, weight: 700, letterSpacing: -0.01 },
      h3: { font: "display", size: 24, lineHeight: 1.25, weight: 600 },
      body: { font: "body", size: 17, lineHeight: 1.6, weight: 400 },
      small: { font: "body", size: 14, lineHeight: 1.5, weight: 400 },
      label: {
        font: "body",
        size: 13,
        lineHeight: 1.4,
        weight: 600,
        letterSpacing: 0.04,
        transform: "uppercase",
      },
    },
    duration: { fast: 150, base: 300, slow: 600 },
    easing: { standard: [0.2, 0, 0, 1], out: [0.16, 1, 0.3, 1], inOut: [0.65, 0, 0.35, 1] },
    motion: { intensity: "subtle" },
    illustration: {
      style: "clean geometric shapes with flat fills",
      strokeWidth: 2,
      cornerStyle: "rounded",
      palette: [{ token: "color.accent" }, { token: "color.text" }, { token: "color.surface" }],
    },
    icons: { style: "outline", strokeWidth: 1.75 },
    layout: { maxWidth: 1200, gutter: 24, sectionPadding: { desktop: 96, tablet: 72, mobile: 56 } },
  };
}

export interface CreateDocumentOptions {
  name: string;
  kind?: RuneDocument["meta"]["kind"];
  lang?: string;
  now?: string;
  ids?: IdFactory;
  dna?: VisualDNA;
}

/** A valid empty project: one "Home" page with an empty root. */
export function createDocument(options: CreateDocumentOptions): RuneDocument {
  const ids = options.ids ?? createId;
  const now = options.now ?? new Date().toISOString();
  const pageId = ids("p");
  const rootId = ids("n");
  const root: RuneNode = {
    id: rootId,
    type: "root",
    parentId: null,
    children: [],
    props: {},
    style: { base: {} },
  };
  return {
    format: "rune",
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: ids("d"),
    meta: {
      name: options.name,
      kind: options.kind ?? "website",
      lang: options.lang ?? "en",
      createdAt: now,
      updatedAt: now,
    },
    settings: { breakpoints: { tablet: 1024, mobile: 640 } },
    dna: options.dna ?? defaultDNA(),
    pages: { [pageId]: { id: pageId, name: "Home", slug: "", rootId } },
    pageOrder: [pageId],
    nodes: { [rootId]: root },
    assets: {},
  };
}
