/** Which pages a client gets to see. The others never leave the project. */
import { Check } from "../ui.tsx";

export interface PageChoice {
  id: string;
  name: string;
}

export function PagePicker({
  pages,
  chosen,
  onChange,
}: {
  pages: PageChoice[];
  chosen: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="bz-fieldset">
      <legend>Pages clients see</legend>
      <div className="bz-checks">
        {pages.map((p) => (
          <Check
            key={p.id}
            label={p.name}
            checked={chosen.includes(p.id)}
            onChange={(on) => onChange(on ? [...chosen, p.id] : chosen.filter((i) => i !== p.id))}
          />
        ))}
      </div>
    </fieldset>
  );
}
