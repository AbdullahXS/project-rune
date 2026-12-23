import { PATTERN_CATEGORIES, PATTERNS } from "@rune/patterns";
import {
  ArrowLeft,
  Download,
  LayoutPanelTop,
  Monitor,
  Plus,
  Redo2,
  Smartphone,
  Tablet,
  Undo2,
} from "lucide-react";
import { useState } from "react";
import { navigate } from "../app/router.ts";
import { AccountMenu } from "../features/auth/AccountMenu.tsx";
import { exportProject } from "../features/project-files.ts";
import { EditorSyncStatus } from "../features/sync/EditorSyncStatus.tsx";
import {
  type EditorMode,
  selectCanRedo,
  selectCanUndo,
  type Viewport,
} from "../store/editor-store.ts";
import { Button, IconButton, Menu, MenuItem, Segmented } from "../ui/primitives.tsx";
import { ThemeToggle } from "../ui/ThemeToggle.tsx";
import { editorExtensions } from "./extensions.ts";
import { insertPattern } from "./insert-pattern.ts";
import { useEditor, useEditorStore } from "./store-context.tsx";

const CATEGORY_LABEL: Record<(typeof PATTERN_CATEGORIES)[number], string> = {
  navigation: "Navigation",
  hero: "Hero",
  "social-proof": "Proof",
  features: "Features",
  pricing: "Pricing",
  faq: "FAQ",
  cta: "Call to action",
  contact: "Contact",
  footer: "Footer",
};

const SAVE_TEXT = { saved: "Saved", saving: "Saving…", error: "Save failed" } as const;

export function TopBar() {
  const store = useEditorStore();
  const name = useEditor((s) => s.doc.meta.name);
  const projectId = useEditor((s) => s.doc.id);
  const mode = useEditor((s) => s.mode);
  const viewport = useEditor((s) => s.viewport);
  const saveState = useEditor((s) => s.saveState);
  const canUndo = useEditor(selectCanUndo);
  const canRedo = useEditor(selectCanRedo);
  const get = store.getState;
  // Sections and screen sizes belong to responsive pages, not artboards or components.
  const pageTools = useEditor((s) => !s.componentId && !s.doc.pages[s.activePageId]?.artboard);

  const insertSection = (patternId: string) => {
    const r = insertPattern(store, patternId);
    if (!r.ok) console.error("Insert failed", r.message);
  };

  const [problem, setProblem] = useState<string | null>(null);
  const exportRune = async () => {
    setProblem(null);
    try {
      await get().flush();
      const { missing } = await exportProject(get().doc);
      if (missing > 0) {
        setProblem(`Exported, but ${missing} image or font file(s) are not stored on this device.`);
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Export failed.");
    }
  };

  return (
    <header className="topbar">
      <IconButton
        icon={ArrowLeft}
        label="Back to projects"
        onPress={() =>
          void get()
            .flush()
            .finally(() => navigate({ name: "home" }))
        }
      />
      <span className="project-title" title={name}>
        {name}
      </span>
      <div className="sep" />
      <Segmented<EditorMode>
        label="Editing mode"
        value={mode}
        onChange={(m) => get().setMode(m)}
        options={[
          { id: "guided", label: "Guided" },
          { id: "advanced", label: "Advanced" },
        ]}
      />
      {pageTools ? (
        <Menu
          trigger={
            <Button variant="ghost">
              <Plus size={15} aria-hidden /> Insert
            </Button>
          }
        >
          {PATTERN_CATEGORIES.flatMap((category) =>
            PATTERNS.filter((p) => p.category === category).map((p) => (
              <MenuItem
                key={p.id}
                id={p.id}
                icon={LayoutPanelTop}
                hint={CATEGORY_LABEL[category]}
                onAction={() => insertSection(p.id)}
              >
                {p.name}
              </MenuItem>
            )),
          )}
        </Menu>
      ) : null}
      <div className="spacer" />
      {pageTools ? (
        <Segmented<Viewport>
          label="Viewport"
          value={viewport}
          onChange={(v) => get().setViewport(v)}
          iconOnly
          options={[
            { id: "desktop", label: "Desktop", icon: Monitor, title: "Desktop 1440" },
            { id: "tablet", label: "Tablet", icon: Tablet, title: "Tablet 834" },
            { id: "mobile", label: "Mobile", icon: Smartphone, title: "Mobile 390" },
          ]}
        />
      ) : null}
      <div className="spacer" />
      <IconButton
        icon={Undo2}
        label="Undo"
        shortcut="Ctrl+Z"
        isDisabled={!canUndo}
        onPress={() => get().undo()}
      />
      <IconButton
        icon={Redo2}
        label="Redo"
        shortcut="Ctrl+Shift+Z"
        isDisabled={!canRedo}
        onPress={() => get().redo()}
      />
      <span className="save-state" data-state={saveState} role="status">
        <span className="save-dot" aria-hidden />
        {SAVE_TEXT[saveState]}
      </span>
      <EditorSyncStatus projectId={projectId} projectName={name} flush={() => get().flush()} />
      <IconButton icon={Download} label="Export .rune" onPress={() => void exportRune()} />
      {problem ? (
        <span className="field-error" role="alert">
          {problem}
        </span>
      ) : null}
      {editorExtensions.panels.map((p) => (
        <Button key={p.id} onPress={() => store.getState().openPanel(p.id)}>
          {p.title}
          {p.badge ? <p.badge /> : null}
        </Button>
      ))}
      {editorExtensions.topBar.map(({ id, Component }) => (
        <Component key={id} />
      ))}
      <ThemeToggle />
      <AccountMenu />
    </header>
  );
}
