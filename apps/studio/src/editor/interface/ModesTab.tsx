/** Tokens with several values: a table with a row for each token and a column for each mode. */
import {
  createId,
  type Mode,
  type ModeGroup,
  type Operation,
  TOKEN_GROUPS,
  type TokenGroup,
  type VisualDNA,
  variedTokens,
} from "@rune/document";
import { Ellipsis, Plus } from "lucide-react";
import { useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { ColorInput, ErrorLine, NumInput } from "../dna/inputs.tsx";
import { useEditor } from "../store-context.tsx";
import { NameDialog, op, SelectField, Setting, unused, useRun } from "./bits.tsx";
import { isDark, otherTheme } from "./theme.ts";

const GROUP_NAMES: Record<TokenGroup, string> = {
  color: "Colours",
  space: "Spacing",
  radius: "Corners",
  shadow: "Shadows",
  font: "Typefaces",
  text: "Text styles",
  duration: "Durations",
  easing: "Easings",
};

type Values = Record<string, unknown>;
const table = (dna: VisualDNA, group: TokenGroup) => dna[group] as unknown as Values;

/** The name of the token that has this value now, for values that are chosen, not typed. */
const sameAs = (dna: VisualDNA, group: TokenGroup, value: unknown): string =>
  Object.keys(table(dna, group)).find(
    (key) => JSON.stringify(table(dna, group)[key]) === JSON.stringify(value),
  ) ?? "";

function Base({ dna, group, name }: { dna: VisualDNA; group: TokenGroup; name: string }) {
  const value = table(dna, group)[name];
  if (group === "color") {
    const hex = dna.color[name]?.value ?? "";
    return (
      <span className="md-base">
        <span className="md-chip" style={{ background: hex }} aria-hidden />
        {hex}
      </span>
    );
  }
  const text =
    group === "font"
      ? dna.font[name]?.family
      : group === "text"
        ? `${dna.text[name]?.size}px`
        : typeof value === "number"
          ? value
          : name;
  return <span className="md-base">{text}</span>;
}

function Cell({
  dna,
  group,
  name,
  mode,
  set,
  onError,
}: {
  dna: VisualDNA;
  group: TokenGroup;
  name: string;
  mode: Mode;
  set: (value: unknown) => void;
  onError: (message: string | null) => void;
}) {
  const own = (mode.values[group] as Values | undefined)?.[name];
  const label = `${name} in ${mode.name}`;
  if (group === "color") {
    return (
      <ColorInput
        label={label}
        value={(own as string | undefined) ?? dna.color[name]?.value ?? "#808080"}
        onChange={set}
        onError={onError}
      />
    );
  }
  const base = table(dna, group)[name];
  if (typeof base === "number") {
    return (
      <NumInput
        label={label}
        value={(own as number | undefined) ?? base}
        min={0}
        max={group === "duration" ? 10_000 : 2000}
        onChange={set}
        onError={onError}
      />
    );
  }
  if (group === "text") {
    const text = (own as { size: number } | undefined) ?? dna.text[name];
    return (
      <NumInput
        label={`${label}, size`}
        value={text?.size ?? 16}
        min={1}
        max={400}
        onChange={(size) => set({ ...text, size })}
        onError={onError}
      />
    );
  }
  const keys = Object.keys(table(dna, group));
  return (
    <SelectField
      label={label}
      value={
        group === "font" ? ((own as string | undefined) ?? name) : sameAs(dna, group, own ?? base)
      }
      empty="Own"
      options={keys.map((key) => ({
        value: key,
        label: group === "font" ? (dna.font[key]?.family ?? key) : key,
      }))}
      onChange={(key) => set(group === "font" ? key : table(dna, group)[key])}
    />
  );
}

/** The ways of varying that most projects need, filled in from the project itself. */
function starters(dna: VisualDNA, groups: readonly ModeGroup[]) {
  const taken = groups.map((g) => g.name);
  // A token varies in one way only.
  const varied = new Set(groups.flatMap((g) => variedTokens(g).map((t) => t.join("."))));
  const make = (name: string, modes: [string, string], values: [TokenGroup, Values][] = []) => {
    const groupId = createId("g");
    const [first, second] = [createId("i"), createId("i")];
    const ops: Operation[] = [
      op("modeGroup.add", {
        groupId,
        name: unused(taken, name),
        modes: [
          { id: first, name: modes[0] },
          { id: second, name: modes[1] },
        ],
      }),
      ...values.flatMap(([group, all]) =>
        Object.entries(all).flatMap(([key, value]) =>
          varied.has(`${group}.${key}`)
            ? []
            : [op("mode.setValue", { groupId, modeId: second, group, key, value })],
        ),
      ),
    ];
    return ops;
  };
  const dark = isDark(dna);
  const tight = (all: Record<string, number>) =>
    Object.fromEntries(
      Object.entries(all).flatMap(([key, n]) => {
        const next = Math.round((n * 0.75) / 2) * 2;
        return n > 4 && next !== n ? [[key, next]] : [];
      }),
    );
  return [
    {
      id: "theme",
      label: dark ? "Dark and light" : "Light and dark",
      ops: () =>
        make("Theme", dark ? ["Dark", "Light"] : ["Light", "Dark"], [["color", otherTheme(dna)]]),
    },
    {
      id: "density",
      label: "Density",
      ops: () => make("Density", ["Comfortable", "Compact"], [["space", tight(dna.space)]]),
    },
    { id: "brand", label: "Brands", ops: () => make("Brand", ["Main", "Second"]) },
  ];
}

function Group({ group }: { group: ModeGroup }) {
  const doc = useEditor((s) => s.doc);
  const { dna } = doc;
  const run = useRun();
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<"group" | "mode" | Mode | null>(null);
  const rows = variedTokens(group);
  const varied = new Set(
    Object.values(doc.modeGroups ?? {}).flatMap((g) => variedTokens(g).map((t) => t.join("."))),
  );
  const [base, ...others] = group.modes;
  const setValue = (mode: Mode, token: TokenGroup, key: string, value: unknown) =>
    setError(
      run(
        [op("mode.setValue", { groupId: group.id, modeId: mode.id, group: token, key, value })],
        "Change mode value",
        value === null ? undefined : `mode:${mode.id}:${token}.${key}`,
      ),
    );
  const free = TOKEN_GROUPS.flatMap((token) =>
    Object.keys(table(dna, token))
      .filter((key) => !varied.has(`${token}.${key}`))
      .map((key) => ({ value: `${token}.${key}`, label: key, group: GROUP_NAMES[token] })),
  );
  return (
    <section className="nf-group" aria-label={group.name}>
      <header className="nf-head">
        <h3>{group.name}</h3>
        <Button
          variant="ghost"
          onPress={() => setAsking("mode")}
          isDisabled={group.modes.length >= 20}
        >
          <Plus size={14} aria-hidden /> Mode
        </Button>
        <Menu
          trigger={
            <RacButton className="ct-icon" aria-label={`Actions for ${group.name}`}>
              <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
            </RacButton>
          }
        >
          <MenuItem id="rename" onAction={() => setAsking("group")}>
            Rename
          </MenuItem>
          <MenuItem
            id="remove"
            onAction={() => run([op("modeGroup.remove", { groupId: group.id })], "Remove modes")}
          >
            Remove
          </MenuItem>
        </Menu>
      </header>
      <div className="md-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Token</th>
              {group.modes.map((mode) => (
                <th scope="col" key={mode.id}>
                  <span>
                    {mode.name}
                    <Menu
                      trigger={
                        <RacButton className="ct-icon" aria-label={`Actions for ${mode.name}`}>
                          <Ellipsis size={14} strokeWidth={1.5} aria-hidden />
                        </RacButton>
                      }
                    >
                      <MenuItem id="rename" onAction={() => setAsking(mode)}>
                        Rename
                      </MenuItem>
                      {mode === base ? null : (
                        <MenuItem
                          id="remove"
                          onAction={() =>
                            run(
                              [op("mode.remove", { groupId: group.id, modeId: mode.id })],
                              "Remove mode",
                            )
                          }
                        >
                          Remove
                        </MenuItem>
                      )}
                    </Menu>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([token, key]) => (
              <tr key={`${token}.${key}`}>
                <th scope="row">{key}</th>
                <td>
                  <Base dna={dna} group={token} name={key} />
                </td>
                {others.map((mode) => (
                  <td key={mode.id}>
                    <Cell
                      dna={dna}
                      group={token}
                      name={key}
                      mode={mode}
                      set={(value) => setValue(mode, token, key, value)}
                      onError={setError}
                    />
                  </td>
                ))}
                <td>
                  <Button
                    variant="ghost"
                    aria-label={`Same ${key} in every mode`}
                    onPress={() =>
                      run(
                        others.map((mode) =>
                          op("mode.setValue", {
                            groupId: group.id,
                            modeId: mode.id,
                            group: token,
                            key,
                            value: null,
                          }),
                        ),
                        "Same in every mode",
                      )
                    }
                  >
                    Clear
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ErrorLine message={error} />
      {others[0] ? (
        <SelectField
          label="Add token"
          value=""
          empty="Add token"
          options={free}
          onChange={(path) => {
            const dot = path.indexOf(".");
            const token = path.slice(0, dot) as TokenGroup;
            const key = path.slice(dot + 1);
            const now = table(dna, token)[key];
            setValue(
              others[0] as Mode,
              token,
              key,
              token === "color" ? dna.color[key]?.value : token === "font" ? key : now,
            );
          }}
        />
      ) : null}
      {doc.meta.kind === "website" && others.length > 0 ? (
        <Setting label="Dark devices">
          <SelectField
            label="Mode on dark devices"
            value={group.whenDark ?? "-"}
            options={[
              { value: "-", label: "No change" },
              ...group.modes.map((m) => ({ value: m.id, label: m.name })),
            ]}
            onChange={(v) =>
              run(
                [op("modeGroup.update", { groupId: group.id, whenDark: v === "-" ? null : v })],
                "Change dark devices",
              )
            }
          />
        </Setting>
      ) : null}
      {asking ? (
        <NameDialog
          title={asking === "mode" ? "New mode" : "Rename"}
          start={asking === "mode" ? "" : asking === "group" ? group.name : asking.name}
          onSave={(name) =>
            asking === "mode"
              ? run([op("mode.add", { groupId: group.id, name })], "Add mode")
              : asking === "group"
                ? run([op("modeGroup.update", { groupId: group.id, name })], "Rename modes")
                : run(
                    [op("mode.rename", { groupId: group.id, modeId: asking.id, name })],
                    "Rename mode",
                  )
          }
          onClose={() => setAsking(null)}
        />
      ) : null}
    </section>
  );
}

export default function ModesTab() {
  const doc = useEditor((s) => s.doc);
  const run = useRun();
  const groups = Object.values(doc.modeGroups ?? {});
  return (
    <section className="dna-section" aria-labelledby="dna-modes">
      <header className="dna-section-head">
        <h3 id="dna-modes">Modes</h3>
        <Menu
          trigger={
            <Button isDisabled={groups.length >= 20}>
              <Plus size={14} aria-hidden /> Add modes
            </Button>
          }
        >
          {starters(doc.dna, groups).map((s) => (
            <MenuItem key={s.id} id={s.id} onAction={() => run(s.ops(), "Add modes")}>
              {s.label}
            </MenuItem>
          ))}
        </Menu>
      </header>
      {groups.map((group) => (
        <Group key={group.id} group={group} />
      ))}
    </section>
  );
}
