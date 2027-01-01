/** The top of the editor window: the menu bar, and under it the toolbar. */
import {
  ArrowLeft,
  ChevronDown,
  Download,
  Monitor,
  PanelLeft,
  PanelRight,
  Redo2,
  Smartphone,
  Tablet,
  Undo2,
} from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { Tooltip, TooltipTrigger } from "react-aria-components";
import { useStore } from "zustand";
import { localChosen } from "../api/local.ts";
import { offersServer, useOffer } from "../api/server.ts";
import { navigate } from "../app/router.ts";
import { TalkWatch } from "../comments/TalkWatch.tsx";
import { Region } from "../engine/Region.tsx";
import { useEnabled } from "../engine/settings.ts";
import { AccountMenu } from "../features/auth/AccountMenu.tsx";
import { useAuthDialog } from "../features/auth/auth-dialog-store.ts";
import { Notices } from "../features/notices/Notices.tsx";
import { EditorSyncStatus } from "../features/sync/EditorSyncStatus.tsx";
import { HelpHost } from "../help/HelpHost.tsx";
import {
  type EditorMode,
  selectCanRedo,
  selectCanUndo,
  type Viewport,
  viewportWidth,
} from "../store/editor-store.ts";
import { useSession } from "../sync/hooks.ts";
import { PresenceStatus } from "../sync/PresenceStatus.tsx";
import { Button, IconButton, Menu, MenuItem, Segmented } from "../ui/primitives.tsx";
import { useTheme } from "../ui/theme.ts";
import { ArrangeMenu } from "../workspaces/ArrangeMenu.tsx";
import { workspaceOf } from "../workspaces/registry.ts";
import { panelsFor } from "../workspaces/setup.ts";
import { WorkspaceSwitcher } from "../workspaces/WorkspaceSwitcher.tsx";
import { allPanels, editorExtensions } from "./extensions.ts";
import { InsertPicker } from "./InsertPicker.tsx";
import { MenuBar } from "./menubar/MenuBar.tsx";
import { MoreMenu } from "./menubar/MoreMenu.tsx";
import type { MenuHost } from "./menubar/menus.ts";
import { useFold } from "./menubar/use-fold.ts";
import { copyProblem, saveCopy } from "./project-keys.ts";
import { useEditor, useEditorStore } from "./store-context.tsx";
import "./topbar.css";

const About = lazy(() => import("../features/about/About.tsx"));
const Settings = lazy(() =>
  import("../engine/Settings.tsx").then((m) => ({ default: m.Settings })),
);
const ErrorLog = lazy(() =>
  import("../engine/ErrorLog.tsx").then((m) => ({ default: m.ErrorLog })),
);
const PublishDialog = lazy(() =>
  import("../publish/PublishDialog.tsx").then((m) => ({ default: m.PublishDialog })),
);
const ExportDialog = lazy(() =>
  import("./export/ExportDialog.tsx").then((m) => ({ default: m.ExportDialog })),
);

/** Opened from the menu bar as well as here; on a small window only from there. */
const ROOMY = new Set(["create", "find"]);

const SAVE_TEXT = { saved: "Saved", saving: "Saving…", error: "Save failed" } as const;

export function TopBar() {
  const store = useEditorStore();
  const name = useEditor((s) => s.doc.meta.name);
  const projectId = useEditor((s) => s.doc.id);
  const mode = useEditor((s) => s.mode);
  const viewport = useEditor((s) => s.viewport);
  const settings = useEditor((s) => s.doc.settings);
  const saveState = useEditor((s) => s.saveState);
  const saveProblem = useEditor((s) => s.saveProblem);
  const canUndo = useEditor(selectCanUndo);
  const canRedo = useEditor(selectCanRedo);
  const get = store.getState;
  // Known a moment after the start: the panels and menus are read again then.
  useOffer(offersServer);
  const panels = useEnabled(allPanels()).filter((p) => !p.quiet);
  const workspace = useEditor((s) => workspaceOf(s.doc).id);
  const signedIn = useSession().status === "signedIn";
  const signIn = useAuthDialog((s) => s.show);
  const [theme, toggleTheme] = useTheme();
  const [dialog, setDialog] = useState<"export" | "publish" | "about" | "settings" | "log" | null>(
    null,
  );
  const closeDialog = () => setDialog(null);
  // Screen sizes belong to responsive pages; the insert library suits pages and artboards alike.
  const inComponent = useEditor((s) => Boolean(s.componentId));
  // The composition workspace brings its own insert, sizes and export.
  const composing = useEditor((s) => Boolean(s.compositionId));
  const vector = useEditor((s) => Boolean(s.vectorAssetId));
  const offered = panelsFor(workspace, composing ? panels.filter((p) => p.film) : panels);
  const pageTools = useEditor(
    (s) => !s.componentId && !s.compositionId && !s.doc.pages[s.activePageId]?.artboard,
  );

  const problem = useStore(copyProblem, (c) => c.text);
  const exportRune = () => saveCopy(store);

  const bar = useRef<HTMLDivElement>(null);
  useFold(bar);
  const back = () =>
    void get()
      .flush()
      .finally(() => navigate({ name: "home" }));
  const host: MenuHost = {
    panels,
    dark: theme === "dark",
    signedIn,
    toggleTheme,
    back,
    exportProject: () => setDialog("export"),
    exportRune: () => void exportRune(),
    publish: () => setDialog("publish"),
    about: () => setDialog("about"),
    settings: () => setDialog("settings"),
    errorLog: () => setDialog("log"),
    account: () => {
      if (signedIn) window.location.hash = localChosen() ? "#/b/" : "#/b/account/profile";
      else signIn("signIn");
    },
  };

  return (
    <header className="window-bar">
      <MenuBar host={host} />
      <div className="topbar" ref={bar}>
        <div className="tb-side">
          <div className="tb-group">
            <IconButton icon={ArrowLeft} label="Back to projects" onPress={back} />
            <IconButton
              icon={PanelLeft}
              label="Sidebar"
              shortcut="Ctrl+\\"
              onPress={() => get().togglePanel("left")}
            />
          </div>
          <div className="tb-group tb-project">
            <span className="project-title" title={name}>
              {name}
            </span>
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
            <PresenceStatus projectId={projectId} />
            <TalkWatch projectId={projectId} />
          </div>
          <WorkspaceSwitcher />
        </div>

        <div className="tb-middle">
          {composing ? null : (
            <div className="topbar-wide">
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
          )}
          {inComponent || composing ? null : <InsertPicker />}
          {pageTools ? (
            <div className="topbar-wide">
              <Segmented<Viewport>
                label="Viewport"
                value={viewport}
                onChange={(v) => get().setViewport(v)}
                iconOnly
                options={[
                  {
                    id: "desktop",
                    label: "Desktop",
                    icon: Monitor,
                    title: `Desktop ${viewportWidth({ settings }, "desktop")}`,
                  },
                  {
                    id: "tablet",
                    label: "Tablet",
                    icon: Tablet,
                    title: `Tablet ${viewportWidth({ settings }, "tablet")}`,
                  },
                  {
                    id: "mobile",
                    label: "Mobile",
                    icon: Smartphone,
                    title: `Mobile ${viewportWidth({ settings }, "mobile")}`,
                  },
                ]}
              />
            </div>
          ) : null}
        </div>

        <div className="tb-side tb-end">
          {problem ? (
            <span className="field-error tb-problem" role="alert" title={problem}>
              {problem}
            </span>
          ) : null}
          <div className="tb-group">
            <span className="tb-undo">
              <IconButton
                icon={Undo2}
                label="Undo"
                shortcut="Ctrl+Z"
                isDisabled={!canUndo}
                onPress={() => get().undo()}
              />
            </span>
            <div className="topbar-wide">
              <IconButton
                icon={Redo2}
                label="Redo"
                shortcut="Ctrl+Shift+Z"
                isDisabled={!canRedo}
                onPress={() => get().redo()}
              />
            </div>
          </div>
          <div className="topbar-wide">
            <div className="tb-group">
              {offered.shown.map((p) => (
                <TooltipTrigger key={p.id} delay={400} closeDelay={0}>
                  <Button
                    variant="ghost"
                    className={ROOMY.has(p.id) ? "tb-panel tb-roomy" : "tb-panel"}
                    onPress={() => get().openPanel(p.id)}
                  >
                    {p.icon ? <p.icon size={18} strokeWidth={1.5} aria-hidden /> : null}
                    <span className={p.icon ? "sr-only" : undefined}>{p.title}</span>
                    {p.badge ? <p.badge /> : null}
                  </Button>
                  <Tooltip className="tooltip" offset={6}>
                    {p.title}
                  </Tooltip>
                </TooltipTrigger>
              ))}
              {offered.more.length > 0 ? (
                <Menu trigger={<IconButton icon={ChevronDown} label="More panels" />}>
                  {offered.more.map((p) => (
                    <MenuItem
                      key={p.id}
                      id={p.id}
                      {...(p.icon && { icon: p.icon })}
                      onAction={() => get().openPanel(p.id)}
                    >
                      {p.title}
                    </MenuItem>
                  ))}
                </Menu>
              ) : null}
            </div>
          </div>
          <div className="tb-group">
            <div className="topbar-wide">
              <span className="tb-roomy">
                <IconButton
                  icon={Download}
                  label="Export .rune"
                  shortcut="Ctrl+Shift+S"
                  onPress={() => void exportRune()}
                />
              </span>
            </div>
            {(composing ? [] : editorExtensions.topBar).map(({ id, Component }) => (
              <Region key={id} name={id}>
                <Component />
              </Region>
            ))}
          </div>
          <div className="tb-group">
            <span className="tb-notices">
              <Notices />
            </span>
            <div className="topbar-wide topbar-account">
              <AccountMenu />
            </div>
            <div className="topbar-narrow">
              <MoreMenu host={host} />
            </div>
            <span className="tb-roomy">
              <ArrangeMenu />
            </span>
            <IconButton
              icon={PanelRight}
              label="Inspector"
              onPress={() => get().togglePanel("right")}
            />
          </div>
        </div>
      </div>
      {dialog ? (
        <Suspense fallback={null}>
          {dialog === "export" ? <ExportDialog onClose={closeDialog} /> : null}
          {dialog === "publish" ? <PublishDialog onClose={closeDialog} /> : null}
          {dialog === "about" ? <About onClose={closeDialog} /> : null}
          {dialog === "settings" ? <Settings onClose={closeDialog} /> : null}
          {dialog === "log" ? <ErrorLog onClose={closeDialog} /> : null}
        </Suspense>
      ) : null}
      {/* The canvas brings Help along; these two screens are shown in its place. */}
      {composing || vector ? <HelpHost /> : null}
    </header>
  );
}
