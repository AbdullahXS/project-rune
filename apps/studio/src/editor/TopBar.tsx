import {
  ArrowLeft,
  Download,
  Ellipsis,
  Monitor,
  PanelLeft,
  PanelRight,
  Redo2,
  Smartphone,
  Tablet,
  Undo2,
} from "lucide-react";
import { useState } from "react";
import { Button as RacButton, Tooltip, TooltipTrigger } from "react-aria-components";
import { navigate } from "../app/router.ts";
import { Region } from "../engine/Region.tsx";
import { useEnabled } from "../engine/settings.ts";
import { AccountMenu } from "../features/auth/AccountMenu.tsx";
import { useAuthDialog } from "../features/auth/auth-dialog-store.ts";
import { exportProject } from "../features/project-files.ts";
import { EditorSyncStatus } from "../features/sync/EditorSyncStatus.tsx";
import {
  type EditorMode,
  selectCanRedo,
  selectCanUndo,
  type Viewport,
} from "../store/editor-store.ts";
import { useSession } from "../sync/hooks.ts";
import { Button, IconButton, Menu, MenuItem, Segmented } from "../ui/primitives.tsx";
import { ThemeToggle } from "../ui/ThemeToggle.tsx";
import { useTheme } from "../ui/theme.ts";
import { editorExtensions } from "./extensions.ts";
import { InsertPicker } from "./InsertPicker.tsx";
import { useEditor, useEditorStore } from "./store-context.tsx";

const SAVE_TEXT = { saved: "Saved", saving: "Saving…", error: "Save failed" } as const;

export function TopBar() {
  const store = useEditorStore();
  const name = useEditor((s) => s.doc.meta.name);
  const projectId = useEditor((s) => s.doc.id);
  const mode = useEditor((s) => s.mode);
  const viewport = useEditor((s) => s.viewport);
  const saveState = useEditor((s) => s.saveState);
  const saveProblem = useEditor((s) => s.saveProblem);
  const canUndo = useEditor(selectCanUndo);
  const canRedo = useEditor(selectCanRedo);
  const get = store.getState;
  const panels = useEnabled(editorExtensions.panels);
  const session = useSession();
  const signIn = useAuthDialog((s) => s.show);
  const [theme, toggleTheme] = useTheme();
  // Screen sizes belong to responsive pages; the insert library suits pages and artboards alike.
  const inComponent = useEditor((s) => Boolean(s.componentId));
  // The composition workspace brings its own insert, sizes and export.
  const composing = useEditor((s) => Boolean(s.compositionId));
  const pageTools = useEditor(
    (s) => !s.componentId && !s.compositionId && !s.doc.pages[s.activePageId]?.artboard,
  );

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
      <IconButton
        icon={PanelLeft}
        label="Sidebar"
        shortcut="Ctrl+\\"
        onPress={() => get().togglePanel("left")}
      />
      <span className="project-title" title={name}>
        {name}
      </span>
      <div className="topbar-wide" hidden={composing}>
        <Segmented<EditorMode>
          label="Editing mode"
          value={mode}
          onChange={(m) => get().setMode(m)}
          options={[
            { id: "guided", label: "Guided" },
            { id: "advanced", label: "Advanced" },
          ]}
        />
      </div>
      {inComponent || composing ? null : <InsertPicker />}
      <div className="spacer" />
      {pageTools ? (
        <div className="topbar-wide">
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
        </div>
      ) : null}
      <div className="spacer" />
      <IconButton
        icon={Undo2}
        label="Undo"
        shortcut="Ctrl+Z"
        isDisabled={!canUndo}
        onPress={() => get().undo()}
      />
      <div className="topbar-wide">
        <IconButton
          icon={Redo2}
          label="Redo"
          shortcut="Ctrl+Shift+Z"
          isDisabled={!canRedo}
          onPress={() => get().redo()}
        />
      </div>
      <span
        className="save-state"
        data-state={saveState}
        role="status"
        title={SAVE_TEXT[saveState]}
      >
        <span className="save-dot" aria-hidden />
        <span className={saveState === "error" ? undefined : "sr-only"}>
          {SAVE_TEXT[saveState]}
        </span>
      </span>
      {saveState === "error" ? (
        <>
          <Button variant="ghost" onPress={() => void get().flush()}>
            Retry
          </Button>
          {saveProblem?.code === "storage-full" ? (
            <Button variant="ghost" onPress={() => void exportRune()}>
              Download
            </Button>
          ) : null}
        </>
      ) : null}
      <EditorSyncStatus
        projectId={projectId}
        projectName={name}
        unsaved={saveState !== "saved"}
        flush={() => get().flush()}
      />
      <div className="topbar-wide">
        <IconButton icon={Download} label="Export .rune" onPress={() => void exportRune()} />
      </div>
      {problem ? (
        <span className="field-error" role="alert">
          {problem}
        </span>
      ) : null}
      <div className="topbar-wide">
        {(composing ? [] : panels).map((p) => (
          <TooltipTrigger key={p.id} delay={400} closeDelay={0}>
            <Button variant="ghost" onPress={() => store.getState().openPanel(p.id)}>
              {p.icon ? <p.icon size={16} aria-hidden /> : null}
              <span className={p.icon ? "sr-only" : undefined}>{p.title}</span>
              {p.badge ? <p.badge /> : null}
            </Button>
            <Tooltip className="tooltip" offset={6}>
              {p.title}
            </Tooltip>
          </TooltipTrigger>
        ))}
      </div>
      {(composing ? [] : editorExtensions.topBar).map(({ id, Component }) => (
        <Region key={id} name={id}>
          <Component />
        </Region>
      ))}
      <div className="topbar-wide">
        <ThemeToggle />
      </div>
      <div className="topbar-wide">
        <AccountMenu />
      </div>
      <div className="topbar-narrow">
        <Menu
          trigger={
            <RacButton className="btn btn-icon" aria-label="More">
              <Ellipsis size={16} aria-hidden />
            </RacButton>
          }
        >
          {composing ? null : (
            <MenuItem
              id="mode"
              onAction={() => get().setMode(mode === "guided" ? "advanced" : "guided")}
            >
              {mode === "guided" ? "Advanced" : "Guided"}
            </MenuItem>
          )}
          {pageTools
            ? (["desktop", "tablet", "mobile"] as const).map((v) => (
                <MenuItem key={v} id={v} onAction={() => get().setViewport(v)}>
                  {`${v[0]?.toUpperCase()}${v.slice(1)}`}
                </MenuItem>
              ))
            : null}
          <MenuItem id="redo" icon={Redo2} isDisabled={!canRedo} onAction={() => get().redo()}>
            Redo
          </MenuItem>
          {(composing ? [] : panels).map((p) => (
            <MenuItem key={p.id} id={p.id} onAction={() => get().openPanel(p.id)}>
              {p.title}
            </MenuItem>
          ))}
          <MenuItem
            id="account"
            onAction={() => {
              if (session.status !== "signedIn") signIn("signIn");
              else window.location.hash = "#/b/account/profile";
            }}
          >
            {session.status === "signedIn" ? "Account" : "Sign in"}
          </MenuItem>
          <MenuItem id="rune" icon={Download} onAction={() => void exportRune()}>
            Export .rune
          </MenuItem>
          <MenuItem id="theme" onAction={toggleTheme}>
            {theme === "dark" ? "Light theme" : "Dark theme"}
          </MenuItem>
        </Menu>
      </div>
      <IconButton icon={PanelRight} label="Inspector" onPress={() => get().togglePanel("right")} />
    </header>
  );
}
