/**
 * One `<style>` element per rendered node inside the frame, so editing one node re-parses one
 * rule set, not the whole page. Reference counted because component nodes render many times.
 */
export class NodeStyles {
  private entries = new Map<string, { el: HTMLStyleElement; count: number }>();
  private readonly doc: Document;
  constructor(doc: Document) {
    this.doc = doc;
  }

  acquire(id: string): () => void {
    let entry = this.entries.get(id);
    if (!entry) {
      const el = this.doc.createElement("style");
      el.dataset.node = id;
      this.doc.head.append(el);
      entry = { el, count: 0 };
      this.entries.set(id, entry);
    }
    entry.count++;
    return () => {
      const current = this.entries.get(id);
      if (!current || --current.count > 0) return;
      current.el.remove();
      this.entries.delete(id);
    };
  }

  /** Moves a node's rules behind all others. */
  raise(id: string): void {
    const el = this.entries.get(id)?.el;
    if (el && el !== this.doc.head.lastElementChild) this.doc.head.append(el);
  }

  set(id: string, css: string): void {
    const el = this.entries.get(id)?.el;
    if (el && el.textContent !== css) el.textContent = css;
  }
}
