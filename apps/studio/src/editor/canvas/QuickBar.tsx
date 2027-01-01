/** The few actions that matter for what is selected, floating next to it. */
import { pictureGeometry } from "@rune/compiler";
import {
  type Asset,
  type Operation,
  type RuneDocument,
  type RuneNode,
  resolveToken,
  type StyleProps,
  type VectorAsset,
} from "@rune/document";
import {
  ALargeSmall,
  AlignCenterHorizontal,
  AlignCenterVertical,
  type Copy,
  CopyPlus,
  Crop as CropIcon,
  Ellipsis,
  Grid2x2,
  Group,
  ImageUp,
  LayoutList,
  Link as LinkIcon,
  Minus,
  PenTool,
  Plus,
  Smile,
  TextCursor,
  Unlock,
} from "lucide-react";
import {
  lazy,
  memo,
  type ReactNode,
  type RefObject,
  Suspense,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Dialog,
  DialogTrigger,
  Popover,
  Button as RacButton,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { Region } from "../../engine/Region.tsx";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { IMAGE_ACCEPT, importImage } from "../../features/assets/import.ts";
import { getPlatform } from "../../platform/index.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import { COARSE, matches, PHONE } from "../../touch/media.ts";
import { Button } from "../../ui/primitives.tsx";
import { getBridge } from "../bridge.ts";
import {
  alignSelection,
  canGroup,
  group,
  run,
  styleOp,
  styleTarget,
  targetsOf,
  toggleLocked,
} from "../commands.ts";
import { IconAction } from "../controls/index.tsx";
import { toHex } from "../inspector/effective.ts";
import { LinkField } from "../inspector/LinkField.tsx";
import { CropPanel } from "../picture/CropPanel.tsx";
import "../picture/picture.css";
import { isFree } from "../selection.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { duplicateAgain } from "./duplicates.ts";
import { autoLayout, canAutoLayout, hasAutoLayout } from "./edit-commands.ts";
import { applyPaint } from "./eyedropper.ts";
import type { Paint } from "./live-shape.ts";
import { onlyNode, readShape } from "./live-shape.ts";
import { PaintButton } from "./PaintButton.tsx";
import { editShapes, vectorOf } from "./shape-ops.ts";
import { Amount } from "./ToolOptions.tsx";
import { textBar } from "./text-bar.ts";
import { toolState } from "./tool-state.ts";
import { getView } from "./view.ts";

const LibraryDialog = lazy(() => import("../vector/LibraryDialog.tsx"));
const GAP = 10;
/** Room for the name above and the size below the element. */
const TAG = 20;
const PILL = 28;

export interface Placed {
  left: number;
  top: number;
}

/**
 * Above the selection, or below it when only that spares other content; without room there, right or left of it; null when no side has room. All boxes are
 * in the coordinates of `area`, which starts at 0, 0.
 */
export function placeBar(
  box: { x: number; y: number; w: number; h: number },
  bar: { w: number; h: number },
  area: { w: number; h: number; top?: number; left?: number },
  /** Whether the bar would lie on other content there. */
  busy: (at: Placed) => boolean = () => false,
): Placed | null {
  const top = (area.top ?? 0) + GAP;
  const left = (area.left ?? 0) + GAP;
  if (box.x > area.w || box.y > area.h || box.x + box.w < left || box.y + box.h < top) return null;
  const clampX = (x: number) => Math.min(Math.max(x, left), area.w - bar.w - GAP);
  const clampY = (y: number) => Math.min(Math.max(y, top), area.h - bar.h - GAP);
  const x = clampX(box.x + box.w / 2 - bar.w / 2);
  const above = box.y - TAG - GAP - bar.h;
  const over = above >= top && above + bar.h <= area.h ? { left: x, top: above } : null;
  const below = box.y + box.h + PILL + GAP;
  const under = below >= top && below + bar.h <= area.h - GAP ? { left: x, top: below } : null;
  if (over && under && busy(over) && !busy(under)) return under;
  if (over || under) return over ?? under;
  const y = clampY(box.y + box.h / 2 - bar.h / 2);
  const right = box.x + box.w + GAP * 2;
  if (right + bar.w <= area.w - GAP) return { left: right, top: y };
  const before = box.x - GAP * 2 - bar.w;
  if (before >= left) return { left: before, top: y };
  return null;
}

export function QuickBar({
  box,
  hidden,
  editing,
  topInset,
  scrollRef,
  toArea,
  contentAt,
  onMore,
}: {
  /** Bounding box of the selection in page pixels. */
  box: { x: number; y: number; w: number; h: number } | null;
  hidden: boolean;
  /** The element whose text is being typed. */
  editing: string | null;
  /** Height at the top taken by rulers and the options of a tool. */
  topInset: number;
  scrollRef: RefObject<HTMLElement | null>;
  /** From page pixels to the pixels of the canvas area. */
  toArea: (box: { x: number; y: number; w: number; h: number }) => typeof box;
  /** Whether words, a picture or a button of the page lie at a point of the canvas area. */
  contentAt: (x: number, y: number) => boolean;
  onMore: (at: { x: number; y: number }) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const more = useRef(onMore);
  more.current = onMore;
  const openMore = useCallback((at: { x: number; y: number }) => more.current(at), []);
  const inspecting = useEditor((s) => s.drawer === "right");
  const place = useRef(() => {});
  place.current = () => {
    const bar = ref.current;
    const area = bar?.offsetParent as HTMLElement | null;
    if (!bar || !area) return;
    const at = box && !hidden ? toArea(box) : null;
    // With fingers there are bars along the lower edge, and this one is always at hand.
    const touched = matches(COARSE);
    const room = { w: area.clientWidth, h: area.clientHeight - (touched ? 60 : 0) };
    const docked = {
      left: Math.max(GAP, (room.w - bar.offsetWidth) / 2),
      top: topInset + GAP,
    };
    // Under a page that leaves room for it, the bar lies on nothing at all.
    const frame =
      touched && area.closest('[data-view="page"]')
        ? area.querySelector('iframe[title="Page preview"]')
        : null;
    const under = frame
      ? frame.getBoundingClientRect().bottom - area.getBoundingClientRect().top + GAP
      : Number.POSITIVE_INFINITY;
    const free =
      under >= docked.top && under + bar.offsetHeight <= room.h
        ? { left: docked.left, top: under }
        : null;
    const near = (at: Parameters<typeof placeBar>[0]) =>
      placeBar(
        at,
        { w: bar.offsetWidth, h: bar.offsetHeight },
        { ...room, top: topInset },
        ({ left, top }) =>
          [0, 0.25, 0.5, 0.75, 1].some((k) =>
            [0, 1].some((j) => contentAt(left + bar.offsetWidth * k, top + bar.offsetHeight * j)),
          ),
      ) ?? (touched ? docked : null);
    // An open inspector shows the same: then the bar stays only where it covers nothing.
    const told = touched && !editing && inspecting;
    const to = at && (told ? (matches(PHONE) ? null : free) : (free ?? near(at)));
    bar.style.visibility = to ? "" : "hidden";
    if (to) bar.style.transform = `translate(${Math.round(to.left)}px, ${Math.round(to.top)}px)`;
  };
  useLayoutEffect(() => place.current());
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    let raf = 0;
    const later = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => place.current());
    };
    const ro = new ResizeObserver(later);
    if (ref.current) ro.observe(ref.current);
    scroll?.addEventListener("scroll", later, { passive: true });
    scroll?.addEventListener("wheel", later, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      scroll?.removeEventListener("scroll", later);
      scroll?.removeEventListener("wheel", later);
    };
  }, [scrollRef]);
  const TextBar = editing ? textBar() : null;
  if (editing && !TextBar) return null;
  return (
    <div
      ref={ref}
      className="quick-bar"
      data-testid="quick-bar"
      role="toolbar"
      aria-label={editing ? "Text formatting" : "Quick actions"}
      style={{ visibility: "hidden" }}
      // Typing goes on while the bar is used.
      onPointerDown={(e) => editing && e.preventDefault()}
    >
      {TextBar && editing ? <TextBar nodeId={editing} /> : <Actions onMore={openMore} />}
    </div>
  );
}

const More = memo(function More({ onMore }: { onMore: (at: { x: number; y: number }) => void }) {
  return (
    <TooltipTrigger delay={400} closeDelay={0}>
      <RacButton
        className="ct-icon"
        aria-label="More actions"
        onPress={(e) => {
          const r = e.target.getBoundingClientRect();
          onMore({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
      </RacButton>
      <Tooltip className="tooltip" offset={6}>
        More
      </Tooltip>
    </TooltipTrigger>
  );
});

function Actions({ onMore }: { onMore: (at: { x: number; y: number }) => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const selected = useEditor((s) => s.selected);
  const guided = useEditor((s) => s.mode === "guided");
  const ids = useMemo(() => {
    void selected;
    void doc;
    return targetsOf(store);
  }, [store, selected, doc]);
  const node = ids.length === 1 ? doc.nodes[ids[0]!] : undefined;
  if (ids.length === 0) return null;

  const more = <More onMore={onMore} />;
  const locked = ids.some((id) => doc.nodes[id]?.locked);
  if (locked) {
    return (
      <>
        <IconAction label="Unlock" icon={Unlock} onPress={() => toggleLocked(store, ids[0]!)} />
        {more}
      </>
    );
  }
  const free = ids.every((id) => isFree(doc.nodes[id]));
  return (
    <>
      {node ? (
        <ForNode key={node.id} node={node} doc={doc} guided={guided} />
      ) : (
        <>
          {free ? (
            <>
              <IconAction
                label="Align centres"
                icon={AlignCenterVertical}
                onPress={() => alignSelection(store, "centre")}
              />
              <IconAction
                label="Align middles"
                icon={AlignCenterHorizontal}
                onPress={() => alignSelection(store, "middle")}
              />
            </>
          ) : null}
          {canGroup(doc, ids) ? (
            <IconAction label="Group" hint="Ctrl+G" icon={Group} onPress={() => group(store)} />
          ) : null}
          {canAutoLayout(doc, ids) ? (
            <IconAction
              label="Auto layout"
              hint="Shift+A"
              icon={LayoutList}
              onPress={() => autoLayout(store)}
            />
          ) : null}
        </>
      )}
      <CopyActions repeats={node?.type !== "section"} />
      {more}
    </>
  );
}

/** The same for every element, so typing in one does not draw them again. */
const CopyActions = memo(function CopyActions({ repeats }: { repeats: boolean }) {
  const store = useEditorStore();
  return (
    <>
      <span className="bar-line" aria-hidden />
      <IconAction
        label="Duplicate"
        hint="Ctrl+D"
        icon={CopyPlus}
        onPress={() => duplicateAgain(store, targetsOf(store))}
      />
      {repeats ? (
        <IconAction
          label="Repeat"
          icon={Grid2x2}
          onPress={() => toolState.setState({ repeat: { columns: 3, rows: 1, gap: 24 } })}
        />
      ) : null}
    </>
  );
});

/** Guided mode names the main action; Advanced shows icons only. */
function Main({
  label,
  icon: Icon,
  named,
  onPress,
}: {
  label: string;
  icon: typeof Copy;
  named: boolean;
  onPress: () => void;
}) {
  if (!named) return <IconAction label={label} icon={Icon} onPress={onPress} />;
  return (
    <RacButton className="bar-main" onPress={onPress}>
      <Icon size={15} strokeWidth={1.5} aria-hidden />
      {label}
    </RacButton>
  );
}

interface NodeActions {
  node: RuneNode;
  doc: RuneDocument;
  guided: boolean;
}

/** Typing changes neither the size nor the colour shown for a text. */
const sameLook = (a: NodeActions, b: NodeActions) =>
  a.guided === b.guided &&
  (a.node === b.node
    ? a.doc === b.doc
    : ["text", "heading"].includes(b.node.type) &&
      a.node.type === b.node.type &&
      a.node.style === b.node.style &&
      a.doc.dna === b.doc.dna);

const ForNode = memo(function ForNode({ node, doc, guided }: NodeActions) {
  const store = useEditorStore();
  const asset = vectorOf(doc, node.id);
  if (node.type === "image") return <ForImage node={node} doc={doc} guided={guided} />;
  if (node.type === "vector" || node.type === "icon") {
    return asset ? <ForVector node={node} asset={asset} guided={guided} /> : null;
  }
  const words = ["text", "heading", "link"].includes(node.type);
  const style = { ...node.style.base, ...node.style[styleTarget(store)] };
  const paint = (words ? style.color : style.backgroundColor) as Paint | undefined;
  const fill = (
    <PaintButton
      label={words ? "Text colour" : "Fill"}
      value={paint ?? null}
      shown={toHex(getBridge(store)?.style(node.id)?.[words ? "color" : "backgroundColor"] ?? "")}
      onChange={(p) => applyPaint(store, p, "fill")}
    />
  );
  if (words || node.type === "button") {
    return (
      <>
        <Main
          label="Edit text"
          icon={TextCursor}
          named={guided}
          onPress={() => getView(store)?.editText(node.id)}
        />
        {words ? <TextSize node={node} doc={doc} /> : null}
        {fill}
        {node.type === "button" || node.type === "link" ? <LinkButton node={node} /> : null}
        {node.type === "button" ? <IconButtonFor node={node} /> : null}
      </>
    );
  }
  if (node.type === "frame" || node.type === "section") {
    return (
      <>
        {fill}
        {node.children.length > 0 ? (
          <Main
            label={hasAutoLayout(node) ? "Remove auto layout" : "Auto layout"}
            icon={LayoutList}
            named={guided && !hasAutoLayout(node)}
            onPress={() => autoLayout(store)}
          />
        ) : null}
      </>
    );
  }
  return null;
}, sameLook);

function TextSize({ node, doc }: { node: RuneNode; doc: RuneDocument }) {
  const store = useEditorStore();
  const style = { ...node.style.base, ...node.style[styleTarget(store)] };
  const token = style.textStyle
    ? (resolveToken(doc.dna, style.textStyle.token) as { size?: number } | undefined)
    : undefined;
  const size = Math.round(style.fontSize ?? token?.size ?? 16);
  const set = (next: number) =>
    run(
      store,
      [styleOp(store, node.id, { fontSize: Math.min(400, Math.max(6, next)) })],
      "Text size",
      `size:${node.id}`,
    );
  return (
    <span className="bar-size">
      <IconAction label="Smaller" icon={Minus} onPress={() => set(size - 1)} />
      <span className="bar-size-value">
        <ALargeSmall size={14} strokeWidth={1.5} aria-hidden />
        {size}
      </span>
      <IconAction label="Larger" icon={Plus} onPress={() => set(size + 1)} />
    </span>
  );
}

function ForVector({
  node,
  asset,
  guided,
}: {
  node: RuneNode;
  asset: VectorAsset;
  guided: boolean;
}) {
  const store = useEditorStore();
  const drawn = onlyNode(asset) ?? Object.values(asset.nodes).find((n) => n.type !== "group");
  const shape = asset.origin === "drawn" ? readShape(asset) : null;
  const line = drawn?.fill === "none" && drawn.stroke !== undefined;
  const key = `shape:${node.id}`;
  return (
    <>
      <Main
        label="Edit shape"
        icon={PenTool}
        named={guided && !shape}
        onPress={() => store.getState().editVector(asset.id)}
      />
      <PaintButton
        label={line ? "Stroke" : "Fill"}
        outline={line}
        value={((line ? drawn?.stroke : drawn?.fill) as Paint | undefined) ?? null}
        onChange={(p) => applyPaint(store, p, line ? "stroke" : "fill")}
      />
      {shape?.kind === "polygon" ? (
        <Amount
          label="Sides"
          value={shape.sides}
          min={3}
          max={64}
          onChange={(sides) =>
            editShapes(
              store,
              [node.id],
              (s) => (s.kind === "polygon" ? { ...s, sides } : s),
              "Sides",
              key,
            )
          }
        />
      ) : null}
      {shape?.kind === "star" ? (
        <Amount
          label="Points"
          value={shape.points}
          min={3}
          max={64}
          onChange={(points) =>
            editShapes(
              store,
              [node.id],
              (s) => (s.kind === "star" ? { ...s, points } : s),
              "Points",
              key,
            )
          }
        />
      ) : null}
      {shape?.kind === "rectangle" ? (
        <Amount
          label="Corner"
          value={Math.round(shape.radius)}
          min={0}
          max={5000}
          onChange={(radius) =>
            editShapes(
              store,
              [node.id],
              (s) => (s.kind === "rectangle" ? { ...s, radius } : s),
              "Corner radius",
              key,
            )
          }
        />
      ) : null}
    </>
  );
}

/** A button with a small panel under it. */
function Panel({
  label,
  icon: Icon,
  named = false,
  children,
}: {
  label: string;
  icon: typeof Copy;
  named?: boolean;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  return (
    <DialogTrigger>
      <TooltipTrigger delay={400} closeDelay={0}>
        <RacButton className={named ? "bar-main" : "ct-icon"} aria-label={label}>
          <Icon size={named ? 15 : 16} strokeWidth={1.5} aria-hidden />
          {named ? label : null}
        </RacButton>
        <Tooltip className="tooltip" offset={6}>
          {label}
        </Tooltip>
      </TooltipTrigger>
      <Popover className="pop bar-popover" placement="bottom" offset={8}>
        <Dialog aria-label={label}>
          {({ close }) => (typeof children === "function" ? children(close) : children)}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

async function replaceImage(store: EditorStore, nodeId: string): Promise<void> {
  const file = await getPlatform().files.open(IMAGE_ACCEPT);
  if (!file) return;
  const result = await importImage(file);
  if (!result.ok) return getView(store)?.report(result.message);
  if (result.note) getView(store)?.report(result.note);
  const { asset } = result;
  run(
    store,
    [
      { type: "asset.add", params: { asset } },
      // The crop belonged to the old picture.
      {
        type: "node.updateProps",
        params: { nodeId, props: { assetId: asset.id }, unset: ["crop"] },
      },
    ],
    "Replace picture",
  );
}

function ForImage({
  node,
  doc,
  guided,
}: {
  node: Extract<RuneNode, { type: "image" }>;
  doc: RuneDocument;
  guided: boolean;
}) {
  const store = useEditorStore();
  const { assetId } = node.props;
  const asset: Asset | undefined = assetId ? doc.assets[assetId] : undefined;
  const assets = useMemo(() => (asset ? { [asset.id]: asset } : {}), [asset]);
  const url = useAssetUrls(assets).get(assetId ?? "");
  const crop = (
    set: Record<string, unknown>,
    label: string,
    part?: string,
    look?: StyleProps,
  ): void => {
    const keys = Object.keys(set);
    const ops: Operation[] = [
      {
        type: "node.updateProps",
        params: {
          nodeId: node.id,
          props: Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined)),
          unset: keys.filter((k) => set[k] === undefined),
        },
      },
    ];
    if (look) {
      ops.push({
        type: "node.updateStyle",
        params: { nodeId: node.id, target: "base", set: look },
      });
    }
    run(store, ops, label, part && `picture:${node.id}:${part}`);
  };
  return (
    <>
      <Main
        label={asset ? "Replace" : "Choose picture"}
        icon={ImageUp}
        named={guided || !asset}
        onPress={() => void replaceImage(store, node.id)}
      />
      {asset?.kind === "image" ? (
        <Panel label="Crop" icon={CropIcon} named={guided}>
          {(close) => (
            <div className="bar-crop" data-gesture="">
              <CropPanel
                url={url}
                node={node}
                asset={asset}
                picture={pictureGeometry(node.props, asset.storage)}
                onProps={crop}
                onDone={close}
              />
            </div>
          )}
        </Panel>
      ) : null}
    </>
  );
}

function LinkButton({ node }: { node: Extract<RuneNode, { type: "button" | "link" }> }) {
  const store = useEditorStore();
  return (
    <Panel label="Link" icon={LinkIcon}>
      <LinkField
        label="Link"
        empty={node.type === "button" ? "None" : undefined}
        value={node.props.href ?? ""}
        placeholder="https://"
        apply={(next) => {
          const href = next.trim();
          const clear = href === "" && node.type === "button";
          const result = store.getState().dispatch(
            [
              {
                type: "node.updateProps",
                params: {
                  nodeId: node.id,
                  ...(clear ? { unset: ["href"] } : { props: { href } }),
                },
              },
            ],
            { label: "Link", coalesceKey: `href:${node.id}` },
          );
          return result.ok ? null : "Use a page, #anchor, https://, mailto: or tel:.";
        }}
      />
    </Panel>
  );
}

function IconButtonFor({ node }: { node: Extract<RuneNode, { type: "button" }> }) {
  const store = useEditorStore();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconAction
        label={node.props.icon ? "Change icon" : "Icon"}
        icon={Smile}
        onPress={() => setOpen(true)}
      />
      {open ? (
        <Region name="Shapes and icons">
          <Suspense fallback={null}>
            <LibraryDialog
              onClose={() => setOpen(false)}
              onPick={(asset: VectorAsset) => {
                setOpen(false);
                run(
                  store,
                  [
                    { type: "asset.add", params: { asset } },
                    {
                      type: "node.updateProps",
                      params: {
                        nodeId: node.id,
                        props: {
                          icon: { assetId: asset.id, side: node.props.icon?.side ?? "start" },
                        },
                      },
                    },
                  ],
                  "Set icon",
                );
              }}
            />
          </Suspense>
        </Region>
      ) : null}
    </>
  );
}
