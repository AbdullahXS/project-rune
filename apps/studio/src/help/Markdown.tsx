/** Parsed Markdown as React elements. No HTML is ever set from the text. */
import { Fragment, type ReactNode } from "react";
import type { Block, Inline, List } from "./markdown.ts";

/** The source never changes while it is shown, so the position is a stable key. */
const each = <T,>(items: readonly T[], draw: (item: T) => ReactNode): ReactNode =>
  items.map((item, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed text
    <Fragment key={i}>{draw(item)}</Fragment>
  ));

function inline(content: readonly Inline[], onAnchor: (id: string) => void): ReactNode {
  return each(content, (c) => {
    if (c.type === "text") return c.text;
    if (c.type === "code") return <code>{c.text}</code>;
    if (c.type === "bold") return <strong>{inline(c.children, onAnchor)}</strong>;
    if (c.href.startsWith("#")) {
      return (
        <a
          href={c.href}
          onClick={(e) => {
            // The address bar's hash is the app's route: scroll, never navigate.
            e.preventDefault();
            onAnchor(c.href.slice(1));
          }}
        >
          {inline(c.children, onAnchor)}
        </a>
      );
    }
    return (
      <a href={c.href} target="_blank" rel="noreferrer">
        {inline(c.children, onAnchor)}
      </a>
    );
  });
}

function list(block: List, onAnchor: (id: string) => void): ReactNode {
  const Tag = block.ordered ? "ol" : "ul";
  return (
    <Tag>
      {each(block.items, (item) => (
        <li>
          {inline(item.content, onAnchor)}
          {item.sub ? list(item.sub, onAnchor) : null}
        </li>
      ))}
    </Tag>
  );
}

function block(b: Block, onAnchor: (id: string) => void): ReactNode {
  switch (b.type) {
    case "heading": {
      // The dialog's own title is the level 2 above these.
      const Tag = `h${Math.min(6, b.level + 1)}` as "h2";
      return (
        <Tag data-anchor={b.id} data-level={b.level} tabIndex={-1}>
          {inline(b.content, onAnchor)}
        </Tag>
      );
    }
    case "paragraph":
      return <p>{inline(b.content, onAnchor)}</p>;
    case "code":
      return (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area needs keyboard focus
        <pre tabIndex={0}>
          <code>{b.text}</code>
        </pre>
      );
    case "list":
      return list(b, onAnchor);
    case "table":
      return (
        <table>
          <thead>
            <tr>
              {each(b.head, (cell) => (
                <th scope="col">{inline(cell, onAnchor)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {each(b.rows, (row) => (
              <tr>
                {each(row, (cell) => (
                  <td>{inline(cell, onAnchor)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}

export function Markdown({
  blocks,
  onAnchor,
}: {
  blocks: readonly Block[];
  onAnchor: (id: string) => void;
}) {
  return <>{each(blocks, (b) => block(b, onAnchor))}</>;
}
