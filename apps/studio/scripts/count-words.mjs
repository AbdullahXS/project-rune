/**
 * Counts the words of the interface that are written straight into the code, per folder: how much
 * there is to move once Rune speaks other languages. It reports and fails nothing.
 *   node scripts/count-words.mjs            (in apps/studio)
 *   node scripts/count-words.mjs editor     (one folder, with every text)
 * "words" are sure: in elements, in attributes and fields that are shown or read out, in messages.
 * "maybe" are in other strings that read like a text: names in lists, but also things that are never
 * shown. The real number lies between "words" and both together.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "vite";

const src = fileURLToPath(new URL("../src", import.meta.url));
/** Attributes and fields whose text a person sees or hears. */
const SHOWN = new Set(
  "alt aria-description aria-label aria-roledescription aria-valuetext ariaLabel button caption confirm description detail empty help hint label message name note placeholder reason summary text title tooltip".split(
    " ",
  ),
);
/** Calls whose texts are shown. */
const SAYS = new Set(["alert", "announce", "confirm", "Error", "setError", "toast"]);

const words = (text) => text.match(/\p{L}[\p{L}\p{M}'’-]*/gu)?.length ?? 0;
/** `save-as` and `fooBar` are names for the program, `Save as` is a text. */
const spoken = (text) =>
  /\p{L}{2}/u.test(text) && (/^\s*[\p{Lu}\d“]/u.test(text) || /\p{L}\s+\p{L}/u.test(text));

/** The texts an expression can become, such as both sides of a condition. */
function textsIn(node) {
  if (!node) return [];
  switch (node.type) {
    case "Literal":
      return typeof node.value === "string" ? [node.value] : [];
    case "TemplateLiteral":
      return [node.quasis.map((q) => q.value.cooked).join("…")];
    case "ConditionalExpression":
      return [...textsIn(node.consequent), ...textsIn(node.alternate)];
    case "LogicalExpression":
    case "BinaryExpression":
      return node.type === "LogicalExpression" || node.operator === "+"
        ? [...textsIn(node.left), ...textsIn(node.right)]
        : [];
    case "JSXExpressionContainer":
    case "ParenthesizedExpression":
    case "TSAsExpression":
      return textsIn(node.expression);
    default:
      return [];
  }
}

/** The texts of one file, and the other strings that read like one. */
function textsOf(code, name) {
  const found = [];
  const strings = [];
  const add = (texts) => found.push(...texts.map((t) => t.trim()).filter(spoken));
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node.type !== "string") return;
    if (node.type === "JSXText") add([node.value.replace(/\s+/g, " ")]);
    else if (node.type === "JSXAttribute") {
      if (SHOWN.has(node.name.name)) add(textsIn(node.value));
    } else if (node.type === "JSXElement" || node.type === "JSXFragment") {
      for (const child of node.children) {
        if (child.type === "JSXExpressionContainer") add(textsIn(child.expression));
      }
    } else if (node.type === "Property") {
      if (SHOWN.has(node.key.name ?? node.key.value)) add(textsIn(node.value));
    } else if (node.type === "CallExpression" || node.type === "NewExpression") {
      if (SAYS.has(node.callee.name ?? node.callee.property?.name)) {
        add(node.arguments.flatMap(textsIn));
      }
    }
    if (node.type === "ImportDeclaration" || node.type.startsWith("TS")) {
      // A cast holds a value; types hold names for the program.
      if (node.expression) visit(node.expression);
      return;
    }
    if (node.type === "Literal" || node.type === "TemplateLiteral") strings.push(...textsIn(node));
    for (const value of Object.values(node)) if (typeof value === "object") visit(value);
  };
  const { program, errors } = parseSync(name, code);
  if (errors.length > 0) throw new Error(`${name}: ${errors[0].message}`);
  visit(program.body);
  const left = [...found];
  const others = strings.filter((text) => {
    const at = left.indexOf(text.trim());
    if (at >= 0) left.splice(at, 1);
    return at < 0 && text.length < 300 && spoken(text) && !/[{}<>;=]|https?:/.test(text);
  });
  return { found, others };
}

const folder = process.argv[2];
const totals = new Map();
for (const entry of readdirSync(src, { recursive: true, withFileTypes: true })) {
  const path = join(entry.parentPath, entry.name);
  if (!entry.isFile() || !/\.tsx?$/.test(path) || /\.(test|d)\.tsx?$/.test(path)) continue;
  const [top, ...rest] = relative(src, path).split(sep);
  const group = rest.length > 0 ? top : ".";
  if (folder && group !== folder) continue;
  const { found, others } = textsOf(readFileSync(path, "utf8"), path);
  if (folder) {
    for (const text of found) console.log(`${relative(src, path)}: ${text}`);
    for (const text of others) console.log(`${relative(src, path)} (maybe): ${text}`);
  }
  const total = totals.get(group) ?? { folder: group, files: 0, texts: 0, words: 0, maybe: 0 };
  if (found.length > 0) total.files++;
  total.texts += found.length;
  for (const text of found) total.words += words(text);
  for (const text of others) total.maybe += words(text);
  totals.set(group, total);
}
const rows = [...totals.values()].sort((a, b) => b.words - a.words);
const all = Object.fromEntries(
  ["files", "texts", "words", "maybe"].map((key) => [key, rows.reduce((n, r) => n + r[key], 0)]),
);
console.table([...rows, { folder: "all", ...all }]);
