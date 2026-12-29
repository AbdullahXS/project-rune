/** The photo editor: tools on the left, the picture, its layers and settings on the right. */
import type { ImageAsset } from "@rune/document";
import {
  Minus,
  PanelLeft,
  PanelRight,
  Plus,
  Redo2,
  SplitSquareHorizontal,
  Undo2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { IconAction, PanelSection } from "../editor/controls/index.tsx";
import { ReportList } from "../editor/import-report/ReportList.tsx";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { SheetGrip } from "../touch/SheetGrip.tsx";
import { Button, Dialog, IconButton, Menu, MenuItem } from "../ui/primitives.tsx";
import type { PhotoClient } from "./client.ts";
import { bringBack, editedAsset, filesOf } from "./finish.ts";
import { HistogramGraph, histogramWords } from "./Graphs.tsx";
import { handlePhotoKey } from "./keys.ts";
import { LayerSettings } from "./LayerSettings.tsx";
import { LayersPanel } from "./LayersPanel.tsx";
import { Menus } from "./menus.tsx";
import type { Jobs } from "./protocol.ts";
import { Stage } from "./Stage.tsx";
import {
  createSession,
  type Session,
  SessionContext,
  usePhotoSession,
  useView,
} from "./session.ts";
import { useSharpText } from "./TextSettings.tsx";
import { ToolColumn } from "./ToolColumn.tsx";
import { ToolSettings } from "./ToolSettings.tsx";
import { startText } from "./text.ts";
import type { ToolId } from "./tools.ts";
import { cropFor, endTransform, startTransform } from "./transforming.ts";
import "./photo.css";

export default function PhotoEditor({ assetId }: { assetId: string }) {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    const made = createSession();
    setSession(made);
    return () => made.close();
  }, []);
  if (!session) return null;
  return (
    <SessionContext value={session}>
      <Room assetId={assetId} />
    </SessionContext>
  );
}

function Room({ assetId }: { assetId: string }) {
  const editor = useEditorStore();
  const session = usePhotoSession();
  const { client, view } = session;
  const name = useEditor((s) => s.doc.assets[assetId]?.name ?? "Picture");
  const photo = useView((v) => v.photo);
  const lost = useView((v) => v.lost);
  const notice = useView((v) => v.notice);
  const progress = useView((v) => v.progress);
  const compare = useView((v) => v.compare);
  const [notes, setNotes] = useState<string[] | null>(null);
  const [opened, setOpened] = useState<ReturnType<Jobs["openPsd"]> | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [drawer, setDrawer] = useState<"left" | "right" | null>(null);
  const start = useRef(0);

  useEffect(() => {
    let stopped = false;
    void (async () => {
      const asset = editedAsset(editor.getState().doc, assetId);
      if (!asset) throw new Error("This picture is no longer in the project.");
      const { original, layers } = await filesOf(asset);
      if (stopped) return;
      const { message } = await client.job("open", original, layers, asset.name);
      start.current = view.getState().photo?.history.at ?? 0;
      void moreBits(client, asset);
      if (message) setNotes([message, "The finished picture was opened without them."]);
    })().catch((e: Error) => {
      if (!stopped) setFailed(e.message);
    });
    return () => {
      stopped = true;
    };
  }, [editor, client, view, assetId]);

  useSharpText();
  useEffect(() => {
    session.write = (at) => void session.attempt(startText(session, editor.getState().doc, at));
  }, [session, editor]);

  const close = useCallback(() => editor.getState().editPhoto(null), [editor]);

  /** Rows of the import report; those about a layer that is there choose it. */
  const entries = (report: ReturnType<Jobs["openPsd"]>, kind: "changed" | "dropped") =>
    report.changes
      .filter((change) => change.kind === kind)
      .map(({ text, layerIds: [first] }) => ({
        text,
        onShow: first
          ? () => {
              client.send("choose", first, "pixels");
              setOpened(null);
            }
          : undefined,
      }));

  /** Ends a transform or crop under way. */
  const settle = useCallback(
    (keep: boolean): boolean => {
      const { transforming, cropping, options } = view.getState();
      if (transforming) void session.attempt(endTransform(session, keep));
      else if (cropping) {
        view.setState({ cropping: null });
        if (keep) client.send("crop", cropping.rect, cropping.angle, options.drop);
      } else return false;
      session.setTool("move");
      return true;
    },
    [session, view, client],
  );
  const setTool = useCallback(
    (tool: ToolId) => {
      const now = view.getState();
      if (!now.photo || (now.tool === tool && (now.transforming || now.cropping))) return;
      // Another tool keeps what was transformed, but a crop only counts when it is accepted.
      if (now.transforming) void session.attempt(endTransform(session, true));
      if (now.cropping) view.setState({ cropping: null });
      if (tool === "transform") {
        void session.attempt(startTransform(session)).then((ok) => {
          if (ok) session.setTool("transform");
        });
        return;
      }
      if (tool === "crop") {
        const { width, height } = now.photo;
        view.setState({
          cropping: { rect: cropFor(width, height, now.options.ratio), angle: 0 },
        });
      }
      session.setTool(tool);
    },
    [session, view],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => handlePhotoKey(session, e, setTool, settle);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session, setTool, settle]);

  // With the contents of a layer open, the steps are those of the contents.
  const touched = (p = view.getState().photo) =>
    Boolean(p && (p.inside.length > 0 || p.history.at !== start.current));
  const changed = touched(photo);
  // Closing the window must not lose work that is only in here.
  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  const done = async () => {
    const { transforming } = view.getState();
    setSaving(true);
    const ok = await session.attempt(
      (async () => {
        if (transforming) await endTransform(session, true);
        await client.rest();
        if (!touched() && !transforming) return;
        const problem = await bringBack(editor, assetId, await client.job("finish"));
        if (problem) throw new Error(problem);
      })(),
    );
    setSaving(false);
    if (ok) close();
  };
  const undo = () => {
    if (!settle(false)) client.send("undo");
  };
  const cancel = () => (changed && !lost ? setLeaving(true) : close());

  if (failed) {
    return (
      <div className="ph-room ph-failed">
        <p role="alert">{failed}</p>
        <Button onPress={close}>Close</Button>
      </div>
    );
  }
  return (
    <div className="ph-room">
      <header className="topbar">
        <IconButton icon={X} label="Close without saving" onPress={cancel} />
        <span className="ph-narrow">
          <IconButton
            icon={PanelLeft}
            label="Tools"
            onPress={() => setDrawer(drawer === "left" ? null : "left")}
          />
        </span>
        <span className="project-title" title={name}>
          {name}
        </span>
        <Menus name={name} onNotes={setNotes} onOpened={setOpened} />
        <div className="spacer" />
        <ZoomMenu />
        <IconButton
          icon={SplitSquareHorizontal}
          label={compare ? "Show the edited picture" : "Show the original"}
          shortcut="\"
          aria-pressed={compare}
          isDisabled={!photo}
          onPress={() => {
            view.setState({ compare: !compare });
            client.compare(!compare);
          }}
        />
        <IconButton
          icon={Undo2}
          label="Undo"
          shortcut="Ctrl+Z"
          isDisabled={!photo || photo.history.at === 0}
          onPress={undo}
        />
        <IconButton
          icon={Redo2}
          label="Redo"
          shortcut="Ctrl+Shift+Z"
          isDisabled={!photo || photo.history.at >= photo.history.labels.length - 1}
          onPress={() => client.send("redo")}
        />
        <span className="ph-narrow">
          <IconButton
            icon={PanelRight}
            label="Layers and settings"
            onPress={() => setDrawer(drawer === "right" ? null : "right")}
          />
        </span>
        <Button variant="primary" isDisabled={!photo || saving || lost} onPress={() => void done()}>
          {saving ? "Saving…" : "Done"}
        </Button>
      </header>
      <div className="workspace ph-workspace" data-drawer={drawer ?? undefined}>
        <ToolColumn onTool={setTool} />
        <div className="ph-middle">
          <Stage undo={undo} redo={() => client.send("redo")} />
          {photo?.inside.length ? (
            <nav className="ph-inside" aria-label="Contents of a layer">
              <span>{photo.inside.at(-1)}</span>
              <Button onPress={() => void session.attempt(client.job("leave", false))}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onPress={() =>
                  void session.attempt(
                    (async () => {
                      if (view.getState().transforming) await endTransform(session, true);
                      await client.rest();
                      await client.job("leave", true);
                    })(),
                  )
                }
              >
                Back
              </Button>
            </nav>
          ) : null}
          {compare ? <span className="ph-badge">Original</span> : null}
          {!photo ? <span className="ph-badge">Opening…</span> : null}
          {progress === null ? null : (
            <progress className="ph-progress" value={progress} aria-label="Working" />
          )}
          {notice ? (
            <p className="ph-notice" role="alert">
              {notice}
            </p>
          ) : null}
        </div>
        <aside className="panel panel-right ph-side" aria-label="Layers and settings">
          <Histogram />
          <ToolSettings onDone={() => settleQuietly(session)} />
          <LayerSettings />
          <LayersPanel />
          <History />
        </aside>
        {drawer ? (
          <>
            <SheetGrip onClose={() => setDrawer(null)} />
            <button
              type="button"
              className="drawer-shade"
              aria-label="Close panel"
              onClick={() => setDrawer(null)}
            />
          </>
        ) : null}
      </div>
      <Dialog title="About this file" isOpen={notes !== null} onOpenChange={() => setNotes(null)}>
        <ul className="ph-notes">
          {notes?.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        <div className="ph-actions">
          <Button variant="primary" onPress={() => setNotes(null)}>
            OK
          </Button>
        </div>
      </Dialog>
      <Dialog title="Import report" isOpen={opened !== null} onOpenChange={() => setOpened(null)}>
        {opened ? (
          <ReportList
            kept={opened.kept.map((text) => ({ text }))}
            changed={entries(opened, "changed")}
            dropped={entries(opened, "dropped")}
          />
        ) : null}
        <div className="ph-actions">
          <Button variant="primary" onPress={() => setOpened(null)}>
            OK
          </Button>
        </div>
      </Dialog>
      <Dialog title="Discard your changes?" isOpen={leaving} onOpenChange={setLeaving}>
        <div className="ph-actions">
          <Button onPress={() => setLeaving(false)}>Keep editing</Button>
          <Button variant="danger" onPress={close}>
            Discard
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

/** A photograph from a RAW file is developed once more with 16 bits, while it can be worked on. */
async function moreBits(client: PhotoClient, asset: ImageAsset): Promise<void> {
  const { ASSET_SPACE, isRawAsset, openAsset } = await import("../raw/raw-asset.ts");
  const { width, height } = asset.layers ? { width: 0, height: 0 } : asset.storage;
  if (!isRawAsset(asset) || width * height > 40_000_000) return;
  try {
    const { session } = await openAsset(asset);
    try {
      const { settings, size } = asset.raw;
      const { blob } = await session.save(settings, { format: "tiff", space: ASSET_SPACE, size });
      await client.job("refine", blob);
    } finally {
      session.close();
    }
  } catch {
    // Without the RAW file, or closed meanwhile, it stays as the design has it.
  }
}

/** After Apply or Cancel in the panel, which did the work already. */
function settleQuietly(session: Session): void {
  session.view.setState({ cropping: null });
  session.setTool("move");
}

function ZoomMenu() {
  const session = usePhotoSession();
  const zoom = useView((v) => v.view.zoom);
  const text = `${zoom < 0.1 ? (zoom * 100).toFixed(1) : Math.round(zoom * 100)}%`;
  return (
    <span className="ph-zoom">
      <IconAction
        label="Zoom out"
        hint="Ctrl+-"
        icon={Minus}
        onPress={() => session.zoomTo(zoom / 1.5)}
      />
      <Menu
        trigger={
          <Button variant="ghost" aria-label={`Zoom ${text}`}>
            {text}
          </Button>
        }
      >
        <MenuItem id="fit" hint="Ctrl+0" onAction={() => session.fit()}>
          Fit
        </MenuItem>
        {[0.5, 1, 2, 4].map((z) => (
          <MenuItem
            key={z}
            id={String(z)}
            {...(z === 1 && { hint: "Ctrl+1" })}
            onAction={() => session.zoomTo(z)}
          >
            {`${z * 100}%`}
          </MenuItem>
        ))}
      </Menu>
      <IconAction
        label="Zoom in"
        hint="Ctrl++"
        icon={Plus}
        onPress={() => session.zoomTo(zoom * 1.5)}
      />
    </span>
  );
}

function Histogram() {
  const h = useView((v) => v.histogram);
  const fine = useView((v) => v.photo?.fine);
  return (
    <PanelSection
      id="photo-histogram"
      title="Histogram"
      actions={fine ? <span className="ph-value">16 bits</span> : null}
    >
      <figure
        className="ph-histogram-box"
        aria-label={h ? `Histogram. ${histogramWords(h)}` : "Histogram"}
      >
        <HistogramGraph />
      </figure>
    </PanelSection>
  );
}

function History() {
  const { client } = usePhotoSession();
  const history = useView((v) => v.photo?.history);
  if (!history) return null;
  return (
    <PanelSection id="photo-history" title="History" startOpen={false}>
      <ol className="ph-history">
        {history.labels.map((label, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: steps are known by their place
          <li key={i}>
            <button
              type="button"
              aria-current={i === history.at ? "step" : undefined}
              data-later={i > history.at ? "" : undefined}
              onClick={() => client.send("goTo", i)}
            >
              {label}
            </button>
          </li>
        ))}
      </ol>
    </PanelSection>
  );
}
