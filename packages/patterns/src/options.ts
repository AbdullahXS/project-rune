import type { CatalogEntry, FrameInfo } from "./catalog.ts";
import type { LookOptions } from "./theme.ts";

export interface ProjectOptions extends LookOptions {
  name: string;
  /** Device or artboard size. Templates have a sensible default. */
  size?: { width: number; height: number } | undefined;
  /** Frame keys to include. Empty or absent means all of them. */
  include?: readonly string[] | undefined;
  now?: string | undefined;
}

export interface PlannedFrame extends FrameInfo {
  /** Page slug: "" for the first included frame. */
  slug: string;
}

/** The frames that will be created, in the template's order. */
export function planFrames(entry: CatalogEntry, include?: readonly string[]): PlannedFrame[] {
  const wanted = include?.length ? entry.frames.filter((f) => include.includes(f.key)) : [];
  return (wanted.length ? wanted : entry.frames).map((f, i) => ({
    ...f,
    slug: i === 0 ? "" : f.key,
  }));
}
