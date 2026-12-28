/** Whatever else a person asks for the selected elements, in a few kinds of change. */
import {
  commit,
  type Operation,
  type RuneDocument,
  type RuneNode,
  type StyleKey,
  StylePropsSchema,
} from "@rune/document";
import { z } from "zod";
import { editableText, sanitizePlainText } from "../../editor/canvas/inline-edit.ts";
import { nodeLabel } from "../../editor/node-meta.tsx";
import { AiProblem } from "../problem.ts";
import { type Choice, message, RULES, type Task } from "../proposal.ts";
import { shortNames, targets, type Where } from "../targets.ts";

const MOST = 80;

/** Looks only: nothing that loads a file, leads somewhere or hides an element. */
export const STYLES = [
  "color",
  "backgroundColor",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "textAlign",
  "textTransform",
  "fontStyle",
  "borderWidth",
  "borderStyle",
  "borderColor",
  "borderRadius",
  "boxShadow",
  "opacity",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "marginTop",
  "marginBottom",
  "gap",
  "width",
  "maxWidth",
  "minHeight",
  "height",
  "left",
  "top",
  "flexDirection",
  "justifyContent",
  "alignItems",
  "gridColumns",
] as const satisfies readonly StyleKey[];

const Id = z.string().max(10);
const Changes = z.strictObject({
  changes: z
    .array(
      z.union([
        z.strictObject({ do: z.literal("text"), id: Id, text: z.string().max(12_000) }),
        z.strictObject({
          do: z.literal("style"),
          id: Id,
          screen: z.enum(["base", "tablet", "mobile"]),
          property: z.enum(STYLES),
          value: z.string().max(60),
        }),
        z.strictObject({ do: z.literal("level"), id: Id, level: z.number().int().min(1).max(6) }),
        z.strictObject({
          do: z.literal("variant"),
          id: Id,
          variant: z.enum(["primary", "secondary", "ghost"]),
        }),
        z.strictObject({
          do: z.literal("move"),
          id: Id,
          side: z.enum(["before", "after"]),
          of: Id,
        }),
        z.strictObject({ do: z.literal("duplicate"), id: Id }),
        z.strictObject({ do: z.literal("remove"), id: Id }),
        z.strictObject({
          do: z.literal("add"),
          kind: z.enum(["heading", "text", "button"]),
          text: z.string().max(3000),
          side: z.enum(["before", "after"]),
          of: Id,
        }),
      ]),
    )
    .max(120),
});
type ChangesAnswer = z.infer<typeof Changes>;
type Change = ChangesAnswer["changes"][number];

const CHANGE_RULES = `${RULES}
"content" holds the selected elements of a page ("in" is the element around one) and the names of the brand's colours and measures. Answer with the fewest changes that do what the request asks, and nothing beyond it. A style value is a number of pixels such as 24, a length such as 50%, a word such as center, #rrggbb, or best a brand name such as color.accent or space.md. lineHeight and opacity are plain factors, letterSpacing is in em. screen is base unless the request is about tablets or phones. If the request cannot be done with these changes, answer with none.`;

const GROUPS = ["color", "space", "radius", "shadow"] as const;

/** A brand name if this project has it, else a number, else a word; whatever the property allows. */
export function styleValue(doc: RuneDocument, property: StyleKey, raw: string): unknown {
  const text = raw.trim();
  const [group = "", key = ""] = text.split(".");
  const brand = GROUPS.find((g) => g === group);
  const tries: unknown[] = [];
  if (brand && Object.hasOwn(doc.dna[brand] ?? {}, key)) tries.push({ token: text });
  if (/^-?\d+(\.\d+)?(px)?$/.test(text)) tries.push(Number.parseFloat(text));
  tries.push(text);
  const form = StylePropsSchema.shape[property];
  for (const value of tries) {
    const checked = form.safeParse(value);
    if (checked.success && checked.data !== undefined) return checked.data;
  }
  return undefined;
}

function describe(doc: RuneDocument, node: RuneNode, names: ReturnType<typeof shortNames>) {
  const style = Object.fromEntries(
    Object.entries(node.style?.base ?? {})
      .filter(([key]) => (STYLES as readonly string[]).includes(key))
      .map(([key, v]) => [key, typeof v === "object" && v && "token" in v ? v.token : v]),
  );
  const text = editableText(node)?.value;
  const parent = node.parentId ? names.of(node.parentId) : undefined;
  return {
    id: names.of(node.id),
    kind: node.type,
    ...(parent && { in: parent }),
    ...(text && { text: text.slice(0, 2000) }),
    ...(node.type === "heading" && { level: node.props.level }),
    ...(node.type === "button" && node.props.variant && { variant: node.props.variant }),
    ...(node.type === "image" && node.props.assetId
      ? { name: doc.assets[node.props.assetId]?.name }
      : {}),
    ...(Object.keys(style).length > 0 && { style }),
  };
}

function place(doc: RuneDocument, near: string, side: "before" | "after", moving?: string) {
  const parentId = doc.nodes[near]?.parentId;
  const siblings = (parentId ? doc.nodes[parentId]?.children : undefined)?.filter(
    (id) => id !== moving,
  );
  const at = siblings?.indexOf(near) ?? -1;
  return parentId && at >= 0 ? { parentId, index: side === "after" ? at + 1 : at } : null;
}

const quote = (text: string) => (text.length > 60 ? `${text.slice(0, 57)}…` : text);

export function changeSelection(where: Where, wish: string): Task<ChangesAnswer> {
  const wanted = wish.trim().slice(0, 2000);
  if (!wanted) throw new AiProblem("Say what should change.");
  const { nodes, all } = targets(where);
  if (all || nodes.length === 0) throw new AiProblem("Select what to change first.");
  if (nodes.length > MOST) throw new AiProblem("This is too much at once. Select a smaller part.");
  const { doc } = where;
  const names = shortNames(nodes.map((n) => n.id));
  const content = {
    elements: nodes.map((n) => describe(doc, n, names)),
    colours: Object.fromEntries(Object.entries(doc.dna.color).map(([k, c]) => [k, c.value])),
    space: Object.keys(doc.dna.space),
    radius: Object.keys(doc.dna.radius),
    shadow: Object.keys(doc.dna.shadow),
  };

  function operation(now: RuneDocument, c: Change, node: RuneNode | undefined): Operation | null {
    if (c.do === "add") {
      const at = place(now, id(c.of), c.side);
      const text = sanitizePlainText(c.text, c.kind);
      if (!at || !text.trim()) return null;
      const props = c.kind === "button" ? { label: text } : { text };
      return { type: "node.insert", params: { ...at, node: { type: c.kind, props } } };
    }
    if (!node) return null;
    const nodeId = node.id;
    const props = (values: Record<string, unknown>) => ({
      type: "node.updateProps",
      params: { nodeId, props: values },
    });
    switch (c.do) {
      case "text": {
        const old = editableText(node);
        const text = sanitizePlainText(c.text, node.type);
        return old && text.trim() && text !== old.value ? props({ [old.key]: text }) : null;
      }
      case "style": {
        const value = styleValue(doc, c.property, c.value);
        return value === undefined
          ? null
          : {
              type: "node.updateStyle",
              params: { nodeId, target: c.screen, set: { [c.property]: value } },
            };
      }
      case "level":
        return node.type === "heading" ? props({ level: c.level }) : null;
      case "variant":
        return node.type === "button" ? props({ variant: c.variant }) : null;
      case "move": {
        const at = place(now, id(c.of), c.side, nodeId);
        return at && { type: "node.move", params: { nodeId, ...at } };
      }
      case "duplicate":
        return { type: "node.duplicate", params: { nodeId } };
      case "remove":
        return { type: "node.delete", params: { nodeId } };
    }
  }

  function id(name: string): string {
    const found = names.id(name);
    if (!found) {
      throw new AiProblem("The answer named an element that was not sent. Nothing was changed.");
    }
    return found;
  }

  function words(
    c: Change,
    node: RuneNode | undefined,
  ): Pick<Choice, "title" | "before" | "after"> {
    if (c.do === "add") return { title: `Add ${c.kind}`, after: quote(c.text) };
    const name = node ? quote(nodeLabel(node, "guided")) : "";
    const place = c.do === "style" && c.screen !== "base" ? ` (${c.screen})` : "";
    switch (c.do) {
      case "text":
        return {
          title: name,
          before: (node && editableText(node)?.value) ?? "",
          after: c.text,
        };
      case "style":
        return { title: name, after: `${c.property}: ${c.value}${place}` };
      case "level":
        return { title: name, after: `Heading level ${c.level}` };
      case "variant":
        return { title: name, after: `Button style ${c.variant}` };
      case "move":
        return { title: name, after: "Move" };
      case "duplicate":
        return { title: name, after: "Duplicate" };
      case "remove":
        return { title: name, after: "Remove" };
    }
  }

  return {
    rules: CHANGE_RULES,
    text: message(wanted, content),
    pictures: [],
    answer: Changes,
    room: 400 + nodes.length * 60,
    propose({ changes }) {
      const choices: Choice[] = [];
      let now = doc;
      let left = 0;
      // Removing comes last, so that nothing refers to what is gone.
      const order = [...changes].sort((a, b) => +(a.do === "remove") - +(b.do === "remove"));
      for (const change of order) {
        const nodeId = change.do === "add" ? undefined : id(change.id);
        const about = [nodeId ?? id((change as { of: string }).of)];
        if (change.do === "move") about.push(id(change.of));
        const node = nodeId ? doc.nodes[nodeId] : undefined;
        const op = operation(now, change, node);
        const tried = op && commit(now, [op], { actor: "ai" });
        if (!op || !tried?.ok || tried.patches.length === 0) {
          left++;
          continue;
        }
        now = tried.doc;
        choices.push({
          id: String(choices.length),
          ...words(change, node),
          ops: [op],
          about,
        });
      }
      if (choices.length === 0) {
        throw new AiProblem(
          left > 0
            ? "None of the suggestions fit this design. Nothing was changed."
            : "The service suggested no changes.",
        );
      }
      return {
        label: "Change selection",
        pick: "many",
        choices,
        left,
        pageId: where.activePageId,
        base: doc,
      };
    },
  };
}
