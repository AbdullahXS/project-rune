/** Library things that suit this design, each with why, and pictures that are stored twice. */
import type { VectorAsset } from "@rune/document";
import { documentIndex, findDuplicates, type Match, search } from "@rune/engine/assets";
import { contentOf } from "@rune/engine/content";
import { BLOCKS } from "@rune/patterns/blocks";
import { useMemo, useState } from "react";
import { useEngineSettings } from "../../engine/settings.ts";
import { centrePlacement, insertNode } from "../insert.ts";
import { insertBlock } from "../insert-pattern.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import "./generate.css";

const SHOWN = 8;

export default function Matches() {
  const off = useEngineSettings().off.includes("generate");
  return off ? null : <Found />;
}

function Found() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const [open, setOpen] = useState(false);
  const found = useMemo(() => {
    if (!open || !doc.pages[pageId]) return null;
    const words = [doc.meta.name, contentOf(doc, pageId).title ?? ""]
      .join(" ")
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 3);
    const palette = Object.values(doc.dna.color)
      .filter((c) => ["bg", "text", "accent"].includes(c.role ?? ""))
      .map((c) => c.value);
    const best = new Map<string, Match>();
    for (const text of new Set(words)) {
      for (const kind of ["icon", "shape", "part"] as const) {
        for (const match of search({ text, kind, palette, limit: 3 })) {
          best.set(match.entry.key, match);
        }
      }
    }
    const list = [...best.values()].sort((a, b) => b.score - a.score).slice(0, SHOWN);
    const mine = new Map(documentIndex(doc).map((e) => [e.id, e.name]));
    const duplicates = findDuplicates(doc).map((d) => ({
      ...d,
      names: d.ids.map((id) => mine.get(id) ?? doc.assets[id]?.name ?? id),
    }));
    return { list, duplicates };
  }, [open, doc, pageId]);

  const insert = async ({ entry }: Match) => {
    if (entry.kind === "part") {
      const block = BLOCKS.find((b) => b.id === entry.id);
      if (block) insertBlock(store, block);
      return;
    }
    const { SHAPES, iconAsset } = await import("@rune/graphics");
    const accent = Object.keys(doc.dna.color).find((k) => doc.dna.color[k]?.role === "accent");
    const fill = { token: `color.${accent ?? Object.keys(doc.dna.color)[0]}` };
    const asset: VectorAsset | undefined =
      entry.kind === "icon"
        ? iconAsset(entry.id)
        : SHAPES.find((x) => x.id === entry.id)?.create(undefined, { fill, name: entry.name });
    if (!asset) return;
    const at = centrePlacement(store, "rectangle");
    insertNode(store, "rectangle", { ...at, size: { w: 96, h: 96 } }, { vector: asset });
  };

  return (
    <details className="gen-matches" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Matches</summary>
      {found ? (
        <>
          {found.list.length ? (
            <ul>
              {found.list.map((m) => (
                <li key={m.entry.key}>
                  <button type="button" onClick={() => void insert(m)}>
                    <span>{m.entry.name}</span>
                    <span className="gen-note">{m.reason}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="gen-note">Nothing matches the words on this frame.</p>
          )}
          {found.duplicates.map((d) => (
            <p key={d.ids.join()} className="gen-note">
              {d.reason === "same file" ? "Same file" : "Same shape"}: {d.names.join(", ")}
            </p>
          ))}
        </>
      ) : null}
    </details>
  );
}
