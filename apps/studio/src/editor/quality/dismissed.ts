/** Suggestions a person has turned down, per design, kept on this device. */
import { createStore } from "zustand/vanilla";

const KEY = "rune.dismissed";
const DESIGNS = 50;
const PER_DESIGN = 200;

type Dismissed = Readonly<Record<string, readonly string[]>>;

/** Stored text is untrusted: anything that is not lists of strings is left out. */
export function readDismissed(text: string | null): Dismissed {
  try {
    const value: unknown = JSON.parse(text ?? "{}");
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value)
        .slice(-DESIGNS)
        .flatMap(([doc, ids]) =>
          Array.isArray(ids)
            ? [[doc, ids.filter((id) => typeof id === "string").slice(-PER_DESIGN)]]
            : [],
        ),
    );
  } catch {
    return {};
  }
}

const stored = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export const dismissed = createStore<{ designs: Dismissed }>(() => ({
  designs: readDismissed(stored()),
}));

export function dismiss(docId: string, suggestionId: string) {
  const { [docId]: mine = [], ...others } = dismissed.getState().designs;
  const designs = readDismissed(JSON.stringify({ ...others, [docId]: [...mine, suggestionId] }));
  dismissed.setState({ designs });
  try {
    localStorage.setItem(KEY, JSON.stringify(designs));
  } catch {
    // Still hidden until the window closes.
  }
}
