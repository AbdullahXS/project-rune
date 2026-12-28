/** Rules the selected shapes keep while the drawing changes. */
import type { Drafting, DraftRule } from "@rune/document";
import { formatLength, type RuleKind, rulesAbout, withRule } from "@rune/drafting";
import {
  AlignHorizontalSpaceAround,
  CircleDot,
  Equal,
  type LucideIcon,
  MoveHorizontal,
  MoveVertical,
  Pin,
  Ruler,
  SquareArrowRight,
  X,
} from "lucide-react";
import { IconAction, PanelSection } from "../controls/index.tsx";
import type { DraftSession } from "./session.ts";

const KINDS: Record<
  RuleKind,
  { name: string; icon: LucideIcon; pair?: true; round?: "also" | "needed" }
> = {
  level: { name: "Level", icon: MoveHorizontal },
  upright: { name: "Upright", icon: MoveVertical },
  length: { name: "Fixed size", icon: Ruler, round: "also" },
  fixed: { name: "Fixed place", icon: Pin, round: "also" },
  parallel: { name: "Parallel", icon: AlignHorizontalSpaceAround, pair: true },
  perpendicular: { name: "Square to each other", icon: SquareArrowRight, pair: true },
  equal: { name: "Equal size", icon: Equal, pair: true, round: "also" },
  tangent: { name: "Touching", icon: CircleDot, pair: true, round: "needed" },
};
const ORDER = Object.keys(KINDS) as RuleKind[];

export function RulesSection({
  d,
  session,
  ids,
  onWhy,
}: {
  d: Drafting;
  session: DraftSession;
  ids: string[];
  onWhy: (why: string | null) => void;
}) {
  const types = ids.map((id) => d.entities[id]?.type);
  const lines = types.filter((t) => t === "line").length;
  const rounds = types.filter((t) => t === "circle" || t === "arc").length;
  if (lines + rounds !== ids.length) return null;
  const fits = ORDER.filter((k) => {
    const { pair, round } = KINDS[k];
    if (pair && ids.length < 2) return false;
    if (k === "equal") return lines === 0 || rounds === 0;
    return round === "needed" ? rounds > 0 : round === "also" || rounds === 0;
  });
  const list = rulesAbout(d.rules, new Set(ids));
  // Joined ends come with other rules; as a list of points they would say nothing.
  const joined = list.filter((r) => r.kind === "joined");
  const pinned = list.filter((r) => r.kind === "fixed");
  const told = list.filter((r) => r.kind !== "joined" && r.kind !== "fixed");

  const add = (kind: RuleKind) => {
    const made = withRule(
      d.entities,
      d.rules,
      kind,
      ids.map((e) => ({ e })),
    );
    if ("why" in made) return onWhy(made.why);
    onWhy(null);
    session.commit("Add rule", { set: made.set, remove: [] }, { sheet: { rules: made.rules } });
  };
  const drop = (gone: DraftRule[]) =>
    session.commit(
      "Remove rule",
      { set: [], remove: [] },
      { sheet: { rules: (d.rules ?? []).filter((r) => !gone.includes(r)) } },
    );
  const row = (name: string, gone: DraftRule[], key: string) => (
    <li key={key}>
      <span>{name}</span>
      <IconAction label={`Remove ${name}`} icon={X} onPress={() => drop(gone)} />
    </li>
  );
  return (
    <PanelSection id="drawing-rules" title="Rules">
      <div className="dr-rules">
        {fits.map((k) => (
          <IconAction key={k} label={KINDS[k].name} icon={KINDS[k].icon} onPress={() => add(k)} />
        ))}
      </div>
      {list.length ? (
        <ul className="dr-kept" aria-label="Rules kept">
          {told.map((r) =>
            row(
              r.kind === "length"
                ? `Fixed size, ${formatLength(r.value, d, true)}`
                : KINDS[r.kind as RuleKind].name,
              [r],
              JSON.stringify(r),
            ),
          )}
          {pinned.length ? row(KINDS.fixed.name, pinned, "fixed") : null}
          {joined.length ? row("Joined ends", joined, "joined") : null}
        </ul>
      ) : null}
    </PanelSection>
  );
}
