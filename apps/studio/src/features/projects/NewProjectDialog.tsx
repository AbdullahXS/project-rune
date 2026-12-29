import type { RuneDocument } from "@rune/document";
import { getEntry } from "@rune/patterns/catalog";
import { resolveTheme } from "@rune/patterns/theme";
import { ArrowLeft, Plus, Type } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Form, Radio, RadioGroup } from "react-aria-components";
import { navigate } from "../../app/router.ts";
import { storeBundled } from "../../create/pictures.ts";
import { validKitDna } from "../../editor/dna/kit-file.ts";
import { NO_WORDS } from "../../editor/generate/ContentForm.tsx";
import { reportError } from "../../engine/errors.ts";
import { Region } from "../../engine/Region.tsx";
import { useEngineSettings } from "../../engine/settings.ts";
import { entriesOf } from "../../entries/index.ts";
import { type BrandKit, getPlatform } from "../../platform/index.ts";
import { Button, Dialog, TextField } from "../../ui/primitives.tsx";
import { markFresh } from "../../workspaces/fresh.ts";
import { GROUPS, WORKSPACES, type WorkspaceId, workspaceInfo } from "../../workspaces/registry.ts";
import { setupOf } from "../../workspaces/setup.ts";
import { WorkspaceMark } from "../../workspaces/WorkspaceMark.tsx";
import { FilmThumb } from "./FilmThumb.tsx";
import { FrameThumb } from "./FrameThumb.tsx";
import {
  categoriesOf,
  choose,
  entryOf,
  filmOf,
  includeOf,
  lookOf,
  nameOf,
  type SetupState,
  sizeOf,
  startIn,
  visibleEntries,
} from "./new-project-state.ts";
import { BLANK, type BuildInput, buildProject } from "./project-builder.ts";
import { SetupPanel } from "./SetupPanel.tsx";
import { holdStills, resumeStills } from "./still-gate.ts";
import "./projects.css";
import { useSeen } from "./use-seen.ts";

const FromWords = lazy(() => import("../../editor/generate/FromWords.tsx"));

/** Gallery previews are built once per session; they always show the template's own look. */
const gallery = new Map<string, Promise<RuneDocument>>();
function galleryDoc(workspace: WorkspaceId, id: string): Promise<RuneDocument> {
  let doc = gallery.get(id);
  if (!doc) {
    const state = { ...startIn(workspace), templateId: id };
    doc = buildProject({
      kind: state.kind,
      templateId: id,
      name: "Preview",
      size: sizeOf(state) ?? undefined,
    });
    gallery.set(id, doc);
    doc.catch(() => gallery.delete(id));
  }
  return doc;
}

function GalleryThumb({ workspace, id }: { workspace: WorkspaceId; id: string }) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [doc, setDoc] = useState<RuneDocument | null>(null);
  useEffect(() => {
    if (!seen) return;
    let live = true;
    galleryDoc(workspace, id).then(
      (d) => live && setDoc(d),
      (error) => reportError(error, "template preview"),
    );
    return () => {
      live = false;
    };
  }, [seen, workspace, id]);
  const kind = setupOf(workspace).film ? "film" : workspaceInfo(workspace)?.kind;
  const pages = doc ? doc.pageOrder.slice(0, kind === "ui" ? 3 : 1) : [];
  return (
    <div ref={ref} className="template-preview" data-kind={kind} aria-hidden>
      {doc?.compositions && Object.keys(doc.compositions).length ? (
        <FilmThumb doc={doc} at={getEntry(id)?.still} />
      ) : doc ? (
        pages.map((pageId) => <FrameThumb key={pageId} doc={doc} pageId={pageId} />)
      ) : null}
    </div>
  );
}

/** Choose the type of work, a starting point and its options, then create and open the project. */
export function NewProjectDialog({
  open,
  onClose,
  initialWorkspace,
  initialTemplate,
}: {
  open: boolean;
  onClose: () => void;
  initialWorkspace?: WorkspaceId | undefined;
  initialTemplate?: string | undefined;
}) {
  const [state, setState] = useState<SetupState>(() => ({
    ...startIn(initialWorkspace ?? "website"),
    templateId: initialTemplate ?? BLANK,
  }));
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [kits, setKits] = useState<BrandKit[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<RuneDocument | null>(null);
  /** Another way to begin than from a template: `words`, or one of the entry files. */
  const [source, setSource] = useState<string | null>(null);
  const [words, setWords] = useState(NO_WORDS);
  const [composed, setComposed] = useState<RuneDocument | null>(null);
  const designing = !useEngineSettings().off.includes("generate");
  const film = filmOf(state);
  const films = setupOf(state.workspace).film !== undefined;
  // Words compose pages; films, photos and drawings start from pictures.
  const wordy =
    designing && !films && !["photo", "logo", "illustration", "pattern"].includes(state.workspace);
  const others = entriesOf("newProject").filter((e) => e.suits?.(state.workspace) ?? true);
  const other = others.find((e) => e.id === source);
  const composing = other !== undefined || (source === "words" && wordy);
  const begin = (id: string) => {
    setState((s) => choose(s, { templateId: BLANK }));
    setComposed(null);
    setSource(id);
  };

  useEffect(() => {
    if (!open) return;
    let live = true;
    Promise.resolve(getPlatform().kits?.list())
      .then((list) => live && setKits((list ?? []).filter((k) => validKitDna(k).ok)))
      .catch((e) => reportError(e, "brand kits"));
    return () => {
      live = false;
    };
  }, [open]);

  const entry = entryOf(state);
  const size = sizeOf(state);
  const sizeOk = (state.kind === "website" || size !== null) && (!films || film !== null);

  const look = useMemo(() => {
    const kit = state.palette.startsWith("kit:")
      ? kits.find((k) => `kit:${k.id}` === state.palette)
      : undefined;
    return {
      paletteId: kit ? undefined : state.palette || undefined,
      pairingId: state.pairingId || undefined,
      mode: state.mode ?? undefined,
      kit: kit ? { id: kit.id, dna: kit.dna, syncedAt: new Date().toISOString() } : undefined,
    };
  }, [state.palette, state.pairingId, state.mode, kits]);

  const theme = useMemo(() => resolveTheme(lookOf(entry), look), [entry, look]);

  const input = useCallback(
    (name: string): BuildInput => ({
      workspace: state.workspace,
      kind: state.kind,
      templateId: state.templateId,
      name,
      ...look,
      size: size ?? undefined,
      include: includeOf(state),
      ...(film && { fps: film.fps, seconds: film.seconds }),
    }),
    [state, look, size, film],
  );

  // The preview is the real document that would be created, rebuilt when a choice changes it.
  const signature = JSON.stringify([
    state.workspace,
    state.templateId,
    state.palette,
    state.pairingId,
    state.mode,
    size,
    state.excluded,
    film,
    kits.length,
  ]);
  const inputRef = useRef(input);
  inputRef.current = input;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the signature covers every input
  useEffect(() => {
    if (!open || !sizeOk) return;
    let live = true;
    buildProject(inputRef.current("Preview")).then(
      (doc) => live && setPreview(doc),
      (e) => reportError(e, "preview"),
    );
    return () => {
      live = false;
    };
  }, [open, signature, sizeOk]);

  // Pictures of templates are stored just before the project that needs them.
  useEffect(() => (open ? getPlatform().blobs.holdForEditor() : undefined), [open]);

  // The dialog goes when the project opens.
  useEffect(() => resumeStills, []);

  const name = nameOf(state);
  const create = async () => {
    const trimmed = name.trim() || nameOf({ ...state, name: null });
    if (busy || !sizeOk || (composing && !composed)) return;
    setBusy(true);
    setError(null);
    holdStills();
    try {
      const made = await buildProject(input(trimmed.slice(0, 200)));
      // The chosen composition, as a project of its own with its own id and name.
      const doc: RuneDocument =
        composing && composed
          ? {
              ...structuredClone(composed),
              id: made.id,
              meta: { ...made.meta, lang: composed.meta.lang },
            }
          : made;
      await storeBundled(doc);
      await getPlatform().projects.put(doc);
      markFresh(doc.id);
      navigate({ name: "editor", id: doc.id });
    } catch (e) {
      reportError(e, "new project");
      setError("The project could not be saved in this browser.");
      resumeStills();
      setBusy(false);
    }
  };

  const categories = categoriesOf(state.workspace);
  const entries = visibleEntries(state.workspace, category, query);
  const galleryRef = useRef<HTMLDivElement>(null);

  return (
    <Dialog title="New project" isOpen={open} onOpenChange={(o) => !o && onClose()} wide>
      <Form
        className="np"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <div className="np-body">
          <div className="np-source">
            <RadioGroup
              aria-label="Type of work"
              className="np-types"
              value={state.workspace}
              onChange={(v) => {
                setState((s) => choose(s, { workspace: v as WorkspaceId }));
                setComposed(null);
                setCategory("");
                setQuery("");
                galleryRef.current?.scrollTo?.({ top: 0 });
              }}
            >
              {GROUPS.map((group) => (
                <div key={group.id} className="np-group">
                  <span className="np-group-name">{group.label}</span>
                  {WORKSPACES.filter((w) => w.group === group.id).map((w) => (
                    <Radio key={w.id} value={w.id} className="np-type">
                      <WorkspaceMark id={w.id} size={24} />
                      <span>{w.label}</span>
                    </Radio>
                  ))}
                </div>
              ))}
            </RadioGroup>
          </div>

          <section className="np-browse" aria-label="Templates">
            {composing ? (
              <>
                <Button
                  variant="ghost"
                  className="np-back"
                  onPress={() => {
                    setSource(null);
                    setComposed(null);
                  }}
                >
                  <ArrowLeft size={14} aria-hidden /> Templates
                </Button>
                <Suspense fallback={<p className="hint">Loading…</p>}>
                  {other ? (
                    <Region key={other.id} name={other.label}>
                      <other.Component workspace={state.workspace} onChosen={setComposed} />
                    </Region>
                  ) : (
                    <FromWords
                      words={words}
                      onWords={setWords}
                      onChosen={setComposed}
                      options={{
                        target: state.kind,
                        width: size?.width ?? 1280,
                        height: size?.height ?? 800,
                        paletteId: look.paletteId,
                        pairingId: look.pairingId,
                        mode: look.mode,
                        dna: look.kit?.dna,
                      }}
                    />
                  )}
                </Suspense>
              </>
            ) : (
              <>
                <div className="np-filter">
                  <input
                    type="search"
                    className="input np-search"
                    aria-label="Search templates"
                    placeholder="Search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                  />
                  {categories.length > 1 ? (
                    <fieldset className="np-categories">
                      <legend className="sr-only">Category</legend>
                      {["", ...categories].map((c) => (
                        <button
                          key={c || "all"}
                          type="button"
                          aria-pressed={category === c}
                          onClick={() => setCategory(c)}
                        >
                          {c || "All"}
                        </button>
                      ))}
                    </fieldset>
                  ) : null}
                </div>
                {/* Enter on a card creates the project (a radio has no implicit submit). */}
                {/* biome-ignore lint/a11y/noStaticElementInteractions: key handler delegates for the radio cards inside */}
                <div
                  className="np-scroll"
                  ref={galleryRef}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !busy) {
                      e.preventDefault();
                      void create();
                    }
                  }}
                >
                  {wordy ? (
                    <Button className="np-words" onPress={() => begin("words")}>
                      <Type size={14} aria-hidden /> Design from your words
                    </Button>
                  ) : null}
                  {others.map(({ id, label, icon: Icon }) => (
                    <Button key={id} className="np-words" onPress={() => begin(id)}>
                      <Icon size={14} aria-hidden /> {label}
                    </Button>
                  ))}
                  <RadioGroup
                    aria-label="Start from"
                    value={state.templateId}
                    onChange={(id) => setState((s) => choose(s, { templateId: id }))}
                    className="np-gallery"
                  >
                    <Radio value={BLANK} className="template-card">
                      <div
                        className="template-preview template-blank"
                        data-kind={films ? "film" : state.kind}
                        aria-hidden
                      >
                        <span>
                          <Plus size={20} strokeWidth={1.5} />
                        </span>
                      </div>
                      <span className="template-name">Blank</span>
                    </Radio>
                    {entries.map((e) => (
                      <Radio key={e.id} value={e.id} className="template-card" data-template={e.id}>
                        <GalleryThumb workspace={state.workspace} id={e.id} />
                        <span className="template-name">{e.name}</span>
                      </Radio>
                    ))}
                  </RadioGroup>
                  {entries.length === 0 ? <p className="home-note">No matches</p> : null}
                </div>
              </>
            )}
          </section>

          <SetupPanel
            state={state}
            setState={setState}
            preview={
              composing ? composed : preview?.meta.workspace === state.workspace ? preview : null
            }
            theme={theme}
            kits={kits}
          />
        </div>

        {error ? (
          <div className="notice" role="alert">
            {error}
          </div>
        ) : null}
        <div className="np-foot">
          <TextField
            label="Name"
            value={name}
            onChange={(value) => setState((s) => ({ ...s, name: value }))}
            maxLength={200}
          />
          <div className="dialog-actions">
            <Button onPress={onClose}>Cancel</Button>
            <Button
              variant="primary"
              type="submit"
              isDisabled={busy || !sizeOk || (composing && !composed)}
            >
              Create
            </Button>
          </div>
        </div>
      </Form>
    </Dialog>
  );
}
