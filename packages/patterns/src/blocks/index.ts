/** Parts made for one kind of work, each file for its own. */
import type { BlockDefinition } from "../block-kit.ts";
import { ADS_PARTS } from "./ads.ts";
import { DOCUMENT_PARTS } from "./document.ts";
import { EMAIL_PARTS } from "./email.ts";
import { ILLUSTRATION_PARTS } from "./illustration.ts";
import { LOGO_PARTS } from "./logo.ts";
import { PACKAGING_PARTS } from "./packaging.ts";
import { PATTERN_PARTS } from "./pattern.ts";
import { PHOTO_PARTS } from "./photo.ts";
import { PRESENTATION_PARTS } from "./presentation.ts";
import { PRINT_PARTS } from "./print.ts";
import { SOCIAL_PARTS } from "./social.ts";

export const WORK_BLOCKS: readonly BlockDefinition[] = [
  ...EMAIL_PARTS,
  ...LOGO_PARTS,
  ...SOCIAL_PARTS,
  ...ADS_PARTS,
  ...PHOTO_PARTS,
  ...ILLUSTRATION_PARTS,
  ...PATTERN_PARTS,
  ...PRESENTATION_PARTS,
  ...PRINT_PARTS,
  ...DOCUMENT_PARTS,
  ...PACKAGING_PARTS,
];
