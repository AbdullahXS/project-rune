/** A strict, dependency-free XML reader for untrusted SVG. Works the same in browsers and Node. */
export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  /** Concatenated character data directly inside this element. */
  text: string;
}

export interface XmlLimits {
  maxElements?: number;
  maxDepth?: number;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const NAME = /[A-Za-z_:][A-Za-z0-9_.:-]*/y;
const SPACE = /\s*/y;

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{1,8});/g, (all, body: string) => {
    if (body[0] !== "#") return Object.hasOwn(ENTITIES, body) ? (ENTITIES[body] as string) : all;
    const code = body[1] === "x" ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

export function parseXml(source: string, limits: XmlLimits = {}): XmlElement {
  const { maxElements = 20000, maxDepth = 64 } = limits;
  let pos = 0;
  let count = 0;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  const fail = (message: string): never => {
    throw new Error(message);
  };
  const match = (re: RegExp): string => {
    re.lastIndex = pos;
    const m = re.exec(source);
    if (!m) return "";
    pos = re.lastIndex;
    return m[0];
  };
  const skipPast = (end: string): number => {
    const at = source.indexOf(end, pos);
    if (at < 0) fail("Unterminated markup");
    pos = at + end.length;
    return at;
  };
  const text = (value: string) => {
    const top = stack.at(-1);
    if (top) top.text += value;
    else if (value.trim() !== "") fail("Text outside the root element");
  };

  while (pos < source.length) {
    if (source[pos] !== "<") {
      const next = source.indexOf("<", pos);
      const end = next < 0 ? source.length : next;
      text(decodeEntities(source.slice(pos, end)));
      pos = end;
    } else if (source.startsWith("<!--", pos)) {
      pos += 4;
      skipPast("-->");
    } else if (source.startsWith("<![CDATA[", pos)) {
      pos += 9;
      const start = pos;
      text(source.slice(start, skipPast("]]>")));
    } else if (source.startsWith("<!", pos)) {
      fail("Document type declarations are not allowed");
    } else if (source.startsWith("<?", pos)) {
      skipPast("?>");
    } else if (source.startsWith("</", pos)) {
      pos += 2;
      const name = match(NAME);
      match(SPACE);
      if (source[pos++] !== ">" || stack.pop()?.name !== name) fail("Mismatched closing tag");
    } else {
      pos++;
      const name = match(NAME) || fail("Invalid tag");
      if (root && stack.length === 0) fail("More than one root element");
      if (++count > maxElements) fail("Too many elements");
      if (stack.length >= maxDepth) fail("Elements are nested too deeply");
      const el: XmlElement = {
        name,
        attrs: Object.create(null) as Record<string, string>,
        children: [],
        text: "",
      };
      if (stack.length === 0) root = el;
      else stack.at(-1)?.children.push(el);
      for (;;) {
        const space = match(SPACE);
        if (source.startsWith("/>", pos)) {
          pos += 2;
          break;
        }
        if (source[pos] === ">") {
          pos++;
          stack.push(el);
          break;
        }
        const attr = space ? match(NAME) : "";
        if (!attr) fail("Invalid tag");
        match(SPACE);
        if (source[pos++] !== "=") fail("Attribute without a value");
        match(SPACE);
        const quote = source[pos++];
        if (quote !== '"' && quote !== "'") fail("Unquoted attribute");
        const start = pos;
        const end = skipPast(quote as string);
        el.attrs[attr] = decodeEntities(source.slice(start, end));
      }
    }
  }
  if (stack.length > 0) fail("Unclosed element");
  return root ?? fail("No root element");
}
