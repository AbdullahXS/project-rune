import { COLOR_ROLES, ColorTokenSchema, type RuneDocument } from "@rune/document";
import { Droplet, DropletOff, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { DeleteTokenDialog } from "./DeleteTokenDialog.tsx";
import { contrastBadges, KEY_RE, uniqueKey } from "./dna-model.ts";
import { ColorInput, ErrorLine, NameInput, SelectInput } from "./inputs.tsx";
import { inkFor, SpotFields } from "./SpotFields.tsx";
import { useDna, useDnaActions } from "./use-dna.ts";

const NO_ROLE = "none";

type ColorToken = RuneDocument["dna"]["color"][string];

export function ContrastBadges() {
  const dna = useDna();
  const badges = contrastBadges(dna);
  if (badges.length === 0) return null;
  return (
    <ul className="dna-badges" aria-label="Contrast checks">
      {badges.map((b) => (
        <li key={b.id} className="dna-badge" data-ok={b.ok} title={`Needs ${b.min}:1 or more`}>
          <span className="dna-badge-sample" style={{ color: b.fg, background: b.bg }} aria-hidden>
            Aa
          </span>
          <span>{b.label}</span>
          <strong>{b.ratio.toFixed(1)}:1</strong>
          <span className="dna-badge-state">{b.ok ? "Pass" : "Low"}</span>
        </li>
      ))}
    </ul>
  );
}

export function ColorsSection() {
  const dna = useDna();
  const actions = useDnaActions();
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const keys = Object.keys(dna.color);

  const add = () => {
    const key = uniqueKey(dna.color, "color");
    const problem = actions.upsert("color", key, { value: "#808080", role: "other" }, false);
    setError(problem);
  };

  return (
    <section className="dna-section" aria-labelledby="dna-colours">
      <header className="dna-section-head">
        <h3 id="dna-colours">Colours</h3>
        <Button onPress={add}>
          <Plus size={14} aria-hidden /> Add colour
        </Button>
      </header>
      <ErrorLine message={error} />
      <ul className="dna-rows dna-colours">
        {keys.map((key) => {
          const token = dna.color[key];
          if (!token) return null;
          const save = (change: { [K in keyof ColorToken]?: ColorToken[K] | undefined }) => {
            const value = ColorTokenSchema.safeParse({ ...token, ...change });
            setError(
              value.success ? actions.upsert("color", key, value.data) : "Invalid colour value.",
            );
          };
          return (
            <li key={key} className="dna-row dna-row-color">
              <ColorInput
                label={`Colour ${key}`}
                value={token.value}
                onError={setError}
                onChange={(value) => save({ value })}
              />
              <NameInput
                label={`Colour name ${key}`}
                value={key}
                onError={setError}
                validate={(v) =>
                  !KEY_RE.test(v)
                    ? "Start with a letter; use letters, numbers, - or _."
                    : Object.hasOwn(dna.color, v)
                      ? `A colour named “${v}” already exists.`
                      : null
                }
                onCommit={(next) => setError(actions.rename("color", key, next))}
              />
              <SelectInput
                label={`Role of ${key}`}
                value={token.role ?? NO_ROLE}
                options={[
                  { value: NO_ROLE, label: "No role" },
                  ...COLOR_ROLES.map((r) => ({ value: r as string, label: r })),
                ]}
                onChange={(r) =>
                  save({ role: r === NO_ROLE ? undefined : (r as (typeof COLOR_ROLES)[number]) })
                }
              />
              <IconButton
                icon={token.spot ? DropletOff : Droplet}
                label={token.spot ? `Print ${key} with four inks` : `Own ink for ${key}`}
                onPress={() => save({ spot: token.spot ? undefined : inkFor(key, token.value) })}
              />
              <IconButton
                icon={Trash2}
                label={`Delete colour ${key}`}
                onPress={() => setDeleting(key)}
              />
              {token.spot ? (
                <SpotFields
                  of={key}
                  ink={token.spot}
                  onError={setError}
                  onChange={(spot) => save({ spot })}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      <ContrastBadges />
      {deleting && Object.hasOwn(dna.color, deleting) ? (
        <DeleteTokenDialog group="color" tokenKey={deleting} onClose={() => setDeleting(null)} />
      ) : null}
    </section>
  );
}
