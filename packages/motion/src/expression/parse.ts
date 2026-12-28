/**
 * Rune's own small language for values: numbers and pairs, the usual operators, a fixed list of
 * functions, and names given on lines before the last. There are no loops, no strings but layer
 * names, and no way to anything else, so a formula from a stranger's project can do no harm. It is
 * never handed to the browser as code.
 */

export const MAX_SOURCE = 1000;
const MAX_NODES = 400;
const MAX_DEPTH = 40;

export type Node =
  | { kind: "number"; value: number }
  | { kind: "name"; name: string; at: number }
  | { kind: "pair"; x: Node; y: Node }
  | { kind: "not" | "minus"; of: Node }
  | { kind: "binary"; op: string; a: Node; b: Node }
  | { kind: "choose"; when: Node; then: Node; other: Node }
  | { kind: "member"; of: Node; name: "x" | "y" }
  | { kind: "call"; name: string; args: Node[]; at: number }
  | { kind: "layer"; layer: string; prop: string; time: Node | null; at: number };

export interface Program {
  lets: { name: string; value: Node }[];
  result: Node;
}

export class ExpressionError extends Error {
  override name = "ExpressionError";
  /** Where in the text. */
  readonly at: number;
  constructor(message: string, at: number) {
    super(message);
    this.at = at;
  }
}

/** What another layer can be asked for. */
export const LAYER_PROPS = ["position", "scale", "rotation", "opacity", "anchor"] as const;

type Token = { kind: "number" | "name" | "string" | "op" | "end"; text: string; at: number };

const TOKEN =
  /\s+|\/\/[^\n]*|(\d+(?:\.\d*)?(?:[eE][-+]?\d{1,3})?|\.\d+(?:[eE][-+]?\d{1,3})?)|([A-Za-z_][A-Za-z0-9_]*)|"([^"\n]{0,120})"|(&&|\|\||[=!<>]=|[-+*/%^<>!?:=(),;.[\]])/y;

function tokens(source: string): Token[] {
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  let at = 0;
  while (at < source.length) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(source);
    if (!m) throw new ExpressionError(`"${source[at]}" is not understood`, at);
    const [whole, number, name, text, op] = m;
    if (number !== undefined) out.push({ kind: "number", text: number, at });
    else if (name !== undefined) out.push({ kind: "name", text: name, at });
    else if (text !== undefined) out.push({ kind: "string", text, at });
    else if (op !== undefined) out.push({ kind: "op", text: op, at });
    at += whole.length;
  }
  out.push({ kind: "end", text: "", at: source.length });
  return out;
}

/** From loosest to tightest; `^` and the signs before a value are apart. */
const LEVELS: readonly (readonly string[])[] = [
  ["||"],
  ["&&"],
  ["==", "!="],
  ["<", ">", "<=", ">="],
  ["+", "-"],
  ["*", "/", "%"],
];

export function parse(source: string, functions: ReadonlySet<string>): Program {
  if (source.length > MAX_SOURCE)
    throw new ExpressionError("The expression is too long", MAX_SOURCE);
  const list = tokens(source);
  let i = 0;
  let nodes = 0;
  let depth = 0;
  const peek = () => list[i] as Token;
  const is = (text: string) => peek().kind === "op" && peek().text === text;
  const take = (text: string) => {
    if (!is(text)) return false;
    i++;
    return true;
  };
  const fail = (message: string, at = peek().at): never => {
    throw new ExpressionError(message, at);
  };
  const need = (text: string) => {
    if (!take(text))
      fail(peek().kind === "end" ? `"${text}" is missing` : `"${text}" is expected here`);
  };
  const node = (n: Node): Node => {
    if (++nodes > MAX_NODES) fail("The expression is too long");
    return n;
  };
  const deeper = <T>(make: () => T): T => {
    if (++depth > MAX_DEPTH) fail("The expression is nested too deeply");
    const out = make();
    depth--;
    return out;
  };

  const whole = (): Node =>
    deeper(() => {
      const when = binary(0);
      if (!take("?")) return when;
      const then = whole();
      need(":");
      return node({ kind: "choose", when, then, other: whole() });
    });

  const binary = (level: number): Node => {
    const ops = LEVELS[level];
    if (!ops) return sign();
    let a = binary(level + 1);
    while (peek().kind === "op" && ops.includes(peek().text)) {
      const op = peek().text;
      i++;
      a = node({ kind: "binary", op, a, b: binary(level + 1) });
    }
    return a;
  };

  const sign = (): Node =>
    deeper(() => {
      if (take("-")) return node({ kind: "minus", of: sign() });
      if (take("!")) return node({ kind: "not", of: sign() });
      if (take("+")) return sign();
      const base = member();
      return take("^") ? node({ kind: "binary", op: "^", a: base, b: sign() }) : base;
    });

  const member = (): Node => {
    let of = value();
    while (is(".")) {
      i++;
      const { text, at } = peek();
      if (text !== "x" && text !== "y") return fail('Only ".x" and ".y" are possible here', at);
      i++;
      of = node({ kind: "member", of, name: text });
    }
    return of;
  };

  const args = (): Node[] => {
    const out: Node[] = [];
    if (take(")")) return out;
    do out.push(whole());
    while (take(","));
    need(")");
    return out;
  };

  const value = (): Node => {
    const { kind, text, at } = peek();
    if (kind === "number") {
      i++;
      return node({ kind: "number", value: Number(text) });
    }
    if (take("(")) {
      const inner = whole();
      need(")");
      return inner;
    }
    if (take("[")) {
      const x = whole();
      need(",");
      const y = whole();
      need("]");
      return node({ kind: "pair", x, y });
    }
    if (kind === "name") {
      i++;
      if (text === "layer") return other(at);
      if (!take("(")) return node({ kind: "name", name: text, at });
      if (!functions.has(text)) return fail(`There is no function "${text}"`, at);
      return node({ kind: "call", name: text, args: args(), at });
    }
    return fail(
      kind === "end" ? "Something is missing at the end" : `"${text}" is not expected here`,
    );
  };

  /** layer("Name").rotation, or layer("Name").rotation(time - 1). */
  const other = (at: number): Node => {
    need("(");
    const name = peek();
    if (name.kind !== "string") return fail('A layer is named like this: layer("Name")');
    i++;
    need(")");
    need(".");
    const prop = peek();
    if (!(LAYER_PROPS as readonly string[]).includes(prop.text)) {
      return fail(`A layer has ${LAYER_PROPS.join(", ")}`);
    }
    i++;
    let time: Node | null = null;
    if (take("(")) {
      time = whole();
      need(")");
    }
    return node({ kind: "layer", layer: name.text, prop: prop.text, time, at });
  };

  const lets: Program["lets"] = [];
  while (peek().kind === "name" && list[i + 1]?.kind === "op" && list[i + 1]?.text === "=") {
    const name = peek();
    if (name.text === "layer" || functions.has(name.text)) {
      fail(`"${name.text}" has a meaning already`, name.at);
    }
    i += 2;
    lets.push({ name: name.text, value: whole() });
    need(";");
  }
  const result = whole();
  take(";");
  if (peek().kind !== "end") fail(`"${peek().text}" is not expected here`);
  return { lets, result };
}
