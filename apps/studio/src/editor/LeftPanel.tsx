import type { RuneDocument } from "@rune/document";
import { ChevronRight, FileText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type Key,
  Button as RacButton,
  Tree,
  TreeItem,
  TreeItemContent,
} from "react-aria-components";
import { Button } from "../ui/primitives.tsx";
import { NODE_ICON, nodeLabel } from "./node-meta.tsx";
import { useEditor, useEditorStore } from "./store-context.tsx";

function LayerItems({
  doc,
  id,
  mode,
}: {
  doc: RuneDocument;
  id: string;
  mode: "guided" | "advanced";
}) {
  const node = doc.nodes[id];
  if (!node) return null;
  const Icon = NODE_ICON[node.type];
  const label = nodeLabel(node, mode);
  return (
    <TreeItem id={id} textValue={label} className="tree-item">
      <TreeItemContent>
        {({ level, hasChildItems }) => (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              width: "100%",
              paddingLeft: (level - 1) * 14 + 4,
              opacity: node.hidden ? 0.45 : 1,
            }}
          >
            {hasChildItems ? (
              <RacButton slot="chevron" className="tree-chevron">
                <ChevronRight size={12} aria-hidden />
              </RacButton>
            ) : (
              <span style={{ width: 16 }} />
            )}
            <Icon size={14} strokeWidth={1.75} className="tree-icon" aria-hidden />
            <span className="tree-label">{label}</span>
            {node.hidden ? (
              <span className="muted" style={{ fontSize: 11 }}>
                hidden
              </span>
            ) : null}
          </div>
        )}
      </TreeItemContent>
      {node.children.map((c) => (
        <LayerItems key={c} doc={doc} id={c} mode={mode} />
      ))}
    </TreeItem>
  );
}

function Layers() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const selection = useEditor((s) => s.selection);
  const mode = useEditor((s) => s.mode);
  const root = doc.pages[pageId]?.rootId ?? "";
  const rootNode = doc.nodes[root];
  const [expanded, setExpanded] = useState<Set<Key>>(new Set());
  const seen = useRef(new Set<string>());

  // Newly created containers start expanded; selecting a node reveals it.
  useEffect(() => {
    const add: string[] = [];
    for (const n of Object.values(doc.nodes)) {
      if (n.children.length > 0 && !seen.current.has(n.id)) {
        seen.current.add(n.id);
        add.push(n.id);
      }
    }
    let at = selection ? doc.nodes[selection]?.parentId : null;
    while (at) {
      add.push(at);
      at = doc.nodes[at]?.parentId ?? null;
    }
    if (add.length) setExpanded((prev) => new Set([...prev, ...add]));
  }, [doc, selection]);

  if (!rootNode || rootNode.children.length === 0) {
    return <p className="hint">This page is empty. Use Insert to add a section.</p>;
  }
  return (
    <Tree
      aria-label="Layers"
      className="tree"
      selectionMode="single"
      disallowEmptySelection={false}
      selectedKeys={selection ? [selection] : []}
      onSelectionChange={(keys) => {
        const k = [...keys][0];
        store.getState().select(k === undefined ? null : String(k));
      }}
      expandedKeys={expanded}
      onExpandedChange={(k) => setExpanded(new Set(k))}
    >
      {rootNode.children.map((c) => (
        <LayerItems key={c} doc={doc} id={c} mode={mode} />
      ))}
    </Tree>
  );
}

export function LeftPanel() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const mode = useEditor((s) => s.mode);
  const [showLayers, setShowLayers] = useState(false);
  const layersVisible = mode === "advanced" || showLayers;
  return (
    <aside className="panel panel-left" aria-label="Pages and layers">
      <section className="panel-section">
        <h2 className="panel-title">Pages</h2>
        <ul
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 1,
            listStyle: "none",
            margin: 0,
            padding: 0,
          }}
        >
          {doc.pageOrder.map((id) => {
            const page = doc.pages[id];
            if (!page) return null;
            return (
              <li key={id}>
                <button
                  type="button"
                  className="list-item"
                  aria-current={id === pageId ? "page" : undefined}
                  onClick={() => store.getState().setActivePage(id)}
                >
                  <FileText size={14} strokeWidth={1.75} className="tree-icon" aria-hidden />
                  <span className="tree-label">{page.name}</span>
                  <span className="muted" style={{ fontSize: 11 }}>
                    /{page.slug}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="panel-section" style={{ borderBottom: 0 }}>
        <h2 className="panel-title">
          Layers
          {mode === "guided" ? (
            <Button
              variant="ghost"
              onPress={() => setShowLayers((v) => !v)}
              className=""
              aria-expanded={showLayers}
            >
              {showLayers ? "Hide" : "Show"}
            </Button>
          ) : null}
        </h2>
        {layersVisible ? (
          <Layers />
        ) : (
          <p className="hint">Click anything on the page to edit it.</p>
        )}
      </section>
    </aside>
  );
}
