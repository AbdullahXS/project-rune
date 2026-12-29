/** How the side panels look: spacing, pictures, open sections. Kept on this device. */
import { useEffect, useRef, useState } from "react";
import { createStore, useStore } from "zustand";

const KEY = "rune.panel-view";

export interface PanelView {
  density: "comfortable" | "compact";
  pages: "pictures" | "names";
  /** Layers show their own colour or picture instead of a general icon. */
  swatches: boolean;
  /** Words the browser does not know are marked while writing on the canvas. */
  spelling: boolean;
  /** Sections of the inspector that were opened or closed by hand. */
  sections: Readonly<Record<string, boolean>>;
}

/** Stored text is untrusted: anything unknown falls back to the default. */
export function readView(text: string | null): PanelView {
  let raw: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(text ?? "{}");
    if (typeof value === "object" && value !== null) raw = value as Record<string, unknown>;
  } catch {}
  const sections = typeof raw.sections === "object" && raw.sections ? raw.sections : {};
  return {
    density: raw.density === "compact" ? "compact" : "comfortable",
    pages: raw.pages === "names" ? "names" : "pictures",
    swatches: raw.swatches !== false,
    spelling: raw.spelling !== false,
    sections: Object.fromEntries(
      Object.entries(sections).filter((e): e is [string, boolean] => typeof e[1] === "boolean"),
    ),
  };
}

const stored = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export const panelView = createStore<PanelView>(() => readView(stored()));
const applyDensity = ({ density }: PanelView) => {
  // On the root, so menus and popovers outside the editor follow too.
  document.documentElement.dataset.density = density;
};
applyDensity(panelView.getState());
panelView.subscribe((state) => {
  applyDensity(state);
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // The choice still holds until the window closes.
  }
});

export const usePanelView = <T>(pick: (view: PanelView) => T): T => useStore(panelView, pick);

export const openSections = (ids: readonly string[], open: boolean) =>
  panelView.setState(({ sections }) => ({
    sections: { ...sections, ...Object.fromEntries(ids.map((id) => [id, open])) },
  }));

/** The sections on screen, so that the strip above them can jump to one. */
export interface ShownSection {
  id: string;
  title: string;
  element: HTMLElement;
}
export const shownSections = createStore<{ list: readonly ShownSection[] }>(() => ({ list: [] }));

export function useShownSection(id: string, title: string) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const entry = { id, title, element };
    shownSections.setState(({ list }) => ({
      list: [...list, entry].sort((a, b) =>
        a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
      ),
    }));
    return () => shownSections.setState(({ list }) => ({ list: list.filter((s) => s !== entry) }));
  }, [id, title]);
  return ref;
}

/** Follows a value once it has stopped changing, for pictures that need not keep up with typing. */
export function useSettled<T>(value: T, ms = 500): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (settled === value) return;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, settled, ms]);
  return settled;
}
