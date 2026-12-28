/**
 * One open technical drawing: its pictures and search trees, and the way changes get into the
 * project. Each change is one step of the history and holds only what it touched.
 */
import type {
  DraftEntity,
  Drafting,
  DraftRule,
  DraftSheet,
  Operation,
  RuneDocument,
  VectorAsset,
} from "@rune/document";
import {
  applied,
  artOf,
  Book,
  type Change,
  isShape,
  kept,
  lengthOf,
  liveRules,
  needs,
  pxPerReal,
  Snapper,
  settle,
  Walls,
} from "@rune/drafting";
import type { EditorStore } from "../../store/editor-store.ts";

type SheetPatch = Partial<DraftSheet>;

export const sheetOf = ({ entities: _, ...sheet }: Drafting): DraftSheet => sheet;

/** Artwork this far from its zero point, in pixels, gets a new one. */
const FAR = 2e5;
/** The largest artwork a project can hold, with room to spare. */
const WIDEST = 9e5;
/** The largest element a page can hold, with room to spare. */
const MOST_ON_PAGE = 9000;

/**
 * Operations that keep the elements showing this drawing at the same enlargement and place. `by` is
 * how far the zero point of the artwork moved, in pixels.
 */
export function resizeOps(
  nodes: RuneDocument["nodes"],
  asset: VectorAsset,
  next: VectorAsset["viewBox"],
  by: readonly [number, number] = [0, 0],
): Operation[] {
  const [x, y, w, h] = asset.viewBox;
  if (next.every((n, i) => n === asset.viewBox[i])) return [];
  return Object.values(nodes).flatMap((node): Operation[] => {
    if (node.type !== "vector" || node.props.assetId !== asset.id) return [];
    const base = node.style.base as Record<string, unknown>;
    if (typeof base.width !== "number" || typeof base.height !== "number") return [];
    const k = Math.min(
      base.width / (w || 1),
      base.height / (h || 1),
      MOST_ON_PAGE / Math.max(next[2], next[3]),
    );
    const r = (n: number) => Math.round(n * 100) / 100;
    const set: Record<string, number> = { width: r(next[2] * k), height: r(next[3] * k) };
    if (typeof base.left === "number") set.left = r(base.left + (next[0] + by[0] - x) * k);
    if (typeof base.top === "number") set.top = r(base.top + (next[1] + by[1] - y) * k);
    return [
      { type: "node.updateStyle", params: { nodeId: node.id, target: "base", set, unset: [] } },
    ];
  });
}

export class DraftSession {
  readonly book: Book;
  private trees: { of: Drafting; snapper: Snapper; walls?: Walls } | null = null;
  private readonly store: EditorStore;
  readonly assetId: string;
  /** Told whenever pictures changed. */
  onChange: () => void = () => {};
  /** Told why a change was not made. */
  onRefuse: (why: string) => void = () => {};

  constructor(store: EditorStore, assetId: string, drafting: Drafting) {
    this.store = store;
    this.assetId = assetId;
    this.book = new Book(drafting);
  }
  get asset(): VectorAsset | null {
    const asset = this.store.getState().doc.assets[this.assetId];
    return asset?.kind === "vector" && asset.drafting ? asset : null;
  }
  /** The drawing as stored, without a drag that is still going on. */
  get stored(): Drafting {
    return this.asset?.drafting ?? this.book.drafting;
  }
  /** Shows another state, such as one from the history or a drag before it is done. */
  show(d: Drafting) {
    if (d === this.book.drafting) return;
    this.book.update(d);
    this.onChange();
  }
  /** Finds points on the stored drawing; a drag does not catch on itself. */
  get snapper(): Snapper {
    return this.treesNow().snapper;
  }
  get walls(): Walls {
    const trees = this.treesNow();
    const { entities, layers } = trees.of;
    const hidden = new Set(layers.filter((l) => l.hidden).map((l) => l.id));
    trees.walls ??= new Walls(Object.values(entities).filter((e) => !hidden.has(e.layer)));
    return trees.walls;
  }
  private treesNow() {
    const of = this.stored;
    if (this.trees?.of.entities !== of.entities || this.trees.of.layers !== of.layers) {
      this.trees = { of, snapper: new Snapper(of) };
    }
    return this.trees;
  }

  /** Whether everything an entity holds on to is there. */
  canStand(e: DraftEntity, known: ReadonlySet<string>): boolean {
    return needs(e).every((id) => known.has(id));
  }

  /** What the drawing would be with a change, for showing it before it is made. */
  with(change: Change, sheet?: SheetPatch): Drafting {
    const d = this.stored;
    const entities = applied(d.entities, change);
    // Rules follow a drag as it goes, as long as that keeps up with the hand.
    if (!d.rules?.length || d.rules.length > 300) return { ...d, ...sheet, entities };
    const more = kept(entities, d.rules, new Set(change.set.map((e) => e.id))) ?? [];
    return { ...d, ...sheet, entities: applied(entities, { set: more, remove: [] }) };
  }

  /**
   * Stores a change. `cut` finds new holds for dimensions whose shapes were cut or joined; `resize`
   * is a new size typed on purpose, which a rule about that size takes over.
   */
  commit(
    label: string,
    change: Change,
    options: { sheet?: SheetPatch; cut?: boolean; key?: string; resize?: boolean } = {},
  ): boolean {
    const asset = this.asset;
    if (!asset?.drafting) return false;
    const before = asset.drafting;
    let { set, remove } = change;
    let rules: DraftRule[] | undefined = options.sheet?.rules ?? before.rules;
    if (options.cut) {
      const settled = settle(before, change);
      ({ set, remove } = settled);
      rules = settled.rules ?? rules;
    }
    remove = [...new Set(remove)].filter((id) => Object.hasOwn(before.entities, id));
    const byId = new Map<string, DraftEntity>(set.map((e) => [e.id, e]));
    for (const id of remove) byId.delete(id);
    set = [...byId.values()];
    let entities = applied(before.entities, { set, remove });
    if (rules?.length && remove.length) rules = liveRules(entities, rules);
    if (options.resize) {
      rules = rules?.map((r) => {
        const e = r.kind === "length" ? byId.get(r.a.e) : undefined;
        if (r.kind !== "length" || !e || r.a.s !== undefined) return r;
        return { ...r, value: e.type === "circle" || e.type === "arc" ? e.r : lengthOf(e) };
      });
    }
    const touched = new Set(set.filter(isShape).map((e) => e.id));
    if (rules?.length && touched.size) {
      const more = kept(entities, rules, touched);
      if (!more) {
        this.show(before);
        this.onRefuse("The rules of this drawing do not allow that");
        return false;
      }
      for (const e of more) byId.set(e.id, e);
      set = [...byId.values()];
      entities = applied(entities, { set: more, remove: [] });
    }
    const { rules: _, ...rest } = { ...sheetOf(before), ...options.sheet };
    let sheet: DraftSheet = { ...rest, ...(rules?.length && { rules }) };
    let next: Drafting = { ...sheet, entities };

    // The artwork is compared with what is stored, whatever a drag has shown in between.
    if (this.book.drafting !== before) this.book.update(before);
    const changed = this.book.update(next);
    const box = this.book.box();
    const k = pxPerReal(sheet.scale);
    if (box && Math.max(box.x1 - box.x0, box.y1 - box.y0) * k > WIDEST) {
      this.show(before);
      this.onRefuse("The drawing is too large for this scale");
      return false;
    }
    const [ox, oy] = sheet.origin;
    if (box && Math.max(ox - box.x0, box.x1 - ox, oy - box.y0, box.y1 - oy) * k > FAR) {
      const origin: [number, number] = [
        Math.round((box.x0 + box.x1) / 2),
        Math.round((box.y0 + box.y1) / 2),
      ];
      // A drawing wider than that stays where it is; its middle is as good as any place.
      if (origin[0] !== ox || origin[1] !== oy) {
        sheet = { ...sheet, origin };
        next = { ...sheet, entities };
        this.book.update(next);
      }
    }
    const sameSheet = JSON.stringify(sheet) === JSON.stringify(sheetOf(before));
    const art = artOf(this.book, sameSheet ? changed : null, asset.nodes, before);
    const ops: Operation[] = [
      {
        type: "drafting.update",
        params: { assetId: this.assetId, ...(!sameSheet && { sheet }), set, remove, art },
      },
      ...resizeOps(this.store.getState().doc.nodes, asset, art.viewBox, [
        // At another scale everything has another place, so the corner stays.
        sheet.scale === before.scale
          ? (sheet.origin[0] - before.origin[0]) * k
          : asset.viewBox[0] - art.viewBox[0],
        sheet.scale === before.scale
          ? (before.origin[1] - sheet.origin[1]) * k
          : asset.viewBox[1] - art.viewBox[1],
      ]),
    ];
    const result = this.store.getState().dispatch(ops, {
      label,
      ...(options.key && { coalesceKey: `drafting:${this.assetId}:${options.key}` }),
    });
    if (!result.ok) this.book.update(this.stored);
    this.onChange();
    return result.ok;
  }
}
