/** Ready-made widths for a whole line. */
import type { StrokeProfile, VectorNode } from "@rune/document";
import {
  PROFILES,
  parsePath,
  profileOf,
  reverseProfile,
  sameProfile,
  serializePath,
  sortedProfile,
  swapSides,
  varyingOutline,
} from "@rune/graphics";
import { ArrowLeftRight, ArrowUpDown } from "lucide-react";
import { IconAction } from "../controls/index.tsx";
import type { StylePatch } from "./model.ts";
import { Choice } from "./Preview.tsx";
import "./lines.css";

const SAMPLE = parsePath("M3 7L45 7");
const PICTURES = PROFILES.map((p) => ({
  ...p,
  d: serializePath(
    varyingOutline(SAMPLE, { width: 6, cap: "round", profile: p.profile ?? undefined }),
  ),
}));

/** Which widths the line has. Changes the whole line at once. */
export function WidthProfile({
  node,
  onStyle,
}: {
  node: VectorNode;
  onStyle: (patch: StylePatch, label: string) => void;
}) {
  const varied = Boolean(node.strokeProfile || node.strokeTaper);
  const now = profileOf(node);
  const set = (profile: StrokeProfile | null) =>
    onStyle({ strokeProfile: profile ?? undefined, strokeTaper: undefined }, "Change line widths");
  return (
    <>
      <div className="wp-looks" role="radiogroup" aria-label="Widths">
        {PICTURES.map(({ id, label, profile, d }) => (
          <Choice
            key={id}
            isOn={profile ? varied && sameProfile(now, sortedProfile(profile)) : !varied}
            aria-label={label}
            title={label}
            onClick={() => set(profile)}
          >
            <svg viewBox="0 0 48 14" aria-hidden>
              <path d={d} fill="currentColor" />
            </svg>
          </Choice>
        ))}
      </div>
      {varied ? (
        <div className="sf-icons">
          <IconAction
            label="Reverse widths"
            icon={ArrowLeftRight}
            // Turning the line round would also swap its sides, so they are swapped back.
            onPress={() => set(swapSides(reverseProfile(now)))}
          />
          <IconAction label="Swap sides" icon={ArrowUpDown} onPress={() => set(swapSides(now))} />
        </div>
      ) : null}
    </>
  );
}
