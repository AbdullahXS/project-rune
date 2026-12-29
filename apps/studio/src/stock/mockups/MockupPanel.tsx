/** Pages of the project on real things: choose one, choose what lies on it, and it becomes a scene. */
import {
  commit,
  createDocument,
  createId,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import { useEffect, useMemo, useRef, useState } from "react";
import { nextCompositionName } from "../../composition/composition-commands.ts";
import { loadEngine } from "../../composition/engine.ts";
import { meshStorage } from "../../composition/mesh/files.ts";
import { Sheet } from "../../create/CreatePanel.tsx";
import { imageAsset } from "../../create/place.ts";
import { run } from "../../editor/commands.ts";
import { useEditor, useEditorStore } from "../../editor/store-context.tsx";
import { reportError } from "../../engine/errors.ts";
import { drawStill } from "../../features/projects/film-stills.ts";
import { Button } from "../../ui/primitives.tsx";
import { createSearch } from "../search.ts";
import { buildMockup } from "./build.ts";
import { drawFace, faceAsset } from "./face.ts";
import type { MeshStore, Mockup } from "./kit.ts";
import { MOCKUPS } from "./list.ts";
import "./mockups.css";

const GROUPS = [...new Set(MOCKUPS.map((m) => m.group))];
const describe = (m: Mockup) => ({ name: m.name, more: `${m.group} ${m.words}` });
const search = createSearch(MOCKUPS, describe);

export default function MockupPanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const active = useEditor((s) => s.activePageId);
  const pages = doc.pageOrder.flatMap((id) => doc.pages[id] ?? []);
  const [what, setWhat] = useState<Mockup>(() => fitting(doc, active));
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const found = useMemo(() => search(words.trim().toLowerCase()), [words]);

  // The page that is open lies on the first face; the pages after it on the others.
  const start = Math.max(0, doc.pageOrder.indexOf(active));
  const pageOf = (face: string, i: number) =>
    chosen[face] && doc.pages[chosen[face]]
      ? (chosen[face] as string)
      : ((doc.pageOrder[start + i] ?? doc.pageOrder[start]) as string);
  const faces = what.faces.map((f, i) => ({ ...f, pageId: pageOf(f.id, i) }));

  const make = async () => {
    setBusy(true);
    setMessage("");
    try {
      await loadEngine();
      const now = store.getState().doc;
      const pictures: Record<string, string> = {};
      const ops: Operation[] = [];
      for (const { id, pageId, width, height, kind, cloth } of faces) {
        const asset = await faceAsset(now, {
          pageId,
          width,
          height,
          kind,
          ...(cloth && { cloth }),
        });
        pictures[id] = asset.id;
        ops.push({ type: "asset.add", params: { asset } });
      }
      const keep: MeshStore = (mesh) =>
        meshStorage(mesh, (error) => setMessage(reportError(error, "mock-up").message));
      const built = buildMockup(what, pictures, keep, {
        name: nextCompositionName(now.compositions, what.name),
      });
      if (!run(store, [...ops, ...built.ops], "Add mock-up")) {
        setMessage("The mock-up could not be added.");
        return;
      }
      onClose();
      store.getState().openComposition(built.composition.id);
    } catch (error) {
      setMessage(reportError(error, "mock-up").message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Mock-ups" onClose={onClose}>
      <div className="mock">
        <div className="mock-list">
          <input
            type="search"
            className="input"
            aria-label="Search mock-ups"
            placeholder="Search"
            value={words}
            onChange={(e) => setWords(e.target.value)}
          />
          {GROUPS.map((group) => {
            const items = found.filter((m) => m.group === group);
            return items.length ? (
              <section key={group} aria-label={group}>
                <h3>{group}</h3>
                <ul>
                  {items.map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        aria-pressed={m.id === what.id}
                        onClick={() => setWhat(m)}
                      >
                        <img src={`./pictures/mockups/${m.id}.webp`} alt="" loading="lazy" />
                        <span>{m.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null;
          })}
          {found.length === 0 ? <p className="hint">Nothing by that name</p> : null}
        </div>
        <div className="mock-stage">
          <Preview doc={doc} what={what} faces={faces} />
          <div className="mock-faces">
            {faces.map((f) => (
              <label key={f.id}>
                <span>{f.label}</span>
                <select
                  className="input"
                  value={f.pageId}
                  onChange={(e) => setChosen({ ...chosen, [f.id]: e.target.value })}
                >
                  {pages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <Button variant="primary" isDisabled={busy} onPress={() => void make()}>
              {busy ? "Building…" : "Create"}
            </Button>
          </div>
          <p className="stock-note" role="status">
            {message}
          </p>
        </div>
      </div>
    </Sheet>
  );
}

/** What suits the shape of a page: a phone for a phone screen, a sign for a round mark. */
export function fitting(doc: RuneDocument, pageId: string): Mockup {
  const of = (id: string) => MOCKUPS.find((m) => m.id === id) as Mockup;
  const board = doc.pages[pageId]?.artboard;
  const work = doc.meta.workspace;
  if (work === "packaging") return of("box");
  if (work === "logo") return of("shop-sign");
  if (!board) return of("laptop");
  const shape = board.width / board.height;
  if (work === "app") return of(shape < 0.7 ? "phone-stone" : shape < 1.45 ? "tablet" : "laptop");
  if (shape < 0.55) return of("phone-stone");
  if (shape < 0.85) return of("poster");
  if (shape < 1.2) return of("tote");
  if (shape > 2.1) return of("billboard");
  if (shape > 1.4 && board.width < 1300) return of("cards");
  return of("desktop");
}

type Shown = {
  id: string;
  pageId: string;
  width: number;
  height: number;
  kind: "screen" | "print";
};

/** The real scene with the real pages, drawn small. */
function Preview({
  doc,
  what,
  faces,
}: {
  doc: RuneDocument;
  what: Mockup;
  faces: readonly Shown[];
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"waiting" | "drawn" | "failed">("waiting");
  const key = `${what.id} ${faces.map((f) => f.pageId).join(" ")}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `what` and `faces`
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    const control = new AbortController();
    const { signal } = control;
    setState("waiting");
    const draw = async () => {
      await loadEngine();
      const pictures: Record<string, string> = {};
      const ops: Operation[] = [];
      for (const { id, ...origin } of faces) {
        const face = await drawFace(doc, origin, { longest: 1100, signal });
        signal.throwIfAborted();
        const asset = await imageAsset(face.blob, "Preview", face);
        pictures[id] = asset.id;
        ops.push({ type: "asset.add", params: { asset } });
      }
      const built = buildMockup(what, pictures, (mesh) => meshStorage(mesh, () => {}));
      const made = commit(createDocument({ name: "Preview" }), [...ops, ...built.ops], {
        actor: "user",
        ids: createId,
      });
      if (!made.ok) throw new Error(made.error.message);
      const width = target.clientWidth * Math.min(2, window.devicePixelRatio || 1);
      await drawStill(made.doc, target, width, () => !signal.aborted);
      if (!signal.aborted) setState("drawn");
    };
    draw().catch((error) => {
      if (signal.aborted) return;
      reportError(error, "mock-up preview");
      setState("failed");
    });
    return () => control.abort();
  }, [key]);
  return (
    <div className="mock-picture" data-state={state}>
      <img src={`./pictures/mockups/${what.id}.webp`} alt="" />
      <canvas ref={canvas} role="img" aria-label={`${what.name} with your design`} />
      {state === "failed" ? <p>This device could not draw the preview</p> : null}
    </div>
  );
}
