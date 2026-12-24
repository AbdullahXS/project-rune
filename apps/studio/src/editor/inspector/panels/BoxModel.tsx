/** Space around and inside an element, drawn as it lies and edited in place. */
import type { StyleKey, StyleProps } from "@rune/document";
import { Square, SquareDashed, SquareEqual } from "lucide-react";
import { type ReactNode, useState } from "react";
import { IconAction } from "../../controls/index.tsx";
import { SPACE_RULES } from "../fields.tsx";
import { useStyleCtx } from "../style-context.tsx";
import { LengthField } from "../value-fields.tsx";

const SIDES = ["Top", "Right", "Bottom", "Left"] as const;
type Side = (typeof SIDES)[number];
type Link = "all" | "pairs" | "each";

const NEXT: Record<Link, Link> = { all: "pairs", pairs: "each", each: "all" };
const LINK = {
  all: { label: "All sides together", icon: Square },
  pairs: { label: "Opposite sides together", icon: SquareEqual },
  each: { label: "Each side", icon: SquareDashed },
} as const;

/** How the sides hang together now: the setting to start with. */
export function linkOf([top, right, bottom, left]: readonly unknown[]): Link {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (!same(top, bottom) || !same(right, left)) return "each";
  return same(top, right) ? "all" : "pairs";
}

/** The sides one field changes. */
export function sidesOf(side: Side, link: Link): Side[] {
  if (link === "all") return [...SIDES];
  if (link === "each") return [side];
  return side === "Top" || side === "Bottom" ? ["Top", "Bottom"] : ["Left", "Right"];
}

function Ring({ kind, children }: { kind: "padding" | "margin"; children: ReactNode }) {
  const ctx = useStyleCtx();
  const key = (side: Side) => `${kind}${side}` as StyleKey;
  const [chosen, setLink] = useState<Link | null>(null);
  // Until someone uses it, the ring follows the values the element really has.
  const link =
    chosen ?? linkOf(SIDES.map((s) => ctx.resolve(key(s)).value ?? ctx.effective(key(s))));
  const hold = () => setLink(link);
  const rules =
    kind === "margin" ? { ...SPACE_RULES, allowAuto: true, allowNegative: true } : SPACE_RULES;
  const title = kind === "padding" ? "Padding" : "Margin";
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only notices which sides are being edited
    <div className="bm-ring" data-kind={kind} onFocusCapture={hold} onPointerDownCapture={hold}>
      <span className="bm-name" aria-hidden>
        {title}
      </span>
      <span className="bm-link">
        <IconAction
          label={`${title}: ${LINK[link].label.toLowerCase()}`}
          icon={LINK[link].icon}
          onPress={() => setLink(NEXT[link])}
        />
      </span>
      {SIDES.map((side) => (
        <div
          key={side}
          className="bm-side"
          data-side={side.toLowerCase()}
          title={`${title} ${side.toLowerCase()}`}
        >
          <LengthField
            label={`${title} ${side.toLowerCase()}`}
            caption={false}
            // The side itself comes first: it is the value shown and named in the history.
            keys={[side, ...sidesOf(side, link).filter((s) => s !== side)].map(key)}
            rules={rules}
            tokens="space"
          />
        </div>
      ))}
      <div className="bm-inner">{children}</div>
    </div>
  );
}

export function BoxModel({ margin, children }: { margin: boolean; children: ReactNode }) {
  // Keyed, or the padding would take over how the margin's sides were linked when that goes away.
  const inside = (
    <Ring key="padding" kind="padding">
      {children}
    </Ring>
  );
  return (
    <div className="bm" data-margin={margin ? "" : undefined}>
      {margin ? (
        <Ring key="margin" kind="margin">
          {inside}
        </Ring>
      ) : (
        inside
      )}
    </div>
  );
}

// ── alignment ─────────────────────────────────────────────────────────────────

const AT = ["flex-start", "center", "flex-end"] as const;
const NAMES = [
  ["Top", "Middle", "Bottom"],
  ["left", "centre", "right"],
] as const;
const ITEMS = { "flex-start": "start", center: "center", "flex-end": "end" } as const;

/** Where the children sit. With space between, a whole line of the grid is one choice. */
export function AlignGrid({ kind }: { kind: "row" | "column" | "grid" }) {
  const ctx = useStyleCtx();
  const read = (key: StyleKey) => (ctx.mixed(key) ? null : ctx.resolve(key).value);
  const across = kind === "grid" ? "justifyItems" : "justifyContent";
  const main = read(across) ?? (kind === "grid" ? "stretch" : "flex-start");
  const cross = read("alignItems") ?? "stretch";
  const between = main === "space-between";
  return (
    <fieldset className="align-grid" aria-label="Alignment" data-kind={kind}>
      {AT.map((v, row) =>
        AT.map((h, col) => {
          // The main axis follows the direction, the cross axis is the other one.
          const [m, c] = kind === "column" ? [v, h] : [h, v];
          const on =
            (between || main === (kind === "grid" ? ITEMS[m] : m)) &&
            (cross === c || (cross === "stretch" && c === "flex-start"));
          const set: StyleProps =
            kind === "grid"
              ? { justifyItems: ITEMS[m], alignItems: c }
              : { ...(!between && { justifyContent: m }), alignItems: c };
          return (
            <button
              key={`${v}-${h}`}
              type="button"
              aria-label={`${NAMES[0][row]} ${NAMES[1][col]}`}
              aria-pressed={on}
              onClick={() => ctx.apply({ set }, "Alignment", "alignment")}
            >
              <span aria-hidden data-at={AT.indexOf(c)}>
                <i />
                <i />
                <i />
              </span>
            </button>
          );
        }),
      )}
    </fieldset>
  );
}
