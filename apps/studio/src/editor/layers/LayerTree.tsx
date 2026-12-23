import type { RuneNode } from "@rune/document";
import {
  ChevronRight,
  Eye,
  EyeOff,
  GripVertical,
  Lock,
  MoreHorizontal,
  Pencil,
  Unlock,
} from "lucide-react";
import { createContext, memo, useContext, useEffect, useRef, useState } from "react";
import {
  DropIndicator,
  type Key,
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
  Tree,
  TreeItem,
  TreeItemContent,
  useDragAndDrop,
} from "react-aria-components";
import { MenuItem } from "../../ui/primitives.tsx";
import { moveNode, renameNode, toggleHidden, toggleLocked } from "../commands.ts";
import { nodeActions } from "../node-actions.ts";
import { NODE_ICON, nodeLabel } from "../node-meta.tsx";
import { viewRootId } from "../selection.ts";
import { handleEditorKey, isTypingTarget, resolveShortcut } from "../shortcuts.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { computeMove } from "../structure.ts";

/** Expand/collapse state lives for the browser session, across panel remounts and page switches. */
const session = { expanded: new Set<Key>(), seen: new Set<string>() };

const LAYER_TYPE = "application/x-rune-layer";

function RenameField({
  initial,
  onDone,
}: {
  initial: string;
  onDone: (value: string | null) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (value: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(value);
  };
  const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
  return (
    <input
      ref={ref}
      className="tree-rename"
      aria-label="Layer name"
      defaultValue={initial}
      maxLength={120}
      onPointerDown={stop}
      onMouseDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      onKeyUp={stop}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          finish(e.currentTarget.value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(null);
        }
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

function RowMenu({ id, onRename }: { id: string; onRename: () => void }) {
  const store = useEditorStore();
  // Built when the menu opens, so it reflects the current selection.
  const actions = nodeActions(store);
  return (
    <RacMenu
      className="menu menu-scroll"
      onAction={(key) => {
        if (key === "rename") onRename();
        else actions.find((a) => a.id === key)?.run();
      }}
      aria-label={`Layer ${id}`}
    >
      <MenuItem id="rename" icon={Pencil} hint="F2">
        Rename
      </MenuItem>
      {actions.map((a) => (
        <MenuItem key={a.id} id={a.id} icon={a.icon} {...(a.hint ? { hint: a.hint } : {})}>
          {a.label}
        </MenuItem>
      ))}
    </RacMenu>
  );
}

interface LayerContextValue {
  renamingId: string | null;
  rename(id: string): void;
  onRenameDone(id: string, value: string | null): void;
}
const LayerContext = createContext<LayerContextValue | null>(null);

function LayerRow({
  node,
  level,
  hasChildItems,
}: {
  node: RuneNode;
  level: number;
  hasChildItems: boolean;
}) {
  const store = useEditorStore();
  const mode = useEditor((s) => s.mode);
  const component = useEditor((s) =>
    node.type === "instance" ? s.doc.components?.[node.props.componentId]?.name : undefined,
  );
  const { renamingId, rename, onRenameDone } = useContext(LayerContext)!;
  const [menuOpen, setMenuOpen] = useState(false);
  const Icon = NODE_ICON[node.type];
  const label = node.name ?? component ?? nodeLabel(node, mode);
  const openMenu = (open: boolean) => {
    const { selected, select } = store.getState();
    if (open && !selected.includes(node.id)) select(node.id);
    setMenuOpen(open);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: context menu is also reachable from the actions button
    <div
      className="tree-row"
      style={{ paddingLeft: (level - 1) * 14 + 4 }}
      data-hidden-node={node.hidden ? "" : undefined}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(true);
      }}
    >
      <RacButton slot="drag" className="tree-drag" aria-label={`Drag ${label}`}>
        <GripVertical size={12} aria-hidden />
      </RacButton>
      {hasChildItems ? (
        <RacButton slot="chevron" className="tree-chevron">
          <ChevronRight size={12} aria-hidden />
        </RacButton>
      ) : (
        <span style={{ width: 16, flex: "none" }} />
      )}
      <Icon size={14} strokeWidth={1.75} className="tree-icon" aria-hidden />
      {renamingId === node.id ? (
        <RenameField initial={node.name ?? label} onDone={(v) => onRenameDone(node.id, v)} />
      ) : (
        <span className="tree-label">{label}</span>
      )}
      <RacButton
        className="tree-toggle"
        data-on={node.locked ? "" : undefined}
        aria-label={`${node.locked ? "Unlock" : "Lock"} ${label}`}
        onPress={() => toggleLocked(store, node.id)}
      >
        {node.locked ? <Lock size={12} aria-hidden /> : <Unlock size={12} aria-hidden />}
      </RacButton>
      <RacButton
        className="tree-toggle"
        data-on={node.hidden ? "" : undefined}
        aria-label={`${node.hidden ? "Show" : "Hide"} ${label}`}
        onPress={() => toggleHidden(store, node.id)}
      >
        {node.hidden ? <EyeOff size={12} aria-hidden /> : <Eye size={12} aria-hidden />}
      </RacButton>
      <MenuTrigger isOpen={menuOpen} onOpenChange={openMenu}>
        <RacButton className="tree-more" aria-label={`Actions for ${label}`}>
          <MoreHorizontal size={14} aria-hidden />
        </RacButton>
        <Popover placement="bottom end" offset={4}>
          <RowMenu id={node.id} onRename={() => rename(node.id)} />
        </Popover>
      </MenuTrigger>
    </div>
  );
}

/** Each item follows only its own node, so an edit does not re-render the whole tree. */
const LayerItem = memo(function LayerItem({ id }: { id: string }) {
  const node = useEditor((s) => s.doc.nodes[id]);
  const mode = useEditor((s) => s.mode);
  if (!node) return null;
  return (
    <TreeItem id={id} textValue={nodeLabel(node, mode)} className="tree-item">
      <TreeItemContent>
        {({ level, hasChildItems }) => (
          <LayerRow node={node} level={level} hasChildItems={hasChildItems} />
        )}
      </TreeItemContent>
      {node.children.map((c) => (
        <LayerItem key={c} id={c} />
      ))}
    </TreeItem>
  );
});

export function LayerTree() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const root = useEditor(viewRootId);
  const inComponent = useEditor((s) => s.componentId !== null);
  const selection = useEditor((s) => s.selection);
  const selected = useEditor((s) => s.selected);
  const mode = useEditor((s) => s.mode);
  const rootNode = doc.nodes[root];
  const [expanded, setExpandedState] = useState<Set<Key>>(() => new Set(session.expanded));
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const dragged = useRef<string | null>(null);
  const hintRef = useRef<string | null>(null);

  const setExpanded = (next: Set<Key>) => {
    session.expanded = next;
    setExpandedState(next);
  };
  const reveal = (ids: string[]) => {
    if (ids.length === 0) return;
    setExpanded(new Set([...session.expanded, ...ids]));
  };

  // Newly created containers start expanded; selecting a node reveals it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reveal only reads module state
  useEffect(() => {
    const add: string[] = [];
    for (const n of Object.values(doc.nodes)) {
      if (n.children.length > 0 && !session.seen.has(n.id)) {
        session.seen.add(n.id);
        add.push(n.id);
      }
    }
    let at = selection ? doc.nodes[selection]?.parentId : null;
    while (at) {
      if (!session.expanded.has(at)) add.push(at);
      at = doc.nodes[at]?.parentId ?? null;
    }
    reveal(add);
  }, [doc, selection]);

  // F2 renames the selected layer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F2" || isTypingTarget(e.target)) return;
      const sel = store.getState().selection;
      if (!sel) return;
      e.preventDefault();
      setRenamingId(sel);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store]);

  const showHint = (next: string | null) => {
    if (hintRef.current === next) return;
    hintRef.current = next;
    queueMicrotask(() => setHint(next));
  };

  const { dragAndDropHooks } = useDragAndDrop({
    isDisabled: renamingId !== null,
    getItems: (keys) =>
      [...keys].map((k) => ({ "text/plain": String(k), [LAYER_TYPE]: String(k) })),
    onDragStart: (e) => {
      dragged.current = [...e.keys][0] === undefined ? null : String([...e.keys][0]);
    },
    onDragEnd: () => {
      dragged.current = null;
      showHint(null);
    },
    getDropOperation: (target) => {
      const id = dragged.current;
      if (!id || target.type !== "item") return "cancel";
      const r = computeMove(store.getState().doc, id, String(target.key), target.dropPosition);
      showHint(r.ok ? null : r.reason);
      return r.ok ? "move" : "cancel";
    },
    onMove: (e) => {
      const id = [...e.keys][0];
      if (id === undefined) return;
      const r = computeMove(
        store.getState().doc,
        String(id),
        String(e.target.key),
        e.target.dropPosition,
      );
      showHint(null);
      if (!r.ok || r.noop) return;
      if (moveNode(store, r.params)) {
        reveal([r.params.parentId]);
        store.getState().select(r.params.nodeId);
      }
    },
    renderDropIndicator: (target) => <DropIndicator target={target} className="drop-indicator" />,
  });

  const onRenameDone = (id: string, value: string | null) => {
    setRenamingId(null);
    if (value !== null) {
      // An unchanged auto-generated label must not become a custom name.
      const node = store.getState().doc.nodes[id];
      if (node && (node.name !== undefined || value !== nodeLabel(node, mode))) {
        renameNode(store, id, value);
      }
    }
  };
  const context: LayerContextValue = { renamingId, rename: setRenamingId, onRenameDone };
  const within = (id: string) => {
    let at: string | null | undefined = id;
    while (at && at !== root) at = doc.nodes[at]?.parentId;
    return at === root;
  };
  // A component is listed with its own root; a page lists what is on it.
  const top = inComponent ? [root] : (rootNode?.children ?? []);

  if (!rootNode || top.length === 0) {
    return <p className="hint">Empty page</p>;
  }
  return (
    // Capture phase so Alt+Arrow / Enter reach the editor before the tree's own arrow navigation.
    <div
      onKeyDownCapture={(e) => {
        const action = resolveShortcut(e.nativeEvent);
        if (action !== "moveUp" && action !== "moveDown" && action !== "selectFirstChild") return;
        if (handleEditorKey(store, e.nativeEvent)) e.stopPropagation();
      }}
    >
      <input
        className="input layer-find"
        type="search"
        aria-label="Find layers"
        placeholder="Find"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setQuery("")}
      />
      {query.trim() ? (
        <ul className="layer-matches" aria-label="Matching layers">
          {Object.values(doc.nodes)
            .filter((n) => n.id !== root && within(n.id))
            .map((n) => ({ id: n.id, label: n.name ?? nodeLabel(n, mode) }))
            .filter((n) => n.label.toLowerCase().includes(query.trim().toLowerCase()))
            .map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  aria-current={selected.includes(n.id) || undefined}
                  onClick={() => store.getState().select(n.id)}
                >
                  {n.label}
                </button>
              </li>
            ))}
        </ul>
      ) : null}
      <LayerContext.Provider value={context}>
        <Tree
          aria-label="Layers"
          className="tree"
          style={query.trim() ? { display: "none" } : undefined}
          selectionMode="multiple"
          selectionBehavior="replace"
          disallowEmptySelection={false}
          selectedKeys={selected}
          onSelectionChange={(keys) => {
            if (keys === "all") return;
            const next = [...keys].map(String);
            // Keep the order of selection: the newest pick is the primary one.
            const kept = store.getState().selected.filter((id) => next.includes(id));
            store.getState().selectMany([...kept, ...next.filter((id) => !kept.includes(id))]);
          }}
          expandedKeys={expanded}
          onExpandedChange={(k) => setExpanded(new Set(k))}
          dragAndDropHooks={dragAndDropHooks}
        >
          {top.map((c) => (
            <LayerItem key={c} id={c} />
          ))}
        </Tree>
      </LayerContext.Provider>
      {hint ? (
        <p className="drop-hint" role="status">
          Not allowed: {hint}
        </p>
      ) : null}
    </div>
  );
}
