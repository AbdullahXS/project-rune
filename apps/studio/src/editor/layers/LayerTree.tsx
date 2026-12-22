import type { RuneDocument } from "@rune/document";
import {
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Lock,
  MoreHorizontal,
  Pencil,
  Trash2,
  Unlock,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
import {
  deleteNode,
  duplicateNode,
  moveNode,
  renameNode,
  toggleHidden,
  toggleLocked,
} from "../commands.ts";
import { NODE_ICON, nodeLabel } from "../node-meta.tsx";
import { handleEditorKey, isTypingTarget, resolveShortcut } from "../shortcuts.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { computeMove } from "../structure.ts";

/** Expand/collapse state lives for the browser session, across panel remounts and page switches. */
const session = { expanded: new Set<Key>(), seen: new Set<string>() };

const LAYER_TYPE = "application/x-rune-layer";

interface RowActions {
  rename(id: string): void;
}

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

function LayerRow({
  doc,
  id,
  level,
  hasChildItems,
  mode,
  renaming,
  actions,
  onRenameDone,
}: {
  doc: RuneDocument;
  id: string;
  level: number;
  hasChildItems: boolean;
  mode: "guided" | "advanced";
  renaming: boolean;
  actions: RowActions;
  onRenameDone: (id: string, value: string | null) => void;
}) {
  const store = useEditorStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const node = doc.nodes[id];
  if (!node) return null;
  const Icon = NODE_ICON[node.type];
  const label = nodeLabel(node, mode);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: context menu is also reachable from the actions button
    <div
      className="tree-row"
      style={{ paddingLeft: (level - 1) * 14 + 4 }}
      data-hidden-node={node.hidden ? "" : undefined}
      onContextMenu={(e) => {
        e.preventDefault();
        store.getState().select(id);
        setMenuOpen(true);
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
      {renaming ? (
        <RenameField initial={node.name ?? label} onDone={(v) => onRenameDone(id, v)} />
      ) : (
        <span className="tree-label">{label}</span>
      )}
      {node.hidden ? (
        <EyeOff size={12} className="tree-state" role="img" aria-label="Hidden" />
      ) : null}
      {node.locked ? (
        <Lock size={12} className="tree-state" role="img" aria-label="Locked" />
      ) : null}
      <MenuTrigger isOpen={menuOpen} onOpenChange={setMenuOpen}>
        <RacButton className="tree-more" aria-label={`Actions for ${label}`}>
          <MoreHorizontal size={14} aria-hidden />
        </RacButton>
        <Popover placement="bottom end" offset={4}>
          <RacMenu
            className="menu"
            onAction={(key) => {
              if (key === "rename") actions.rename(id);
              else if (key === "duplicate") duplicateNode(store, id);
              else if (key === "hidden") toggleHidden(store, id);
              else if (key === "locked") toggleLocked(store, id);
              else if (key === "delete") deleteNode(store, id);
            }}
          >
            <MenuItem id="rename" icon={Pencil} hint="F2">
              Rename
            </MenuItem>
            <MenuItem id="duplicate" icon={Copy} hint="Ctrl+D">
              Duplicate
            </MenuItem>
            <MenuItem id="hidden" icon={node.hidden ? Eye : EyeOff} hint="Ctrl+Shift+H">
              {node.hidden ? "Show" : "Hide"}
            </MenuItem>
            <MenuItem id="locked" icon={node.locked ? Unlock : Lock} hint="Ctrl+Shift+L">
              {node.locked ? "Unlock" : "Lock"}
            </MenuItem>
            <MenuItem id="delete" icon={Trash2} hint="Del">
              Delete
            </MenuItem>
          </RacMenu>
        </Popover>
      </MenuTrigger>
    </div>
  );
}

function LayerItems(props: {
  doc: RuneDocument;
  id: string;
  mode: "guided" | "advanced";
  renamingId: string | null;
  actions: RowActions;
  onRenameDone: (id: string, value: string | null) => void;
}) {
  const { doc, id, mode, renamingId, actions, onRenameDone } = props;
  const node = doc.nodes[id];
  if (!node) return null;
  return (
    <TreeItem id={id} textValue={nodeLabel(node, mode)} className="tree-item">
      <TreeItemContent>
        {({ level, hasChildItems }) => (
          <LayerRow
            doc={doc}
            id={id}
            level={level}
            hasChildItems={hasChildItems}
            mode={mode}
            renaming={renamingId === id}
            actions={actions}
            onRenameDone={onRenameDone}
          />
        )}
      </TreeItemContent>
      {node.children.map((c) => (
        <LayerItems key={c} {...props} id={c} />
      ))}
    </TreeItem>
  );
}

export function LayerTree() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const selection = useEditor((s) => s.selection);
  const mode = useEditor((s) => s.mode);
  const root = doc.pages[pageId]?.rootId ?? "";
  const rootNode = doc.nodes[root];
  const [expanded, setExpandedState] = useState<Set<Key>>(() => new Set(session.expanded));
  const [renamingId, setRenamingId] = useState<string | null>(null);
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

  const actions: RowActions = { rename: setRenamingId };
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

  if (!rootNode || rootNode.children.length === 0) {
    return <p className="hint">This page is empty. Use Insert to add a section.</p>;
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
        dragAndDropHooks={dragAndDropHooks}
      >
        {rootNode.children.map((c) => (
          <LayerItems
            key={c}
            doc={doc}
            id={c}
            mode={mode}
            renamingId={renamingId}
            actions={actions}
            onRenameDone={onRenameDone}
          />
        ))}
      </Tree>
      {hint ? (
        <p className="drop-hint" role="status">
          Not allowed: {hint}
        </p>
      ) : null}
    </div>
  );
}
