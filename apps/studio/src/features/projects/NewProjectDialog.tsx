import type { RuneDocument } from "@rune/document";
import { categoriesFor, type ProjectKind } from "@rune/patterns/catalog";
import { resolveTheme } from "@rune/patterns/theme";
import { AppWindow, Palette, Smartphone } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Form, Radio, RadioGroup } from "react-aria-components";
import { navigate } from "../../app/router.ts";
import { validKitDna } from "../../editor/dna/kit-file.ts";
import { type BrandKit, getPlatform } from "../../platform/index.ts";
import { Button, Dialog, TextField } from "../../ui/primitives.tsx";
import { FrameThumb } from "./FrameThumb.tsx";
import { KIND_LABEL } from "./format.ts";
import {
  choose,
  entryOf,
  includeOf,
  initialState,
  lookOf,
  nameOf,
  type SetupState,
  sizeOf,
  visibleEntries,
} from "./new-project-state.ts";
import { BLANK, type BuildInput, buildProject } from "./project-builder.ts";
import { SetupPanel } from "./SetupPanel.tsx";
import "./projects.css";
import { useSeen } from "./use-seen.ts";

const TYPES: { kind: ProjectKind; icon: typeof AppWindow; note: string }[] = [
  { kind: "website", icon: AppWindow, note: "Responsive pages you can export as a site" },
  { kind: "ui", icon: Smartphone, note: "App screens on one canvas, linked together" },
  { kind: "graphic", icon: Palette, note: "Posts, slides, print and ads at exact sizes" },
];

/** Gallery previews are built once per session; they always show the template's own look. */
const gallery = new Map<string, Promise<RuneDocument>>();
function galleryDoc(kind: ProjectKind, id: string): Promise<RuneDocument> {
  let doc = gallery.get(id);
  if (!doc) {
    doc = buildProject({
      kind,
      templateId: id,
      name: "Preview",
      size: sizeOf({ ...initialState, kind, templateId: id }) ?? undefined,
    });
    gallery.set(id, doc);
    doc.catch(() => gallery.delete(id));
  }
  return doc;
}

function GalleryThumb({ kind, id }: { kind: ProjectKind; id: string }) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [doc, setDoc] = useState<RuneDocument | null>(null);
  useEffect(() => {
    if (!seen) return;
    let live = true;
    galleryDoc(kind, id).then(
      (d) => live && setDoc(d),
      (error) => console.error("Template preview failed", error),
    );
    return () => {
      live = false;
    };
  }, [seen, kind, id]);
  const pages = doc ? doc.pageOrder.slice(0, kind === "ui" ? 3 : 1) : [];
  return (
    <div ref={ref} className="template-preview" data-kind={kind} aria-hidden>
      {doc ? pages.map((pageId) => <FrameThumb key={pageId} doc={doc} pageId={pageId} />) : null}
    </div>
  );
}

/** Choose the type of work, a starting point and its options, then create and open the project. */
export function NewProjectDialog({
  open,
  onClose,
  initialKind,
  initialTemplate,
}: {
  open: boolean;
  onClose: () => void;
  initialKind?: ProjectKind | undefined;
  initialTemplate?: string | undefined;
}) {
  const [state, setState] = useState<SetupState>(() => ({
    ...initialState,
    kind: initialKind ?? "website",
    templateId: initialTemplate ?? BLANK,
  }));
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [kits, setKits] = useState<BrandKit[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<RuneDocument | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    Promise.resolve(getPlatform().kits?.list())
      .then((list) => live && setKits((list ?? []).filter((k) => validKitDna(k).ok)))
      .catch((e) => console.error("Could not list brand kits", e));
    return () => {
      live = false;
    };
  }, [open]);

  const entry = entryOf(state);
  const size = sizeOf(state);
  const sizeOk = state.kind === "website" || size !== null;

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
      kind: state.kind,
      templateId: state.templateId,
      name,
      ...look,
      size: size ?? undefined,
      include: includeOf(state),
    }),
    [state, look, size],
  );

  // The preview is the real document that would be created, rebuilt when a choice changes it.
  const signature = JSON.stringify([
    state.kind,
    state.templateId,
    state.palette,
    state.pairingId,
    state.mode,
    size,
    state.excluded,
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
      (e) => console.error("Preview failed", e),
    );
    return () => {
      live = false;
    };
  }, [open, signature, sizeOk]);

  const name = nameOf(state);
  const create = async () => {
    const trimmed = name.trim() || nameOf({ ...state, name: null });
    if (busy || !sizeOk) return;
    setBusy(true);
    setError(null);
    try {
      const doc = await buildProject(input(trimmed.slice(0, 200)));
      await getPlatform().projects.put(doc);
      navigate({ name: "editor", id: doc.id });
    } catch (e) {
      console.error("Could not create project", e);
      setError("The project could not be saved in this browser.");
      setBusy(false);
    }
  };

  const categories = categoriesFor(state.kind);
  const entries = visibleEntries(state.kind, category, query);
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
        <RadioGroup
          aria-label="Type of work"
          className="np-types"
          value={state.kind}
          onChange={(v) => {
            setState((s) => choose(s, { kind: v as ProjectKind }));
            setCategory("");
            setQuery("");
            galleryRef.current?.scrollTo?.({ top: 0 });
          }}
        >
          {TYPES.map(({ kind, icon: Icon, note }) => (
            <Radio key={kind} value={kind} className="np-type" data-kind={kind}>
              <span className="np-type-mark" aria-hidden>
                <Icon size={18} strokeWidth={1.75} />
              </span>
              <span className="np-type-text">
                <span className="np-type-name">{KIND_LABEL[kind]}</span>
                <span className="np-type-note">{note}</span>
              </span>
            </Radio>
          ))}
        </RadioGroup>

        <div className="np-body">
          <section className="np-browse" aria-label="Templates">
            <input
              type="search"
              className="input np-search"
              aria-label="Search templates"
              placeholder={`Search ${KIND_LABEL[state.kind].toLowerCase()} templates`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            />
            <fieldset className="np-chips">
              <legend className="sr-only">Category</legend>
              {["", ...categories].map((c) => (
                <button
                  key={c || "all"}
                  type="button"
                  className="np-chip"
                  aria-pressed={category === c}
                  onClick={() => setCategory(c)}
                >
                  {c || "All"}
                </button>
              ))}
            </fieldset>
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
              <RadioGroup
                aria-label="Start from"
                value={state.templateId}
                onChange={(id) => setState((s) => choose(s, { templateId: id }))}
                className="np-gallery"
              >
                <Radio
                  value={BLANK}
                  className="template-card"
                  aria-label="Blank. Start from scratch."
                >
                  <div className="template-preview template-blank" aria-hidden>
                    <span>+</span>
                  </div>
                  <span className="template-name">Blank</span>
                  <span className="template-desc">
                    {state.kind === "website"
                      ? "An empty page; add sections as you go."
                      : state.kind === "ui"
                        ? "One empty screen for the device you choose."
                        : "An empty artboard at any size."}
                  </span>
                </Radio>
                {entries.map((e) => (
                  <Radio key={e.id} value={e.id} className="template-card" data-template={e.id}>
                    <GalleryThumb kind={e.kind} id={e.id} />
                    <span className="template-name">{e.name}</span>
                    <span className="template-desc">{e.description}</span>
                    <span className="template-meta">
                      {e.category} · {e.frames.length}{" "}
                      {e.kind === "website"
                        ? e.frames.length === 1
                          ? "page"
                          : "pages"
                        : e.kind === "ui"
                          ? "screens"
                          : e.frames.length === 1
                            ? "design"
                            : "frames"}
                    </span>
                  </Radio>
                ))}
              </RadioGroup>
              {entries.length === 0 ? (
                <p className="hint">
                  No template matches. Clear the search or pick another category.
                </p>
              ) : null}
            </div>
          </section>

          <SetupPanel
            state={state}
            setState={setState}
            preview={preview?.meta.kind === state.kind ? preview : null}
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
            <Button variant="primary" type="submit" isDisabled={busy || !sizeOk}>
              Create project
            </Button>
          </div>
        </div>
      </Form>
    </Dialog>
  );
}
