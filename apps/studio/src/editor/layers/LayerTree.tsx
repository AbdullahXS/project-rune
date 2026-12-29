import type { RuneNode } from "@rune/document";
import {
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  GripVertical,
  Lock,
  MoreHorizontal,
  Pencil,
  Unlock,
} from "lucide-react";
import {
  type ComponentProps,
  type CSSProperties,
  createContext,
  memo,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DropIndicator,
  type Key,
  ListLayout,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
  Tree,
  TreeItem,
  TreeItemContent,
  useDragAndDrop,
  Virtualizer,
} from "react-aria-components";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { useMoved } from "../../second-window/Movable.tsx";
import { listenKeys } from "../../second-window/window.ts";
import { MenuItem } from "../../ui/primitives.tsx";
import { moveNode, renameNode, toggleHidden, toggleLocked } from "../commands.ts";
import { IconAction } from "../controls/index.tsx";
import { nodeActions } from "../node-actions.ts";
import { nodeLabel } from "../node-meta.tsx";
import { FindField } from "../panels/FindField.tsx";
import { viewRootId } from "../selection.ts";
import { handleEditorKey, isTypingTarget, resolveShortcut } from "../shortcuts.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { computeMove } from "../structure.ts";
import { LayerIcon, LayerPictures } from "./LayerIcon.tsx";
import "./layers.css";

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

export function RowMenu({
  id,
  onRename,
  onClose,
}: {
  id: string;
  onRename: () => void;
  onClose?: () => void;
}) {
  const store = useEditorStore();
  // Built when the menu opens, so it reflects the current selection.
  const actions = nodeActions(store);
  return (
    <RacMenu
      className="menu menu-scroll"
      autoFocus
      {...(onClose && { onClose })}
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
  menuId: string | null;
  openMenu(id: string, from: Element): void;
  toggle(id: string): void;
  renamingId: string | null;
  onRenameDone(id: string, value: string | null): void;
}
const LayerContext = createContext<LayerContextValue | null>(null);

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

/**
 * A tool inside a row. A plain button, because a long page has hundreds of them; it keeps its
 * presses to itself, so that the row is not selected or dragged by them.
 */
function RowButton({
  onPress,
  ...props
}: { onPress: (button: HTMLButtonElement) => void } & Omit<
  ComponentProps<"button">,
  "onClick" | "type"
>) {
  return (
    <button
      {...props}
      type="button"
      onPointerDown={stop}
      onMouseDown={stop}
      onPointerUp={stop}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onPress(e.currentTarget);
      }}
    />
  );
}

function LayerRow({
  node,
  level,
  hasChildItems,
  isExpanded,
}: {
  node: RuneNode;
  level: number;
  isExpanded: boolean;
  hasChildItems: boolean;
}) {
  const store = useEditorStore();
  const mode = useEditor((s) => s.mode);
  const component = useEditor((s) =>
    node.type === "instance" ? s.doc.components?.[node.props.componentId]?.name : undefined,
  );
  const { renamingId, onRenameDone, menuId, openMenu, toggle } = useContext(LayerContext)!;
  const label = node.name ?? component ?? nodeLabel(node, mode);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: context menu is also reachable from the actions button
    <div
      className="tree-row"
      style={{ "--level": level - 1 } as CSSProperties}
      data-top={level === 1 ? "" : undefined}
      data-hidden-node={node.hidden ? "" : undefined}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(node.id, e.currentTarget);
      }}
    >
      <RacButton slot="drag" className="tree-drag" aria-label={`Drag ${label}`}>
        <GripVertical size={12} aria-hidden />
      </RacButton>
      {hasChildItems ? (
        <RowButton
          className="tree-chevron"
          tabIndex={-1}
          aria-label={`${isExpanded ? "Collapse" : "Expand"} ${label}`}
          onPress={() => toggle(node.id)}
        >
          <ChevronRight size={12} aria-hidden />
        </RowButton>
      ) : (
        <span style={{ width: 16, flex: "none" }} />
      )}
      <LayerIcon node={node} />
      {renamingId === node.id ? (
        <RenameField initial={node.name ?? label} onDone={(v) => onRenameDone(node.id, v)} />
      ) : (
        <span className="tree-label">{label}</span>
      )}
      <span className="tree-tools">
        <RowButton
          className="tree-toggle"
          data-on={node.locked ? "" : undefined}
          aria-label={`${node.locked ? "Unlock" : "Lock"} ${label}`}
          onPress={() => toggleLocked(store, node.id)}
        >
          {node.locked ? <Lock size={12} aria-hidden /> : <Unlock size={12} aria-hidden />}
        </RowButton>
        <RowButton
          className="tree-toggle"
          data-on={node.hidden ? "" : undefined}
          aria-label={`${node.hidden ? "Show" : "Hide"} ${label}`}
          onPress={() => toggleHidden(store, node.id)}
        >
          {node.hidden ? <EyeOff size={12} aria-hidden /> : <Eye size={12} aria-hidden />}
        </RowButton>
        <RowButton
          className="tree-more"
          aria-label={`Actions for ${label}`}
          aria-haspopup="menu"
          aria-expanded={menuId === node.id}
          onPress={(button) => openMenu(node.id, button)}
        >
          <MoreHorizontal size={14} aria-hidden />
        </RowButton>
      </span>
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
        {({ level, hasChildItems, isExpanded }) => (
          <LayerRow
            node={node}
            level={level}
            hasChildItems={hasChildItems}
            isExpanded={isExpanded}
          />
        )}
      </TreeItemContent>
      {node.children.map((c) => (
        <LayerItem key={c} id={c} />
      ))}
    </TreeItem>
  );
});

/**
 * Draws only the rows in sight. All rows are as high as `--row`, which follows the density, the size
 * of the targets and the kind of pointer.
 */
function InSight({ children }: { children: ReactNode }) {
  const probe = useRef<HTMLSpanElement>(null);
  const [rowSize, setRowSize] = useState(32);
  useLayoutEffect(() => {
    const el = probe.current;
    if (!el) return;
    const read = () => el.offsetHeight > 0 && setRowSize(el.offsetHeight);
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const options = useMemo(() => ({ rowSize }), [rowSize]);
  return (
    <>
      <span ref={probe} className="tree-probe" aria-hidden />
      <Virtualizer layout={ListLayout} layoutOptions={options}>
        {children}
      </Virtualizer>
    </>
  );
}

export function LayerTree() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const root = useEditor(viewRootId);
  const inComponent = useEditor((s) => s.componentId !== null);
  const selection = useEditor((s) => s.selection);
  const selected = useEditor((s) => s.selected);
  const mode = useEditor((s) => s.mode);
  const rootNode = doc.nodes[root];
  const pictures = useAssetUrls(doc.assets);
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
    return listenKeys(onKey);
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

  const [menu, setMenu] = useState<{ id: string; from: Element } | null>(null);
  const context = useMemo<LayerContextValue>(
    () => ({
      renamingId,
      onRenameDone(id, value) {
        setRenamingId(null);
        // An unchanged auto-generated label must not become a custom name.
        const node = store.getState().doc.nodes[id];
        if (value === null || !node) return;
        if (node.name !== undefined || value !== nodeLabel(node, store.getState().mode)) {
          renameNode(store, id, value);
        }
      },
      menuId: menu?.id ?? null,
      openMenu(id, from) {
        const { selected, select } = store.getState();
        if (!selected.includes(id)) select(id);
        setMenu({ id, from });
      },
      toggle(id) {
        const next = new Set(session.expanded);
        if (!next.delete(id)) next.add(id);
        session.expanded = next;
        setExpandedState(next);
      },
    }),
    [store, renamingId, menu],
  );
  const within = (id: string) => {
    let at: string | null | undefined = id;
    while (at && at !== root) at = doc.nodes[at]?.parentId;
    return at === root;
  };
  // A component is listed with its own root; a page lists what is on it.
  const top = inComponent ? [root] : (rootNode?.children ?? []);

  const topKey = top.join();
  // Callbacks read the store and refs, so the first ones stay right; only being off matters.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  const dragging = useMemo(() => dragAndDropHooks, [renamingId !== null]);
  // An edit elsewhere must not rebuild the list: each row follows its own node.
  // biome-ignore lint/correctness/useExhaustiveDependencies: topKey stands for top
  const list = useMemo(
    () => (
      <Tree
        aria-label="Layers"
        className="tree"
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
        onExpandedChange={(k) => {
          session.expanded = new Set(k);
          setExpandedState(session.expanded);
        }}
        dragAndDropHooks={dragging}
      >
        {top.map((c) => (
          <LayerItem key={c} id={c} />
        ))}
      </Tree>
    ),
    [store, topKey, selected, expanded, dragging],
  );

  // What is in sight is worked out for the main window. The second one draws all rows.
  const moved = useMoved("layers");
  const tree = moved ? list : <InSight>{list}</InSight>;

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
      <div className="find-row">
        <FindField label="Find layers" value={query} onChange={setQuery} />
        <IconAction
          label={expanded.size > 0 ? "Fold all layers" : "Unfold all layers"}
          icon={expanded.size > 0 ? ChevronsDownUp : ChevronsUpDown}
          onPress={() =>
            setExpanded(
              expanded.size > 0
                ? new Set()
                : new Set(Object.values(doc.nodes).flatMap((n) => (n.children.length ? n.id : []))),
            )
          }
        />
      </div>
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
      <LayerPictures.Provider value={pictures}>
        <LayerContext.Provider value={context}>
          <div hidden={query.trim() !== ""}>{tree}</div>
        </LayerContext.Provider>
      </LayerPictures.Provider>
      <Popover
        placement="bottom end"
        offset={4}
        triggerRef={{ current: menu?.from ?? null }}
        isOpen={menu !== null}
        onOpenChange={(open) => !open && setMenu(null)}
      >
        {menu ? (
          <RowMenu
            id={menu.id}
            onRename={() => {
              setMenu(null);
              setRenamingId(menu.id);
            }}
            onClose={() => setMenu(null)}
          />
        ) : null}
      </Popover>
      {hint ? (
        <p className="drop-hint" role="status">
          Not allowed: {hint}
        </p>
      ) : null}
    </div>
  );
}
