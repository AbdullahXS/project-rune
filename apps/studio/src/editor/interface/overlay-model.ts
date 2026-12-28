import {
  createId,
  type Operation,
  type Overlay,
  type OverlayPosition,
  outputPages,
  type RuneDocument,
} from "@rune/document";
import { backgroundToken } from "../../features/projects/artboards.ts";
import { freeName, freeSlug } from "../pages/page-commands.ts";
import { op } from "./ops.ts";

export const POSITIONS: { value: OverlayPosition; label: string }[] = [
  { value: "centre", label: "Centre" },
  { value: "trigger", label: "Below what was clicked" },
  { value: "top", label: "Top" },
  { value: "right", label: "Right" },
  { value: "bottom", label: "Bottom" },
  { value: "left", label: "Left" },
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

export const NEW_OVERLAY: Overlay = {
  position: "centre",
  backdrop: { color: "#000000", opacity: 0.5 },
};

/** A new page that is an overlay, with something in it to change. */
export function addOverlay(doc: RuneDocument): { pageId: string; ops: Operation[] } {
  const pageId = createId("p");
  const rootId = createId("n");
  const name = freeName(doc, "Overlay");
  const sized = doc.meta.kind !== "website";
  const artboard = { width: 320, height: 240 };
  return {
    pageId,
    ops: [
      op("page.add", {
        pageId,
        rootId,
        name,
        slug: freeSlug(doc, name),
        ...(sized && { artboard }),
      }),
      op("page.setOverlay", { pageId, overlay: NEW_OVERLAY }),
      op("node.insert", {
        parentId: rootId,
        node: {
          type: "section",
          style: {
            base: {
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              gap: 16,
              paddingTop: 24,
              paddingRight: 24,
              paddingBottom: 24,
              paddingLeft: 24,
              ...(sized && {
                ...artboard,
                backgroundColor: { token: `color.${backgroundToken(doc)}` },
              }),
            },
          },
          children: [
            { type: "heading", props: { text: name, level: 2 } },
            {
              type: "button",
              props: { label: "Close" },
              interactions: { click: [{ actions: [{ do: "close" }] }] },
            },
          ],
        },
      }),
    ],
  };
}

/** The home page cannot be an overlay: a site needs something to open them from. */
export const canBeOverlay = (doc: RuneDocument, pageId: string): boolean =>
  doc.pages[pageId]?.slug !== "" && !doc.pages[pageId]?.role && outputPages(doc).length > 1;
