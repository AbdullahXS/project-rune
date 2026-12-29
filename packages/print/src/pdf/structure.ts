/**
 * The structure of a PDF: which strokes of the pages are which heading, paragraph or picture, in
 * the order they are read. What is only decoration is said to be so.
 */
import type { Item, ScenePage, Tag } from "./scene.ts";
import { n, type PdfWriter, pdfAscii, pdfText } from "./writer.ts";

const HEADING = /^H[1-6]$/;
const PICTURE = new Set(["Figure", "Formula"]);
/** Types that hold other parts and no words of their own. */
const HOLDERS = new Set(["Document", "Part", "Art", "Sect", "Div", "L", "LI", "Table", "THead"]);
for (const type of ["TBody", "TFoot", "TR", "BlockQuote"]) HOLDERS.add(type);

interface Mark {
  /** The number of the mark in its stream, and the stream when it is not the page itself. */
  mcid: number;
  form?: number | undefined;
}

interface Element {
  tag: Tag;
  id: number;
  page: number;
  marks: Mark[];
  /** Words found right in a holder, which may not have any. */
  loose: Mark[];
  looseId: number | null;
  links: number[];
}

interface Stream {
  key: number;
  form?: number | undefined;
  owners: number[];
}

type Leaf = Exclude<Item, { type: "group" }>;

export class Structure {
  private readonly pdf: PdfWriter;
  private readonly root: number;
  private readonly tops: { page: number; tag: Tag }[] = [];
  private readonly elements = new Map<Tag, Element>();
  private byId = new Map<string, Element>();
  private readonly streams: Stream[] = [];
  /** Streams being written: the page, and forms inside it. */
  private readonly open: Stream[] = [];
  /** The parts around what is being written. */
  private readonly path: string[] = [];
  private readonly annotations: { key: number; owner: number }[] = [];
  private keys = 0;

  constructor(pdf: PdfWriter) {
    this.pdf = pdf;
    this.root = pdf.reserve();
  }

  /** Begins a page and gives the number under which its marks are listed. */
  page(id: number, page: ScenePage): number {
    this.byId = new Map();
    const visit = (tag: Tag) => {
      const element: Element = {
        tag,
        id: this.pdf.reserve(),
        page: id,
        marks: [],
        loose: [],
        looseId: null,
        links: [],
      };
      this.elements.set(tag, element);
      if (tag.id !== undefined && !this.byId.has(tag.id)) this.byId.set(tag.id, element);
      tag.children.forEach(visit);
    };
    for (const tag of structuredClone(page.tags ?? [])) {
      this.tops.push({ page: id, tag });
      visit(tag);
    }
    return this.begin().key;
  }

  private begin(form?: number): Stream {
    const stream: Stream = { key: this.keys++, form, owners: [] };
    this.streams.push(stream);
    this.open.push(stream);
    return stream;
  }

  /** The end of the page. */
  end(): void {
    this.open.pop();
  }

  /** Draws into a form of its own; what the form has to say about its marks is given to it. */
  inForm(id: number, draw: () => string): { content: string; extra: string } {
    const stream = this.begin(id);
    const content = draw();
    this.open.pop();
    return { content, extra: stream.owners.length ? `/StructParents ${stream.key}` : "" };
  }

  within<T>(tag: string | undefined, draw: () => T): T {
    if (tag === undefined) return draw();
    const around = this.path.findLast((id) => !id.includes("#")) ?? "";
    this.path.push(tag.startsWith("#") ? around + tag : tag);
    try {
      return draw();
    } finally {
      this.path.pop();
    }
  }

  private current(): Element | undefined {
    const id = this.path.at(-1);
    if (id === undefined) return undefined;
    return this.byId.get(id) ?? this.byId.get(id.split("#")[0]!);
  }

  /** To which part a stroke belongs; null for decoration. */
  owner(item: Leaf): Element | null {
    const element = this.current();
    if (!element) return null;
    if (PICTURE.has(element.tag.role)) return element;
    return item.type === "text" || item.type === "words" ? element : null;
  }

  wrap(owner: Element | null, content: string): string {
    if (!content) return "";
    const stream = this.open.at(-1);
    if (!owner || !stream) return `/Artifact BMC\n${content}\nEMC`;
    const mcid = stream.owners.length;
    const mark: Mark = { mcid, ...(stream.form !== undefined && { form: stream.form }) };
    let role = owner.tag.role;
    if (HOLDERS.has(role)) {
      owner.looseId ??= this.pdf.reserve();
      owner.loose.push(mark);
      stream.owners.push(owner.looseId);
      role = "P";
    } else {
      owner.marks.push(mark);
      stream.owners.push(owner.id);
    }
    return `/${role} << /MCID ${mcid} >> BDC\n${content}\nEMC`;
  }

  /** A link belongs to its words. Gives what the annotation has to say. */
  link(id: number, tag: string | undefined, label: string | undefined): string {
    const at =
      tag === undefined ? undefined : (this.byId.get(tag) ?? this.byId.get(tag.split("#")[0]!));
    const says = label ? ` /Contents ${pdfText(label)}` : "";
    if (!at) return says;
    const key = this.keys++;
    let owner = at.id;
    if (at.tag.role === "Link") at.links.push(id);
    else {
      const inner: Element = {
        tag: { role: "Link", children: [] },
        id: this.pdf.reserve(),
        page: at.page,
        marks: [],
        loose: [],
        looseId: null,
        links: [id],
      };
      at.tag.children.push(inner.tag);
      this.elements.set(inner.tag, inner);
      owner = inner.id;
    }
    this.annotations.push({ key, owner });
    return `${says} /StructParent ${key}`;
  }

  private full(tag: Tag): boolean {
    const e = this.elements.get(tag)!;
    return (
      e.marks.length > 0 ||
      e.loose.length > 0 ||
      e.links.length > 0 ||
      tag.children.some((c) => this.full(c))
    );
  }

  /** Writes everything, and gives the entries for the catalog. */
  finish(options: {
    lang?: string | undefined;
    pages: { id: number; name?: string | undefined }[];
    place: (page: number, x: number, y: number) => string;
  }): string {
    const { pdf } = this;
    const doc = pdf.reserve();
    const kids = (marks: readonly Mark[], page: number) =>
      marks.map(({ mcid, form }) =>
        form === undefined
          ? String(mcid)
          : `<< /Type /MCR /Pg ${page} 0 R /Stm ${form} 0 R /MCID ${mcid} >>`,
      );
    const write = (tag: Tag, parent: number): string[] => {
      const e = this.elements.get(tag)!;
      if (!this.full(tag)) {
        // Numbers already given out have to be written, also when nothing came of them.
        const empty = (t: Tag) => {
          pdf.set(this.elements.get(t)!.id, "null");
          t.children.forEach(empty);
        };
        empty(tag);
        return [];
      }
      const inner = [
        ...kids(e.marks, e.page),
        ...(e.looseId === null ? [] : [`${e.looseId} 0 R`]),
        ...e.links.map((id) => `<< /Type /OBJR /Pg ${e.page} 0 R /Obj ${id} 0 R >>`),
        ...tag.children.flatMap((child) => write(child, e.id)),
      ];
      if (e.looseId !== null) {
        pdf.set(
          e.looseId,
          `<< /Type /StructElem /S /P /P ${e.id} 0 R /Pg ${e.page} 0 R /K [${kids(e.loose, e.page).join(" ")}] >>`,
        );
      }
      const attributes = tag.scope
        ? ` /A << /O /Table /Scope /${tag.scope} >>`
        : tag.role === "L"
          ? ` /A << /O /List /ListNumbering /${tag.numbered ? "Decimal" : "Disc"} >>`
          : "";
      pdf.set(
        e.id,
        `<< /Type /StructElem /S /${tag.role} /P ${parent} 0 R /Pg ${e.page} 0 R${tag.alt ? ` /Alt ${pdfText(tag.alt)}` : ""}${tag.lang ? ` /Lang ${pdfAscii(tag.lang)}` : ""}${attributes} /K [${inner.join(" ")}] >>`,
      );
      return [`${e.id} 0 R`];
    };
    const bookmarks = this.bookmarks(options.pages, options.place);
    const all = this.tops.flatMap(({ tag }) => write(tag, doc));
    pdf.set(doc, `<< /Type /StructElem /S /Document /P ${this.root} 0 R /K [${all.join(" ")}] >>`);
    const parents = [
      ...this.streams.map((s) => ({
        key: s.key,
        value: `[${s.owners.map((id) => `${id} 0 R`).join(" ")}]`,
      })),
      ...this.annotations.map((a) => ({ key: a.key, value: `${a.owner} 0 R` })),
    ].sort((a, b) => a.key - b.key);
    const tree = pdf.add(`<< /Nums [${parents.map((p) => `${p.key} ${p.value}`).join(" ")}] >>`);
    pdf.set(
      this.root,
      `<< /Type /StructTreeRoot /K ${doc} 0 R /ParentTree ${tree} 0 R /ParentTreeNextKey ${this.keys} >>`,
    );
    return ` /MarkInfo << /Marked true >> /StructTreeRoot ${this.root} 0 R${options.lang ? ` /Lang ${pdfAscii(options.lang)}` : ""}${bookmarks}`;
  }

  /** The pages by name, when there are several, and the headings under one another. */
  private bookmarks(
    pages: { id: number; name?: string | undefined }[],
    place: (page: number, x: number, y: number) => string,
  ): string {
    interface Entry {
      title: string;
      level: number;
      to: string;
      children: Entry[];
    }
    const top: Entry = { title: "", level: -1, to: "", children: [] };
    const several = pages.length > 1;
    for (const page of pages) {
      const stack = [top];
      const add = (entry: Entry) => {
        while (stack.at(-1)!.level >= entry.level) stack.pop();
        stack.at(-1)!.children.push(entry);
        stack.push(entry);
      };
      if (several) {
        add({ title: page.name ?? "", level: 0, to: `[${page.id} 0 R /Fit]`, children: [] });
      }
      const visit = (tag: Tag) => {
        if (HEADING.test(tag.role) && tag.title && this.full(tag)) {
          const to = place(page.id, tag.x ?? 0, tag.y ?? 0);
          add({ title: tag.title, level: Number(tag.role[1]), to, children: [] });
        }
        tag.children.forEach(visit);
      };
      for (const { tag } of this.tops.filter((t) => t.page === page.id)) visit(tag);
    }
    if (!top.children.length) return "";
    const { pdf } = this;
    const count = (e: Entry): number => e.children.reduce((sum, c) => sum + 1 + count(c), 0);
    const list = (entries: Entry[], parent: number): string => {
      const ids = entries.map(() => pdf.reserve());
      entries.forEach((entry, i) => {
        const id = ids[i]!;
        const inner = entry.children.length
          ? ` ${list(entry.children, id)} /Count ${count(entry)}`
          : "";
        pdf.set(
          id,
          `<< /Title ${pdfText(entry.title)} /Parent ${parent} 0 R /Dest ${entry.to}${i ? ` /Prev ${ids[i - 1]} 0 R` : ""}${i < ids.length - 1 ? ` /Next ${ids[i + 1]} 0 R` : ""}${inner} >>`,
        );
      });
      return `/First ${ids[0]} 0 R /Last ${ids.at(-1)} 0 R`;
    };
    const root = pdf.reserve();
    pdf.set(root, `<< /Type /Outlines ${list(top.children, root)} /Count ${count(top)} >>`);
    return ` /Outlines ${root} 0 R /PageMode /UseOutlines`;
  }
}

/** A place on a page as a goal, in points from the bottom left. */
export const goal = (page: number, x: number, y: number): string =>
  `[${page} 0 R /XYZ ${n(x)} ${n(y)} null]`;
