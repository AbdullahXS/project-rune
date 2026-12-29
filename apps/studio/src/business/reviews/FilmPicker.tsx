/** Which films go out with a review, and how far their making is. */
import { clock } from "../../share/viewer/moments.ts";
import { Check } from "../ui.tsx";
import type { FilmChoice, Step } from "./films.ts";

export function FilmPicker({
  films,
  chosen,
  onChange,
}: {
  films: FilmChoice[];
  chosen: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="bz-fieldset">
      <legend>Films to watch</legend>
      <div className="bz-checks">
        {films.map((f) => (
          <Check
            key={f.id}
            label={f.name}
            hint={clock(f.seconds * 1000)}
            checked={chosen.includes(f.id)}
            onChange={(on) => onChange(on ? [...chosen, f.id] : chosen.filter((i) => i !== f.id))}
          />
        ))}
      </div>
    </fieldset>
  );
}

export function FilmProgress({ step }: { step: Step }) {
  const words = step.doing === "making" ? `Making ${step.name}` : `Sending ${step.name}`;
  return (
    <div className="bz-progress">
      <span>
        {words}, {Math.round(step.done * 100)} %
      </span>
      <progress aria-label={words} value={step.done} max={1} />
    </div>
  );
}
