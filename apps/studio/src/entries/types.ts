/**
 * What a track adds to the shared places of the app, in its own file `entries/<track>.ts`.
 *
 * The files are read when the app starts, so they only name and describe: screens come through
 * `lazy(() => import(…))`, and `run` imports what it needs. Ids are unique in the whole app.
 */
import type { RuneDocument, RuneNode } from "@rune/document";
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { EditorStore } from "../store/editor-store.ts";
import type { WorkspaceId } from "../workspaces/registry.ts";

export type EntryMenu =
  "rune" | "file" | "edit" | "view" | "insert" | "arrange" | "window" | "help";

/** In the command menu, and in the menu bar when it names a menu. */
export interface EntryCommand {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Its keys as they are written, for example `Ctrl+F`. */
  hint?: string;
  menu?: EntryMenu;
  /** Heading in the command menu. */
  group?: string;
  /** Where it can be used: on a page (as usual), in a film, or in both. Elsewhere it is grey. */
  in?: "page" | "film" | "both";
  /** Not listed at all while this is false. */
  shown?(store: EditorStore): boolean;
  /** Grey while this is false. */
  enabled?(store: EditorStore): boolean;
  /** For what is switched on and off. */
  checked?(store: EditorStore): boolean;
  run(store: EditorStore): void;
}

/** A part of the Settings window, under its own heading. */
export interface EntrySettings {
  id: string;
  title: string;
  Component: ComponentType<{ onClose: () => void }>;
}

/**
 * On the start page: beside the projects, or under "More" where there is no room for that. Does
 * something, or opens a dialog. The projects are read again afterwards.
 */
export interface EntryStart {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Only under "More". */
  small?: boolean;
  run?(): void | Promise<void>;
  Dialog?: ComponentType<{ onClose: () => void }>;
}

/** Another way to begin in New project: takes the place of the templates and hands over a design. */
export interface EntryNewProject {
  id: string;
  label: string;
  icon: LucideIcon;
  suits?(workspace: WorkspaceId): boolean;
  /** What is chosen is shown as the preview and becomes the project; null while nothing is. */
  Component: ComponentType<{
    workspace: WorkspaceId;
    onChosen: (doc: RuneDocument | null) => void;
  }>;
}

/** A library in the Insert window. */
export interface EntryInsert {
  id: string;
  label: string;
  suits?(workspace: WorkspaceId): boolean;
  /** `query`: what is typed into the search field, trimmed. */
  Component: ComponentType<{ query: string; onDone: () => void }>;
}

/** A drawer of the editor, or a dialog. Opened by its button or `openPanel(id)`. */
export interface EntryPanel {
  id: string;
  title: string;
  icon?: LucideIcon;
  Component: ComponentType<{ onClose: () => void }>;
  badge?: ComponentType | undefined;
  /** Draws its own dialog over the whole window instead of a drawer. */
  full?: boolean;
  /** Works while a film is open as well; it must be `full` then. */
  film?: boolean;
  /** No button and no menu item: only commands open it. */
  quiet?: boolean;
  /** Not there at all while this is false. */
  shown?(): boolean;
}

/** A section of the inspector. */
export interface EntryInspector {
  id: string;
  applies(node: RuneNode): boolean;
  Component: ComponentType<{ node: RuneNode }>;
}

/** A screen of its own, under its part of the address. */
export interface EntryScreen {
  /** For example `#/assets`. */
  prefix: string;
  Component: ComponentType<{ path: string }>;
}

/** A place on the ruler of a film. */
export interface TimelineMark {
  id: string;
  /** Seconds. With `end` it is a stretch. */
  start: number;
  end?: number;
  label: string;
  /** After the film has gone to that place. */
  open?(): void;
}

export interface EntryMarks {
  id: string;
  /** Calls `show` with all marks, now and after each change, until the returned function runs. */
  watch(
    film: { store: EditorStore; compositionId: string },
    show: (marks: readonly TimelineMark[]) => void,
  ): () => void;
}

export interface TrackEntry {
  commands?: EntryCommand[];
  settings?: EntrySettings[];
  start?: EntryStart[];
  newProject?: EntryNewProject[];
  insert?: EntryInsert[];
  panels?: EntryPanel[];
  inspector?: EntryInspector[];
  screens?: EntryScreen[];
  marks?: EntryMarks[];
  /** Runs once when the app starts, after the first screen is asked for. */
  begin?: (() => void | Promise<void>)[];
}
