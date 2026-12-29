/** Copies of projects somebody may see but not change: which one belongs to which. */
const COPIES = "rune.viewCopies";
type Copies = Record<string, { localId: string; revision: number }>;

export const readCopies = (): Copies => {
  try {
    return JSON.parse(localStorage.getItem(COPIES) ?? "{}") as Copies;
  } catch {
    return {};
  }
};

export const keepCopy = (remoteId: string, copy: Copies[string]) =>
  localStorage.setItem(COPIES, JSON.stringify({ ...readCopies(), [remoteId]: copy }));

export const viewedFrom = (localId: string): string | null =>
  Object.entries(readCopies()).find(([, copy]) => copy.localId === localId)?.[0] ?? null;
