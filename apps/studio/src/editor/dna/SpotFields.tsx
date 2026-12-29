/** An ink of its own for a colour: the name the printer mixes it by, and what stands in for it. */
import { type SpotInk, SpotInkSchema } from "@rune/document";
import { parseColor } from "@rune/graphics";
import { liesOnTop } from "../export/on-top.ts";
import { NameInput, NumInput } from "./inputs.tsx";

const INKS = ["Cyan", "Magenta", "Yellow", "Black"] as const;

/** A first ink for a colour: its name as it is, and the plain mixture of the four. */
export function inkFor(key: string, value: string): SpotInk {
  const { r, g, b } = parseColor(value) ?? { r: 0, g: 0, b: 0 };
  const black = 1 - Math.max(r, g, b) / 255;
  const part = (v: number) =>
    black < 1 ? Math.round(((1 - v / 255 - black) / (1 - black)) * 100) : 0;
  const name = `${key[0]?.toUpperCase() ?? "S"}${key.slice(1, 32)}`;
  return { name, cmyk: [part(r), part(g), part(b), Math.round(black * 100)] };
}

export function SpotFields({
  of,
  ink,
  onChange,
  onError,
}: {
  /** The colour's own name. */
  of: string;
  ink: SpotInk;
  onChange: (ink: SpotInk) => void;
  onError: (message: string | null) => void;
}) {
  return (
    <fieldset className="dna-spot">
      <legend className="sr-only">Own ink of {of}</legend>
      <div>
        <span aria-hidden>Ink</span>
        <NameInput
          label={`Name of the ink of ${of}`}
          value={ink.name}
          onError={onError}
          validate={(name) =>
            SpotInkSchema.shape.name.safeParse(name).success
              ? null
              : "Start with a letter; use up to 32 letters, numbers, spaces, - or _."
          }
          onCommit={(name) => onChange({ ...ink, name })}
        />
      </div>
      {INKS.map((name, i) => (
        <div key={name}>
          <span aria-hidden>{name}</span>
          <NumInput
            label={`${name} of ${of}`}
            value={ink.cmyk[i]!}
            min={0}
            max={100}
            onError={onError}
            onChange={(value) =>
              onChange({
                ...ink,
                cmyk: ink.cmyk.map((v, at) => (at === i ? value : v)) as SpotInk["cmyk"],
              })
            }
          />
        </div>
      ))}
      <p>
        {liesOnTop(ink.name)
          ? "Prints on top of everything below it."
          : "Percent of the four inks for proofs and printers without it."}
      </p>
    </fieldset>
  );
}
