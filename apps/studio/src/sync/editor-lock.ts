/**
 * Which projects are open in an editor, in this window or another tab. An open editor holds its
 * design in memory. Were the stored copy replaced under it, its next save would put the old design
 * back on top of the newer one.
 */
const nameOf = (id: string) => `rune-open:${id}`;
/** Without the Web Locks API only this window is known. */
const open = new Map<string, number>();

/** Resolves once nobody is replacing the stored project. Call the result when the editor closes. */
export function holdOpen(id: string): Promise<() => void> {
  const locks = globalThis.navigator?.locks;
  return new Promise((ready) => {
    if (locks) {
      locks
        .request(nameOf(id), { mode: "shared" }, () => new Promise<void>((done) => ready(done)))
        // A project must open even where the browser refuses locks.
        .catch(() => ready(() => {}));
      return;
    }
    let held = true;
    open.set(id, (open.get(id) ?? 0) + 1);
    ready(() => {
      if (held) open.set(id, (open.get(id) ?? 1) - 1);
      held = false;
    });
  });
}

/** Runs `write` only while no editor has the project open. Returns false when skipped. */
export async function whileNotOpen(write: () => Promise<void>, id: string): Promise<boolean> {
  const locks = globalThis.navigator?.locks;
  if (!locks) {
    if (open.get(id)) return false;
    await write();
    return true;
  }
  return (await locks.request(nameOf(id), { ifAvailable: true }, async (lock) => {
    if (!lock) return false;
    await write();
    return true;
  })) as boolean;
}
