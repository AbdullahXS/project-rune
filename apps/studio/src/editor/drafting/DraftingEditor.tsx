/**
 * Technical drawing: real units, a drawing scale, exact shapes, and dimensions that follow them.
 * Opens in place of the canvas, like the shape editor, for artwork that is a drawing.
 */
import { createId, type DraftEntity, type Drafting } from "@rune/document";
import {
  breakUp,
  type Change,
  type Edit,
  isShape,
  join,
  MM,
  type Move,
  movedEntity,
  type P,
  parseAngle,
  parseLength,
  refused,
  renamed,
  SNAPS,
  type SnapKind,
  without,
} from "@rune/drafting";
import {
  Combine,
  Copy,
  Ellipsis,
  FlipHorizontal2,
  FlipVertical2,
  Maximize,
  Minus,
  Plus,
  RotateCcw,
  Split,
  Trash2,
} from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button as RacButton } from "react-aria-components";
import { saveExport } from "../../exports/save.ts";
import { Button, IconButton, Menu, MenuItem } from "../../ui/primitives.tsx";
import { isTypingTarget } from "../shortcuts.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Entry, type Live } from "./Entry.tsx";
import { paperZoom } from "./paint.ts";
import { Rail } from "./Rail.tsx";
import { RulesSection } from "./RulesSection.tsx";
import { Selection } from "./Selection.tsx";
import { LayersSection, SheetSection, SnapSection } from "./SheetPanel.tsx";
import { Stage, type StageApi } from "./Stage.tsx";
import { DraftSession } from "./session.ts";
import { TOOLS, type ToolId } from "./tool-list.ts";
import {
  type Context,
  DRAW_TOOLS,
  type Field,
  IDLE,
  type Options,
  type Step,
  type Typed,
  type Work,
} from "./tools.ts";
import "./drafting.css";

type DrawTool = keyof typeof DRAW_TOOLS;
const isDraw = (t: ToolId): t is DrawTool => t !== "select" && t !== "hand";
const newId = () => createId("e");
/** Dimensions and hatches have layers of their own while the drawing has them. */
const OWN_LAYER: Partial<Record<ToolId, string>> = {
  dimension: "l_dims",
  angle: "l_dims",
  leader: "l_dims",
  reading: "l_dims",
  hatch: "l_hatch",
};
/** Copies taken with Ctrl+C, for this and other drawings of the project. */
let copied: DraftEntity[] = [];
const kept = new Map<ToolId, Record<string, string>>();

export default function DraftingEditor({
  assetId,
  onDone,
}: {
  assetId: string;
  onDone: () => void;
}) {
  const store = useEditorStore();
  const asset = useEditor((s) => s.doc.assets[assetId]);
  const drafting = asset?.kind === "vector" ? asset.drafting : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a session lasts as long as its drawing is open
  const session = useMemo(
    () => (drafting ? new DraftSession(store, assetId, drafting) : null),
    [store, assetId, Boolean(drafting)],
  );
  if (!asset || !drafting || !session) return null;
  return <Open key={assetId} session={session} name={asset.name} onDone={onDone} />;
}

function Open({
  session,
  name,
  onDone,
}: {
  session: DraftSession;
  name: string;
  onDone: () => void;
}) {
  const store = useEditorStore();
  const ground =
    useEditor((s) => Object.values(s.doc.dna.color).find((c) => c.role === "bg")?.value) ??
    "#ffffff";
  const d = useEditor((s) => {
    const asset = s.doc.assets[session.assetId];
    return asset?.kind === "vector" ? asset.drafting : undefined;
  }) as Drafting;
  const [tool, setTool] = useState<ToolId>(Object.keys(d.entities).length ? "select" : "line");
  const [work, setWork] = useState<Work>(IDLE);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [active, setActive] = useState(
    (d.layers.find((l) => !l.hidden && !l.locked) ?? d.layers[0])?.id as string,
  );
  const [snaps, setSnaps] = useState<ReadonlySet<SnapKind>>(() => new Set(SNAPS));
  const [grid, setGrid] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [message, setMessage] = useState<string | null>(null);
  const [choices, setChoices] = useState<Omit<Options, "layer">>({
    measure: "auto",
    corners: "sharp",
    pattern: "lines",
    spacing: 3,
    angle: 45,
    reading: "area",
    textHeight: 3.5,
  });
  const stage = useRef<StageApi | null>(null);
  const hold = useCallback((api: StageApi | null) => {
    stage.current = api;
  }, []);
  const live = useRef<((live: Live) => void) | null>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const side = useRef<HTMLElement>(null);

  useEffect(() => {
    session.onRefuse = setMessage;
    return () => {
      session.onRefuse = () => {};
    };
  }, [session]);

  // Changes made elsewhere, such as an undo, are shown before the next picture is drawn.
  if (session.book.drafting !== d) session.show(d);

  const selected = useMemo(() => picked.filter((id) => Object.hasOwn(d.entities, id)), [picked, d]);
  const layers = d.layers;
  const layer = layers.some((l) => l.id === active) ? active : (layers[0]?.id as string);
  const own = OWN_LAYER[tool];
  const target = own && layers.some((l) => l.id === own && !l.hidden && !l.locked) ? own : layer;

  const fields: Field[] = isDraw(tool) ? DRAW_TOOLS[tool].fields(work) : [];
  const asksWords = fields[0]?.kind === "words";
  useEffect(() => {
    if (asksWords) firstField.current?.focus();
  }, [asksWords]);
  const { typed, bad } = useMemo(() => {
    const values: Record<string, number | string> = {};
    const wrong = new Set<string>();
    for (const f of fields) {
      const text = texts[f.id] ?? "";
      if (!text.trim()) {
        // A corner needs a size from the start: five millimetres of paper.
        if (f.keeps && tool !== "offset" && f.id !== "b") values[f.id] = 5 * d.scale;
        continue;
      }
      const v =
        f.kind === "words"
          ? text
          : f.kind === "angle"
            ? parseAngle(text)
            : parseLength(text, d.unit);
      if (v === null) wrong.add(f.id);
      else values[f.id] = v;
    }
    return { typed: values as Typed, bad: wrong };
  }, [fields, texts, tool, d.scale, d.unit]);

  const context = useMemo<Context>(
    () => ({ session, options: { ...choices, layer: target }, typed, newId }),
    [session, choices, target, typed],
  );

  const pick = (next: ToolId) => {
    if (isDraw(tool)) kept.set(tool, texts);
    setTool(next);
    setWork(IDLE);
    setTexts(keeping(next, kept.get(next) ?? {}));
    setMessage(null);
    if (isDraw(next)) setPicked([]);
  };
  const lockedAmong = (change: Change) => {
    const locked = new Set(layers.filter((l) => l.locked).map((l) => l.id));
    return [...change.set.map((e) => e.id), ...change.remove].some((id) => {
      const e = d.entities[id];
      return e && isShape(e) && locked.has(e.layer);
    });
  };
  const edit = (
    label: string,
    result: Edit,
    options: Parameters<DraftSession["commit"]>[2] = { cut: true },
  ) => {
    if (refused(result)) {
      setMessage(result.why);
      return false;
    }
    if (lockedAmong(result)) {
      setMessage("This layer is locked");
      return false;
    }
    setMessage(null);
    return session.commit(label, result, options);
  };
  const step = (s: Step) => {
    // First, because a value that was left out is often why a tool refuses.
    if (bad.size) return setMessage("One of the values cannot be read");
    if ("why" in s) return setMessage(s.why);
    if ("change" in s && !edit(s.label, s.change, { cut: s.cut ?? false })) return;
    setMessage(null);
    setWork(s.work);
    setTexts((now) => keeping(tool, now));
    // The keys go back to the drawing, except where words are asked for next.
    stage.current?.focus();
  };
  const cancel = () => {
    setMessage(null);
    if (Object.values(keepless(tool, texts)).some(Boolean) || work.spots.length) {
      setTexts((now) => keeping(tool, now));
      setWork(IDLE);
    } else if (isDraw(tool)) pick("select");
    else if (selected.length) setPicked([]);
    else onDone();
    stage.current?.focus();
  };

  // ── what can be done with a selection ───────────────────────────────────────
  const entities = selected.map((id) => d.entities[id] as DraftEntity);
  const middle = (): P => {
    const boxes = selected.flatMap((id) => session.book.pages.get(id)?.box ?? []);
    const [x0, x1] = [Math.min(...boxes.map((b) => b.x0)), Math.max(...boxes.map((b) => b.x1))];
    const [y0, y1] = [Math.min(...boxes.map((b) => b.y0)), Math.max(...boxes.map((b) => b.y1))];
    return boxes.length ? [(x0 + x1) / 2, (y0 + y1) / 2] : [0, 0];
  };
  const move = (label: string, m: Move, key?: string) =>
    edit(label, { set: entities.map((e) => movedEntity(e, m)), remove: [] }, key ? { key } : {});
  const add = (label: string, list: DraftEntity[], by: P) => {
    const names = new Map(list.map((e) => [e.id, newId()]));
    // Copies hold on to copies; what is not among them stays where it was measured.
    const made = list.map((e) => renamed(movedEntity(e, { by }), names));
    const known = new Set([...Object.keys(d.entities), ...names.values()]);
    const set = made
      .filter((e) => session.canStand(e, known))
      .map((e) => (layers.some((l) => l.id === e.layer) ? e : { ...e, layer }));
    if (set.length && session.commit(label, { set, remove: [] })) setPicked(set.map((e) => e.id));
  };
  const paste = [10 * d.scale, -10 * d.scale] as const;
  const erase = () => {
    if (selected.length && edit("Delete", without(d.entities, selected), {})) setPicked([]);
  };
  const joinAll = () => edit("Join", join(d.entities, selected));
  const breakAll = () => {
    const change: Change = { set: [], remove: [] };
    let why = "Pick an outline";
    for (const e of entities) {
      const r = breakUp(e, newId);
      if (refused(r)) why = r.why;
      else change.set.push(...r.set);
    }
    if (edit("Break up", change.set.length ? change : { why }))
      setPicked(change.set.map((e) => e.id));
  };

  const saveDxf = async () => {
    const { writeDxf } = await import("@rune/drafting");
    const { text } = writeDxf(session.stored);
    const file = `${name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "Drawing"}.dxf`;
    await saveExport(new Blob([text], { type: "image/vnd.dxf" }), file, {
      doc: store.getState().doc,
    });
  };

  const selectAll = () => {
    if (tool !== "select") pick("select");
    const no = new Set(layers.filter((l) => l.hidden || l.locked).map((l) => l.id));
    setPicked(Object.values(d.entities).flatMap((x) => (no.has(x.layer) ? [] : [x.id])));
  };

  const onKey = (e: ReactKeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const done = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === "Escape") {
      done();
      return cancel();
    }
    if (mod) {
      const action = {
        a: selectAll,
        d: () => selected.length && add("Duplicate", entities, paste),
        c: () => {
          if (selected.length) copied = entities;
        },
        x: () => {
          if (!selected.length) return;
          copied = entities;
          erase();
        },
        v: () => copied.length && add("Paste", copied, paste),
        j: joinAll,
      }[key];
      if (action) {
        done();
        action();
      }
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      done();
      if (work.spots.length) return setWork({ spots: work.spots.slice(0, -1) });
      return erase();
    }
    if (e.key === "Enter" && isDraw(tool)) {
      done();
      const finish = DRAW_TOOLS[tool].finish;
      if (stage.current?.placed() || !finish) return stage.current?.enter();
      return step(finish(context, work));
    }
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[
      e.key
    ] as [number, number] | undefined;
    if (arrow) {
      done();
      if (isDraw(tool)) return stage.current?.point(arrow, e.shiftKey ? 1 : 10);
      const by = (d.unit === "ft" ? 25.4 : MM[d.unit]) * (e.shiftKey ? 10 : 1);
      if (selected.length) move("Move", { by: [arrow[0] * by, arrow[1] * by] }, "nudge");
      return;
    }
    if (e.key === "[" || e.key === "]") {
      done();
      const ids = Object.keys(d.entities);
      const at = ids.indexOf(selected[0] ?? "");
      const next = ids[(at + (e.key === "]" ? 1 : -1) + ids.length) % (ids.length || 1)];
      if (next) {
        if (tool !== "select") pick("select");
        setPicked([next]);
      }
      return;
    }
    if (key === "0" && !fields.length) {
      done();
      return stage.current?.fit();
    }
    // Digits go straight into the first field, `<` into the angle.
    if (fields.length && /^[\d.,<\-⌀]$/.test(e.key)) {
      done();
      const f = e.key === "<" ? fields.find((x) => x.kind === "angle") : fields[0];
      if (!f) return;
      setTexts({ ...texts, [f.id]: e.key === "<" ? "" : e.key });
      const input = document.querySelectorAll<HTMLInputElement>(".dr-entry .dr-value input")[
        fields.indexOf(f)
      ];
      // At once, because the next digit may come before the next picture.
      input?.focus();
      return;
    }
    if (e.key === "+" || e.key === "=") return stage.current?.zoom(1.25);
    if (e.key === "-") return stage.current?.zoom(0.8);
    const next = TOOLS.find((t) => t.key.toLowerCase() === key);
    if (next && !e.altKey) {
      done();
      pick(next.id);
    }
  };

  /** The drawing's keys also work right after a tool or button was pressed beside it. */
  const onKeyBeside = (e: ReactKeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    // Menus and dialogs send their keys here too, although they lie elsewhere on the page.
    if (e.defaultPrevented || !e.currentTarget.contains(target)) return;
    if (isTypingTarget(target) || target.closest(".dr-stage")) return;
    // These belong to the button itself, and in the settings so does everything but commands.
    if (["Enter", " ", "Tab"].includes(e.key) || e.key.startsWith("Arrow")) return;
    const command = e.ctrlKey || e.metaKey || e.key === "Escape";
    if (command || !target.closest(".dr-side")) onKey(e);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keyboard commands for the drawing and its tools
    <div className="dr" data-testid="drafting-editor" onKeyDown={onKeyBeside}>
      <header className="dr-bar">
        <Button variant="primary" onPress={onDone}>
          Done
        </Button>
        <strong title={name}>{name}</strong>
        {selected.length ? (
          <span className="dr-acts">
            <IconButton
              icon={Copy}
              label="Duplicate"
              shortcut="Ctrl+D"
              onPress={() => add("Duplicate", entities, paste)}
            />
            <IconButton
              icon={RotateCcw}
              label="Turn a quarter"
              onPress={() => move("Turn", { about: middle(), turn: 90 })}
            />
            <IconButton
              icon={FlipHorizontal2}
              label="Mirror left to right"
              onPress={() => move("Mirror", { about: middle(), mirror: 90 })}
            />
            <IconButton
              icon={FlipVertical2}
              label="Mirror top to bottom"
              onPress={() => move("Mirror", { about: middle(), mirror: 0 })}
            />
            <IconButton
              icon={Combine}
              label="Join"
              shortcut="Ctrl+J"
              isDisabled={selected.length < 2}
              onPress={joinAll}
            />
            <IconButton
              icon={Split}
              label="Break up"
              isDisabled={!entities.some((e) => e.type === "polyline")}
              onPress={breakAll}
            />
            <IconButton icon={Trash2} label="Delete" shortcut="Del" onPress={erase} />
          </span>
        ) : null}
        <span className="dr-spacer" />
        <IconButton icon={Minus} label="Zoom out" onPress={() => stage.current?.zoom(0.8)} />
        <output className="dr-zoom" aria-label="Zoom, against paper size">
          {percent(zoom / paperZoom(d.scale))}
        </output>
        <IconButton icon={Plus} label="Zoom in" onPress={() => stage.current?.zoom(1.25)} />
        <IconButton icon={Maximize} label="Show all" onPress={() => stage.current?.fit()} />
        <Menu
          trigger={
            <RacButton className="ct-icon" aria-label="More">
              <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
            </RacButton>
          }
        >
          <MenuItem id="dxf" onAction={() => void saveDxf()}>
            Export DXF
          </MenuItem>
          <MenuItem id="all" hint="Ctrl+A" onAction={selectAll}>
            Select all
          </MenuItem>
        </Menu>
      </header>
      <Entry
        tool={tool}
        prompt={
          isDraw(tool)
            ? DRAW_TOOLS[tool].prompt(work)
            : (TOOLS.find((t) => t.id === tool)?.label ?? "")
        }
        fields={fields}
        texts={texts}
        bad={bad}
        unit={d.unit}
        precision={d.precision}
        defaults={typed}
        options={context.options}
        live={live}
        message={message}
        firstField={firstField}
        onType={(id, text) => {
          setTexts((now) => ({
            ...now,
            ...(id === "radius" && { diameter: "" }),
            ...(id === "diameter" && { radius: "" }),
            [id]: text,
          }));
          setMessage(null);
        }}
        onOptions={(patch) => setChoices((now) => ({ ...now, ...patch }))}
        onEnter={() => stage.current?.enter()}
        onCancel={cancel}
      />
      <div className="dr-body">
        <Rail tool={tool} onChange={pick} />
        <Stage
          session={session}
          tool={tool}
          work={work}
          context={context}
          selected={selected}
          snaps={snaps}
          grid={grid}
          drafting={d}
          ground={ground}
          name={`${name}, technical drawing`}
          api={hold}
          undo={() => store.getState().undo()}
          redo={() => store.getState().redo()}
          onStep={step}
          onSelect={setPicked}
          onLive={(values, why) => live.current?.({ values, why })}
          onZoom={setZoom}
          onEdit={(id) => {
            setPicked([id]);
            requestAnimationFrame(() =>
              side.current?.querySelector<HTMLInputElement>("section input")?.focus(),
            );
          }}
          onKey={onKey}
        />
        <aside ref={side} className="dr-side" aria-label="Drawing settings">
          {selected.length ? (
            <Selection key={selected.join()} d={d} session={session} ids={selected} onEdit={edit} />
          ) : null}
          {selected.length ? (
            <RulesSection d={d} session={session} ids={selected} onWhy={setMessage} />
          ) : null}
          <LayersSection d={d} session={session} active={layer} onActive={setActive} />
          <SheetSection d={d} session={session} />
          <SnapSection snaps={snaps} grid={grid} onSnaps={setSnaps} onGrid={setGrid} />
        </aside>
      </div>
    </div>
  );
}

/** Radius and distance stay for the next use; lengths and angles belong to one point. */
const KEEPS = new Set(["fillet", "chamfer", "offset"]);
const keeping = (tool: ToolId, texts: Record<string, string>) => (KEEPS.has(tool) ? texts : {});
const keepless = (tool: ToolId, texts: Record<string, string>) => (KEEPS.has(tool) ? {} : texts);
const percent = (n: number) => `${n < 0.1 ? (n * 100).toPrecision(2) : Math.round(n * 100)}%`;
