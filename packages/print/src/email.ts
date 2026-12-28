/**
 * HTML mail as mail programs read it: tables for layout, every style written on its element, no
 * scripts, no web fonts required. Written as XHTML, so that it can be checked strictly.
 */
import { escapeXml as x } from "./xml.ts";

export interface EmailRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  colour?: string | undefined;
  href?: string | undefined;
}

export interface EmailType {
  family: string;
  size: number;
  weight: number;
  lineHeight: number;
  colour: string;
  align: "left" | "center" | "right" | "justify";
  /** Reads from right to left; `align` still names the side. */
  rtl?: boolean;
}

export interface EmailBox {
  background?: string | undefined;
  /** top, right, bottom, left */
  padding?: [number, number, number, number] | undefined;
  radius?: number | undefined;
  border?: string | undefined;
}

export type EmailBlock = { width: number } & (
  | { kind: "text"; tag: "h1" | "h2" | "h3" | "p"; type: EmailType; runs: EmailRun[] }
  | { kind: "image"; src: string; height: number; alt: string; href?: string | undefined }
  | { kind: "button"; label: string; href: string; type: EmailType; box: EmailBox }
  | { kind: "rule"; colour: string; thickness: number }
  | {
      kind: "box";
      box: EmailBox;
      direction: "column" | "row";
      gap: number;
      align?: "left" | "center" | "right";
      children: EmailBlock[];
    }
);

export interface Email {
  title: string;
  /** Shown by the mail program beside the subject. */
  preview?: string | undefined;
  width: number;
  background: string;
  body: string;
  lang: string;
  blocks: EmailBlock[];
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`;
const safeHref = (href: string | undefined) =>
  href && /^(https?:|mailto:|tel:)/i.test(href) ? href : undefined;

const dirAttr = (t: EmailType) => (t.rtl ? ' dir="rtl"' : "");

const typeStyle = (t: EmailType) =>
  `margin:0;font-family:${t.family};font-size:${px(t.size)};font-weight:${t.weight};line-height:${px(t.lineHeight)};color:${t.colour};text-align:${t.align}`;

const boxStyle = (b: EmailBox) =>
  [
    b.background && `background-color:${b.background}`,
    b.padding && `padding:${b.padding.map(px).join(" ")}`,
    b.radius && `border-radius:${px(b.radius)}`,
    b.border && `border:${b.border}`,
  ]
    .filter(Boolean)
    .join(";");

const table = (attributes: string, rows: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${attributes}>${rows}</table>`;

function runHtml(run: EmailRun): string {
  let out = x(run.text).replace(/\n/g, "<br />");
  if (run.bold) out = `<strong>${out}</strong>`;
  if (run.italic) out = `<em>${out}</em>`;
  const style = [
    run.colour && `color:${run.colour}`,
    run.underline && "text-decoration:underline",
  ].filter(Boolean);
  const href = safeHref(run.href);
  if (href) {
    return `<a href="${x(href)}" style="${x([...style, style.length ? "" : "color:inherit"].filter(Boolean).join(";"))}">${out}</a>`;
  }
  return style.length ? `<span style="${x(style.join(";"))}">${out}</span>` : out;
}

function block(b: EmailBlock): string {
  if (b.kind === "text") {
    return `<${b.tag}${dirAttr(b.type)} style="${x(typeStyle(b.type))}">${b.runs.map(runHtml).join("")}</${b.tag}>`;
  }
  if (b.kind === "image") {
    const image = `<img src="${x(b.src)}" width="${Math.round(b.width)}" height="${Math.round(b.height)}" alt="${x(b.alt)}" style="display:block;width:100%;max-width:${px(b.width)};height:auto;border:0" />`;
    const href = safeHref(b.href);
    return href ? `<a href="${x(href)}">${image}</a>` : image;
  }
  if (b.kind === "rule") {
    return table(
      ' width="100%"',
      `<tr><td style="border-top:${px(b.thickness)} solid ${x(b.colour)};font-size:0;line-height:0">&#160;</td></tr>`,
    );
  }
  if (b.kind === "button") {
    // The colour sits on the cell, so that the button keeps its shape where links do not.
    const href = safeHref(b.href);
    const label = `<span${dirAttr(b.type)} style="${x(typeStyle(b.type))};display:inline-block">${x(b.label)}</span>`;
    return table(
      b.type.align === "center" ? ' align="center"' : "",
      `<tr><td align="center" style="${x(boxStyle(b.box))}"${b.box.background ? ` bgcolor="${x(b.box.background)}"` : ""}>${href ? `<a href="${x(href)}" style="text-decoration:none">${label}</a>` : label}</td></tr>`,
    );
  }
  const style = boxStyle(b.box);
  const attributes = `${b.box.background ? ` bgcolor="${x(b.box.background)}"` : ""}`;
  const align = b.align ? ` align="${b.align}"` : "";
  let rows: string;
  if (b.direction === "row") {
    const cells = b.children.map((child, i) => {
      const gap = i < b.children.length - 1 ? b.gap : 0;
      return `<td valign="top" width="${Math.round(child.width + gap)}" style="padding:0 ${px(gap)} 0 0">${block(child)}</td>`;
    });
    rows = `<tr><td${align}${attributes} style="${x(style)}">${table(' width="100%"', `<tr>${cells.join("")}</tr>`)}</td></tr>`;
  } else {
    const items = b.children.map((child, i) => {
      const gap = i < b.children.length - 1 ? b.gap : 0;
      return `<tr><td${align} style="padding:0 0 ${px(gap)} 0">${block(child)}</td></tr>`;
    });
    const inner = table(' width="100%"', items.join("") || "<tr><td></td></tr>");
    rows = `<tr><td${attributes} style="${x(style)}">${inner}</td></tr>`;
  }
  return table(' width="100%"', rows);
}

export function writeEmail(email: Email): string {
  const rows = email.blocks.map((b) => `<tr><td>${block(b)}</td></tr>`).join("");
  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="${x(email.lang)}">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${x(email.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:${x(email.background)}">
${email.preview ? `<div style="display:none;max-height:0;overflow:hidden">${x(email.preview)}</div>\n` : ""}${table(
  ` width="100%" bgcolor="${x(email.background)}" style="background-color:${x(email.background)}"`,
  `<tr><td align="center">${table(
    ` width="${email.width}" bgcolor="${x(email.body)}" style="width:100%;max-width:${px(email.width)};background-color:${x(email.body)}"`,
    rows || "<tr><td></td></tr>",
  )}</td></tr>`,
)}
</body>
</html>
`;
}
