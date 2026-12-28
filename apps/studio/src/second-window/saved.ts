/** What the second window held and where it stood, per workspace, on this device. */

/** The panels that can stand in the second window. */
export const ITEMS = ["layers", "inspector", "preview", "timeline"] as const;
export type Item = (typeof ITEMS)[number];
export const ITEM_NAMES: Record<Item, string> = {
  layers: "Layers",
  inspector: "Inspector",
  preview: "Preview",
  timeline: "Timeline",
};

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Saved {
  /** Whether the window was open when last seen: it then opens again with the project. */
  open: boolean;
  items: Item[];
  rect: Rect | null;
}

const KEY = "rune.second-window";
export const nothing = (): Saved => ({ open: false, items: [], rect: null });

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const whole = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 100_000 ? Math.round(v) : null;

function readRect(raw: unknown): Rect | null {
  if (!isObject(raw)) return null;
  const [x, y, width, height] = [raw.x, raw.y, raw.width, raw.height].map(whole);
  if (x == null || y == null || !width || !height || width < 0 || height < 0) return null;
  return { x, y, width, height };
}

/** Stored text is untrusted: anything unknown is left out. */
export function readSaved(text: string | null): Record<string, Saved> {
  let raw: unknown;
  try {
    raw = JSON.parse(text ?? "{}");
  } catch {}
  if (!isObject(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw)
      .slice(0, 100)
      .map(([id, value]) => {
        const v = isObject(value) ? value : {};
        const items = Array.isArray(v.items) ? v.items : [];
        return [
          id,
          {
            open: v.open === true,
            items: ITEMS.filter((i) => items.includes(i)),
            rect: readRect(v.rect),
          },
        ];
      }),
  );
}

const all = (): Record<string, Saved> => {
  try {
    return readSaved(localStorage.getItem(KEY));
  } catch {
    return {};
  }
};

export const savedFor = (workspace: string): Saved => all()[workspace] ?? nothing();

export function save(workspace: string, change: Partial<Saved>): void {
  const spaces = all();
  spaces[workspace] = { ...(spaces[workspace] ?? nothing()), ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(spaces));
  } catch {
    // Not remembered, but it applies until the window closes.
  }
}

export interface ScreenArea {
  left: number;
  top: number;
  width: number;
  height: number;
  /** There is more than one monitor. */
  extended: boolean;
}

const USUAL = { width: 960, height: 720 };

/**
 * Where to open the window. A page only learns about the screen it is on: with a single screen the
 * window is brought inside it, so a monitor that has gone leaves nothing off it. With several, the
 * remembered place is asked for; the browser and the Windows app (panels.rs) both refuse a place
 * that is on none of them.
 */
export function placeWindow(rect: Rect | null, screen: ScreenArea): Rect {
  const width = Math.min(rect?.width ?? USUAL.width, screen.width);
  const height = Math.min(rect?.height ?? USUAL.height, screen.height);
  if (rect && screen.extended) return rect;
  const within = (at: number, from: number, room: number) =>
    Math.round(Math.min(from + room, Math.max(from, at)));
  return {
    x: within(
      rect?.x ?? screen.left + (screen.width - width) / 2,
      screen.left,
      screen.width - width,
    ),
    y: within(
      rect?.y ?? screen.top + (screen.height - height) / 2,
      screen.top,
      screen.height - height,
    ),
    width,
    height,
  };
}
