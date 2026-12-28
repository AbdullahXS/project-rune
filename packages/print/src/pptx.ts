/** PowerPoint with real text boxes, shapes and pictures: one slide for each frame. */
import { zipSync } from "fflate";
import { escapeXml as x } from "./xml.ts";

export interface SlideColour {
  /** `RRGGBB`. */
  hex: string;
  /** 0 to 1. */
  alpha: number;
}

export type SlideFill =
  | { type: "solid"; colour: SlideColour }
  | {
      type: "linear";
      /** CSS degrees: 0 upwards, 90 to the right. */
      angle: number;
      stops: { at: number; colour: SlideColour }[];
    };

export interface SlideRun {
  text: string;
  font: string;
  /** Pixels of the frame. */
  size: number;
  colour: SlideColour;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** A web address. */
  href?: string | undefined;
  /** Language of the words, such as `he-IL`; English when not given. */
  lang?: string;
}

export interface SlideParagraph {
  align: "left" | "center" | "right" | "justify";
  /** Reads from right to left; `align` still names the side. */
  rtl?: boolean;
  /** Line height in pixels. */
  lineHeight?: number | undefined;
  runs: SlideRun[];
}

interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  rotation?: number | undefined;
}

export type SlideItem =
  | (Place & {
      kind: "shape";
      shape: "rect" | "roundRect" | "ellipse";
      radius?: number | undefined;
      fill?: SlideFill | undefined;
      line?: { colour: SlideColour; width: number } | undefined;
    })
  | (Place & { kind: "text"; paragraphs: SlideParagraph[] })
  | (Place & { kind: "picture"; png: Uint8Array; description?: string | undefined });

export interface Slide {
  width: number;
  height: number;
  background?: SlideColour | undefined;
  items: SlideItem[];
}

/** English Metric Units in a CSS pixel. */
const EMU = 9525;
const MIN_SIDE = 914_400;
const MAX_SIDE = 51_206_400;

const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const TYPE = "application/vnd.openxmlformats-officedocument.presentationml";

type Rel = [id: string, type: string, target: string, external?: boolean];
const rels = (list: Rel[]) =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(
      ([id, type, target, external]) =>
        `<Relationship Id="${id}" Type="${REL}/${type}" Target="${x(target)}"${external ? ' TargetMode="External"' : ""}/>`,
    )
    .join("")}</Relationships>`;

const int = (v: number) => String(Math.round(v));
const unit = (v: number) => int(Math.max(0, Math.min(1, v)) * 100_000);

const colour = ({ hex, alpha }: SlideColour) =>
  `<a:srgbClr val="${/^[0-9a-f]{6}$/i.test(hex) ? hex.toUpperCase() : "000000"}">${alpha < 1 ? `<a:alpha val="${unit(alpha)}"/>` : ""}</a:srgbClr>`;

function fillXml(fill: SlideFill | undefined): string {
  if (!fill) return "<a:noFill/>";
  if (fill.type === "solid") return `<a:solidFill>${colour(fill.colour)}</a:solidFill>`;
  const stops = fill.stops.map((s) => `<a:gs pos="${unit(s.at)}">${colour(s.colour)}</a:gs>`);
  // DrawingML measures from "to the right", clockwise, in 60 000ths of a degree.
  const angle = (((fill.angle - 90) % 360) + 360) % 360;
  return `<a:gradFill rotWithShape="1"><a:gsLst>${stops.join("")}</a:gsLst><a:lin ang="${int(angle * 60_000)}" scaled="0"/></a:gradFill>`;
}

export function writePptx(slides: readonly Slide[], title: string): Uint8Array {
  const first = slides[0];
  if (!first) throw new Error("A presentation needs at least one slide.");
  // Every slide of a file has one size; PowerPoint accepts 1 to 56 inches a side.
  const base = Math.min(
    MAX_SIDE / (Math.max(first.width, first.height) * EMU),
    Math.max(1, MIN_SIDE / (Math.min(first.width, first.height) * EMU)),
  );
  const width = Math.round(first.width * EMU * base);
  const height = Math.round(first.height * EMU * base);

  const files: Record<string, Uint8Array> = {};
  const add = (path: string, text: string) => {
    files[path] = new TextEncoder().encode(text);
  };
  let media = 0;

  slides.forEach((slide, index) => {
    // Frames of other sizes are fitted into the slide, centred.
    const k = Math.min(width / slide.width, height / slide.height);
    const left = (width - slide.width * k) / 2;
    const top = (height - slide.height * k) / 2;
    const links: Rel[] = [["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"]];
    const rel = (type: string, target: string, external = false) => {
      const id = `rId${links.length + 1}`;
      links.push([id, type, target, external]);
      return id;
    };
    const transform = (item: Place) =>
      `<a:xfrm${item.rotation ? ` rot="${int((((item.rotation % 360) + 360) % 360) * 60_000)}"` : ""}><a:off x="${int(left + item.x * k)}" y="${int(top + item.y * k)}"/><a:ext cx="${int(Math.max(0, item.width * k))}" cy="${int(Math.max(0, item.height * k))}"/></a:xfrm>`;
    // Points on the slide for a length in frame pixels, in hundredths.
    const points = (px: number) => int(Math.max(100, Math.min(400_000, (px * k * 100) / 12700)));

    const run = (r: SlideRun) => {
      const link =
        r.href && /^(https?:|mailto:|tel:)/i.test(r.href) ? rel("hyperlink", r.href, true) : "";
      const font = x(r.font);
      return `<a:r><a:rPr lang="${x(r.lang ?? "en-GB")}" sz="${points(r.size)}" b="${Number(Boolean(r.bold))}" i="${Number(Boolean(r.italic))}"${r.underline ? ' u="sng"' : ""} dirty="0"><a:solidFill>${colour(r.colour)}</a:solidFill><a:latin typeface="${font}"/><a:cs typeface="${font}"/>${link ? `<a:hlinkClick r:id="${link}"/>` : ""}</a:rPr><a:t>${x(r.text)}</a:t></a:r>`;
    };
    const paragraph = (p: SlideParagraph) => {
      const align = { left: "l", center: "ctr", right: "r", justify: "just" }[p.align];
      const spacing = p.lineHeight
        ? `<a:lnSpc><a:spcPts val="${points(p.lineHeight)}"/></a:lnSpc>`
        : "";
      return `<a:p><a:pPr algn="${align}"${p.rtl ? ' rtl="1"' : ""}>${spacing}<a:spcBef><a:spcPts val="0"/></a:spcBef></a:pPr>${p.runs.map(run).join("")}</a:p>`;
    };

    const shapes = slide.items.map((item, i) => {
      const id = i + 2;
      const name = `name="${x(item.name || `Item ${id}`)}"`;
      if (item.kind === "picture") {
        const file = `image${++media}.png`;
        files[`ppt/media/${file}`] = item.png;
        const embed = rel("image", `../media/${file}`);
        return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" ${name} descr="${x(item.description ?? "")}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${embed}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${transform(item)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
      }
      const geometry = (shape: string, guide = "") =>
        `<a:prstGeom prst="${shape}"><a:avLst>${guide}</a:avLst></a:prstGeom>`;
      if (item.kind === "text") {
        return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" ${name}/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${transform(item)}${geometry("rect")}<a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>${item.paragraphs.map(paragraph).join("") || "<a:p/>"}</p:txBody></p:sp>`;
      }
      const short = Math.min(item.width, item.height) || 1;
      const guide =
        item.shape === "roundRect"
          ? `<a:gd name="adj" fmla="val ${int(Math.min(0.5, (item.radius ?? 0) / short) * 100_000)}"/>`
          : "";
      const line = item.line
        ? `<a:ln w="${int(item.line.width * k)}"><a:solidFill>${colour(item.line.colour)}</a:solidFill></a:ln>`
        : "<a:ln><a:noFill/></a:ln>";
      return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" ${name}/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${transform(item)}${geometry(item.shape, guide)}${fillXml(item.fill)}${line}</p:spPr></p:sp>`;
    });

    const background = slide.background
      ? `<p:bg><p:bgPr><a:solidFill>${colour(slide.background)}</a:solidFill><a:effectLst/></p:bgPr></p:bg>`
      : "";
    add(
      `ppt/slides/slide${index + 1}.xml`,
      `${XML}<p:sld ${NS}><p:cSld>${background}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes.join("")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
    );
    add(`ppt/slides/_rels/slide${index + 1}.xml.rels`, rels(links));
  });

  const override = (part: string, type: string) =>
    `<Override PartName="/${part}" ContentType="${type}+xml"/>`;
  add(
    "[Content_Types].xml",
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${override("ppt/presentation.xml", `${TYPE}.presentation.main`)}${override("ppt/slideMasters/slideMaster1.xml", `${TYPE}.slideMaster`)}${override("ppt/slideLayouts/slideLayout1.xml", `${TYPE}.slideLayout`)}${override("ppt/theme/theme1.xml", "application/vnd.openxmlformats-officedocument.theme")}${override("docProps/core.xml", "application/vnd.openxmlformats-package.core-properties")}${slides.map((_, i) => override(`ppt/slides/slide${i + 1}.xml`, `${TYPE}.slide`)).join("")}</Types>`,
  );
  add(
    "_rels/.rels",
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
  );
  add(
    "docProps/core.xml",
    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${x(title)}</dc:title></cp:coreProperties>`,
  );
  add(
    "ppt/presentation.xml",
    `${XML}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${width}" cy="${height}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
  );
  add(
    "ppt/_rels/presentation.xml.rels",
    rels([
      ["rId1", "slideMaster", "slideMasters/slideMaster1.xml"],
      ["rId2", "theme", "theme/theme1.xml"],
      ...slides.map((_, i): Rel => [`rId${i + 3}`, "slide", `slides/slide${i + 1}.xml`]),
    ]),
  );
  const tree =
    '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>';
  add(
    "ppt/slideMasters/slideMaster1.xml",
    `${XML}<p:sldMaster ${NS}>${tree}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
  );
  add(
    "ppt/slideMasters/_rels/slideMaster1.xml.rels",
    rels([
      ["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"],
      ["rId2", "theme", "../theme/theme1.xml"],
    ]),
  );
  add(
    "ppt/slideLayouts/slideLayout1.xml",
    `${XML}<p:sldLayout ${NS} type="blank">${tree}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
  );
  add(
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
    rels([["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]]),
  );
  add("ppt/theme/theme1.xml", theme(first.items));
  return zipSync(files);
}

/** A theme is required. Its two fonts are those the slides use most. */
function theme(items: readonly SlideItem[]): string {
  const font = x(
    items.flatMap((i) => (i.kind === "text" ? i.paragraphs.flatMap((p) => p.runs) : []))[0]?.font ??
      "Arial",
  );
  const scheme = [
    ["dk1", "000000"],
    ["lt1", "FFFFFF"],
    ["dk2", "1F1F1F"],
    ["lt2", "EEEEEE"],
    ["accent1", "4472C4"],
    ["accent2", "ED7D31"],
    ["accent3", "A5A5A5"],
    ["accent4", "FFC000"],
    ["accent5", "5B9BD5"],
    ["accent6", "70AD47"],
    ["hlink", "0563C1"],
    ["folHlink", "954F72"],
  ]
    .map(([name, hex]) => `<a:${name}><a:srgbClr val="${hex}"/></a:${name}>`)
    .join("");
  const fonts = `<a:latin typeface="${font}"/><a:ea typeface=""/><a:cs typeface=""/>`;
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const three = (v: string) => v.repeat(3);
  return `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Rune"><a:themeElements><a:clrScheme name="Rune">${scheme}</a:clrScheme><a:fontScheme name="Rune"><a:majorFont>${fonts}</a:majorFont><a:minorFont>${fonts}</a:minorFont></a:fontScheme><a:fmtScheme name="Rune"><a:fillStyleLst>${three(solid)}</a:fillStyleLst><a:lnStyleLst>${three(`<a:ln w="9525">${solid}</a:ln>`)}</a:lnStyleLst><a:effectStyleLst>${three("<a:effectStyle><a:effectLst/></a:effectStyle>")}</a:effectStyleLst><a:bgFillStyleLst>${three(solid)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}
