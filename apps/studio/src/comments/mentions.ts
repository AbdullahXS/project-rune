/** `@Name` in what somebody writes to colleagues. */
export interface Named {
  user_id: string;
  name: string;
}

/** Who is named in a text. The longest name wins, so that "@Ann Lee" does not call "Ann" as well. */
export function namedIn(body: string, people: readonly Named[]): string[] {
  let rest = body;
  const found = new Set<string>();
  for (const p of [...people].sort((a, b) => b.name.length - a.name.length)) {
    if (!p.name) continue;
    const parts = rest.split(`@${p.name}`);
    if (parts.length === 1) continue;
    found.add(p.user_id);
    // Two people may have the same name: both are told.
    for (const other of people) if (other.name === p.name) found.add(other.user_id);
    rest = parts.join("\n");
  }
  return people.filter((p) => found.has(p.user_id)).map((p) => p.user_id);
}

/** What is typed after the `@` right before the caret; undefined when nobody is being named. */
export const typedName = (body: string, caret = body.length): string | undefined =>
  /(?:^|\s)@([^@\n]{0,30})$/.exec(body.slice(0, caret))?.[1]?.toLocaleLowerCase();

export function suggest<T extends Named>(typed: string | undefined, people: readonly T[]): T[] {
  if (typed === undefined) return [];
  return people
    .filter((p) =>
      [p.name, ...p.name.split(/\s+/).slice(1)].some((part) =>
        part.toLocaleLowerCase().startsWith(typed),
      ),
    )
    .slice(0, 5);
}

/** The text with the chosen name in place of what was typed, and where the caret goes. */
export function complete(body: string, caret: number, name: string): { body: string; at: number } {
  const before = body.slice(0, caret).replace(/@[^@\n]{0,30}$/, `@${name} `);
  return { body: before + body.slice(caret), at: before.length };
}
