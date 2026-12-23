import type { NodeType } from "@rune/document";

export const SECTION_IDS = [
  "layout",
  "size",
  "spacing",
  "typography",
  "fill",
  "border",
  "effects",
  "position",
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

const CONTAINER: SectionId[] = [
  "layout",
  "size",
  "spacing",
  "fill",
  "border",
  "effects",
  "position",
];

const BY_TYPE: Record<NodeType, SectionId[]> = {
  root: ["layout", "size", "spacing", "fill", "effects"],
  section: CONTAINER,
  frame: CONTAINER,
  text: ["typography", "size", "spacing", "fill", "border", "effects", "position"],
  heading: ["typography", "size", "spacing", "fill", "border", "effects", "position"],
  button: ["typography", "layout", "size", "spacing", "fill", "border", "effects", "position"],
  link: ["typography", "layout", "size", "spacing", "fill", "border", "effects", "position"],
  image: ["size", "spacing", "border", "effects", "position"],
  icon: ["size", "spacing", "fill", "effects", "position"],
  vector: ["size", "spacing", "effects", "position"],
  divider: ["size", "spacing", "fill", "border", "effects"],
  instance: ["size", "spacing", "effects", "position"],
};

export const sectionsFor = (type: NodeType): SectionId[] => BY_TYPE[type];
